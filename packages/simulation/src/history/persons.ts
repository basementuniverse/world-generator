import {
  type DeathReason,
  type HistoryDate,
  type HistoryEvent,
  type Manner,
  type Person,
  type Ruleset,
  type Traits,
  traitNames,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random } from "../basics/random.ts";
import { SEASONS, type Season } from "./calendar.ts";
import { dateOf, type EventLog, isBefore, type NewEvent } from "./event-log.ts";
import type { Realm } from "./realms.ts";
import type { Town } from "./towns.ts";

/** The shortest and longest that people live, compared with the age that many reach. */
const SPAN = { least: 0.55, most: 1.2 };
/** Share of the years between growing up and old age in which people have children. */
const FERTILE = 0.45;
/** Chance each year that someone who could marry does so. */
const MARRIAGE = 0.2;
/** How far traits differ from what is usual, and how much of the parents' own difference is passed on. */
const TRAITS = { spread: 0.42, inherited: 0.5 };

/** The least that someone has of a trait that they are known for. */
const KNOWN = 0.55;

/** Someone with a record, while the history runs. */
export interface Figure {
  id: string;
  record: Person;
  /** Their people, as a position in the ruleset. */
  people: number;
  traits: Traits;
  /** The one whose family they belong to comes first. */
  parents: readonly Figure[];
  /** Everyone they married, in order. */
  spouses: Figure[];
  /** Whether they moved into the family of the one they married last, which their children belong to. */
  isGuest: boolean;
  children: Figure[];
  /** The season in which they die if nothing kills them first, counted from the start of year 0. */
  end: number;
  death: HistoryEvent | undefined;
  /** Traits that everyone who is important for the same reason has, so that they say little. */
  known: readonly (keyof Traits)[];
  /** Where they live. */
  home: Town;
}

export interface Newcomer {
  people: number;
  home: Town;
  date: HistoryDate;
  /** What made them important. It must differ for everyone. */
  why: string;
  /** Whether their husband, wife and children matter too. */
  hasFamily?: boolean;
  /** Traits that they are important for, so that they have a good deal of them. */
  known?: readonly (keyof Traits)[];
  /** Youngest and oldest age, as shares of the years between growing up and old age. */
  age?: { least: number; most: number };
  sex?: Person["sex"];
}

/** Where something happens to someone. While their settlement does not exist, only the region is known. */
function placeOf({ id, record }: Town, date: HistoryDate): HistoryEvent["place"] {
  const { x, y, region, founded, abandoned } = record;
  const isThere = !isBefore(date, founded) && !(abandoned && !isBefore(date, abandoned));
  return { x, y, region, ...(isThere && { settlement: id }) };
}

/** The living husband or wife of someone. */
export function spouseOf({ spouses }: Figure): Figure | undefined {
  const last = spouses[spouses.length - 1];
  return last?.death ? undefined : last;
}

/** Everyone who has a record. */
export class Persons {
  /** In the order that they were first recorded. */
  readonly all: Figure[] = [];
  readonly byId = new Map<string, Figure>();
  living: Figure[] = [];
  readonly #seed: string;
  readonly #ruleset: Ruleset;
  readonly #daysPerYear: number;
  readonly #log: EventLog;
  readonly #random: Random;

  constructor(seed: string, ruleset: Ruleset, daysPerYear: number, log: EventLog, random: Random) {
    this.#seed = seed;
    this.#ruleset = ruleset;
    this.#daysPerYear = daysPerYear;
    this.#log = log;
    this.#random = random;
  }

  /** Whole years since they were born. */
  ageOf({ record: { born } }: Figure, { year, day }: HistoryDate): number {
    return year - born.year - (day < born.day ? 1 : 0);
  }

  isAdult(person: Figure, date: HistoryDate): boolean {
    return this.ageOf(person, date) >= this.#lifeOf(person).adult;
  }

  isOld(person: Figure, date: HistoryDate): boolean {
    const { adult, old } = this.#lifeOf(person);
    return this.ageOf(person, date) > adult + (old - adult) * 0.7;
  }

  /** Records someone who became important as an adult. */
  introduce(newcomer: Newcomer, random = this.#random): Figure {
    const { people, home, date, why, hasFamily = false, known = [], sex } = newcomer;
    const { least, most } = newcomer.age ?? { least: 0.15, most: 0.5 };
    const { adult, old } = this.#ruleset.peoples[people]!.life;
    const age = Math.floor(
      random.range(adult + (old - adult) * least, adult + (old - adult) * most),
    );
    const born = this.#earlier(date, age, random);
    const id = createId("person", this.#seed, { born, why });
    const person = this.#record({ id, people, parents: [], born, home, now: date, sex }, random);
    person.known = known;
    for (const trait of known) {
      // They would not be known for it otherwise.
      person.traits[trait] = toShare(KNOWN + (1 - KNOWN) * person.traits[trait]);
    }
    if (!hasFamily) return person;
    for (let past = age - adult; past > 0; past--) {
      const then = this.#earlier(date, past);
      if (!spouseOf(person)) {
        if (this.#random.chance(MARRIAGE)) this.#findSpouse(person, then, date);
      } else if (this.#random.chance(this.#childrenIn(person, then))) {
        this.#bear(person, then, date);
      }
    }
    return person;
  }

  /** Whether someone could marry now. */
  isFree(person: Figure, date: HistoryDate): boolean {
    return !person.death && !spouseOf(person) && this.#childrenIn(person, date) > 0;
  }

  /** Lets someone marry or have a child this season, if they are of the right age and lucky. */
  liveOn(person: Figure, season: Season): void {
    const date = dateOf(season);
    if (this.isFree(person, date)) {
      if (this.#random.chance(MARRIAGE / SEASONS)) this.#findSpouse(person, date, date);
    } else if (
      spouseOf(person) &&
      !person.isGuest &&
      this.#random.chance(this.#childrenIn(person, date) / SEASONS)
    ) {
      this.#bear(person, date, date);
    }
  }

  /** Marries two people, of whom the second joins the family of the first, on a date that can be in the past. */
  marry(
    person: Figure,
    spouse: Figure,
    date: HistoryDate,
    {
      realms = [],
      causes = [],
      isPast = false,
    }: { realms?: Realm[]; causes?: string[]; isPast?: boolean } = {},
  ): HistoryEvent | undefined {
    const event: NewEvent = {
      type: "marriage",
      date,
      place: placeOf(person.home, date),
      participants: [
        { id: person.id, role: "spouse" },
        { id: spouse.id, role: "spouse" },
        ...realms.map(({ id }) => ({ id, role: "realm" })),
      ],
      peoples: [...new Set([person.record.people, spouse.record.people])],
      causes,
      significance: realms.length > 1 ? 0.35 : 0.05,
    };
    const added =
      date.year < 0 ? undefined : isPast ? this.#log.recall(event) : this.#log.add(event);
    for (const [one, other] of [
      [person, spouse],
      [spouse, person],
    ] as const) {
      one.spouses.push(other);
      one.record.spouses.push({ person: other.id, from: date, ...(added && { event: added.id }) });
    }
    person.isGuest = false;
    spouse.isGuest = true;
    spouse.home = person.home;
    return added;
  }

  /** Lets those whose time has come die, and calls `onDeath` for each. */
  age(season: Season, onDeath: (person: Figure, death: HistoryEvent) => void): void {
    const now = season.year * SEASONS + season.number;
    const date = dateOf(season);
    for (const person of this.living.filter(({ end }) => end <= now)) {
      onDeath(person, this.die(person, date, this.isOld(person, date) ? "old-age" : "illness"));
    }
  }

  /** Records a death. */
  die(
    person: Figure,
    date: HistoryDate,
    reason: DeathReason,
    causes: string[] = [],
    place = placeOf(person.home, date),
  ): HistoryEvent {
    const held = person.record.offices.some(({ office }) => office === "ruler");
    const event = this.#log.add({
      type: "death",
      date,
      place,
      participants: [{ id: person.id, role: "person" }],
      peoples: [person.record.people],
      causes,
      outcome: { reason, age: this.ageOf(person, date) },
      significance: (held ? 0.2 : 0.08) + (causes.length > 0 ? 0.15 : 0),
    });
    person.death = event;
    person.record.died = date;
    person.record.death = event.id;
    for (const office of person.record.offices) office.to ??= date;
    this.living = this.living.filter((other) => other !== person);
    return event;
  }

  /** Gives someone an office, and finds how they go about it. */
  appoint(person: Figure, office: "ruler" | "general", realm: Realm, event: HistoryEvent): void {
    const { offices, manner } = person.record;
    const isFirst = !offices.some((held) => held.office === office);
    offices.push({ office, realm: realm.id, from: event.date, event: event.id });
    const kind = office === "ruler" ? "ruling" : "fighting";
    if (!isFirst) return;
    const found = this.#findManner(person, kind);
    // A hero already fights in their own way.
    manner[kind] ??= found;
  }

  /** Finds how someone fights who never led an army. */
  learnToFight(person: Figure, random: Random): void {
    person.record.manner.fighting ??= this.#findManner(person, "fighting", random);
  }

  /** Where someone lives, or lived. */
  homeOf({ home }: Figure, date: HistoryDate): HistoryEvent["place"] {
    return placeOf(home, date);
  }

  /** Lets someone die and come back at once as somebody else, whom nothing kills as long as they rule. */
  returnToLife(person: Figure, { id, date }: HistoryEvent, changed: Partial<Traits>): void {
    person.record.undying = { from: date, event: id };
    person.end = Infinity;
    Object.assign(person.traits, changed);
  }

  /** Takes an office from someone. */
  dismiss(person: Figure, office: "ruler" | "general", realm: Realm, date: HistoryDate): void {
    for (const held of person.record.offices) {
      if (held.office === office && held.realm === realm.id) held.to ??= date;
    }
  }

  #findManner({ traits, known, home }: Figure, kind: Manner["of"], random = this.#random): string {
    const choices = this.#ruleset.manners.filter((manner) => manner.of === kind);
    const { fights } = home.culture.record;
    return random.pickWeighted(choices, ({ id, trait, when }) => {
      const value = traits[trait];
      // Every general knows about war, so only what goes beyond that sets one apart.
      const own = known.includes(trait) ? Math.max(0, (value - KNOWN) / (1 - KNOWN)) : value;
      const strength = when === "high" ? own : 1 - value;
      const cube = strength * strength * strength;
      // How they rule nearly always stands out. How they fight, they also learn from others.
      return kind === "ruling" ? 0.0001 + cube * cube : (0.01 + cube) * (fights[id] ?? 1);
    }).id;
  }

  #lifeOf({ people }: Figure) {
    return this.#ruleset.peoples[people]!.life;
  }

  /** Someone whose family does not matter, of about the same age. */
  #findSpouse(person: Figure, date: HistoryDate, now: HistoryDate): void {
    const { adult, old } = this.#lifeOf(person);
    const age = Math.max(
      adult,
      this.ageOf(person, date) + this.#random.range(-0.1, 0.05) * (old - adult),
    );
    const born = this.#earlier(date, Math.floor(age));
    const spouse = this.#record({
      id: createId("person", this.#seed, { born, marries: person.id, date }),
      people: person.people,
      parents: [],
      born,
      home: person.home,
      now,
      sex: person.record.sex === "female" ? "male" : "female",
    });
    this.marry(person, spouse, date, { isPast: isBefore(date, now) });
  }

  /** Adds a child, who was born on a date that can be in the past. */
  #bear(parent: Figure, born: HistoryDate, now: HistoryDate): void {
    const { people, home } = parent;
    const id = createId("person", this.#seed, { born, parent: parent.id });
    const parents = [parent, spouseOf(parent)!];
    const child = this.#record({ id, people, parents, born, home, now });
    for (const other of parents) other.children.push(child);
  }

  #record(
    {
      id,
      people,
      parents,
      born,
      home,
      now,
      sex,
    }: Pick<Figure, "id" | "people" | "parents" | "home"> & {
      born: HistoryDate;
      now: HistoryDate;
      sex?: Person["sex"] | undefined;
    },
    random = this.#random,
  ): Figure {
    const { id: name, life, temperament } = this.#ruleset.peoples[people]!;
    // Nothing is recorded from before the history began.
    const birth =
      born.year >= 0
        ? this.#log.recall({
            type: "birth",
            date: born,
            place: placeOf(home, born),
            participants: [
              { id, role: "child" },
              ...parents.map((parent) => ({ id: parent.id, role: "parent" })),
            ],
            peoples: [name],
            significance: 0.05,
          })
        : undefined;
    // They must still be alive now.
    const years = Math.max(
      life.old * random.range(SPAN.least, SPAN.most),
      now.year - born.year + random.range(1, life.adult),
    );
    const traits = { ...temperament };
    const { nature } = home.culture;
    for (const trait of traitNames) {
      const others = parents.reduce((sum, parent) => sum + parent.traits[trait] - 0.5, 0);
      const inherited = parents.length > 0 ? (others / parents.length) * TRAITS.inherited : 0;
      const own = (random.float() + random.float() - 1) * TRAITS.spread;
      traits[trait] = toShare(temperament[trait] + nature[trait] + inherited + own);
    }
    const person: Figure = {
      id,
      record: {
        id,
        people: name,
        culture: home.culture.id,
        religion: home.religion.id,
        sex: sex ?? (random.chance(0.5) ? "female" : "male"),
        family: parents[0]?.record.family ?? createId("family", this.#seed, { founder: id }),
        parents: parents.map((parent) => parent.id),
        traits,
        manner: {},
        spouses: [],
        offices: [],
        born,
        ...(birth && { birth: birth.id }),
      },
      people,
      traits,
      parents,
      spouses: [],
      isGuest: false,
      children: [],
      end: Math.floor((born.year + years) * SEASONS),
      death: undefined,
      known: [],
      home,
    };
    this.all.push(person);
    this.byId.set(id, person);
    this.living.push(person);
    return person;
  }

  /** Children that someone has in a year at their age, on average. */
  #childrenIn(person: Figure, date: HistoryDate): number {
    if (person.record.undying) return 0;
    const { adult, old, children } = this.#lifeOf(person);
    const years = (old - adult) * FERTILE;
    const since = this.ageOf(person, date) - adult;
    return since >= 0 && since < years ? (children / years) * 1.3 : 0;
  }

  #earlier({ year }: HistoryDate, years: number, random = this.#random): HistoryDate {
    const number = random.integer(0, SEASONS - 1);
    return { year: year - years - 1, day: (number * this.#daysPerYear) / SEASONS };
  }
}

function toShare(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 100) / 100;
}
