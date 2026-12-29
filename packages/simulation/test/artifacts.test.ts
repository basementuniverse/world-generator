import type { Artifact, HistoryEvent, NamedThing, Person, Ruleset } from "@world-generator/schemas";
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

const settings = resolveSettings({
  seed: "7",
  size: { columns: 80, rows: 80 },
  terrainSpacing: 2500,
  years: 300,
});
const ARTIFACTS = "records/artifacts.ndjson";
const linesOf = <T>(from: Bundle, path: string) => [...readLines(from.get(path)!)] as T[];
let bundle: Bundle;
let events: HistoryEvent[];
let artifacts: Artifact[];
let people: Map<string, Person>;
beforeAll(() => {
  bundle = generateWorld(settings, rulesetFile);
  events = linesOf(bundle, "history/events.ndjson");
  artifacts = linesOf(bundle, ARTIFACTS);
  people = new Map(
    linesOf<Person>(bundle, "records/people.ndjson").map((person) => [person.id, person]),
  );
});

test("artifacts are made for a reason, of something that their makers could get", () => {
  expect(artifacts.length).toBeGreaterThan(5);
  const byId = new Map(events.map((event) => [event.id, event]));
  const resources = new Map(rulesetFile.resources.map((resource) => [resource.id, resource]));
  for (const { making, made, maker, materials, owners } of artifacts) {
    const [cause] = byId.get(making)!.causes;
    const reason = byId.get(cause!)!;
    expect(reason.participants.map(({ id }) => id)).toContain(owners[0]!.person);
    expect(made.year - reason.date.year).toBeLessThan(2);
    expect(people.get(maker)!.born.year).toBeLessThan(made.year);
    for (const { resource } of materials) {
      expect(resources.get(resource)!.uses).toContain("weapons");
    }
  }
});

test("artifacts pass from the dead to the living, until they are buried or lost", () => {
  expect(artifacts.some(({ owners }) => owners.length > 1)).toBe(true);
  for (const { id, owners, whereabouts } of artifacts) {
    owners.slice(1).forEach(({ from }, i) => {
      expect(people.get(owners[i]!.person)!.died).toEqual(from);
    });
    if (whereabouts.state === "owned") continue;
    expect(people.get(owners.at(-1)!.person)!.died).toEqual(whereabouts.since);
    if (whereabouts.state !== "buried") continue;
    const { burial } = people.get(whereabouts.person!)!;
    const { x, y } = whereabouts.place!;
    expect(burial).toMatchObject({ x, y, event: whereabouts.event });
    const grave = events.find((event) => event.id === whereabouts.event)!;
    expect(grave.participants).toContainEqual({ id, role: "artifact" });
  }
});

test("every ruler, general and hero who died is buried, and heroes have a way of fighting", () => {
  for (const { offices, died, burial } of people.values()) {
    if (offices.length > 0) expect(burial !== undefined).toBe(died !== undefined);
  }
  const heroes = events
    .filter(({ type }) => type === "heroic-deed")
    .map(({ participants }) => people.get(participants[0]!.id)!);
  expect(heroes.length).toBeGreaterThan(0);
  for (const { manner, died, burial } of heroes) {
    expect(manner.fighting).toBeDefined();
    expect(burial !== undefined).toBe(died !== undefined);
  }
});

test("artifacts have names, and change nothing else in the history", () => {
  const names = new Set(linesOf<NamedThing>(bundle, "names/names.ndjson").map(({ id }) => id));
  for (const { id } of artifacts) expect(names.has(id)).toBe(true);
  const ruleset = structuredClone(rulesetFile) as unknown as Ruleset;
  ruleset.artifacts = [];
  ruleset.marks = [];
  for (const culture of ruleset.cultures) culture.makes = {};
  const without = generateWorld(settings, ruleset);
  expect(linesOf(without, ARTIFACTS)).toEqual([]);
  for (const path of ["wars", "realms", "settlements", "roads"]) {
    const file = `records/${path}.ndjson`;
    expect(without.get(file)).toEqual(bundle.get(file));
  }
});

test("artifacts that disagree with the events are reported", () => {
  const problemsWith = (change: (artifacts: Artifact[]) => void) => {
    const changed = structuredClone(artifacts);
    change(changed);
    const files = new Map(bundle).set(ARTIFACTS, new TextEncoder().encode(formatNdjson(changed)));
    return checkRequirements(files, validateBundle(bundle).manifest!)
      .map(({ message }) => message)
      .join("\n");
  };
  expect(problemsWith(() => {})).toBe("");
  expect(problemsWith(([first]) => (first!.made.year -= 1))).toContain("its making");
  expect(problemsWith(([first]) => first!.owners.push(first!.owners[0]!))).toContain(
    "differs from the log in who owned it",
  );
  expect(problemsWith((all) => all.pop())).toContain("no record");
  expect(
    problemsWith((all) => {
      const buried = all.find(({ whereabouts }) => whereabouts.state === "buried")!;
      buried.whereabouts.state = "owned";
    }),
  ).toContain("differs from the log in where it is");
});
