import type { Era, HistoryEvent, Nudge, Person, Realm, Ruleset } from "@world-generator/schemas";
import { expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { RandomStreams } from "../src/basics/random.ts";
import { checkRequirements } from "../src/bundle/requirements.ts";
import { uniteRealms } from "../src/history/diplomacy.ts";
import { nudgeSystem } from "../src/history/nudges.ts";
import type { Realm as Living, Realms } from "../src/history/realms.ts";
import { byUnity, lastingOf, loseCapital, shareVictory } from "../src/history/unity.ts";
import {
  type Bundle,
  formatNdjson,
  generateWorld,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import { leaveOutMinor } from "../src/legacy/minor.ts";
import { runSmall } from "./small-history.ts";

const ERAS = "legacy/eras.ndjson";
const EVENTS = "history/events.ndjson";
const settings = resolveSettings({
  seed: "7",
  size: { columns: 64, rows: 64 },
  terrainSpacing: 2500,
  years: 300,
});
const bundle = generateWorld(settings, rulesetFile);
const linesOf = <T>(from: Bundle, path: string) => [...readLines(from.get(path)!)] as T[];
const random = () => new RandomStreams("test").open("test");

const realmOf = (id: string, strength: number, unity = 0.4) => ({ id, strength, unity }) as Living;

test("a victory unites those who won it, above all against a strong enemy", () => {
  const [small, large, other] = [realmOf("a", 100), realmOf("b", 1000), realmOf("c", 100)];
  shareVictory(small, large);
  shareVictory(large, other);
  expect(small.unity).toBeGreaterThan(0.7);
  expect(large.unity).toBeLessThan(0.4);
  expect(other.unity).toBeLessThan(0.4);
  const before = small.unity;
  loseCapital(small);
  expect(small.unity).toBeLessThan(before);
  expect(small.unity).toBeGreaterThan(0);
  expect(byUnity(realmOf("d", 1, 0), [4, 32])).toBe(4);
  expect(byUnity(realmOf("d", 1, 1), [4, 32])).toBe(32);
});

/** Many towns on a wide plain, all of them in one realm. */
const makeEmpire = () => {
  const small = runSmall(
    Array.from({ length: 16 }, () => "g".repeat(30)),
    { g: { land: 1, homes: [1] } },
  );
  small.population.people[0]!.fill(300);
  small.run(120);
  const { log, realms, relations } = small;
  const [first, ...others] = [...realms.living].sort((a, b) => b.towns.length - a.towns.length);
  const season = { year: 120, number: 0, day: 0 };
  const causes = [first!.record.founding];
  for (const other of others) {
    uniteRealms(log, realms, relations, other, first!, season, causes, "agreement");
  }
  return { ...small, empire: first! };
};

test("unity fades when nothing happens", () => {
  const { empire, run } = makeEmpire();
  empire.unity = 1;
  run(20);
  expect(empire.unity).toBeLessThan(0.95);
  expect(empire.unity).toBeGreaterThan(0.5);
});

test("a realm that lasts for centuries grows stronger from within", () => {
  const { empire } = makeEmpire();
  const { year } = empire.record.founded;
  expect(lastingOf(empire, year + 100)).toBe(0);
  expect(lastingOf(empire, year + 175)).toBeCloseTo(0.5);
  expect(lastingOf(empire, year + 900)).toBe(1);
});

test("a large realm that nothing holds together falls apart at once", () => {
  const { empire, realms, log, run } = makeEmpire();
  const size = empire.towns.length;
  expect(size).toBeGreaterThan(9);
  let event: HistoryEvent | undefined;
  for (let year = 0; year < 80 && !event; year++) {
    empire.unity = 0;
    run(1);
    event = log.events.find(({ type }) => type === "collapse");
  }
  expect(event!.participants[0]).toEqual({ id: empire.id, role: "realm" });
  expect(event!.causes.length).toBeGreaterThan(0);
  const parts = log.events.filter(({ causes }) => causes.includes(event!.id));
  expect(parts.length).toBe(Number(event!.outcome["parts"]) - 1);
  expect(parts.length).toBeGreaterThan(1);
  for (const { type, outcome } of parts) {
    expect(type).toBe("split");
    expect(outcome["how"]).toBe("collapse");
  }
  const heirs = realms.living.filter(({ record }) => record.parent === empire.id);
  expect(heirs.length).toBeGreaterThanOrEqual(parts.length);
  expect(empire.towns.length).toBeLessThan(size);
});

const nudge: Nudge = {
  id: "test-nudge",
  description: "For this test.",
  when: { measure: "realms", below: 2, years: 5 },
  effect: { on: "unrest", times: 4 },
};
const chances = (nudges: Nudge[], living: Living[], years: number, on: "unrest" | "war") => {
  const system = nudgeSystem({ nudges } as Ruleset, { living } as Realms, { allWars: [] });
  for (let year = 0; year <= years; year++) system.run({ year, number: 0, day: 0 });
  const own = random();
  return Array.from({ length: 400 }, () => system.chance(own, 0.2, on, living[0]!)?.nudges);
};

test("a nudge helps only after its time, and is named only where it was needed", () => {
  const alone = [realmOf("a", 1)];
  const usual = chances([], alone, 9, "unrest");
  expect(chances([nudge], alone, 4, "unrest")).toEqual(usual);
  expect(chances([nudge], [...alone, realmOf("b", 1)], 9, "unrest")).toEqual(usual);
  expect(chances([nudge], alone, 9, "war")).toEqual(usual);
  expect(chances([{ ...nudge, off: true }], alone, 9, "unrest")).toEqual(usual);
  const nudged = chances([nudge], alone, 9, "unrest");
  nudged.forEach((own, i) => {
    if (usual[i]) expect(own).toEqual([]);
    else if (own) expect(own).toEqual(["test-nudge"]);
  });
  const count = (all: typeof nudged) => all.filter((own) => own !== undefined).length;
  expect(count(nudged)).toBeGreaterThan(count(usual) * 3);
});

test("events only name nudges from the ruleset", () => {
  const known = new Set(rulesetFile.nudges.map(({ id }) => id));
  const events = linesOf<HistoryEvent>(bundle, EVENTS);
  for (const own of events.flatMap(({ nudges }) => nudges)) expect(known).toContain(own);
});

test("eras divide the history, and those that do not agree with it are reported", () => {
  const eras = linesOf<Era>(bundle, ERAS);
  const realms = new Set(linesOf<Realm>(bundle, "records/realms.ndjson").map(({ id }) => id));
  expect(eras[0]!.from).toBe(0);
  expect(eras.at(-1)!.to).toBe(300);
  for (const { kind, from, to, realm } of eras) {
    expect(to - from).toBeGreaterThanOrEqual(30);
    expect(realm !== undefined).toBe(kind === "great-power");
    if (realm !== undefined) expect(realms).toContain(realm);
  }
  const { manifest, problems } = validateBundle(bundle);
  expect(problems).toEqual([]);
  const wrong = eras.map((era, i) =>
    i === 0 ? { ...era, from: 10, realm: "realm-x", events: ["event-x"] } : era,
  );
  const changed = new Map(bundle).set(ERAS, new TextEncoder().encode(formatNdjson(wrong)));
  const messages = checkRequirements(changed, manifest!).map(({ message }) => message);
  expect(messages).toEqual([
    `${eras[0]!.id} does not follow the era before it`,
    `${eras[0]!.id} is about realm-x, which does not exist`,
    `${eras[0]!.id} lists event-x, which did not happen in it`,
  ]);
});

test("the dead who did nothing are left out, unless something refers to them", () => {
  const id = (name: string) => name.padEnd(11, "0");
  const makePerson = (name: string, more: Partial<Person> = {}) =>
    ({
      id: `person-${id(name)}`,
      parents: [],
      spouses: [],
      offices: [],
      ...more,
    }) as Partial<Person>;
  const died = { year: 5, day: 0 };
  const parent = makePerson("parent", { died });
  const persons = [
    parent,
    makePerson("quiet", { died, parents: [parent.id!] }),
    makePerson("alive"),
    makePerson("hero", { died }),
    makePerson("cause", { died }),
    makePerson("buried", { died }),
  ] as Person[];
  const makeEvent = (name: string, type: string, who: string, more: Partial<HistoryEvent> = {}) =>
    ({
      id: `event-${id(name)}`,
      type,
      participants: [{ id: `person-${id(who)}`, role: "person" }],
      causes: [],
      significance: 0.1,
      ...more,
    }) as unknown as HistoryEvent;
  const events = [
    makeEvent("a", "birth", "quiet"),
    makeEvent("b", "death", "quiet"),
    makeEvent("c", "battle", "hero", { significance: 0.6 }),
    makeEvent("d", "death", "cause"),
    makeEvent("e", "succession", "alive", { causes: [`event-${id("d")}`], significance: 0.5 }),
    makeEvent("f", "death", "buried"),
    makeEvent("g", "discovery", "alive"),
  ];
  const sites = [{ id: `site-${id("tomb")}`, person: `person-${id("buried")}` }];
  const result = leaveOutMinor(events, persons, [sites]);
  expect([...result.left]).toEqual([`person-${id("quiet")}`]);
  expect(result.persons).toHaveLength(5);
  const kept = result.events.map((event) => event.id);
  expect(kept).toEqual(["c", "d", "e"].map((name) => `event-${id(name)}`));
});

test("someone who takes part in an event without a record is reported", () => {
  const people = linesOf<Person>(bundle, "records/people.ndjson");
  const ruler = people.find(({ offices }) => offices.length > 0)!;
  const without = formatNdjson(people.filter((person) => person !== ruler));
  const changed = new Map(bundle).set("records/people.ndjson", new TextEncoder().encode(without));
  const messages = checkRequirements(changed, validateBundle(bundle).manifest!);
  expect(messages.map(({ message }) => message).join("\n")).toContain(
    `mentions ${ruler.id}, who has no record`,
  );
});
