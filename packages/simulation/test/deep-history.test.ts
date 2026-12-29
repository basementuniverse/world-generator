import type {
  AncientSite,
  DeepHistory,
  HistoryEvent,
  Magic,
  NamedThing,
  Power,
  Religion,
  Ruleset,
  Tale,
} from "@world-generator/schemas";
import { expect, test } from "vitest";
import deepHistoryFile from "../../../deep-histories/general-fantasy.json" with { type: "json" };
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { checkRequirements } from "../src/bundle/requirements.ts";
import {
  assertUsableDeepHistory,
  assertUsableRuleset,
  type Bundle,
  formatNdjson,
  generateWorld,
  NAMES_IN_TEXT,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";

const ruleset = rulesetFile as unknown as Ruleset;
const example = deepHistoryFile as unknown as DeepHistory;
const SITES = "records/ancient-sites.ndjson";
const TALES = "legacy/tales.ndjson";
const settings = resolveSettings({
  seed: "7",
  size: { columns: 64, rows: 64 },
  terrainSpacing: 2500,
  years: 200,
});
const bundle = generateWorld(settings, rulesetFile, { deepHistory: example });
const linesOf = <T>(path: string, from: Bundle = bundle) => [...readLines(from.get(path)!)] as T[];
const sites = linesOf<AncientSite>(SITES);
const events = linesOf<HistoryEvent>("history/events.ndjson");
const tales = linesOf<Tale>(TALES);
const eventById = new Map(events.map((event) => [event.id, event]));

test("the example can be used, and files with mistakes are refused with a reason", () => {
  assertUsableRuleset(rulesetFile);
  expect(() => assertUsableDeepHistory(example, ruleset)).not.toThrow();
  const breaks: [string, (file: DeepHistory) => void][] = [
    ["needs a god", (file) => (file.powers[0]!.god = "nobody")],
    ["needs a event", (file) => (file.sites[0]!.built = "nothing")],
    ["fell before it was made", (file) => (file.sites[0]!.ruined = "lighting-of-the-lamps")],
    ["does not come after its causes", (file) => (file.events[1]!.year = -5000)],
    ["are in the year", (file) => (file.events[1]!.year = file.events[0]!.year)],
    ["mentions {nowhere}", (file) => (file.sites[0]!.truth = "It is in {nowhere}.")],
    ["twice", (file) => file.arrivals.push(file.arrivals[0]!)],
    ["nobody lives", (file) => file.arrivals.forEach((arrival) => (arrival.year = 9))],
    ["must be", (file) => (file.events[0]!.year = 5)],
  ];
  for (const [reason, change] of breaks) {
    const file = structuredClone(example);
    change(file);
    expect(() => assertUsableDeepHistory(file, ruleset), reason).toThrow(reason);
  }
});

test("everything in the file has a place in the world, and is dated before the history", () => {
  expect(validateBundle(bundle).problems).toEqual([]);
  const ancient = events.filter(({ type }) => type === "ancient");
  expect(ancient.map(({ date, outcome }) => [outcome["event"], date.year])).toEqual(
    example.events.map(({ id, year }) => [id, year]),
  );
  for (const { id, count = { least: 1, most: 1 }, where } of example.sites) {
    const own = sites.filter(({ source }) => source === id);
    expect(own.length).toBeGreaterThanOrEqual(count.least);
    expect(own.length).toBeLessThanOrEqual(count.most);
    for (const { height } of own) {
      expect(height).toBeGreaterThanOrEqual(where?.height?.min ?? 0);
      expect(height).toBeLessThanOrEqual(where?.height?.max ?? Infinity);
    }
  }
  const magic = linesOf<Magic>("records/magic.ndjson");
  expect(magic.map(({ source }) => source)).toEqual(example.magic.map(({ id }) => id));
  const power = linesOf<Power>("records/powers.ndjson").find(
    ({ kind }) => kind === "old-one-below",
  )!;
  expect(power.interests).toEqual(example.powers[0]!.interests);
});

test("tales keep what is secret apart, and only mention what is in the world", () => {
  const known = new Set([
    ...sites.map(({ id }) => id),
    ...linesOf<Power>("records/powers.ndjson").map(({ id }) => id),
  ]);
  for (const { truth, myths } of tales) {
    for (const text of [truth, ...myths.map(({ text }) => text)]) {
      for (const [, id] of text.matchAll(NAMES_IN_TEXT)) expect(known).toContain(id);
    }
  }
  for (const site of sites) {
    const { secret = false } = example.sites.find(({ id }) => id === site.source)!;
    expect(tales.find(({ about }) => about === site.id)!.secret).toBe(secret);
  }
});

test("only sites that people found have a name", () => {
  const names = new Set(linesOf<NamedThing>("names/names.ndjson").map(({ id }) => id));
  expect(sites.some(({ found }) => found)).toBe(true);
  for (const { id, found, finding, x, y } of sites) {
    expect(names.has(id)).toBe(found !== undefined);
    if (!found) continue;
    const event = eventById.get(finding!)!;
    expect(event.type).toBe("ancient-site-found");
    expect(event.place).toMatchObject({ x, y });
    expect(event.causes.map((cause) => eventById.get(cause)!.type)).toContain("ancient");
  }
});

test("a people can come before or after the history begins", () => {
  const late = structuredClone(example);
  late.arrivals = late.arrivals.map((arrival) =>
    arrival.people === "humans" ? { ...arrival, year: 60 } : arrival,
  );
  const make = (year?: number) =>
    generateWorld({ ...settings, years: 80 }, rulesetFile, { deepHistory: late, year });
  const later = make();
  expect(validateBundle(later).problems).toEqual([]);
  const own = linesOf<HistoryEvent>("history/events.ndjson", later);
  const arrivals = own.filter(({ type }) => type === "arrival");
  expect(arrivals.map(({ peoples, date }) => [peoples[0], date.year])).toEqual([
    ["goblins", -2600],
    ["elves", -1150],
    ["dwarves", -640],
    ["orcs", -180],
    ["halflings", -28],
    ["humans", 60],
  ]);
  const foundings = own.filter(
    ({ type, peoples }) => type === "founding" && peoples[0] === "humans",
  );
  expect(foundings.length).toBeGreaterThan(0);
  for (const { date } of foundings) expect(date.year).toBeGreaterThanOrEqual(60);
  const about = (from: Bundle) =>
    linesOf<Tale>(TALES, from).filter(({ kind }) => kind === "arrival");
  expect(about(later)).toHaveLength(6);

  // In an earlier year, nobody knows that they will come.
  const earlier = make(50);
  expect(validateBundle(earlier).problems).toEqual([]);
  expect(about(earlier)).toHaveLength(5);
  const religions = linesOf<Religion>("records/religions.ndjson", earlier);
  expect(religions.some(({ people }) => people === "humans")).toBe(false);
});

test("a deep history is part of what makes a world, and a world does not need one", () => {
  const short = { ...settings, years: 5 };
  const without = generateWorld(short, rulesetFile);
  const withOne = generateWorld(short, rulesetFile, { deepHistory: example });
  expect(validateBundle(without).manifest!.worldId).not.toBe(
    validateBundle(withOne).manifest!.worldId,
  );
  expect(without.has("deep-history.json")).toBe(false);
  expect(withOne.has("deep-history.json")).toBe(true);
  for (const path of [SITES, TALES]) expect(linesOf(path, without)).toEqual([]);
});

test("ancient sites and tales that do not fit the history are reported", () => {
  const manifest = validateBundle(bundle).manifest!;
  const change = <T>(path: string, edit: (lines: T[]) => void) => {
    const lines = structuredClone(linesOf<T>(path));
    edit(lines);
    const files = new Map(bundle).set(path, new TextEncoder().encode(formatNdjson(lines)));
    return checkRequirements(files, manifest).map(({ message }) => message);
  };
  expect(change<AncientSite>(SITES, (lines) => (lines[0]!.built.year += 1))).toContainEqual(
    expect.stringContaining("does not agree with its making"),
  );
  expect(change<Tale>(TALES, (lines) => (lines[0]!.about = "nothing"))).toContainEqual(
    expect.stringContaining("is about nothing"),
  );
  expect(change<Tale>(TALES, (lines) => (lines[0]!.truth = "{nobody}"))).toContainEqual(
    expect.stringContaining("mentions nobody"),
  );
});
