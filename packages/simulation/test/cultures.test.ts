import type { Culture, Person, Ruleset, Settlement, Site } from "@world-generator/schemas";
import { expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { RandomStreams } from "../src/basics/random.ts";
import { checkRequirements } from "../src/bundle/requirements.ts";
import { cultureSystem } from "../src/history/culture-change.ts";
import { type Culture as Living, Cultures } from "../src/history/cultures.ts";
import { EventLog } from "../src/history/event-log.ts";
import { createPopulation } from "../src/history/population.ts";
import { Persons } from "../src/history/persons.ts";
import { type Realm, Realms } from "../src/history/realms.ts";
import { createTowns, type Town } from "../src/history/towns.ts";
import { Travel } from "../src/history/travel.ts";
import {
  type Bundle,
  formatNdjson,
  generateWorld,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import { drawMap } from "./draw-map.ts";

const ruleset = rulesetFile as unknown as Ruleset;
const CULTURES = "records/cultures.ndjson";
const settings = resolveSettings({
  seed: "6",
  size: { columns: 64, rows: 64 },
  terrainSpacing: 2500,
  years: 300,
});
const bundle = generateWorld(settings, rulesetFile);
const linesOf = <T>(from: Bundle, path: string) => [...readLines(from.get(path)!)] as T[];
const cultures = linesOf<Culture>(bundle, CULTURES);
const byId = new Map(cultures.map((culture) => [culture.id, culture]));
const settlements = linesOf<Settlement>(bundle, "records/settlements.ndjson");

test("each people begins with the culture in the ruleset, and later ones grow out of these", () => {
  const first = cultures.filter(({ parents }) => parents.length === 0);
  expect(first.map(({ root }) => root)).toEqual(ruleset.cultures.map(({ id }) => id));
  for (const { root, values, style, graves } of first) {
    expect(ruleset.cultures.find(({ id }) => id === root)).toMatchObject({ values, style, graves });
  }
  const later = cultures.filter(({ parents }) => parents.length > 0);
  expect(later.length).toBeGreaterThan(0);
  const kinds = [...new Set(ruleset.customs.map(({ kind }) => kind))];
  for (const { customs, values, changes, parents } of later) {
    const own = customs.map((id) => ruleset.customs.find((custom) => custom.id === id)!.kind);
    expect(own).toEqual(kinds);
    for (const value of Object.values(values)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    if (changes.includes("style")) {
      expect(byId.get(parents[0]!)!.style).not.toBe(
        cultures.find((c) => c.changes === changes)!.style,
      );
    }
  }
});

test("people, settlements and what they build follow a culture that exists at the time", () => {
  const people = linesOf<Person>(bundle, "records/people.ndjson");
  for (const { culture, born } of people) {
    const { ended } = byId.get(culture)!;
    if (ended) expect(born.year).toBeLessThanOrEqual(ended.year);
  }
  for (const { cultures: own, buildings, founding } of settlements) {
    expect(own[0]!.event).toBe(founding);
    for (const { built, style } of buildings) {
      const then = own.findLast(
        ({ from }) => from.year < built.year || (from.year === built.year && from.day <= built.day),
      )!;
      expect(byId.get(then.culture)!.style).toBe(style);
    }
  }
  const dead = new Map(people.map((person) => [person.id, person]));
  const sites = linesOf<Site>(bundle, "records/sites.ndjson").filter(({ person }) => person);
  expect(sites.length).toBeGreaterThan(0);
  for (const { kind, culture, style, person } of sites) {
    expect(culture).toBe(dead.get(person!)!.culture);
    const { graves, style: own } = byId.get(culture)!;
    expect(Object.values(graves)).toContain(kind);
    expect(style).toBe(own);
  }
});

test("no way of fighting is far more common than the others", () => {
  const counts = new Map<string, number>();
  for (const { manner } of linesOf<Person>(bundle, "records/people.ndjson")) {
    const { fighting } = manner;
    if (fighting !== undefined) counts.set(fighting, (counts.get(fighting) ?? 0) + 1);
  }
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  expect(counts.size).toBeGreaterThanOrEqual(7);
  expect(Math.max(...counts.values()) / total).toBeLessThan(0.3);
});

test("cultures that disagree with the events are reported", () => {
  const problemsWith = (change: (all: Culture[]) => void) => {
    const changed = structuredClone(cultures);
    change(changed);
    const files = new Map(bundle).set(CULTURES, new TextEncoder().encode(formatNdjson(changed)));
    return checkRequirements(files, validateBundle(bundle).manifest!)
      .map(({ message }) => message)
      .join("\n");
  };
  expect(problemsWith(() => {})).toBe("");
  expect(problemsWith(([first]) => (first!.began.year += 1))).toContain("its beginning");
  expect(problemsWith((all) => all.pop())).toContain("has no record for");
  expect(problemsWith(([first]) => (first!.ended = { year: 9, day: 0 }))).toContain("its end");
});

/** Humans (h) and dwarves (d) on a small plain, and a realm for each letter of the second map. */
function setUp(rows: readonly string[], rulers: readonly string[]) {
  const kinds = { ".": { land: 1, homes: [1, 1] } };
  const { columns, region, ...drawn } = drawMap(
    rows.map((row) => row.replaceAll(/./g, ".")),
    kinds,
  );
  // The west and the east are two regions.
  const map = {
    ...drawn,
    columns,
    region: region.map((_, cell) => (cell % columns < columns / 2 ? 0 : 1)),
    regions: [
      { id: "region-west", x: 0, y: 0 },
      { id: "region-east", x: 300_000, y: 0 },
    ],
  };
  const population = createPopulation(map);
  const ways = new Cultures("test", map, ruleset, population);
  const towns = createTowns(map);
  const log = new EventLog("test");
  const place = { x: 0, y: 0, region: map.regions[0]!.id };
  ruleset.peoples.forEach((_, p) => {
    const participants = [{ id: ways.startOf(p).id, role: "culture" }];
    const event = { date: { year: 0, day: 0 }, place, participants, significance: 1 };
    ways.arrive(p, log.add({ type: "arrival", ...event }));
  });
  [...rows.join("")].forEach((letter, cell) => {
    if (letter === "h") population.people[0]![cell] = 1000;
    if (letter === "d") population.people[1]![cell] = 1000;
  });
  const persons = new Persons("test", ruleset, 360, log, new RandomStreams("p").open("persons"));
  const realms = new Realms(map, persons, new Travel(map));
  const known = new Map<string, Realm>();
  [...rulers.join("")].forEach((letter, cell) => {
    if (letter === ".") return;
    let realm = known.get(letter);
    if (!realm) {
      const capital = { culture: ways.startOf(0) } as Town;
      const founding = log.events[0]!;
      known.set(letter, (realm = { id: `realm-${letter}`, capital, founding } as Realm));
    }
    realms.holder[cell] = realm;
  });
  const streams = new RandomStreams("test");
  const system = cultureSystem(map, ways, population, towns, realms, log, streams);
  const run = (years: number) => {
    for (let year = 0; year < years; year++) system.run({ year, number: 3, day: 270 });
  };
  return { ways, population, log, run };
}

test("a cell takes up the ways of all those around it", () => {
  const { ways, run } = setUp(["hhhhh", "hhhhh", "hhhhh"], [".....", ".....", "....."]);
  const strange: Living = ways.startOf(1);
  ways.set(0, 7, strange);
  expect(ways.at(0, 7)).toBe(strange);
  run(150);
  expect(ways.at(0, 7)).toBe(ways.startOf(0));
});

test("newcomers bring their ways, unless they are outnumbered", () => {
  const { ways, population } = setUp(["hhd..", "....."], [".....", "....."]);
  ways.set(0, 1, ways.startOf(1));
  ways.move(0, 1, 5, 50);
  expect(ways.at(0, 5)).toBe(ways.startOf(1));
  ways.move(0, 1, 0, 50);
  expect(ways.at(0, 0)).toBe(ways.startOf(0));
  expect(ways.nearnessAt(0, ways.startOf(0))).toBe(1);
  expect(ways.nearnessAt(2, ways.startOf(0))).toBe(0);
  expect(population.people[0]![3]).toBe(0);
  expect(ways.nearnessAt(3, ways.startOf(0))).toBe(0.5);
});

test("a culture that nobody has any more comes to an end", () => {
  const { ways, log, run } = setUp(["hhhhh"], ["....."]);
  run(2);
  expect(log.events.map(({ type }) => type)).toContain("culture-end");
  expect(ways.living).toEqual([ways.startOf(0)]);
});

test("those who live under another ruler for long become a culture of their own", () => {
  const land = ["hhhhhh", "hhhhhh", "hhhhhh", "hhhhhh"];
  const united = setUp(land, ["aaaaaa", "aaaaaa", "aaaaaa", "aaaaaa"]);
  united.run(400);
  expect(united.log.events.some(({ type }) => type === "culture-split")).toBe(false);
  const { ways, log, run } = setUp(land, ["aaabbb", "aaabbb", "aaabbb", "aaabbb"]);
  run(400);
  const split = log.events.find(({ type }) => type === "culture-split")!;
  expect(split.date.year).toBeGreaterThan(80);
  const [child] = ways.all.filter(({ record }) => record.beginning === split.id);
  expect(child!.record.parents).toEqual([ways.startOf(0).id]);
  const nearness = ways.nearness(child!, ways.startOf(0));
  expect(nearness).toBeGreaterThan(0.2);
  expect(nearness).toBeLessThan(1);
});

test("two cultures that share a region under one ruler become one", () => {
  const rows = ["hhh...", "hhh...", "ddd...", "ddd..."];
  const apart = setUp(rows, ["aaa...", "aaa...", "bbb...", "bbb..."]);
  apart.run(400);
  expect(apart.log.events.some(({ type }) => type === "culture-mixing")).toBe(false);
  const { ways, log, run } = setUp(rows, ["aaa...", "aaa...", "aaa...", "aaa..."]);
  run(400);
  expect(log.events.filter(({ type }) => type === "culture-mixing")).toHaveLength(1);
  const mixed = ways.all.find(({ record }) => record.parents.length === 2)!;
  for (const p of [0, 1]) {
    expect(ways.nearness(mixed, ways.startOf(p))).toBeGreaterThan(0.1);
    expect(ways.at(p, p * 12)).toBe(mixed);
  }
  // Nobody has either of the old ones any more.
  expect(ways.living).toEqual([mixed]);
});
