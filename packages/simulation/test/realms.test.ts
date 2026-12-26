import type { Person, Realm, Settlement } from "@world-generator/schemas";
import { beforeAll, expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import {
  type Bundle,
  formatNdjson,
  generateWorld,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import { checkRequirements } from "../src/bundle/requirements.ts";
import type { Figure } from "../src/history/persons.ts";
import { findHeir, findRelatives } from "../src/history/rulers.ts";
import { runSmall } from "./small-history.ts";

const kinds = { g: { land: 1, homes: [1] }, "~": { land: 0 }, "^": { land: 1, travel: 6 } };

/** A map with good land on both sides of something. */
const divided = (middle: string) =>
  runSmall(
    Array.from({ length: 7 }, () => `ggggggg${middle}ggggggg`),
    kinds,
  );

test("a large settlement begins a realm, which holds the land around it", () => {
  const { population, realms, log, run } = divided("");
  population.people[0]!.fill(300);
  run(60);
  expect(realms.all.length).toBeGreaterThan(0);
  const [realm] = realms.all;
  expect(realms.holder[realm!.capital.cell]).toBe(realm);
  expect(realms.holder.filter((holder) => holder === realm).length).toBeGreaterThan(10);
  const founding = log.events.find(({ type }) => type === "realm-founding")!;
  expect(founding.participants.map(({ role }) => role)).toEqual(["realm", "founder", "capital"]);
  expect(founding.causes).toEqual([realm!.capital.record.founding]);
});

test("borders are found where it is hard to travel", () => {
  const { population, realms, run } = divided("^^^^");
  population.people[0]!.fill(300);
  for (let cell = 0; cell < population.people[0]!.length; cell++) {
    if (cell % 18 >= 7 && cell % 18 < 11) population.people[0]![cell] = 0;
  }
  run(80);
  const middle = 3 * 18;
  const [west, east] = [realms.holder[middle + 3], realms.holder[middle + 14]];
  expect(west).toBeDefined();
  expect(east).toBeDefined();
  expect(west).not.toBe(east);
});

test("a realm always has a living ruler, and each follows the one before", () => {
  const { population, realms, persons, run } = divided("");
  population.people[0]!.fill(300);
  run(250);
  for (const { record, ruler } of realms.living) {
    expect(ruler.death).toBeUndefined();
    expect(record.rulers.length).toBeGreaterThan(3);
    record.rulers.forEach(({ to }, i) => expect(to).toEqual(record.rulers[i + 1]?.from));
  }
  for (const person of persons.living) {
    expect(persons.ageOf(person, { year: 250, day: 0 })).toBeLessThan(100);
  }
});

test("rulers have families, and larger realms have a general", () => {
  const { population, realms, persons, log, run } = divided("");
  population.people[0]!.fill(300);
  run(120);
  const large = realms.living.filter(({ towns }) => towns.length >= 3);
  expect(large.length).toBeGreaterThan(0);
  for (const { general } of large) {
    expect(general!.record.manner.fighting).toBeDefined();
    expect(general!.traits.warcraft).toBeGreaterThan(0.5);
  }
  const children = persons.all.filter(({ parents }) => parents.length > 0);
  expect(children.length).toBeGreaterThan(10);
  for (const { parents, record } of children) {
    expect(parents.map(({ children }) => children.length > 0)).toEqual([true, true]);
    expect(parents[1]!.spouses).toContain(parents[0]);
    expect(record.family).toBe(parents[0]!.record.family);
  }
  // Those who only matter now are remembered in the right order.
  const years = log.inOrder().map(({ date }) => date.year);
  expect(years).toEqual([...years].sort((a, b) => a - b));
});

const makePerson = (id: string, born: number, parent?: Figure): Figure => {
  const person = {
    id,
    record: { family: "family", born: { year: born, day: 0 } },
    parents: parent ? [parent] : [],
    children: [],
  } as unknown as Figure;
  parent?.children.push(person);
  return person;
};

test("the eldest child comes first, then their children, then brothers and sisters", () => {
  const old = makePerson("old", 0);
  const ruler = makePerson("ruler", 20, old);
  const sister = makePerson("sister", 18, old);
  const second = makePerson("second", 45, ruler);
  const first = makePerson("first", 40, ruler);
  const grandchild = makePerson("grandchild", 60, first);
  const gone = new Set<Figure>([old, ruler]);
  const heir = () => findHeir(ruler, (person) => !gone.has(person));
  for (const next of [first, grandchild, second, sister]) {
    expect(heir()).toBe(next);
    gone.add(next);
  }
  expect(heir()).toBeUndefined();
  expect(findRelatives(ruler).slice(0, 3)).toEqual([first, second, old]);
});

const SETTLEMENTS = "records/settlements.ndjson";
const REALMS = "records/realms.ndjson";
let bundle: Bundle;
beforeAll(() => {
  const settings = resolveSettings({
    size: { columns: 64, rows: 64 },
    terrainSpacing: 2500,
    years: 200,
  });
  bundle = generateWorld(settings, rulesetFile);
});

/** Changes one file, and gives the problems that this causes. */
function problemsWith<T>(path: string, change: (values: T[]) => void): string {
  const values = [...readLines(bundle.get(path)!)] as T[];
  change(values);
  const changed = new Map(bundle).set(path, new TextEncoder().encode(formatNdjson(values)));
  return checkRequirements(changed, validateBundle(bundle).manifest!)
    .map(({ message }) => message)
    .join("\n");
}

test("realms that disagree with the rest of the history are reported", () => {
  expect(problemsWith(REALMS, () => {})).toBe("");
  expect(problemsWith<Realm>(REALMS, ([first]) => first!.settlements.pop())).toContain(
    "who rules its settlements",
  );
  expect(
    problemsWith<Realm>(REALMS, ([first]) => {
      first!.rulers[0]!.to = { year: 1, day: 0 };
    }),
  ).toContain("has no ruler after");
  expect(
    problemsWith<Settlement>(SETTLEMENTS, ([first]) => {
      first!.owners[0]!.event = "event-unknown";
    }),
  ).toContain("does not agree with who ruled it");
  expect(
    problemsWith<Person>("records/people.ndjson", (people) => {
      people.find(({ spouses }) => spouses.length > 0)!.spouses = [];
    }),
  ).toContain("does not say so");
  expect(
    problemsWith<Person>("records/people.ndjson", (people) => {
      people.find(({ offices }) => offices[0]?.office === "ruler")!.offices = [];
    }),
  ).toContain("rulers who do not say so");
  expect(problemsWith("records/people.ndjson", (people) => people.pop())).toContain("no record");
});
