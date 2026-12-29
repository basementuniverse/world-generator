import type { People, Ruleset } from "@world-generator/schemas";
import { expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { Random } from "../src/index.ts";
import { createSettler } from "../src/history/arrival.ts";
import type { HistoryMap } from "../src/history/history-map.ts";
import { Skills } from "../src/history/knowledge.ts";
import { migrationSystem } from "../src/history/migration.ts";
import {
  createMarket,
  createPopulation,
  Living,
  populationSystem,
} from "../src/history/population.ts";
import { Travel } from "../src/history/travel.ts";
import { createWeather } from "../src/history/weather.ts";
import { drawMap } from "./draw-map.ts";

const people = rulesetFile.peoples[0] as unknown as People;
const good = { land: 1, homes: [1] };

function prepare(map: HistoryMap, peoples: readonly People[] = [people]) {
  const weather = createWeather(map);
  const population = createPopulation(map);
  const skills = new Skills(map, { knowledge: [] } as unknown as Ruleset, population);
  const living = new Living(map, peoples, population, skills);
  const travel = new Travel(map);
  const market = createMarket(map);
  const grow = populationSystem(map, peoples, weather, living, market, population);
  const move = migrationSystem(
    map,
    peoples,
    living,
    travel,
    population,
    skills,
    new Random("move"),
  );
  const run = (years: number, ...systems: (typeof grow)[]) => {
    for (let year = 0; year < years; year++) {
      for (let number = 0; number < 4; number++) {
        for (const system of systems) system.run({ year, number, day: 0 });
      }
    }
  };
  return { weather, population, living, travel, grow, move, run };
}

const sum = (values: Float64Array) => values.reduce((total, value) => total + value, 0);

test("people increase until the land is full, and then stay about the same", () => {
  const { population, living, grow, run } = prepare(drawMap(["g"], { g: good }));
  population.people[0]![0] = 100;
  run(50, grow);
  const young = population.people[0]![0]!;
  // Close to the fastest that this people can grow.
  expect(young).toBeGreaterThan(100 * (1 + people.growth * 0.95) ** 50);
  run(600, grow);
  const full = population.people[0]![0]!;
  expect(full).toBeLessThan(living.limit(0, 0));
  expect(full).toBeGreaterThan(living.limit(0, 0) * 0.6);
  run(100, grow);
  expect(population.people[0]![0]! / full).toBeCloseTo(1, 1);
});

test("a full land suffers from bad harvests, and an empty one does not", () => {
  const after = (count: number) => {
    const { population, weather, grow, run } = prepare(drawMap(["g"], { g: good }));
    population.people[0]![0] = count;
    run(2, grow);
    const before = population.people[0]![0]!;
    weather.harvest[0] = 0.5;
    run(1, grow);
    return { change: population.people[0]![0]! / before, hunger: population.hungerThisYear[0]! };
  };
  expect(after(100).change).toBeGreaterThan(1);
  expect(after(100).hunger).toBe(0);
  expect(after(1100).change).toBeLessThan(0.98);
  expect(after(1100).hunger).toBeGreaterThan(0.1);
});

test("without food, everyone dies in the end", () => {
  const { population, weather, grow, run } = prepare(drawMap(["g"], { g: good }));
  population.people[0]![0] = 1000;
  weather.harvest[0] = 0;
  run(40, grow);
  expect(population.people[0]![0]).toBe(0);
});

test("people move without anyone appearing or vanishing, and never settle in the sea", () => {
  const map = drawMap(["ggggg", "~~~~~", "ggggg", "ggg~g"], { g: good, "~": {} });
  const { population, move, run } = prepare(map);
  population.people[0]![0] = 6000;
  population.food[0] = 300;
  run(200, move);
  expect(sum(population.people[0]!)).toBeCloseTo(6000);
  expect(sum(population.food)).toBeCloseTo(300);
  map.land.forEach((land, cell) => {
    if (land === 0) expect(population.people[0]![cell]).toBe(0);
  });
  // Some crossed the narrow sea.
  expect(sum(population.people[0]!.subarray(10))).toBeGreaterThan(0);
});

test("people prefer better land", () => {
  const map = drawMap(["pcg"], {
    c: good,
    g: good,
    p: { land: 1, homes: [0.2] },
  });
  const { population, move, run } = prepare(map);
  population.people[0]![1] = 1000;
  run(20, move);
  expect(population.people[0]![2]!).toBeGreaterThan(population.people[0]![0]! * 3);
});

test("travel finds the easiest way, and stops at the limit", () => {
  const map = drawMap(["ggggg", "gmmmg", "ggggg"], { g: { land: 1 }, m: { land: 1, travel: 9 } });
  const travel = new Travel(map);
  const reached = new Map<number, number>();
  travel.visit(5, 45, (cell, effort) => reached.set(cell, effort));
  expect(reached.get(5)).toBe(0);
  expect(reached.get(0)).toBe(10);
  // Straight through the mountains would cost 140, and around them only takes two diagonals.
  expect(reached.has(9)).toBe(false);
  expect(reached.get(3)).toBeCloseTo(10 * Math.SQRT2 + 20);
  const order = [...reached.values()];
  expect(order).toEqual([...order].sort((a, b) => a - b));
});

test("each people starts together on land that suits it", () => {
  const both = rulesetFile.peoples.slice(0, 2) as unknown as People[];
  const map = drawMap(
    Array.from({ length: 12 }, () => "gggggg~~mmmmmm"),
    {
      g: { land: 1, homes: [1, 0] },
      m: { land: 1, homes: [0, 1], travel: 3 },
      "~": { travel: 0.5 },
    },
  );
  const { population, living, travel } = prepare(map, both);
  const settle = createSettler(map, both, living, travel, population);
  const random = new Random("start");
  const homelands = both.map((_, p) => settle(p, random));
  expect(homelands[0]! % 14).toBeLessThan(6);
  expect(homelands[1]! % 14).toBeGreaterThan(7);
  expect(sum(population.people[0]!)).toBeCloseTo(both[0]!.start.people);
  population.people[0]!.forEach((count, cell) => {
    if (cell % 14 > 7) expect(count).toBe(0);
  });
});

test("two peoples who like the same land do not begin in the same place", () => {
  const both = rulesetFile.peoples.slice(0, 2) as unknown as People[];
  const map = drawMap(["gggg"], { g: { land: 1, homes: [1, 1] } });
  for (const seed of ["a", "b", "c", "d", "e", "f"]) {
    const { population, living, travel } = prepare(map, both);
    const settle = createSettler(map, both, living, travel, population);
    const random = new Random(seed);
    const [one, other] = both.map((_, p) => settle(p, random));
    expect(one).not.toBe(other);
  }
});

test("asking again for the cells around one gives the same as looking for them", () => {
  const map = drawMap(["ggggg", "g~~gg", "ggggg", "ggg~g"], {
    g: good,
    "~": { land: 0, homes: [0] },
  });
  const travel = new Travel(map);
  const look = (method: "visit" | "visitAgain", reach: number) => {
    const found: [number, number][] = [];
    travel[method](6, reach, (cell, effort) => found.push([cell, effort]));
    return found;
  };
  // A longer search replaces a shorter one, and also answers later short ones.
  for (const reach of [15, 40, 25, 1000, 0]) {
    expect(look("visitAgain", reach)).toEqual(look("visit", reach));
  }
});
