import type { HistoryEvent, Settlement, War } from "@world-generator/schemas";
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
import type { Realm } from "../src/history/realms.ts";
import type { War as Conflict } from "../src/history/relations.ts";
import { sizeOf } from "../src/history/towns.ts";
import { runSmall } from "./small-history.ts";

const kinds = { g: { land: 1, homes: [1] }, "^": { land: 1, travel: 6 } };

/** Two realms on both sides of mountains, of which the first has a reason to hate the other. */
function makeEnemies(years: number) {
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
  const wrong = small.log.add({
    type: "border-dispute",
    date: { year: 60, day: 0 },
    place: { x: 0, y: 0, region: "region-test" },
    participants: [a!, b!].map(({ id }) => ({ id, role: "realm" })),
    significance: 0.2,
  });
  small.relations.resent(a!, b!, "border", 5, wrong);
  a!.ruler.traits.ambition = 1;
  a!.ruler.traits.boldness = 1;
  small.run(years);
  return { ...small, a: a!, b: b!, wrong };
}

/** The wars that two realms fought against each other. There may be others. */
function warsBetween(wars: readonly Conflict[], a: Realm, b: Realm): Conflict[] {
  return wars.filter(({ attackers, defenders }) =>
    [a, b].every((realm) => [attackers.leader, defenders.leader].includes(realm)),
  );
}

test("a grievance leads to a war, and the war to grievances", () => {
  const { relations, log, a, b, wrong } = makeEnemies(12);
  const war = warsBetween(relations.allWars, a, b)[0]!;
  expect(war.attackers.leader.id).toBe(a.id);
  expect(war.record.reason).toBe("border");
  const beginning = log.events.find(({ id }) => id === war.record.beginning)!;
  expect(beginning.causes).toContain(wrong.id);
  expect(relations.allGrievances.some((own) => own.holder === b && own.against === a)).toBe(true);
  expect(war.battles).toBeGreaterThan(0);
  expect(war.attackers.lost).toBeGreaterThan(0);
});

test("a realm that has fought does not begin the same war again soon", () => {
  const { relations, a, b } = makeEnemies(60);
  const [first, second] = warsBetween(relations.allWars, a, b);
  expect(first!.record.ended).toBeDefined();
  if (!second) return;
  expect(second.record.began.year - first!.record.ended!.year).toBeGreaterThanOrEqual(12);
});

test("the years of peace are counted from the end of the last war", () => {
  const { relations, a, b } = makeEnemies(12);
  const [war] = warsBetween(relations.allWars, a, b);
  expect(relations.wars.includes(war!)).toBe(false);
  const ends = relations.allWars
    .filter(({ attackers, defenders }) => [...attackers.members, ...defenders.members].includes(b))
    .flatMap(({ record }) => record.ended?.year ?? []);
  expect(relations.peaceOf(b, 200)).toBe(200 - Math.max(...ends));
  expect(relations.peaceOf({ ...b }, 200)).toBe(Infinity);
});

const WARS = "records/wars.ndjson";
const lines = <T>(path: string) => [...readLines(bundle.get(path)!)] as T[];
let bundle: Bundle;
let events: HistoryEvent[];
let wars: War[];
beforeAll(() => {
  const settings = resolveSettings({
    seed: "7",
    size: { columns: 80, rows: 80 },
    terrainSpacing: 2500,
    years: 300,
  });
  bundle = generateWorld(settings, rulesetFile);
  events = lines("history/events.ndjson");
  wars = lines(WARS);
});

test("every war can be followed back to where its causes began", () => {
  const byId = new Map(events.map((event) => [event.id, event]));
  expect(wars.length).toBeGreaterThan(2);
  for (const { beginning } of wars) {
    const { causes } = byId.get(beginning)!;
    expect(causes.length).toBeGreaterThan(0);
    for (const cause of causes) expect(byId.has(cause)).toBe(true);
  }
});

test("battles are fought on land, and lead to conquest", () => {
  const battles = events.filter(({ type }) => type === "battle" || type === "siege");
  expect(battles.length).toBeGreaterThan(5);
  for (const { outcome, participants, causes } of battles) {
    expect(Number(outcome["attackers-lost"])).toBeLessThan(Number(outcome["attackers"]) + 1);
    expect(participants.some(({ role }) => role === "war")).toBe(true);
    expect(causes.length).toBe(outcome["odds"] === "against" ? 2 : 1);
  }
  const sieges = new Set(battles.filter(({ type }) => type === "siege").map(({ id }) => id));
  const conquests = events.filter(({ type }) => type === "conquest");
  expect(conquests.length).toBeGreaterThan(0);
  const towns = new Map(
    lines<Settlement>("records/settlements.ndjson").map((town) => [town.id, town]),
  );
  for (const { id, causes, place } of conquests) {
    expect(sieges.has(causes[0]!)).toBe(true);
    expect(towns.get(place.settlement!)!.owners.some(({ event }) => event === id)).toBe(true);
  }
});

test("a victory against the odds has a cause of its own", () => {
  const warOf = ({ participants }: HistoryEvent) =>
    participants.find(({ role }) => role === "war")!.id;
  const turns = new Map(
    events.filter(({ type }) => type === "turn-of-fortune").map((turn) => [turn.id, turn]),
  );
  const upsets = events.filter(({ outcome }) => outcome["odds"] === "against");
  expect(upsets.length).toBeGreaterThan(0);
  expect(upsets.length).toBe(turns.size);
  for (const upset of upsets) {
    const turn = turns.get(upset.causes[1]!)!;
    expect(turn.date).toEqual(upset.date);
    expect(warOf(turn)).toBe(warOf(upset));
    const { id } = turn.participants.find(({ role }) => role === "favoured")!;
    const side = upset.participants.find((other) => other.id === id)!.role;
    expect(`${side}s`).toBe(upset.outcome["winner"]);
  }
});

test("wars that disagree with the events are reported", () => {
  const problemsWith = (change: (wars: War[]) => void) => {
    const changed = structuredClone(wars);
    change(changed);
    const files = new Map(bundle).set(WARS, new TextEncoder().encode(formatNdjson(changed)));
    return checkRequirements(files, validateBundle(bundle).manifest!)
      .map(({ message }) => message)
      .join("\n");
  };
  expect(problemsWith(() => {})).toBe("");
  expect(problemsWith(([first]) => first!.battles++)).toContain("its battles");
  expect(problemsWith(([first]) => (first!.beginning = first!.ending!))).toContain("how it began");
  expect(problemsWith((all) => all.pop())).toContain("no record");
  // The end of a war is caused by it, but nothing else is without a cause here.
  const arrival = events.find(({ type }) => type === "arrival")!.id;
  expect(problemsWith(([first]) => (first!.beginning = arrival))).toContain("has no cause");
});

test("settlements survive the losses of a war", () => {
  const { a, b, towns } = makeEnemies(4);
  for (const { strength } of [a, b]) expect(strength).toBeGreaterThanOrEqual(0);
  for (const town of towns.living) expect(sizeOf(town)).toBeGreaterThan(0);
});
