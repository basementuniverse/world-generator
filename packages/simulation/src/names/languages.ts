import {
  type Culture,
  type Language,
  type RootLanguage,
  type Ruleset,
  type SoundChange,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random, RandomStreams } from "../basics/random.ts";

/** How a language comes to differ from the one that it grew out of. */
const DRIFT = {
  /** Sound changes in a language that parted from another, and in a mixed one. */
  parted: 3,
  mixed: 2,
  /** Least and most of its words that a sound change makes a difference to. */
  least: 0.02,
  most: 0.35,
  /** Share of its stems and given names that a mixed language borrows, and chance of each form of address. */
  borrowed: 0.25,
};
/** A culture has much of a value from here on, and little of it below the other. */
const FITS = { high: 0.6, low: 0.4 };

/** A language without its samples, which are made once everything has a name. */
export type Speech = Omit<Language, "samples">;

/** Works out what each culture speaks, in the order in which they began. */
export function createLanguages(
  { cultures: starting, languages, soundChanges }: Ruleset,
  cultures: readonly Culture[],
  seed: string,
  streams: RandomStreams,
): Speech[] {
  const result = new Map<string, Speech>();
  for (const culture of cultures) {
    const id = createId("language", seed, { culture: culture.id });
    const rootOf = (culture: Culture) => {
      const { language } = starting.find((own) => own.id === culture.root)!;
      return languages.find((own) => own.id === language)!;
    };
    const root = rootOf(culture);
    const [first, second] = culture.parents.map((parent) => result.get(parent)!);
    const start = { id, culture: culture.id, root: root.id, began: culture.began };
    if (!first) {
      const { stems, forms, persons, address } = root;
      result.set(culture.id, {
        ...start,
        parents: [],
        changes: [],
        stems,
        forms,
        persons,
        sounds: findSounds(stems, persons),
        address,
        sayings: findSayings([root], culture),
      });
      continue;
    }
    const random = streams.open(`languages/${culture.id}`);
    const before = second ? borrow(first, second, random) : first;
    const lineage = findLineage(first, result).flatMap(({ changes }) => changes);
    const changes = pickChanges(before, soundChanges, lineage, random, second === undefined);
    const roots = [root];
    if (second) {
      const other = languages.find(({ id }) => id === second.root)!;
      if (other !== root) roots.push(other);
    }
    const now = changes.reduce(applyToLanguage, before);
    result.set(culture.id, {
      ...now,
      ...start,
      parents: second ? [first.id, second.id] : [first.id],
      changes: changes.map(({ id }) => id),
      sounds: findSounds(now.stems, now.persons),
      sayings: findSayings(roots, culture),
    });
  }
  return [...result.values()];
}

/** A language and those that it comes from by first parents, with the oldest first. */
function findLineage(language: Speech, byCulture: ReadonlyMap<string, Speech>): Speech[] {
  const byId = new Map([...byCulture.values()].map((own) => [own.id, own]));
  const result: Speech[] = [];
  for (let own: Speech | undefined = language; own; own = byId.get(own.parents[0] ?? "")) {
    result.unshift(own);
  }
  return result;
}

/** What has to happen to the words of a language to turn them into those of one that grew out of it. */
export function findChangesSince(
  from: string,
  to: Speech,
  languages: ReadonlyMap<string, Speech>,
  soundChanges: readonly SoundChange[],
): SoundChange[] | undefined {
  const lineage = findLineage(to, languages);
  const start = lineage.findIndex(({ id }) => id === from);
  if (start < 0) return undefined;
  return lineage
    .slice(start + 1)
    .flatMap(({ changes }) => changes)
    .map((id) => soundChanges.find((change) => change.id === id)!);
}

/** Changes the sounds of one word, or of a part of one that need not hold its start or its end. */
export function changeWord(
  word: string,
  change: SoundChange,
  { start = true, end = true } = {},
): string {
  const parts = word.split("-");
  if (parts.length > 1) {
    const last = parts.length - 1;
    return parts
      .map((part, i) => changeWord(part, change, { start: i > 0 || start, end: i < last || end }))
      .join("-");
  }
  const { from, to, where } = change;
  const small = word.toLowerCase();
  let result = small;
  if (where === "anywhere") result = small.replaceAll(from, to);
  else if (where === "start" && start && small.startsWith(from)) {
    result = to + small.slice(from.length);
  } else if (where === "end" && end && small.endsWith(from)) {
    result = small.slice(0, small.length - from.length) + to;
  }
  // Nothing wears down to less than a syllable.
  if (result === small || result === "") return word;
  if (start && (result.length < 2 || !/[aeiouy]/.test(result))) return word;
  return word[0] === small[0] ? result : result[0]!.toUpperCase() + result.slice(1);
}

/** Changes the part of a form that is joined to the stem. Words of their own stay as they are. */
function changeForm(form: string, change: SoundChange): string {
  return form.replace(/(\S*)\{\}([\p{L}-]*)/u, (_, before: string, after: string) => {
    return `${before}{}${after && changeWord(after, change, { start: false })}`;
  });
}

function applyToLanguage(language: Speech, change: SoundChange): Speech {
  const { stems, forms, persons } = language;
  const given = (names: readonly string[]) => [
    ...new Set(names.map((name) => changeWord(name, change))),
  ];
  const known = new Set<string>();
  return {
    ...language,
    // Of two stems that come to sound the same, only the first is still used.
    stems: stems
      .map((stem) => ({ ...stem, form: changeWord(stem.form, change, { end: false }) }))
      .filter(({ form }) => !known.has(form) && known.add(form)),
    forms: Object.fromEntries(
      Object.entries(forms).map(([kind, own]) => [
        kind,
        [...new Set(own.map((form) => changeForm(form, change)))],
      ]),
    ),
    persons: { female: given(persons.female), male: given(persons.male) },
  };
}

/** Picks sound changes that can be heard, but leave most words as they are. */
function pickChanges(
  language: Speech,
  soundChanges: readonly SoundChange[],
  earlier: readonly string[],
  random: Random,
  isParted: boolean,
): SoundChange[] {
  const chosen: SoundChange[] = [];
  const past = soundChanges.filter(({ id }) => earlier.includes(id));
  let now = language;
  for (const change of random.shuffle([...soundChanges])) {
    if (chosen.length === (isParted ? DRIFT.parted : DRIFT.mixed)) break;
    // No change comes twice, or undoes another.
    const isSpent = [...past, ...chosen].some(
      (other) => other === change || (other.to === change.from && other.from === change.to),
    );
    if (isSpent) continue;
    const words = [
      ...now.stems.map(({ form }) => changeWord(form, change, { end: false }) !== form),
      ...[...now.persons.female, ...now.persons.male].map(
        (name) => changeWord(name, change) !== name,
      ),
    ];
    const share = words.filter(Boolean).length / words.length;
    if (share < DRIFT.least || share > DRIFT.most) continue;
    chosen.push(change);
    now = applyToLanguage(now, change);
  }
  return chosen;
}

/** Adds words of one language to another. They replace its own words for the same things. */
function borrow(to: Speech, from: Speech, random: Random): Speech {
  const count = (items: readonly unknown[]) => Math.ceil(items.length * DRIFT.borrowed);
  const loans = random
    .shuffle([...from.stems])
    .filter(({ form }) => !to.stems.some((own) => own.form === form))
    .slice(0, count(to.stems))
    .map(({ form, meaning }) => ({ form, meaning, from: from.id }));
  const given = (sex: "female" | "male") => [
    ...new Set([
      ...to.persons[sex],
      ...random.shuffle([...from.persons[sex]]).slice(0, count(to.persons[sex])),
    ]),
  ];
  const address = { ...to.address };
  for (const key of ["stranger", "friend", "elder", "ruler"] as const) {
    if (random.chance(DRIFT.borrowed)) address[key] = from.address[key];
  }
  return {
    ...to,
    stems: [
      ...to.stems.filter(({ meaning }) => !loans.some((loan) => loan.meaning === meaning)),
      ...loans,
    ],
    persons: { female: given("female"), male: given("male") },
    address,
  };
}

function findSayings(roots: readonly RootLanguage[], { values }: Culture): string[] {
  return roots
    .flatMap(({ sayings }) => sayings)
    .filter(({ value, when }) => {
      if (value === undefined) return true;
      return when === "high" ? values[value] >= FITS.high : values[value] <= FITS.low;
    })
    .map(({ text }) => text);
}

function findSounds(stems: Speech["stems"], persons: Speech["persons"]): Speech["sounds"] {
  const words = [...stems.map(({ form }) => form), ...persons.female, ...persons.male].map((word) =>
    word.toLowerCase(),
  );
  const list = (find: (word: string) => readonly string[]) => {
    const counts = new Map<string, number>();
    for (const sound of words.flatMap(find)) counts.set(sound, (counts.get(sound) ?? 0) + 1);
    return [...counts].sort(([a, m], [b, n]) => n - m || (a < b ? -1 : 1)).map(([sound]) => sound);
  };
  return {
    starts: list((word) => word.match(/^(?:[^aeiouy]+|y(?=[aeiou]))/) ?? []),
    vowels: list((word) => word.replace(/^y(?=[aeiou])/, "").match(/[aeiouy]+/g) ?? []),
    ends: list((word) => word.match(/[^aeiouy]+$/) ?? []),
  };
}
