import type {
  HistoryDate,
  HistoryEvent,
  Language,
  NamedThing,
  Religion,
  Ruleset,
  Settlement,
  SoundChange,
} from "@world-generator/schemas";
import type { RandomStreams } from "../basics/random.ts";
import type { History } from "../history/history.ts";
import type { Legacy } from "../legacy/legacy.ts";
import type { Land } from "../land/land.ts";
import { changeWord, createLanguages, findChangesSince, type Speech } from "./languages.ts";

/** Rivers with less water at their end, in cubic metres a second, have no name. */
const NAMED_RIVER = 20;
/** Smaller lakes have no name, in square metres. */
const NAMED_LAKE = 2e7;
/** Sample names of each kind in a language. */
const SAMPLES = 20;

/** What names are made of. */
interface NameStyle {
  stems: readonly string[];
  forms: Readonly<Record<string, readonly string[]>>;
}

/** What a thing is called from some event on. */
interface Naming {
  name: string;
  people: string;
  language: string;
  /** Left out for its first name. */
  since?: { date: HistoryDate; event: string };
}

/** The names in a world, and the languages that they are in. */
export interface Names {
  /** Everything that has a name, as it was called at the start of a year. */
  at: (year: number) => NamedThing[];
  languages: Language[];
}

/**
 * Names every settlement, culture, realm, war, artifact, site, organisation, account and person with a
 * record, and the land around them, in the language of those who named it. A name depends only on the
 * thing itself, unless something else already has it, so one more settlement does not rename the others.
 */
export function createNames(
  ruleset: Ruleset,
  { areas, rivers, lakes, places }: Land,
  {
    events,
    settlements,
    cultures,
    religions,
    powers,
    ancientSites,
    realms,
    persons,
    wars,
    artifacts,
  }: History,
  { sites, organisations, accounts }: Legacy,
  seed: string,
  streams: RandomStreams,
): Names {
  if (cultures.length === 0 || events.length === 0) return { at: () => [], languages: [] };
  const speeches = new Map(
    createLanguages(ruleset, cultures, seed, streams).map((own) => [own.culture, own]),
  );
  const styles = new Map(
    [...speeches].map(([culture, { stems, forms, persons }]) => [
      culture,
      { stems: stems.map(({ form }) => form), forms, persons },
    ]),
  );
  const peopleOf = new Map(cultures.map(({ id, people }) => [id, people]));
  const eventById = new Map(events.map((event) => [event.id, event]));
  const taken = new Set<string>();
  const names = new Map<string, Naming[]>();
  const give = (
    id: string,
    culture: string,
    name: string,
    since?: Naming["since"],
    people = peopleOf.get(culture)!,
  ) => {
    taken.add(name);
    const naming = { name, people, language: speeches.get(culture)!.id, ...(since && { since }) };
    const known = names.get(id);
    if (known) known.push(naming);
    else names.set(id, [naming]);
  };
  const add = (id: string, culture: string, kinds: readonly string[], base?: string) =>
    give(
      id,
      culture,
      createName(styles.get(culture)!, kinds, taken, streams.open(`names/${id}`), base),
    );
  /** What something was called on a date, or at the end. */
  const nameOf = (id: string, date?: HistoryDate) =>
    names.get(id)!.findLast(({ since }) => !since || !date || !isBefore(date, since.date))!.name;

  const renamings = new Map<string, HistoryEvent[]>();
  for (const event of events) {
    if (event.type !== "renaming") continue;
    const { settlement } = event.place;
    renamings.set(settlement!, [...(renamings.get(settlement!) ?? []), event]);
  }
  const formsOf = (culture: string) => styles.get(culture)!.forms;
  /** How the sounds of an earlier language changed, if another one grew out of it. */
  const sinceThen = (language: string, now: Speech) =>
    findChangesSince(language, now, speeches, ruleset.soundChanges);
  /** Follows how a settlement was called, as others came to live in it or to rule it. */
  const rename = ({ id, cultures: ways }: Settlement, kinds: readonly string[]) => {
    const changes = [
      ...ways.slice(1).map(({ culture, from: date, event }) => ({
        culture,
        date,
        event,
        isNew: false,
      })),
      ...(renamings.get(id) ?? []).map(({ id: event, date, participants }) => ({
        culture: participants.find(({ role }) => role === "culture")!.id,
        date,
        event,
        isNew: true,
      })),
    ].sort(
      // A new name on the same day comes after the ways that it follows from.
      (a, b) =>
        a.date.year - b.date.year || a.date.day - b.date.day || Number(a.isNew) - Number(b.isNew),
    );
    let speech = speeches.get(ways[0]!.culture)!;
    for (const { culture, date, event, isNew } of changes) {
      const next = speeches.get(culture)!;
      if (isNew) {
        // Those who come back to a place still know what they called it.
        const known = names.get(id)!.findLast(({ language }) => sinceThen(language, next));
        const old =
          known && wearDown(known.name, sinceThen(known.language, next)!, formsOf(culture));
        const isFree = old && (old === known.name || !taken.has(old)) && old !== nameOf(id);
        const random = streams.open(`names/${id}/${event}`);
        const name = isFree ? old : createName(styles.get(culture)!, kinds, taken, random);
        give(id, culture, name, { date, event });
        speech = next;
        continue;
      }
      // Those who speak a later form of the same language say the name in their own way. Others keep it
      // as it is, which shows who lived there before.
      const sounds = sinceThen(speech.id, next);
      if (!sounds || next === speech) continue;
      const before = nameOf(id);
      const name = wearDown(before, sounds, formsOf(culture));
      if (name !== before && taken.has(name)) continue;
      if (name !== before) give(id, culture, name, { date, event });
      speech = next;
    }
  };

  const placeKinds = new Map(places.map(({ id, kind }) => [id, kind]));
  for (const settlement of settlements) {
    const { id, place, previous, cultures: ways } = settlement;
    const natural = place === undefined ? undefined : placeKinds.get(place);
    const kinds = natural === undefined ? ["settlement"] : [natural, "settlement"];
    add(id, ways[0]!.culture, kinds, previous === undefined ? undefined : nameOf(previous));
    rename(settlement, kinds);
  }

  // Those who first came near a place named it, before they lived there. That was long ago, so the name is
  // in the language that their people spoke when they came to the land.
  const cultureById = new Map(cultures.map((culture) => [culture.id, culture]));
  const rootOf = new Map<string, string>();
  for (const { id, parents } of cultures) rootOf.set(id, rootOf.get(parents[0] ?? "") ?? id);
  const known = events
    .filter(({ type }) => type === "arrival" || type === "founding")
    .map(({ place: { x, y }, participants }) => ({
      x,
      y,
      culture: rootOf.get(participants.find(({ role }) => role === "culture")!.id)!,
    }))
    // Peoples who came later found that everything had a name.
    .filter(({ culture }) => cultureById.get(culture)!.began.year <= 0);
  const nearest = (x: number, y: number) => {
    let best = known[0]!;
    let least = Infinity;
    for (const place of known) {
      const distance = (place.x - x) * (place.x - x) + (place.y - y) * (place.y - y);
      // Of two that are about as near, the earlier one counts.
      if (distance < least * 0.8) {
        least = distance;
        best = place;
      }
    }
    return best.culture;
  };
  for (const { id, kind, centre } of areas) {
    // A basin is known by its river.
    if (kind !== "river-basin") add(id, nearest(centre.x, centre.y), [kind]);
  }
  for (const { id, points } of rivers) {
    const middle = points[Math.floor(points.length / 2)]!;
    if (points[points.length - 1]!.flow >= NAMED_RIVER) {
      add(id, nearest(middle.x, middle.y), ["river"]);
    }
  }
  for (const { id, area, outline } of lakes) {
    const { x, y } = outline[0]![0]!;
    if (area >= NAMED_LAKE) add(id, nearest(x, y), ["lake"]);
  }

  for (const { id, family, people, culture, sex } of persons) {
    if (!names.has(family)) add(family, culture, ["family"]);
    const random = streams.open(`names/${id}`);
    const given = random.pick(styles.get(culture)!.persons[sex]);
    const name = number((nth) => `${given}${nth} ${nameOf(family)}`, taken);
    give(id, culture, name, undefined, people);
  }
  const byId = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  for (const { id, culture, capitals, founded } of realms) {
    const random = streams.open(`names/${id}`);
    const { region, id: capital } = byId.get(capitals[0]!.settlement)!;
    const { forms } = styles.get(culture)!;
    const choices = random
      .shuffle([...(forms["realm"] ?? forms["other"]!)])
      .flatMap((form) => [region, capital].map((base) => join(form, nameOf(base, founded))));
    const free = choices.find((name) => !taken.has(name));
    give(id, culture, free ?? number((nth) => `${choices[0]!}${nth}`, taken));
  }
  /** Names something after something else, as that was called at the time. */
  const nameAfter = (
    id: string,
    culture: string,
    kinds: readonly string[],
    base: string,
    date: HistoryDate,
  ) => {
    const { forms } = styles.get(culture)!;
    const kind = [...kinds, "other"].find((kind) => Object.hasOwn(forms, kind))!;
    const form = streams.open(`names/${id}`).pick(forms[kind]!);
    give(
      id,
      culture,
      number((nth) => `${join(form, nameOf(base, date))}${nth}`, taken),
    );
  };
  // A culture is known by where it began.
  for (const { id, region, beginning, began } of cultures) {
    const { forms } = styles.get(id)!;
    const event = eventById.get(beginning)!;
    const own = event.participants.filter(({ role }) => role === "settlement");
    const shuffled = streams
      .open(`names/${id}`)
      .shuffle([...(forms["culture"] ?? forms["other"]!)]);
    // Where several began, the later ones are known by a settlement of theirs.
    const choices = [region, ...own.map((settlement) => settlement.id)].flatMap((base) =>
      shuffled.map((form) => join(form, nameOf(base, began))),
    );
    const free = choices.find((name) => !taken.has(name));
    give(id, id, free ?? number((nth) => `${choices[0]!}${nth}`, taken));
  }
  // A god has the name that the first who worshipped it gave it.
  const languageOf = (religion: Religion) => {
    const event = eventById.get(religion.beginning)!;
    const ways = event.participants.find(({ role }) => role === "culture")?.id;
    return ways ?? cultureAt(byId.get(religion.holy!)!, religion.began);
  };
  const faiths = new Map(religions.map((religion) => [religion.id, religion]));
  for (const { id, religion } of powers) {
    if (religion !== undefined) add(id, languageOf(faiths.get(religion)!), ["god"]);
  }
  // Those who find an ancient place name it. Nobody knows what its builders called it.
  for (const { id, kind, finding } of ancientSites) {
    if (finding === undefined) continue;
    const { participants } = eventById.get(finding)!;
    const { id: finders } = participants.find(({ role }) => role === "culture")!;
    add(id, finders, [kind, "ancient-site"]);
  }
  for (const religion of religions) {
    const { id, power, region, holy, founder, began } = religion;
    const culture = languageOf(religion);
    const { forms } = styles.get(culture)!;
    const shuffled = streams
      .open(`names/${id}`)
      .shuffle([...(forms["religion"] ?? forms["other"]!)]);
    // The first of a god is named after it. Those that part from it are known by where they began.
    const bases = [power, region, holy, founder].filter((base) => base !== undefined);
    const choices = (religion.parents.length > 0 ? bases.slice(1) : bases).flatMap((base) =>
      shuffled.map((form) => join(form, nameOf(base, began))),
    );
    const free = choices.find((name) => !taken.has(name));
    give(id, culture, free ?? number((nth) => `${choices[0]!}${nth}`, taken));
  }
  // A war is known by the first settlement that was fought over, or by where the two realms met.
  const about = new Map<string, string>();
  for (const { type, place, participants } of events) {
    const war = participants.find(({ role }) => role === "war")?.id;
    if (war === undefined || about.has(war)) continue;
    if (type === "battle") about.set(war, place.region!);
    if (type === "siege") about.set(war, place.settlement!);
  }
  const realmById = new Map(realms.map((realm) => [realm.id, realm]));
  for (const { id, attackers, defenders, began } of wars) {
    const { culture } = realmById.get(attackers[0]!.realm)!;
    const { forms } = styles.get(culture)!;
    const { capitals } = realmById.get(defenders[0]!.realm)!;
    const base = nameOf(about.get(id) ?? capitals[0]!.settlement, began);
    const form = streams.open(`names/${id}`).pick(forms["war"] ?? ["War of {}"]);
    give(
      id,
      culture,
      number((nth) => `${join(form, base)}${nth}`, taken),
    );
  }
  for (const { id, kind, culture } of artifacts) add(id, culture, [kind, "artifact"]);
  for (const { id, kind, purpose, culture, person, of, building, built, settlement } of sites) {
    // Dens in the wild are not named after anything.
    if (purpose === "lair") {
      add(id, culture, [kind, purpose]);
      continue;
    }
    const { place } = eventById.get(building) ?? {};
    const isForWar = purpose === "monument" && wars.some((war) => war.id === of);
    const bases = {
      tomb: [person],
      ruin: [of],
      battlefield: [place?.settlement, place?.region],
      // Those who won a war put it near their own capital.
      monument: isForWar ? [] : [of],
      shrine: [of],
      mine: [],
      "old-road": [],
    }[purpose];
    const base = [...bases, settlement].find((base) => base !== undefined && names.has(base))!;
    nameAfter(id, culture, [kind, purpose === "tomb" ? "grave" : purpose], base, built);
  }
  const waysOf = (settlement: string, date: HistoryDate) => cultureAt(byId.get(settlement)!, date);
  for (const { id, kind, seat, founded, religion } of organisations) {
    if (religion === undefined) continue;
    const culture = waysOf(seat, founded);
    const { forms } = styles.get(culture)!;
    const own = [kind, "organisation", "other"].find((kind) => Object.hasOwn(forms, kind))!;
    const form = streams.open(`names/${id}`).pick(forms[own]!);
    const god = nameOf(faiths.get(religion)!.power);
    const name = join(form.replace("[]", nameOf(seat, founded)), god);
    give(
      id,
      culture,
      number((nth) => `${name}${nth}`, taken),
    );
  }
  const seats = new Map(organisations.map(({ id, seat }) => [id, seat]));
  for (const { id, kind, seat, founded, religion } of organisations) {
    if (religion !== undefined) continue;
    nameAfter(id, waysOf(seat, founded), [kind, "organisation"], seat, founded);
  }
  for (const { id, kind, about, author, written } of accounts) {
    // What is on a wall or only told has no title.
    if (author === undefined) continue;
    nameAfter(id, waysOf(seats.get(author)!, written), [kind], about, written);
  }

  const languages = [...speeches].map(([culture, speech]) => {
    const random = streams.open(`names/samples/${culture}`);
    // Most simple names are in use in a long history, and those are the best examples.
    const make = (kind: string) => {
      const known = new Set<string>();
      while (known.size < SAMPLES)
        known.add(createName(styles.get(culture)!, [kind], known, random));
      return [...known];
    };
    return { ...speech, samples: { settlement: make("settlement"), family: make("family") } };
  });
  return {
    languages,
    at: (year) =>
      [...names].map(([id, all]) => {
        const own = all.filter(({ since }) => !since || since.date.year < year);
        const { name, language, people } = own.at(-1)!;
        const earlier = own.slice(1).map(({ since }, i) => ({
          name: own[i]!.name,
          language: own[i]!.language,
          until: since!.date,
          event: since!.event,
        }));
        return { id, name, language, people, ...(earlier.length > 0 && { earlier }) };
      }),
  };
}

/** The ways of a settlement on a date. */
function cultureAt({ cultures }: Settlement, date: HistoryDate): string {
  return cultures.findLast(({ from }) => !isBefore(date, from))!.culture;
}

/** Changes the sounds of a name, except in words that a form adds, such as `New`. */
function wearDown(name: string, sounds: readonly SoundChange[], forms: NameStyle["forms"]): string {
  const fixed = new Set(
    Object.values(forms)
      .flat()
      .flatMap((form) => form.split(" ").filter((word) => !word.includes("{}"))),
  );
  return name
    .split(" ")
    .map((word) =>
      fixed.has(word) ? word : sounds.reduce((now, one) => changeWord(now, one), word),
    )
    .join(" ");
}

function isBefore(a: HistoryDate, b: HistoryDate): boolean {
  return a.year < b.year || (a.year === b.year && a.day < b.day);
}

/** Adds a number to a name that something else has, as in `Edwin II`. */
function number(write: (nth: string) => string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const name = write(n === 1 ? "" : ` ${toRoman(n)}`);
    if (!taken.has(name)) return name;
  }
}

const NUMERALS = [
  [100, "C"],
  [90, "XC"],
  [50, "L"],
  [40, "XL"],
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
] as const;

function toRoman(number: number): string {
  let text = "";
  for (const [value, letters] of NUMERALS) {
    for (; number >= value; number -= value) text += letters;
  }
  return text;
}

/** Attempts at a simple name before a longer one is made. */
const ATTEMPTS = 40;

/** Makes a name that nothing else has. `base` is the name of the ruin that a settlement stands on. */
export function createName(
  { stems, forms }: NameStyle,
  kinds: readonly string[],
  taken: ReadonlySet<string>,
  random: { pick: <T>(items: readonly T[]) => T },
  base?: string,
): string {
  if (base !== undefined && Object.hasOwn(forms, "renewed")) {
    const name = join(random.pick(forms["renewed"]!), base);
    // The third settlement in one place gets a new name.
    if (!taken.has(name) && !isRenewed(base, forms["renewed"]!)) {
      return name;
    }
  }
  const usable = kinds.filter((kind) => Object.hasOwn(forms, kind));
  const kindForms = usable.length > 0 ? usable.map((kind) => forms[kind]!) : [forms["other"]!];
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const name = join(random.pick(random.pick(kindForms)), random.pick(stems));
    if (!taken.has(name)) return name;
  }
  // Nearly every simple name is taken, so join more and more stems.
  let stem = random.pick(stems);
  for (;;) {
    stem = joinLetters(stem, random.pick(stems).toLowerCase());
    const name = join(random.pick(random.pick(kindForms)), stem);
    if (!taken.has(name)) return name;
  }
}

function isRenewed(name: string, forms: readonly string[]): boolean {
  return forms.some((form) => {
    const [before, after] = form.split("{}") as [string, string];
    return name.startsWith(before) && name.endsWith(after);
  });
}

function join(form: string, stem: string): string {
  const [before, after] = form.split("{}") as [string, string];
  return before + joinLetters(stem, after);
}

/** Joins two parts of a word. A letter that would be doubled is written once. */
function joinLetters(first: string, second: string): string {
  const isDoubled = first.slice(-1).toLowerCase() === second.slice(0, 1);
  return first + (isDoubled ? second.slice(1) : second);
}
