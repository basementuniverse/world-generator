import type {
  Deposit,
  Disaster,
  HistoryEvent,
  Mine,
  Resource,
  Ruleset,
  Settlement,
} from "@world-generator/schemas";
import { expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { Random } from "../src/basics/random.ts";
import { checkRequirements } from "../src/bundle/requirements.ts";
import { Blows } from "../src/history/blows.ts";
import { disasterSystem } from "../src/history/disasters.ts";
import { diseaseSystem } from "../src/history/disease.ts";
import { EventLog } from "../src/history/event-log.ts";
import { forestSystem } from "../src/history/forests.ts";
import { Mines } from "../src/history/mines.ts";
import { createPopulation, type Living } from "../src/history/population.ts";
import type { System } from "../src/history/system.ts";
import { createTowns, type Town } from "../src/history/towns.ts";
import { createWeather } from "../src/history/weather.ts";
import {
  assertUsableRuleset,
  decodeGrid,
  formatNdjson,
  generateWorld,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import { drawMap } from "./draw-map.ts";

const ruleset = rulesetFile as unknown as Ruleset;

/** Runs systems for some years, and calls `each` at the end of every one. */
function run(systems: readonly System[], from: number, to: number, each = (_: number) => {}) {
  for (let year = from; year < to; year++) {
    for (let number = 0; number < 4; number++) {
      for (const system of systems) system.run({ year, number, day: number * 90 });
    }
    each(year);
  }
}

test("a mine gives less when little is left, runs out, and can be opened again", () => {
  const log = new EventLog("test");
  const mines = new Mines("test", log, new Random("mines"));
  const deposit: Deposit = { id: "deposit-a", resource: "iron", x: 5, y: 5, amount: 1 };
  const iron = { id: "iron", trade: { lasts: 10 } } as Resource;
  const town = { id: "settlement-a" } as Town;
  const place = { x: 5, y: 5 };
  const date = { year: 0, day: 0 };
  mines.known.set(deposit, log.add({ type: "discovery", date, place, significance: 0 }));
  expect(mines.records()).toEqual([]);
  const outputs: number[] = [];
  let year = 1;
  for (; mines.known.has(deposit); year++) {
    const output = mines.outputOf(deposit);
    outputs.push(output);
    mines.dig(deposit, iron, output, town, { year, number: 0, day: 0 });
  }
  expect(outputs[0]).toBe(1);
  expect(outputs.at(-1)).toBeLessThan(0.5);
  expect(year).toBeGreaterThan(10);
  expect(mines.isFound(deposit)).toBe(true);
  expect(town.emptied?.type).toBe("mine-exhausted");
  for (; !mines.known.has(deposit) && year < 5000; year++) {
    mines.search({ year, number: 0, day: 0 }, () => 1);
  }
  const [mine] = mines.records();
  expect(mine).toMatchObject({ settlements: ["settlement-a"], opened: 1 });
  expect(mine!.left).toBeGreaterThan(20);
  expect(mine!.exhausted[0]!.to!.year).toBe(year - 1);
});

test("people clear forests, which grow back when they are gone", () => {
  const map = drawMap(["ffffffff"], { f: { land: 1, forest: 0.8, covers: { oak: 100 } } });
  const log = new EventLog("test");
  let fullness = 0;
  const living = { fullness: () => fullness } as unknown as Living;
  const forests = forestSystem(map, living, createTowns(map), log);
  run([forests], 0, 50);
  expect([...forests.left]).toEqual(Array(8).fill(1));
  fullness = 0.9;
  run([forests], 50, 200);
  expect(forests.left[0]).toBeLessThan(0.2);
  expect(forests.clearedAt(0)?.type).toBe("forest-cleared");
  fullness = 0;
  run([forests], 200, 500);
  expect(forests.left[0]).toBeGreaterThan(0.9);
  expect(forests.clearedAt(0)).toBeUndefined();
  expect(log.events.map(({ type }) => type)).toEqual(["forest-cleared", "forest-return"]);
  // Timber from a forest that is cut goes with it, and stone does not.
  forests.burn(0, 0.5);
  const timber = { id: "oak", kind: "cover", needsForest: true } as Resource;
  expect(forests.coverOf(timber, 0)).toBeCloseTo(forests.left[0]!);
  expect(forests.coverOf({ id: "oak", kind: "cover" } as Resource, 0)).toBe(1);
});

test("disasters only strike where they can, and in their own season", () => {
  const map = drawMap(["ffffffffff"], { f: { land: 1, forest: 1 } });
  map.dangers = new Map([["mudslide", [2]]]);
  const mudslide: Disaster = {
    id: "mudslide",
    where: {},
    each: 0.02,
    season: "autumn",
    reach: 10,
    effects: { deaths: 0.1, damage: 0, harvest: 0.5, trees: 0.2 },
  };
  const log = new EventLog("test");
  const population = createPopulation({ ...map, homes: [new Float64Array(10)] });
  population.people[0]!.fill(1000);
  const weather = createWeather(map);
  const towns = createTowns(map);
  const forests = forestSystem(map, { fullness: () => 0 } as unknown as Living, towns, log);
  const spoiled = new Set<number>();
  const blows = new Blows(population, undefined!, undefined!, undefined!);
  const part = disasterSystem(
    map,
    { disasters: [mudslide], peoples: [{ id: "hill-giants" }] } as unknown as Ruleset,
    weather,
    forests,
    population,
    towns,
    { spoiled: (cell: number) => spoiled.add(cell) } as never,
    blows,
    log,
    new Random("disasters"),
  );
  run([part], 0, 60);
  expect(log.events.length).toBeGreaterThan(3);
  for (const { date, outcome, place } of log.events) {
    expect(date.day).toBe(180);
    expect(outcome["kind"]).toBe("mudslide");
    expect(outcome["deaths"]).toBeGreaterThan(0);
    expect(place.x).toBe(25_000);
  }
  expect([...spoiled].sort()).toEqual([1, 2, 3]);
  const [people] = population.people;
  expect(people![2]).toBeLessThan(people![1]!);
  expect(people![1]).toBeLessThan(1000);
  expect(people![5]).toBe(1000);
  expect(forests.left[2]).toBeLessThan(1);
  expect(weather.harvest[2]).toBeLessThan(1);
});

test("two diseases never begin in one place at one time", () => {
  const log = new EventLog("test");
  const disease = { each: 0.0001, spread: 0, deaths: 0, remembered: 1 };
  const town = {
    id: "settlement-a",
    cell: 0,
    people: [1000],
    hunger: 0,
    trade: { shipped: 0, bought: new Map(), sold: new Map() },
    record: { x: 0, y: 0 },
    culture: { record: { people: "hill-giants" } },
  } as unknown as Town;
  const part = diseaseSystem(
    { diseases: ["shivers", "sneezes"].map((id) => ({ id, ...disease })) } as unknown as Ruleset,
    { living: [town], market: [town] } as unknown as ReturnType<typeof createTowns>,
    { famineAt: () => undefined } as never,
    new Blows({ people: [] } as never, { living: [] } as never, undefined!, undefined!),
    log,
    new Random("diseases"),
  );
  run([part], 0, 10);
  expect(new Set(log.events.map(({ outcome }) => outcome["kind"])).size).toBe(2);
  expect(log.events).toHaveLength(20);
  const dates = log.events.map(({ date }) => `${date.year}/${date.day}`);
  expect(new Set(dates).size).toBe(dates.length);
});

const settings = resolveSettings({
  seed: "8",
  size: { columns: 64, rows: 64 },
  terrainSpacing: 2500,
  years: 300,
});
// More of everything than usual, so that a small world has all of it.
const harsh = structuredClone(ruleset);
for (const disease of harsh.diseases) disease.each /= 6;
for (const disaster of harsh.disasters) disaster.each /= 6;
for (const { trade } of harsh.resources) if (trade?.lasts) trade.lasts = 40;
const bundle = generateWorld(settings, harsh);
const linesOf = <T>(path: string) => [...readLines(bundle.get(path)!)] as T[];
const events = linesOf<HistoryEvent>("history/events.ndjson");
const settlements = linesOf<Settlement>("records/settlements.ndjson");
const eventById = new Map(events.map((event) => [event.id, event]));

test("diseases spread between settlements that trade, and can kill rulers", () => {
  const { manifest, problems } = validateBundle(bundle);
  expect(problems).toEqual([]);
  const epidemics = events.filter(({ type }) => type === "epidemic");
  expect(epidemics.length).toBeGreaterThan(5);
  expect(Math.max(...epidemics.map(({ participants }) => participants.length))).toBeGreaterThan(2);
  const byId = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  for (const { participants, outcome, date } of epidemics) {
    expect(new Set(participants.map(({ id }) => id)).size).toBe(participants.length);
    expect(outcome["settlements"]).toBe(participants.length);
    for (const { id } of participants) {
      expect(byId.get(id)!.founded.year).toBeLessThanOrEqual(date.year);
    }
  }
  const deaths = events.filter(
    ({ type, outcome }) => type === "death" && outcome["reason"] === "disease",
  );
  expect(deaths.length).toBeGreaterThan(0);
  for (const { causes } of deaths) expect(eventById.get(causes[0]!)!.type).toBe("epidemic");

  // Where people live, there are fewer trees at the end than at the start.
  const info = manifest!.grids.find(({ layer }) => layer === "forest")!;
  const values = decodeGrid(info, bundle.get(info.path)!);
  const cells = info.columns * info.rows;
  const sum = (from: number) =>
    Array.from(values.subarray(from, from + cells)).reduce((total, value) => total + value, 0);
  expect(sum(values.length - cells)).toBeLessThan(sum(0));
});

test("settlements can end because of what the land did", () => {
  const reasons = events
    .filter(({ type }) => type === "abandonment")
    .map(({ outcome, causes }) => ({
      reason: outcome["reason"],
      cause: eventById.get(causes[0]!),
    }));
  const types = { "no-ore": "mine-exhausted", disease: "epidemic", disaster: "disaster" };
  for (const { reason, cause } of reasons) {
    const type = types[reason as keyof typeof types];
    if (type) expect(cause?.type).toBe(type);
  }
  expect(reasons.some(({ reason }) => Object.hasOwn(types, reason as string))).toBe(true);
});

test("mines and damage that do not fit the events are reported", () => {
  const { manifest } = validateBundle(bundle);
  const change = <T>(path: string, edit: (lines: T[]) => void) => {
    const lines = structuredClone(linesOf<T>(path));
    edit(lines);
    const files = new Map(bundle).set(path, new TextEncoder().encode(formatNdjson(lines)));
    return checkRequirements(files, manifest!).map(({ message }) => message);
  };
  expect(
    change<Mine>("records/mines.ndjson", (mines) => {
      mines.find(({ exhausted }) => exhausted.length > 0)!.exhausted[0]!.from.year += 1;
    }),
  ).toContainEqual(expect.stringContaining("how it ran out"));
  expect(
    change<Settlement>("records/settlements.ndjson", (towns) => {
      const building = towns
        .flatMap(({ buildings }) => buildings)
        .find(({ damaged }) => damaged !== undefined)!;
      building.damaged![0]!.date.year += 1;
    }),
  ).toContainEqual(expect.stringContaining("the damage to its"));
});

test("a ruleset cannot send a disaster to land that it does not describe", () => {
  const wrong = structuredClone(ruleset);
  wrong.disasters[0]!.where = { rocks: ["cheese"] };
  expect(() => assertUsableRuleset(wrong)).toThrow('needs a rock "cheese"');
});
