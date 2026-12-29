import type { HistoryEvent, NamedThing, Realm, Settlement } from "@world-generator/schemas";
import { beforeAll, expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import {
  type Bundle,
  decodeGrid,
  formatNdjson,
  generateWorld,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import { replay } from "../src/bundle/replay.ts";
import { checkRequirements } from "../src/bundle/requirements.ts";

const YEAR = 173;
const settings = resolveSettings({
  seed: "7",
  size: { columns: 64, rows: 64 },
  terrainSpacing: 2500,
  years: 240,
});
let whole: Bundle;
let earlier: Bundle;
beforeAll(() => {
  whole = generateWorld(settings, rulesetFile);
  earlier = generateWorld(settings, rulesetFile, { year: YEAR });
});

const lines = <T>(bundle: Bundle, path: string) => [...readLines(bundle.get(path)!)] as T[];
const EVENTS = "history/events.ndjson";

test("the log alone gives the same result as the records", () => {
  const events = lines<HistoryEvent>(whole, EVENTS);
  const { realms, settlements } = replay(events);
  const records = lines<Realm>(whole, "records/realms.ndjson");
  expect(records.length).toBeGreaterThan(2);
  for (const { id, rulers } of records) {
    expect(realms.get(id)!.rulers.map(({ to }) => to)).toEqual(rulers.map(({ person }) => person));
  }
  expect(settlements.size).toBe(lines(whole, "records/settlements.ndjson").length);
});

test("an event that is missing from the log is noticed", () => {
  const events = lines<HistoryEvent>(whole, EVENTS);
  const without = (type: string) => {
    const gone = events.find((event) => event.type === type)!;
    const left = events.filter((event) => event !== gone);
    const changed = new Map(whole).set(EVENTS, new TextEncoder().encode(formatNdjson(left)));
    return checkRequirements(changed, validateBundle(whole).manifest!)
      .map(({ message }) => message)
      .join("\n");
  };
  expect(without("joining")).toContain("differs from the log in who ruled it");
  expect(without("marriage")).toContain("differs from the log in whom they married");
  expect(without("construction")).toContain("differs from the log in what was built");
  expect(without("appointment")).toContain("does not agree with how they became general");
});

test("a world can be shown in any year, and knows nothing of what came later", () => {
  const { manifest, problems } = validateBundle(earlier);
  expect(problems).toEqual([]);
  expect(manifest!.year).toBe(YEAR);
  expect(manifest!.worldId).not.toBe(validateBundle(whole).manifest!.worldId);
  const events = lines<HistoryEvent>(earlier, EVENTS);
  expect(Math.max(...events.map(({ date }) => date.year))).toBe(YEAR - 1);
  const info = manifest!.grids.find(({ layer }) => layer === "control")!;
  expect(info.years!.slice(-2)).toEqual([170, YEAR]);
  // A saved year is the same in both.
  const later = validateBundle(whole).manifest!.grids.find(({ layer }) => layer === "control")!;
  const cells = info.columns * info.rows;
  const at = (bundle: Bundle, grid: typeof info) =>
    decodeGrid(grid, bundle.get(grid.path)!).slice(17 * cells, 18 * cells);
  expect(at(earlier, info)).toEqual(at(whole, later));
});

test("an earlier year agrees with the finished world", () => {
  const events = lines<HistoryEvent>(whole, EVENTS);
  const known = new Map(events.map((event) => [event.id, event]));
  // Someone alive in that year can have died later without having done anything (H5).
  const forgotten = lines<HistoryEvent>(earlier, EVENTS).filter(({ id }) => !known.has(id));
  for (const { significance } of forgotten) expect(significance).toBeLessThan(0.2);
  expect(forgotten.length).toBeLessThan(known.size / 10);
  const names = new Map(
    lines<NamedThing>(whole, "names/names.ndjson").map(({ id, name, earlier = [] }) => [
      id,
      earlier.find(({ until }) => until.year >= YEAR)?.name ?? name,
    ]),
  );
  const own = lines<NamedThing>(earlier, "names/names.ndjson");
  expect(own.length).toBeLessThan(names.size);
  for (const { id, name } of own) if (names.has(id)) expect(name).toBe(names.get(id));

  const { settlements } = replay(events.filter(({ date }) => date.year < YEAR));
  for (const { id, abandoned, owners } of lines<Settlement>(
    earlier,
    "records/settlements.ndjson",
  )) {
    const past = settlements.get(id)!;
    expect(past.isRuin).toBe(abandoned !== undefined);
    expect(past.owners.at(-1)!.to).toBe(owners.at(-1)!.realm);
  }
});

test("a year outside the history is refused", () => {
  for (const year of [0, 1.5, 241, Number.NaN]) {
    expect(() => generateWorld(settings, rulesetFile, { year })).toThrow(/from 1 to 240/);
  }
});
