import type {
  Building,
  HistoryEvent,
  Person,
  Resource,
  Settlement,
  SpecialEvent,
} from "@world-generator/schemas";
import { expect, test } from "vitest";
import pastFile from "../../../deep-histories/general-fantasy.json" with { type: "json" };
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { checkRequirements } from "../src/bundle/requirements.ts";
import type { AncientSites } from "../src/history/ancient-sites.ts";
import {
  type Bundle,
  formatNdjson,
  generateWorld,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import { runSmall, type SmallSetting } from "./small-history.ts";

const stone: Resource = {
  id: "stone",
  kind: "cover",
  colour: "#808080",
  uses: ["building"],
  biomes: {},
} as unknown as Resource;
const tower: Building = { id: "tower", special: true, defence: 1, when: {}, material: "building" };
const kinds = { g: { land: 1, homes: [1], covers: { stone: 50 } } };

const makeEvent = (more: Partial<SpecialEvent>): SpecialEvent => ({
  id: "test-event",
  description: "For this test.",
  scene: "settlement",
  when: [],
  chance: 1,
  apart: 0,
  effects: { purpose: "watch" },
  significance: 0.5,
  ...more,
});

/** Settlements and realms on a plain, with some special events. */
const runPlain = (specialEvents: SpecialEvent[], more: SmallSetting = {}) => {
  const small = runSmall(
    Array.from({ length: 8 }, () => "g".repeat(16)),
    kinds,
    { resources: [stone], buildings: [tower], specialEvents, ...more },
  );
  small.population.people[0]!.fill(300);
  return small;
};
const specialIn = ({ log }: ReturnType<typeof runPlain>, id = "test-event") =>
  log.events.filter(({ type, outcome }) => type === "special" && outcome["special"] === id);

test("a special event gives a settlement a building and a purpose, once each", () => {
  const small = runPlain([
    makeEvent({ effects: { builds: "tower", purpose: "watch" }, apart: 10 }),
  ]);
  small.run(100);
  const events = specialIn(small);
  expect(events.length).toBeGreaterThan(1);
  const places = events.map(({ place }) => place.settlement);
  expect(new Set(places).size).toBe(places.length);
  events.slice(1).forEach(({ date }, i) => {
    expect(date.year - events[i]!.date.year).toBeGreaterThanOrEqual(10);
  });
  for (const { id, date, place, causes } of events) {
    expect(causes.length).toBeGreaterThan(0);
    const { record } = small.towns.all.find((town) => town.id === place.settlement)!;
    expect(record.purposes).toEqual([{ purpose: "watch", from: date, event: id }]);
    const { construction } = record.buildings.find(({ kind }) => kind === "tower")!;
    expect(small.log.find(construction)!.causes).toEqual([id]);
  }
  // Nobody builds one for any other reason.
  const built = small.towns.all.flatMap(({ record }) => record.buildings);
  expect(built.length).toBe(events.length);
});

test("an event that is switched off, or whose conditions are not met, does not happen", () => {
  const settings: Partial<SpecialEvent>[] = [
    { off: true },
    { when: [{ measure: "people", above: 1e6 }] },
    { when: [{ measure: "danger", below: 1000 }] },
    { after: { event: "test-event", years: 0 } },
    { god: { alignment: { "good-and-evil": { most: -1 } } } },
    { effects: { builds: "tower" }, chance: 0 },
  ];
  for (const own of settings) {
    const small = runPlain([makeEvent(own)]);
    small.run(60);
    expect(small.realms.all.length).toBeGreaterThan(0);
    expect(specialIn(small)).toEqual([]);
  }
});

test("a god who takes part is named, and is the one of the settlement's religion", () => {
  const small = runPlain([makeEvent({ god: { alignment: {} } })]);
  small.run(60);
  const [event] = specialIn(small);
  const power = event!.participants.find(({ role }) => role === "power")!;
  expect(power.id).toBe(small.religions.all[0]!.record.power);
});

test("a hero who comes back rules for as long as nobody ends it", () => {
  const small = runPlain([
    makeEvent({
      id: "back",
      scene: "realm",
      when: [{ measure: "heroes", above: 0 }],
      apart: 1000,
      effects: { undying: { honour: 0 }, unity: 1, army: { times: 2, lasts: "reign" } },
    }),
    makeEvent({
      id: "gone",
      scene: "realm",
      when: [{ measure: "undying", above: 199 }],
      after: { event: "back", years: 200 },
      effects: { ends: "reign" },
    }),
  ]);
  small.run(60);
  const realm = small.realms.living[0]!;
  const former = realm.ruler;
  const hero = small.persons.introduce({
    people: 0,
    home: realm.capital,
    date: { year: 60, day: 0 },
    why: "hero of the test",
    age: { least: 0, most: 0.1 },
  });
  realm.heroes.push(hero);
  small.run(1);
  const [back] = specialIn(small, "back");
  expect(realm.ruler).toBe(hero);
  expect(former.record.offices[0]!.to).toEqual(back!.date);
  expect(hero.record.undying).toEqual({ from: back!.date, event: back!.id });
  expect(hero.traits.honour).toBe(0);
  expect(realm.aid).toMatchObject({ times: 2 });
  small.run(180);
  expect(hero.death).toBeUndefined();
  small.run(25);
  if (!realm.record.ended) {
    const [gone] = specialIn(small, "gone");
    expect(gone!.causes).toContain(back!.id);
    expect(hero.death!.causes).toEqual([gone!.id]);
    expect(realm.ruler).not.toBe(hero);
  }
  expect(hero.death!.outcome["reason"]).toBe("undone");
  small.run(1);
  expect(realm.aid).toBeUndefined();
});

test("an ancient site that wakes spoils harvests, and people protect themselves against it", () => {
  const record = {
    id: "ancient-site-test",
    x: 5000,
    y: 5000,
    region: "region-test",
    found: { year: 0, day: 0 },
  };
  const found = [] as unknown as AncientSites["found"][number][];
  const small = runPlain(
    [
      makeEvent({
        id: "wakes",
        scene: "ancient-site",
        when: [{ measure: "years-known", above: 30 }],
        apart: 1000,
        effects: { wakes: 50, harvest: { loses: 0.5, lasts: 10, reach: 25 } },
      }),
      makeEvent({
        id: "gate",
        when: [{ measure: "danger", below: 500 }],
        effects: { builds: "tower" },
        apart: 1000,
      }),
    ],
    { ancientSites: found },
  );
  const event = small.log.add({
    type: "ancient-site-found",
    date: { year: 0, day: 0 },
    place: { x: 0, y: 0, region: "region-test" },
    significance: 0.5,
  });
  found.push({ record, cell: 20, event } as unknown as AncientSites["found"][number]);
  small.run(33);
  const [wakes] = specialIn(small, "wakes");
  expect(wakes!.participants).toEqual([{ id: record.id, role: "ancient-site" }]);
  expect(small.weather.harvest[20]).toBeCloseTo(0.5);
  expect(small.weather.harvest[127]).toBe(1);
  small.run(40);
  const [gate] = specialIn(small, "gate");
  expect(gate!.causes).toContain(wakes!.id);
  expect(gate!.participants).toContainEqual({ id: record.id, role: "danger" });
});

const settings = resolveSettings({
  seed: "4",
  size: { columns: 64, rows: 64 },
  terrainSpacing: 2500,
  years: 300,
});
const linesOf = <T>(from: Bundle, path: string) => [...readLines(from.get(path)!)] as T[];

test("the events of the general fantasy ruleset happen in worlds that agree with themselves", () => {
  // They are made common here, because most of them are rare.
  const specialEvents = rulesetFile.specialEvents.map((event) => ({
    ...event,
    chance: Math.min(1, event.chance * 20),
    apart: Math.ceil(event.apart / 10),
  }));
  const ruleset = { ...rulesetFile, specialEvents };
  const bundle = generateWorld(settings, ruleset, { deepHistory: pastFile });
  const { problems, manifest } = validateBundle(bundle);
  expect(problems).toEqual([]);
  const events = linesOf<HistoryEvent>(bundle, "history/events.ndjson");
  const kinds = new Set(events.flatMap(({ outcome }) => outcome["special"] ?? []));
  expect(kinds.size).toBeGreaterThan(3);

  const settlements = linesOf<Settlement>(bundle, "records/settlements.ndjson");
  const people = linesOf<Person>(bundle, "records/people.ndjson");
  const wrong = { from: { year: 1, day: 0 }, event: events[0]!.id };
  settlements[0]!.purposes = [{ purpose: "fortress", ...wrong }];
  people[0]!.undying = wrong;
  const encode = (lines: unknown[]) => new TextEncoder().encode(formatNdjson(lines));
  const changed = new Map(bundle)
    .set("records/settlements.ndjson", encode(settlements))
    .set("records/people.ndjson", encode(people));
  const messages = checkRequirements(changed, manifest!).map(({ message }) => message);
  expect(messages).toContain(`${settlements[0]!.id} has a purpose that nothing gave it`);
  expect(messages).toContain(`${people[0]!.id} came back without an event that agrees`);
});
