import type {
  Grievance,
  HistoryEvent,
  Person,
  Realm,
  Settlement,
  Treaty,
} from "@world-generator/schemas";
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
import { Random } from "../src/basics/random.ts";
import { checkRequirements } from "../src/bundle/requirements.ts";
import { diplomacySystem, uniteRealms } from "../src/history/diplomacy.ts";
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

/** Two realms on both sides of mountains. */
const makeNeighbours = () => {
  const small = divided("^^^^");
  const people = small.population.people[0]!;
  people.fill(300);
  for (let cell = 0; cell < people.length; cell++) {
    if (cell % 18 >= 7 && cell % 18 < 11) people[cell] = 0;
  }
  small.run(80);
  const [a, b] = small.realms.living;
  const year = 80;
  const wrong = small.log.add({
    type: "border-dispute",
    date: { year, day: 0 },
    place: { x: 0, y: 0, region: "region-test" },
    participants: [a!, b!].map(({ id }) => ({ id, role: "realm" })),
    significance: 0.2,
  });
  return { ...small, a: a!, b: b!, year, wrong };
};

test("a grievance makes a realm think worse of another, and fades with the years", () => {
  const { relations, a, b, year, wrong } = makeNeighbours();
  const before = relations.opinion(a, b, year);
  const other = relations.opinion(b, a, year);
  relations.resent(a, b, "border", 0.5, wrong);
  expect(relations.opinion(a, b, year)).toBeCloseTo(before - 0.5);
  expect(relations.opinion(b, a, year)).toBeCloseTo(other);
  expect(relations.resentment(a, b, year + 45)).toBeCloseTo(0.5 / Math.E);
  relations.fade(year + 200);
  expect(relations.resentment(a, b, year + 200)).toBe(0);
  expect(relations.finish(year + 200).grievances.at(-1)!.left).toBe(0);
});

test("a realm that paid tribute for long enough becomes part of the other", () => {
  const { map, persons, relations, realms, log, population, run } = runSmall(
    Array.from({ length: 16 }, () => "g".repeat(30)),
    kinds,
  );
  population.people[0]!.fill(300);
  run(120);
  const season = { year: 120, number: 0, day: 0 };
  // One realm holds everything, except for the smallest one next to it.
  const [large, ...others] = [...realms.living].sort((a, b) => b.towns.length - a.towns.length);
  const small = others.findLast((other) => relations.contactOf(large!, other))!;
  for (const other of others) {
    if (other === small) continue;
    uniteRealms(
      log,
      realms,
      relations,
      other,
      large!,
      season,
      [other.record.founding],
      "agreement",
    );
  }
  for (const treaty of [...relations.treaties]) relations.cancel(treaty, large!.founding);
  const event = log.add({ ...large!.founding, date: { year: 120, day: 0 }, causes: [] });
  relations.agree("tribute", small, large!, event);
  // It is never united enough to take the other in at once.
  large!.unity = 0.4;
  small.strength = large!.strength / 5;
  // Without wars, only diplomacy can bring them together.
  const diplomacy = diplomacySystem(map, realms, relations, persons, log, new Random("tribute"));
  let union: HistoryEvent | undefined;
  for (let year = 121; year < 400 && !union; year++) {
    small.ruler.traits.boldness = 0;
    diplomacy.run({ year, number: 3, day: 270 });
    union = log.events.find(({ type, causes }) => type === "union" && causes.includes(event.id));
  }
  expect(union!.participants[0]!.id).toBe(small.id);
  expect(union!.outcome["reason"]).toBe("submission");
  expect(union!.date.year).toBeGreaterThanOrEqual(160);
});

test("a realm that joins another brings its settlements and its grievances", () => {
  const { relations, realms, log, a, b, year, wrong } = makeNeighbours();
  const towns = [...a.towns];
  relations.agree("alliance", a, b, wrong);
  const season = { year: year + 1, number: 0, day: 0 };
  const event = uniteRealms(log, realms, relations, a, b, season, [wrong.id], "agreement");
  expect(realms.living).not.toContain(a);
  expect(a.record.ending).toBe(event.id);
  for (const town of towns) expect(town.realm).toBe(b);
  expect(relations.alliesOf(b)).not.toContain(a);
  expect(relations.finish(season.year).treaties.at(-1)).toMatchObject({ ending: event.id });
});

test("a general who begins a realm no longer leads the army of another", () => {
  const { persons, realms, founder, a, b, year, wrong } = makeNeighbours();
  const date = { year, day: 0 };
  const general = persons.introduce({ people: a.people, home: a.capital, date, why: "test" });
  realms.entrust(a, general, wrong);
  const [town] = b.towns.slice(-1);
  const season = { year: year + 1, number: 0, day: 0 };
  const next = founder.found(town!, [town!], season, {
    causes: [wrong.id],
    parent: b,
    leader: general,
  });
  expect(next.ruler).toBe(general);
  expect(a.general).toBeUndefined();
  expect(general.record.offices.map(({ to }) => to?.year)).toEqual([year + 1, undefined]);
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

const TREATIES = "records/treaties.ndjson";
const GRIEVANCES = "legacy/grievances.ndjson";
const SETTLEMENTS = "records/settlements.ndjson";
const REALMS = "records/realms.ndjson";
let bundle: Bundle;
beforeAll(() => {
  const settings = resolveSettings({
    seed: "7",
    size: { columns: 80, rows: 80 },
    terrainSpacing: 2500,
    years: 300,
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
  expect(
    problemsWith<Realm>(REALMS, (realms) => {
      realms.find(({ settlements }) => settlements.length > 0)!.settlements.pop();
    }),
  ).toContain("who rules its settlements");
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

test("realms break apart and make treaties, always for a reason", () => {
  const events = [...readLines(bundle.get("history/events.ndjson")!)] as HistoryEvent[];
  const of = (type: string) => events.filter((event) => event.type === type);
  for (const type of ["split", "border-dispute", "alliance", "tribute", "marriage"]) {
    expect(of(type).length, type).toBeGreaterThan(0);
  }
  for (const { causes, outcome, participants } of of("split")) {
    expect(causes.length).toBeGreaterThan(0);
    expect(outcome["reason"]).toBeDefined();
    expect(participants.map(({ role }) => role)).toContain("parent");
  }
  for (const { causes } of of("border-dispute")) expect(causes.length).toBe(1);
});

test("treaties and grievances that disagree with the events are reported", () => {
  expect(
    problemsWith<Treaty>(TREATIES, ([first]) => {
      first!.from = { year: 1, day: 1 };
    }),
  ).toContain("how it began");
  expect(
    problemsWith<Treaty>(TREATIES, (treaties) => {
      delete treaties.find(({ ending }) => ending)!.ending;
    }),
  ).toContain("how it ended");
  expect(
    problemsWith<Grievance>(GRIEVANCES, ([first]) => {
      first!.event = "event-unknown";
    }),
  ).toContain("not in the log");
});
