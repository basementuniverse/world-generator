import type { NamedThing, NameStyle, Ruleset } from "@world-generator/schemas";
import type { RandomStreams } from "../basics/random.ts";
import type { History } from "../history/history.ts";
import type { Legacy } from "../legacy/legacy.ts";
import type { Land } from "../land/land.ts";

/** Rivers with less water at their end, in cubic metres a second, have no name. */
const NAMED_RIVER = 20;
/** Smaller lakes have no name, in square metres. */
const NAMED_LAKE = 2e7;

/**
 * Names every settlement, culture, realm, war, artifact, site, organisation, account and person with a record, and the land around them. A name depends only on the thing itself, unless
 * something else already has it, so one more settlement does not rename the others.
 */
export function createNames(
  { peoples }: Ruleset,
  { areas, rivers, lakes, places }: Land,
  { events, settlements, cultures, realms, persons, wars, artifacts }: History,
  { sites, organisations, accounts }: Legacy,
  streams: RandomStreams,
): NamedThing[] {
  if (peoples.length === 0) return [];
  const styles = new Map(peoples.map(({ id, names }) => [id, names]));
  const taken = new Set<string>();
  const result: NamedThing[] = [];
  const names = new Map<string, string>();
  const add = (id: string, people: string, kinds: readonly string[], base?: string) => {
    give(
      id,
      people,
      createName(styles.get(people)!, kinds, taken, streams.open(`names/${id}`), base),
    );
  };
  const give = (id: string, people: string, name: string) => {
    taken.add(name);
    names.set(id, name);
    result.push({ id, name, people });
  };

  const placeKinds = new Map(places.map(({ id, kind }) => [id, kind]));
  const founders = new Map(
    events
      .filter(({ type }) => type === "founding")
      .map(({ place, peoples: [first] }) => [place.settlement!, first!]),
  );
  for (const { id, place, previous } of settlements) {
    const natural = place === undefined ? undefined : placeKinds.get(place);
    const kinds = natural === undefined ? ["settlement"] : [natural, "settlement"];
    add(id, founders.get(id)!, kinds, previous === undefined ? undefined : names.get(previous));
  }

  // The people who first came near a place named it.
  const known = events
    .filter(({ type }) => type === "arrival" || type === "founding")
    .map(({ place: { x, y }, peoples: [people], date }) => ({ x, y, people: people!, date }));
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
    return best.people;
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

  for (const { id, family, people, sex } of persons) {
    if (!names.has(family)) add(family, people, ["family"]);
    const random = streams.open(`names/${id}`);
    const given = random.pick(styles.get(people)!.persons[sex]);
    give(
      id,
      people,
      number((nth) => `${given}${nth} ${names.get(family)!}`, taken),
    );
  }
  const byId = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  for (const { id, people, capitals } of realms) {
    const random = streams.open(`names/${id}`);
    const { region, id: capital } = byId.get(capitals[0]!.settlement)!;
    const { forms } = styles.get(people)!;
    const choices = random
      .shuffle([...(forms["realm"] ?? forms["other"]!)])
      .flatMap((form) => [region, capital].map((base) => join(form, names.get(base)!)));
    const free = choices.find((name) => !taken.has(name));
    give(id, people, free ?? number((nth) => `${choices[0]!}${nth}`, taken));
  }
  /** Names something after something else. */
  const nameAfter = (id: string, people: string, kinds: readonly string[], base: string) => {
    const { forms } = styles.get(people)!;
    const kind = [...kinds, "other"].find((kind) => Object.hasOwn(forms, kind))!;
    const form = streams.open(`names/${id}`).pick(forms[kind]!);
    give(
      id,
      people,
      number((nth) => `${join(form, names.get(base)!)}${nth}`, taken),
    );
  };
  // A culture is known by where it began.
  for (const { id, people, region, beginning } of cultures) {
    const { forms } = styles.get(people)!;
    const event = events.find((other) => other.id === beginning)!;
    const own = event.participants.filter(({ role }) => role === "settlement");
    const shuffled = streams
      .open(`names/${id}`)
      .shuffle([...(forms["culture"] ?? forms["other"]!)]);
    // Where several began, the later ones are known by a settlement of theirs.
    const choices = [region, ...own.map((settlement) => settlement.id)].flatMap((base) =>
      shuffled.map((form) => join(form, names.get(base)!)),
    );
    const free = choices.find((name) => !taken.has(name));
    give(id, people, free ?? number((nth) => `${choices[0]!}${nth}`, taken));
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
  for (const { id, attackers, defenders } of wars) {
    const { people } = realmById.get(attackers[0]!.realm)!;
    const { forms } = styles.get(people)!;
    const { capitals } = realmById.get(defenders[0]!.realm)!;
    const base = names.get(about.get(id) ?? capitals[0]!.settlement)!;
    const form = streams.open(`names/${id}`).pick(forms["war"] ?? ["War of {}"]);
    give(
      id,
      people,
      number((nth) => `${join(form, base)}${nth}`, taken),
    );
  }
  for (const { id, kind, people } of artifacts) add(id, people, [kind, "artifact"]);
  for (const { id, kind, people, person } of sites) nameAfter(id, people, [kind, "grave"], person);
  for (const { id, kind, people, seat } of organisations) {
    nameAfter(id, people, [kind, "organisation"], seat);
  }
  for (const { id, kind, people, about } of accounts) nameAfter(id, people, [kind], about);
  return result;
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
