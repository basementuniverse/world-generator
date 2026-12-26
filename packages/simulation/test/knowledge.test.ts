import type { Knowledge } from "@world-generator/schemas";
import { expect, test } from "vitest";
import { Travel } from "../src/history/travel.ts";
import { drawMap } from "./draw-map.ts";
import { runSmall } from "./small-history.ts";

const kinds = {
  g: { land: 1, homes: [1] },
  s: { land: 1, homes: [1], covers: { stone: 80 } },
  "~": {},
};

const make = (more: Partial<Knowledge>): Knowledge => ({
  id: "skill",
  colour: "#000000",
  begins: { people: 1, chance: 0 },
  spread: 0.3,
  keptBy: 500,
  effects: {},
  ...more,
});

const eventsOf = ({ log }: ReturnType<typeof runSmall>, type: string) =>
  log.events.filter((event) => event.type === type);

test("people work something out, and it spreads to others and feeds more of them", () => {
  const farming = make({ begins: { people: 100, chance: 0.002 }, effects: { food: 1 } });
  const small = runSmall(["ggggggggggggggg", "ggggggggggggggg"], kinds, { knowledge: [farming] });
  small.population.people[0]!.fill(300);
  const before = small.living.limit(0, 0);
  small.run(1);
  expect(Math.max(...small.skills.levels[0]!)).toBeLessThan(0.3);
  small.run(150);
  expect(Math.min(...small.skills.levels[0]!)).toBeGreaterThan(0.9);
  expect(small.living.limit(0, 0)).toBeGreaterThan(before * 1.9);

  const [invention] = eventsOf(small, "invention");
  const [adoption] = eventsOf(small, "adoption");
  expect(invention!.participants).toContainEqual({ id: "skill", role: "knowledge" });
  expect(adoption!.causes).toEqual([invention!.id]);
});

test("knowledge stays where people have a use for it", () => {
  const masonry = make({ needs: { resources: ["stone"] }, begins: { people: 100, chance: 0.05 } });
  const small = runSmall(["ssssggggggg", "ssssggggggg"], kinds, { knowledge: [masonry] });
  small.population.people[0]!.fill(300);
  small.run(100);
  const level = small.skills.levels[0]!;
  expect(level[0]).toBeGreaterThan(0.9);
  expect(level[4]).toBe(0);
  expect(level[10]).toBe(0);
});

test("knowledge is lost when too few people are left to keep it", () => {
  const small = runSmall(["ggg", "ggg"], kinds, { knowledge: [make({})], knows: ["skill"] });
  small.population.people[0]!.fill(400);
  small.run(30);
  expect(Math.min(...small.skills.levels[0]!)).toBeGreaterThan(0.95);
  expect(eventsOf(small, "loss")).toEqual([]);

  // Their number is set again every year, as they would otherwise increase.
  for (let year = 0; year < 80; year++) {
    small.population.people[0]!.fill(3);
    for (const town of small.towns.living) town.people.fill(1);
    small.run(1);
  }
  const [loss] = eventsOf(small, "loss");
  expect(loss!.outcome["reason"]).toBe("too-few-people");
  expect(Math.max(...small.skills.levels[0]!)).toBeLessThan(0.12);
});

test("newcomers bring what they know", () => {
  const small = runSmall(["gg"], kinds, { knowledge: [make({ effects: { food: 1 } })] });
  small.population.people[0]!.set([100, 300]);
  small.skills.levels[0]![0] = 1;
  small.skills.bring(0, 1, 100);
  expect(small.skills.levels[0]![1]).toBeCloseTo(0.25);
  expect(small.skills.foodAt(1)).toBeCloseTo(0.25);
});

test("those who can sail go farther", () => {
  const travel = new Travel(drawMap(["g~~~g"], kinds));
  const reachedBy = (seaEffort: number) => {
    const cells: number[] = [];
    travel.visit(0, 60, (cell) => cells.push(cell), seaEffort);
    return cells;
  };
  expect(reachedBy(1)).not.toContain(4);
  expect(reachedBy(0.3)).toContain(4);
});
