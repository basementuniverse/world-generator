import type {
  Culture,
  HistoryEvent,
  Language,
  NamedThing,
  Ruleset,
  Settlement,
  SoundChange,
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
import { changeWord, createLanguages, findChangesSince } from "../src/names/languages.ts";

const ruleset = rulesetFile as unknown as Ruleset;
const NAMES = "names/names.ndjson";
const settings = resolveSettings({
  seed: "1",
  size: { columns: 64, rows: 64 },
  terrainSpacing: 2500,
  years: 300,
});
const bundle = generateWorld(settings, rulesetFile);
const linesOf = <T>(path: string, from: Bundle = bundle) => [...readLines(from.get(path)!)] as T[];
const languages = linesOf<Language>("languages/languages.ndjson");
const cultures = linesOf<Culture>("records/cultures.ndjson");
const names = linesOf<NamedThing>(NAMES);
const settlements = linesOf<Settlement>("records/settlements.ndjson");
const events = linesOf<HistoryEvent>("history/events.ndjson");
const byId = new Map(languages.map((language) => [language.id, language]));

test("a sound change keeps to its place in the word", () => {
  const change = (from: string, to: string, where: SoundChange["where"]): SoundChange => ({
    id: "test",
    from,
    to,
    where,
  });
  expect(changeWord("Thornthwaite", change("th", "d", "start"))).toBe("Dornthwaite");
  expect(changeWord("Thornthwaite", change("th", "d", "anywhere"))).toBe("Dorndwaite");
  expect(changeWord("Oldham", change("ham", "um", "end"))).toBe("Oldum");
  expect(changeWord("Hild", change("h", "", "start"))).toBe("Ild");
  // Part of a word has no start or end of its own.
  expect(changeWord("Brad", change("d", "t", "end"), { end: false })).toBe("Brad");
  expect(changeWord("holm", change("h", "", "start"), { start: false })).toBe("holm");
  expect(changeWord("Karun-Dal", change("k", "g", "start"))).toBe("Garun-Dal");
  // Nothing is left without a vowel.
  expect(changeWord("Ash", change("a", "", "anywhere"))).toBe("Ash");
});

test("languages part and borrow as their cultures do", () => {
  const values = {
    honour: 0.9,
    glory: 0.5,
    wealth: 0.5,
    tradition: 0.5,
    openness: 0.5,
    freedom: 0.1,
  };
  const [one, two] = ruleset.cultures as [Ruleset["cultures"][0], Ruleset["cultures"][0]];
  const make = (id: string, root: string, year: number, parents: string[]) =>
    ({ id, root, parents, values, began: { year, day: 0 } }) as unknown as Culture;
  const result = createLanguages(
    ruleset,
    [
      make("a", one.id, 0, []),
      make("b", two.id, 0, []),
      make("c", one.id, 100, ["a"]),
      make("d", one.id, 200, ["c", "b"]),
    ],
    "1",
    new RandomStreams("1"),
  );
  const [a, b, c, d] = result as [Language, Language, Language, Language];
  expect(a.stems).toEqual(ruleset.languages.find(({ id }) => id === one.language)!.stems);
  expect(c.parents).toEqual([a.id]);
  expect(c.changes).toHaveLength(3);
  expect(d.parents).toEqual([c.id, b.id]);
  // A new language differs from the last one, but most of it stays.
  const same = c.stems.filter(({ form }) => a.stems.some((own) => own.form === form)).length;
  expect(same).toBeLessThan(a.stems.length);
  expect(same).toBeGreaterThan(a.stems.length * 0.3);
  const loans = d.stems.filter(({ from }) => from !== undefined);
  expect(loans.length).toBeGreaterThan(5);
  expect(new Set(loans.map(({ from }) => from))).toEqual(new Set([b.id]));
  expect(new Set(d.stems.map(({ form }) => form)).size).toBe(d.stems.length);
  // They only say what suits them.
  const sayings = ruleset.languages.find(({ id }) => id === one.language)!.sayings;
  const of = (value: string, when: string) =>
    sayings.find((own) => own.value === value && own.when === when)!.text;
  expect(a.sayings).toContain(of("honour", "high"));
  expect(a.sayings).toContain(of("freedom", "low"));
  expect(a.sayings).not.toContain(of("honour", "low"));

  const speeches = new Map(result.map((own) => [own.culture, own]));
  const since = (from: Language, to: Language) =>
    findChangesSince(from.id, to, speeches, ruleset.soundChanges)?.map(({ id }) => id);
  expect(since(a, d)).toEqual([...c.changes, ...d.changes]);
  expect(since(b, d)).toBeUndefined();
  expect(since(d, a)).toBeUndefined();
});

test("each culture in a world speaks, and has sounds and sample names", () => {
  expect(languages.map(({ culture }) => culture)).toEqual(cultures.map(({ id }) => id));
  for (const { samples, sounds } of languages) {
    for (const list of Object.values(samples)) expect(new Set(list).size).toBe(20);
    for (const list of Object.values(sounds)) expect(list.length).toBeGreaterThan(3);
  }
});

test("settlements change their names, and keep the names of those who left", () => {
  const byThing = new Map(names.map((named) => [named.id, named]));
  const eventById = new Map(events.map((event) => [event.id, event]));
  const changed = settlements.filter(({ id }) => byThing.get(id)!.earlier);
  expect(changed.length).toBeGreaterThan(3);
  const reasons = changed.flatMap(({ id }) =>
    byThing.get(id)!.earlier!.map(({ event }) => eventById.get(event)!.type),
  );
  expect(reasons).toContain("renaming");
  expect(reasons.some((type) => type.startsWith("culture-"))).toBe(true);
  // Somewhere, people live with a name in a language that is not their own.
  const kept = settlements.filter(
    ({ id, cultures: own }) => byId.get(byThing.get(id)!.language)!.culture !== own.at(-1)!.culture,
  );
  expect(kept.length).toBeGreaterThan(0);
});

test("an earlier year has the names of that time", () => {
  const year = 200;
  const past = generateWorld(settings, rulesetFile, { year });
  expect(validateBundle(past).problems).toEqual([]);
  const later = new Map(names.map((named) => [named.id, named]));
  let different = 0;
  for (const { id, name } of linesOf<NamedThing>(NAMES, past)) {
    const known = later.get(id);
    // Someone alive in that year can have died later without having done anything (H5).
    if (!known) {
      expect(id).toMatch(/^person-/);
      continue;
    }
    const { name: last, earlier = [] } = known;
    expect(name).toBe(earlier.find(({ until }) => until.year >= year)?.name ?? last);
    if (name !== last) different++;
  }
  expect(different).toBeGreaterThan(0);
  expect(linesOf("languages/languages.ndjson", past).length).toBeLessThan(languages.length);
});

test("a name that changed for no reason is noticed", () => {
  const { manifest } = validateBundle(bundle);
  const wrong = names.map((named) =>
    named.earlier
      ? { ...named, language: "x", earlier: [{ ...named.earlier[0]!, event: events[0]!.id }] }
      : named,
  );
  const changed = new Map(bundle).set(NAMES, new TextEncoder().encode(formatNdjson(wrong)));
  const messages = checkRequirements(changed, manifest!)
    .map(({ message }) => message)
    .join("\n");
  expect(messages).toContain("in the unknown language x");
  expect(messages).toContain("changed its name without an event that agrees");
});
