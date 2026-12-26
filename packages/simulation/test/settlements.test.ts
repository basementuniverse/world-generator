import type { HistoryEvent, Manifest, People, Settlement } from "@world-generator/schemas";
import { beforeAll, expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import {
  type Bundle,
  formatNdjson,
  generateWorld,
  readLines,
  resolveSettings,
  summariseHistory,
  validateBundle,
} from "../src/index.ts";
import { checkRequirements } from "../src/bundle/requirements.ts";
import { EventLog } from "../src/history/event-log.ts";
import { famineSystem } from "../src/history/famine.ts";
import {
  createMarket,
  createPopulation,
  Living,
  populationSystem,
} from "../src/history/population.ts";
import { createTowns, settlementSystem, sizeOf } from "../src/history/settlements.ts";
import { Travel } from "../src/history/travel.ts";
import { createWeather } from "../src/history/weather.ts";
import { drawMap } from "./draw-map.ts";

const people = rulesetFile.peoples[0] as unknown as People;

/** Runs farming, settlements and famines on a hand-made map, without any migration. */
function prepare(lines: readonly string[]) {
  const map = drawMap(lines, {
    g: { land: 1, homes: [1] },
    H: { land: 1, homes: [1], site: 1 },
  });
  const weather = createWeather(map);
  const population = createPopulation(map);
  const market = createMarket(map);
  const towns = createTowns(map);
  const log = new EventLog("test");
  const living = new Living(map, [people], population);
  const famines = famineSystem(map, [people], weather, population, log);
  const systems = [
    populationSystem(map, [people], weather, living, market, population),
    settlementSystem(
      "test",
      map,
      [people],
      new Travel(map),
      market,
      population,
      famines,
      towns,
      log,
    ),
    famines,
  ];
  let year = 0;
  const run = (years: number) => {
    for (const end = year + years; year < end; year++) {
      for (let number = 0; number < 4; number++) {
        for (const system of systems) system.run({ year, number, day: number * 90 });
      }
    }
  };
  return { weather, population, towns, log, run };
}

const field = ["ggggg", "ggggg", "ggggH", "ggggg", "ggggg"];

test("a settlement needs enough people, and prefers a good site", () => {
  const { population, towns, log, run } = prepare(field);
  population.people[0]!.fill(5);
  run(1);
  expect(towns.all).toEqual([]);

  population.people[0]!.fill(100);
  run(1);
  expect(towns.living.map(({ cell }) => cell)).toContain(14);
  expect(towns.all[0]!.record.place).toBe("place-14");
  expect(log.events[0]).toMatchObject({
    type: "founding",
    place: { settlement: towns.all[0]!.id },
  });
});

test("a settlement lives on the food of the land around it, and is ruined when that ends", () => {
  const { population, weather, towns, log, run } = prepare(field);
  population.people[0]!.fill(400);
  run(60);
  const [town] = towns.living;
  expect(sizeOf(town!)).toBeGreaterThan(150);

  weather.harvest.fill(0.3);
  run(40);
  expect(town!.record.abandoned).toBeDefined();
  const events = new Map(log.events.map((event) => [event.type, event]));
  const failure = events.get("failed-harvest")!;
  const famine = log.events.find(({ type }) => type === "famine")!;
  expect(failure.outcome["harvest"]).toBe(0.3);
  expect(famine.causes).toEqual([log.events.find(({ type }) => type === "failed-harvest")!.id]);
  expect(famine.outcome["years"]).toBeGreaterThan(1);
  const end = log.events.find(({ id }) => id === town!.record.abandonment)!;
  expect(end.outcome["reason"]).toBe("hunger");
  expect(end.causes).toEqual([famine.id]);
});

test("nobody appears or vanishes when they move between a settlement and the land", () => {
  const { population, towns, run } = prepare(field);
  // So few that nobody is hungry. Growth is the only change.
  population.people[0]!.fill(100);
  const total = () =>
    population.people[0]!.reduce((sum, count) => sum + count, 0) +
    towns.living.reduce((sum, town) => sum + sizeOf(town), 0);
  run(1);
  expect(total()).toBeGreaterThan(2500);
  expect(total()).toBeLessThan(2500 * (1 + people.growth) ** 1 + 1);
});

test("the log refuses events in the wrong order", () => {
  const log = new EventLog("test");
  const place = { x: 0, y: 0 };
  const event = (year: number, causes: string[] = []) => ({
    type: "test",
    date: { year, day: 0 },
    place,
    causes,
    significance: 3,
  });
  const first = log.add(event(5));
  expect(first.significance).toBe(1);
  expect(log.add(event(6, [first.id, first.id])).causes).toEqual([first.id]);
  expect(() => log.add(event(6))).toThrow("twice");
  expect(() => log.add(event(4))).toThrow("too late");
  expect(() => log.add(event(7, ["event-unknown"]))).toThrow("before its cause");
});

const EVENTS = "history/events.ndjson";
const SETTLEMENTS = "records/settlements.ndjson";
let bundle: Bundle;
let manifest: Manifest;
beforeAll(() => {
  const settings = resolveSettings({ size: { columns: 64, rows: 64 }, terrainSpacing: 2500 });
  bundle = generateWorld(settings, rulesetFile);
  const result = validateBundle(bundle);
  expect(result.problems).toEqual([]);
  manifest = result.manifest!;
});

test("a whole history has settlements, ruins and both peoples", () => {
  const { peoples, settlements, events } = summariseHistory(bundle, manifest);
  for (const { people } of peoples) expect(people).toBeGreaterThan(5000);
  expect(settlements.living).toBeGreaterThan(20);
  expect(settlements.ruined).toBe(events["abandonment"]);
  expect(settlements.living + settlements.ruined).toBe(events["founding"]);
  expect(events["arrival"]).toBe(2);
});

/** Changes one file, and gives the problems that this causes. */
function problemsWith<T>(path: string, change: (values: T[]) => void): string {
  const values = [...readLines(bundle.get(path)!)] as T[];
  change(values);
  const changed = new Map(bundle).set(path, new TextEncoder().encode(formatNdjson(values)));
  return checkRequirements(changed, manifest)
    .map(({ message }) => message)
    .join("\n");
}

test("a history that disagrees with itself is reported", () => {
  expect(problemsWith(EVENTS, () => {})).toBe("");
  expect(problemsWith(EVENTS, (events) => events.reverse())).toContain("order of its date");
  expect(
    problemsWith<HistoryEvent>(EVENTS, (events) => {
      events[0]!.causes = [events[1]!.id];
    }),
  ).toContain("not an earlier event");
  expect(problemsWith(SETTLEMENTS, (records) => records.shift())).toContain("no record");
  expect(
    problemsWith<Settlement>(SETTLEMENTS, ([first]) => {
      first!.founded = { year: 299, day: 0 };
    }),
  ).toContain("founding");
  expect(
    problemsWith<Settlement>(SETTLEMENTS, (records) => {
      delete records.find(({ abandoned }) => abandoned)!.abandonment;
    }),
  ).toContain("abandonment");
  expect(
    problemsWith<Settlement>(SETTLEMENTS, ([first, second]) => {
      second!.previous = first!.id;
      delete first!.abandoned;
      delete first!.abandonment;
    }),
  ).toContain("not a ruin yet");
});
