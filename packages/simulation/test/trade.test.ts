import type { Building, Deposit, Resource } from "@world-generator/schemas";
import { expect, test } from "vitest";
import { Roads } from "../src/history/roads.ts";
import { sizeOf, type Town } from "../src/history/towns.ts";
import { drawMap } from "./draw-map.ts";
import { runSmall } from "./small-history.ts";

const kinds = {
  g: { land: 1, homes: [1] },
  // Few people live here, and none at sea.
  d: { land: 1, homes: [0.1] },
  "~": {},
};

const ore: Resource = {
  id: "ore",
  kind: "deposit",
  uses: ["building"],
  trade: {
    need: { land: 20, settlements: 20 },
    output: 500,
    labour: 0.4,
    carry: 400,
  },
} as unknown as Resource;
const deposit = (column: number, row: number): Deposit => ({
  id: "deposit-test",
  resource: "ore",
  x: (column + 0.5) * 10_000,
  y: (row + 0.5) * 10_000,
  amount: 1,
});

test("a way that is used becomes a track and then a road, and is lost when nobody uses it", () => {
  const roads = new Roads(drawMap(["ddddd", "ddddd"], kinds).routes);
  const path = [0, 1, 2, 3, 4];
  const effortOf = () => {
    let found = Infinity;
    roads.visit(0, 1000, (point, effort) => {
      if (point === 4) found = effort;
    });
    return found;
  };
  const wild = effortOf();
  for (let year = 0; year < 60; year++) {
    roads.use(path, 40);
    roads.update(year);
  }
  const track = effortOf();
  expect(track).toBeLessThan(wild);
  expect(roads.records("test", 10)).toMatchObject([{ quality: "track", traffic: 40 }]);
  expect(roads.meetingAt(2)).toBe(2);

  for (let year = 60; year < 120; year++) {
    roads.use(path, 400);
    roads.update(year);
  }
  expect(effortOf()).toBeLessThan(track);
  const [road] = roads.records("test", 10);
  expect(road).toMatchObject({ quality: "road" });
  expect(road!.points).toHaveLength(5);
  expect(road!.abandoned).toBeUndefined();

  for (let year = 120; year < 250; year++) roads.update(year);
  expect(effortOf()).toBe(wild);
  expect(roads.records("test", 10)[0]!.abandoned).toBeGreaterThan(120);
  expect(roads.meetingAt(2)).toBe(0);
});

test("a way goes over water when that is easier, and never becomes a road there", () => {
  const roads = new Roads(drawMap(["d~~~~~~d", "dddddddd"], kinds).routes);
  roads.visit(0, 1000, () => {});
  const path = roads.pathTo(7);
  expect(path).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  for (let year = 0; year < 50; year++) {
    roads.use(path, 1000);
    roads.update(year);
  }
  expect(roads.records("test", 10)).toEqual([]);
});

/** Two groups of farmers with a wide, poor land between them. */
const country = [
  "ggggdddddddgggg",
  "ggggdddddddgggg",
  "ggggdddddddgggg",
  "ggggdddddddgggg",
  "ggggdddddddgggg",
];

test("miners settle beside a deposit that was found, and sell what they dig", () => {
  const small = runSmall(country, kinds, { resources: [ore], deposits: [deposit(7, 2)] });
  small.population.people[0]!.forEach((_, cell, people) => {
    people[cell] = small.map.homes[0]![cell]! * 350;
  });
  small.run(120);
  const discovery = small.log.events.find(({ type }) => type === "discovery")!;
  expect(discovery.outcome["found"]).toBe("ore");
  const mine = small.towns.living.find(({ record }) => record.place === "deposit-test")!;
  const founding = small.log.events.find(({ id }) => id === mine.record.founding)!;
  expect(founding.causes).toContain(discovery.id);
  expect(mine.trade.mining).toBeGreaterThan(30);

  // Everything that was sold was bought by someone.
  const sold = [...mine.trade.sold.get("ore")!.values()].reduce((sum, loads) => sum + loads, 0);
  const buyers = small.towns.living.filter((town) => town.trade.bought.has("ore"));
  const bought = buyers.reduce(
    (sum: number, town: Town) => sum + (town.trade.bought.get("ore")!.get(mine) ?? 0),
    0,
  );
  expect(sold).toBeGreaterThan(50);
  expect(bought).toBeCloseTo(sold);
  // It cannot grow enough food for itself, so it buys that too.
  expect(mine.trade.foodIn).toBeGreaterThan(0);

  small.network.save(120);
  const legs = small.network.records();
  expect(legs.some(({ between }) => between.includes(mine.id))).toBe(true);
  expect(small.network.roads.records("test", 10).length).toBeGreaterThan(0);
});

test("the settlements within reach are the same as those that a search visits", () => {
  const small = runSmall(country, kinds, { resources: [ore], deposits: [deposit(7, 2)] });
  small.population.people[0]!.forEach((_, cell, people) => {
    people[cell] = small.map.homes[0]![cell]! * 350;
  });
  small.run(120);
  const start = small.towns.living[0]!;
  // A longer search comes first, so that the shorter ones are answered from it.
  for (const reach of [1000, 100, 50, 0]) {
    const visited: [Town, number][] = [];
    small.network.visit(start, reach, (town, cost) => {
      visited.push([town, cost]);
    });
    const reached = small.network.reachable(start, reach);
    expect(reached.map(({ town, cost }) => [town, cost])).toEqual(visited);
    for (const { cost, before } of reached) {
      expect(cost).toBeCloseTo(before ? before.from.cost + before.link.cost : 0);
    }
    if (reach === 1000) expect(reached.length).toBeGreaterThan(2);
  }
});

test("a building says who supplied its material", () => {
  const hall: Building = { id: "hall", when: { people: 40 }, material: "building" };
  const small = runSmall(country, kinds, {
    resources: [ore],
    buildings: [hall],
    deposits: [deposit(7, 2)],
  });
  small.population.people[0]!.forEach((_, cell, people) => {
    people[cell] = small.map.homes[0]![cell]! * 350;
  });
  small.run(150);
  const built = small.towns.all.flatMap(({ record }) => record.buildings);
  // The ore is all that there is to build with, so nobody can build without buying some.
  expect(built.length).toBeGreaterThan(0);
  for (const { material, from, construction } of built) {
    expect(material).toBe("ore");
    expect(small.towns.all.some(({ id }) => id === from)).toBe(true);
    const event = small.log.events.find(({ id }) => id === construction)!;
    expect(event.participants).toContainEqual({ id: from, role: "supplier" });
  }
  for (const town of small.towns.living) expect(sizeOf(town)).toBeGreaterThan(0);
});
