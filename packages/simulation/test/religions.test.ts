import type {
  HistoryEvent,
  Organisation,
  Power,
  Realm,
  Religion,
  Ruleset,
  Settlement,
} from "@world-generator/schemas";
import { expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { RandomStreams } from "../src/basics/random.ts";
import { checkRequirements } from "../src/bundle/requirements.ts";
import {
  type Bundle,
  formatNdjson,
  generateWorld,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import { runSmall } from "./small-history.ts";

const ruleset = rulesetFile as unknown as Ruleset;
const RELIGIONS = "records/religions.ndjson";
const settings = resolveSettings({
  seed: "1",
  size: { columns: 64, rows: 64 },
  terrainSpacing: 2500,
  years: 300,
});
const bundle = generateWorld(settings, rulesetFile);
const linesOf = <T>(path: string, from: Bundle = bundle) => [...readLines(from.get(path)!)] as T[];
const religions = linesOf<Religion>(RELIGIONS);
const powers = linesOf<Power>("records/powers.ndjson");
const settlements = linesOf<Settlement>("records/settlements.ndjson");
const events = linesOf<HistoryEvent>("history/events.ndjson");
const eventById = new Map(events.map((event) => [event.id, event]));

test("each people arrives with its religion, and later ones have a founder", () => {
  const godOf = new Map(powers.map(({ id, kind }) => [id, kind]));
  const first = religions.filter(({ beginning }) => eventById.get(beginning)!.type === "arrival");
  expect(first.map(({ people, power }) => [people, godOf.get(power)])).toEqual(
    ruleset.religions.map(({ people, god }) => [people, god]),
  );
  expect(religions.length).toBeGreaterThan(first.length);
  for (const { founder, holy, beginning } of religions) {
    expect(founder !== undefined).toBe(eventById.get(beginning)!.type !== "arrival");
    expect(holy === undefined).toBe(founder === undefined);
  }
  // Every god has its own place, within what the ruleset allows.
  expect(new Set(powers.map(({ kind }) => kind)).size).toBe(powers.length);
  for (const { kind, alignment } of powers) {
    for (const [axis, { least, most }] of Object.entries(
      ruleset.gods.find(({ id }) => id === kind)!.alignment,
    )) {
      expect(alignment[axis]).toBeGreaterThanOrEqual(least);
      expect(alignment[axis]).toBeLessThanOrEqual(most);
    }
  }
});

test("a religion teaches one thing of each kind, and stays on the axes", () => {
  const kinds = [...new Set(ruleset.tenets.map(({ kind }) => kind))];
  for (const { tenets, alignment } of religions) {
    const own = tenets.map((id) => ruleset.tenets.find((tenet) => tenet.id === id)!.kind);
    expect(own).toEqual(kinds);
    expect(Object.keys(alignment)).toEqual(ruleset.alignment.map(({ id }) => id).sort());
    for (const place of Object.values(alignment)) expect(Math.abs(place)).toBeLessThanOrEqual(1);
  }
  const living = linesOf<Realm>("records/realms.ndjson").filter(({ ended }) => !ended);
  for (const { alignment } of living) expect(alignment).toBeDefined();
});

test("a priesthood closes when its settlement turns to another god", () => {
  const houses = linesOf<Organisation>("records/organisations.ndjson");
  const kinds = new Map(ruleset.organisations.map((kind) => [kind.id, kind]));
  const closed = houses.filter(({ seat, ending }) => {
    return ending && ending !== settlements.find(({ id }) => id === seat)!.abandonment;
  });
  expect(closed.length).toBeGreaterThan(0);
  for (const { religion, seat, ending } of closed) {
    const next = houses.find(
      (own) => own.seat === seat && own.founded && own.religion !== religion,
    );
    expect(next).toBeDefined();
    expect(eventById.get(ending!)!.participants.map(({ role }) => role)).toContain("religion");
  }
  for (const { kind, religion, ranks } of houses) {
    expect(religion !== undefined).toBe(kinds.get(kind)!.religious === true);
    expect(ranks.map(({ rank }) => rank)).toEqual(kinds.get(kind)!.ranks.map(({ id }) => id));
    expect(ranks[0]!.people).toBe(1);
  }
});

test("religions that disagree with the events are reported", () => {
  const problemsWith = (change: (all: Religion[]) => void) => {
    const changed = structuredClone(religions);
    change(changed);
    const files = new Map(bundle).set(RELIGIONS, new TextEncoder().encode(formatNdjson(changed)));
    return checkRequirements(files, validateBundle(bundle).manifest!)
      .map(({ message }) => message)
      .join("\n");
  };
  expect(problemsWith(() => {})).toBe("");
  expect(problemsWith(([first]) => (first!.began.year += 1))).toContain("its beginning");
  expect(problemsWith((all) => all.shift())).toContain("has no record for");
  expect(problemsWith(([first]) => (first!.power = "power-x"))).toContain("a god without a record");
  expect(problemsWith((all) => (all.at(-1)!.founder = "person-x"))).toContain("a founder without");
});

const kinds = { g: { land: 1, homes: [1] }, "^": { land: 1, travel: 6 } };

/** Two realms with one religion, on both sides of mountains. */
function makeNeighbours() {
  const small = runSmall(
    Array.from({ length: 7 }, () => "ggggggg^^ggggggg"),
    kinds,
  );
  const people = small.population.people[0]!;
  people.fill(300);
  for (let cell = 0; cell < people.length; cell++) {
    if (cell % 16 === 7 || cell % 16 === 8) people[cell] = 0;
  }
  small.run(60);
  const [a, b] = small.realms.living;
  return { ...small, a: a!, b: b! };
}

test("realms think better of those who are close to them in religion and alignment", () => {
  const { religions, relations, log, a, b } = makeNeighbours();
  // Rulers who pull their realms neither way, so that only religion makes a difference.
  for (const { traits } of [a.ruler, b.ruler]) {
    for (const trait of Object.keys(traits)) traits[trait as keyof typeof traits] = 0.5;
  }
  const [arrival] = log.events;
  const { people } = religions.startOf(0).record;
  const opinions = ["maker", "whisperer"].map((god, i) => {
    const religion = religions.found(
      `religion-${god}`,
      people,
      god,
      new RandomStreams(god).open("t"),
    );
    for (const town of b.towns) religions.give(town, religion, arrival!);
    return relations.opinion(a, b, 61 + i);
  });
  for (const town of b.towns) religions.give(town, religions.startOf(0), arrival!);
  const same = relations.opinion(a, b, 63);
  expect(same).toBeGreaterThan(opinions[0]!);
  expect(opinions[0]!).toBeGreaterThan(opinions[1]!);
});

test("a religion that parts from another keeps its god, but teaches something else", () => {
  const { religions } = makeNeighbours();
  const from = religions.startOf(0);
  for (let i = 0; i < 20; i++) {
    const { record } = religions.part(`religion-${i}`, from, new RandomStreams(`${i}`).open("t"));
    expect(record.power).toBe(from.record.power);
    expect(record.changes.length).toBeGreaterThan(0);
    expect(record.tenets).not.toEqual(from.record.tenets);
  }
});

test("settlements take up what their rulers and neighbours believe", () => {
  const { religions, log, run, a } = makeNeighbours();
  const other = religions.found("religion-x", "humans", "maker", new RandomStreams("x").open("t"));
  Object.assign(other.record, { beginning: log.events[0]!.id, region: a.capital.record.region });
  const [town] = a.towns.filter((own) => own !== a.capital);
  religions.give(town!, other, log.events[0]!);
  run(150);
  const own = town!.record.religions;
  const { event } = own[own.findIndex(({ religion }) => religion === other.id) + 1]!;
  expect(["conversion", "persecution"]).toContain(log.find(event)!.type);
  expect(other.record.ended).toBeDefined();
});

test("a ruleset without gods to choose from has no prophets, and one without axes works", () => {
  const plain = generateWorld(settings, {
    ...rulesetFile,
    alignment: [],
    specialEvents: [],
    gods: rulesetFile.gods
      .filter(({ id }) => rulesetFile.religions.some(({ god }) => god === id))
      .map((god) => ({ ...god, alignment: {} })),
    tenets: rulesetFile.tenets.map(({ alignment: _, ...tenet }: Record<string, unknown>) => tenet),
  });
  expect(validateBundle(plain).problems).toEqual([]);
  expect(linesOf<Power>("records/powers.ndjson", plain).length).toBe(ruleset.peoples.length);
});
