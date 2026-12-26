import type { HistoryDate, HistoryEvent, People, Person } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random } from "../basics/random.ts";
import { SEASONS, type Season } from "./calendar.ts";
import { dateOf, type EventLog, isBefore } from "./event-log.ts";
import type { Town } from "./towns.ts";

/** The shortest and longest that people live, compared with the age that many reach. */
const SPAN = { least: 0.55, most: 1.2 };
/** Share of the years between growing up and old age in which people have children. */
const FERTILE = 0.45;

/** Someone with a record, while the history runs. */
export interface Figure {
  id: string;
  record: Person;
  /** Their people, as a position in the ruleset. */
  people: number;
  parents: readonly Figure[];
  children: Figure[];
  /** The season in which they die if nothing kills them first, counted from the start of year 0. */
  end: number;
  death: HistoryEvent | undefined;
  /** Where they live. */
  home: Town;
}

/** Where something happens to someone. While their settlement does not exist, only the region is known. */
function placeOf({ id, record }: Town, date: HistoryDate): HistoryEvent["place"] {
  const { x, y, region, founded, abandoned } = record;
  const isThere = !isBefore(date, founded) && !(abandoned && !isBefore(date, abandoned));
  return { x, y, region, ...(isThere && { settlement: id }) };
}

/** Everyone who has a record. */
export class Persons {
  /** In the order that they were first recorded. */
  readonly all: Figure[] = [];
  living: Figure[] = [];
  readonly #seed: string;
  readonly #peoples: readonly People[];
  readonly #daysPerYear: number;
  readonly #log: EventLog;
  readonly #random: Random;

  constructor(
    seed: string,
    peoples: readonly People[],
    daysPerYear: number,
    log: EventLog,
    random: Random,
  ) {
    this.#seed = seed;
    this.#peoples = peoples;
    this.#daysPerYear = daysPerYear;
    this.#log = log;
    this.#random = random;
  }

  /** Whole years since they were born. */
  ageOf({ record: { born } }: Figure, { year, day }: HistoryDate): number {
    return year - born.year - (day < born.day ? 1 : 0);
  }

  isAdult(person: Figure, date: HistoryDate): boolean {
    return this.ageOf(person, date) >= this.#peoples[person.people]!.life.adult;
  }

  /**
   * Records someone who became important as an adult. They may already have children. `why` says what
   * made them important, and must differ for everyone.
   */
  introduce(people: number, home: Town, date: HistoryDate, why: string): Figure {
    const { adult, old } = this.#peoples[people]!.life;
    // Old enough to be trusted, and young enough to have some years left.
    const age = Math.floor(this.#random.range(adult * 1.3, adult + (old - adult) * 0.5));
    const born = this.#earlier(date, age);
    const id = createId("person", this.#seed, { born, why });
    const family = createId("family", this.#seed, { founder: id });
    const person = this.#record(id, people, family, [], born, home, date);
    for (let past = age - adult; past > 0; past--) {
      const then = this.#earlier(date, past);
      if (this.#random.chance(this.#childrenIn(person, then))) this.#bear(person, then, date);
    }
    return person;
  }

  /** Lets someone have a child this season, if they are of the right age and lucky. */
  mayBear(person: Figure, season: Season): void {
    const date = dateOf(season);
    if (this.#random.chance(this.#childrenIn(person, date) / SEASONS)) {
      this.#bear(person, date, date);
    }
  }

  /** Lets those whose time has come die, and calls `onDeath` for each. */
  age(season: Season, onDeath: (person: Figure, death: HistoryEvent) => void): void {
    const now = season.year * SEASONS + season.number;
    const date = dateOf(season);
    for (const person of this.living.filter(({ end }) => end <= now)) {
      const { adult, old } = this.#peoples[person.people]!.life;
      const isOld = this.ageOf(person, date) > adult + (old - adult) * 0.7;
      onDeath(person, this.die(person, date, isOld ? "old-age" : "illness"));
    }
  }

  /** Records a death. */
  die(person: Figure, date: HistoryDate, reason: string): HistoryEvent {
    const event = this.#log.add({
      type: "death",
      date,
      place: placeOf(person.home, date),
      participants: [{ id: person.id, role: "person" }],
      peoples: [person.record.people],
      outcome: { reason, age: this.ageOf(person, date) },
      significance: 0.1,
    });
    person.death = event;
    person.record.died = date;
    person.record.death = event.id;
    this.living = this.living.filter((other) => other !== person);
    return event;
  }

  /** Adds a child, who was born on a date that can be in the past. */
  #bear(parent: Figure, born: HistoryDate, now: HistoryDate): void {
    const { record, people, home } = parent;
    const id = createId("person", this.#seed, { born, parent: parent.id });
    const child = this.#record(id, people, record.family, [parent], born, home, now);
    parent.children.push(child);
  }

  #record(
    id: string,
    people: number,
    family: string,
    parents: readonly Figure[],
    born: HistoryDate,
    home: Town,
    now: HistoryDate,
  ): Figure {
    const { id: name, life } = this.#peoples[people]!;
    const place = placeOf(home, born);
    // Nothing is recorded from before the history began.
    const birth =
      born.year >= 0
        ? this.#log.recall({
            type: "birth",
            date: born,
            place,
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
      life.old * this.#random.range(SPAN.least, SPAN.most),
      now.year - born.year + this.#random.range(1, life.adult),
    );
    const person: Figure = {
      id,
      record: {
        id,
        people: name,
        sex: this.#random.chance(0.5) ? "female" : "male",
        family,
        parents: parents.map((parent) => parent.id),
        born,
        ...(birth && { birth: birth.id }),
      },
      people,
      parents,
      children: [],
      end: Math.floor((born.year + years) * SEASONS),
      death: undefined,
      home,
    };
    this.all.push(person);
    this.living.push(person);
    return person;
  }

  /** Children that someone has in a year at their age, on average. */
  #childrenIn(person: Figure, date: HistoryDate): number {
    const { adult, old, children } = this.#peoples[person.people]!.life;
    const years = (old - adult) * FERTILE;
    const since = this.ageOf(person, date) - adult;
    return since >= 0 && since < years ? children / years : 0;
  }

  #earlier({ year }: HistoryDate, years: number): HistoryDate {
    const number = this.#random.integer(0, SEASONS - 1);
    return { year: year - years - 1, day: (number * this.#daysPerYear) / SEASONS };
  }
}
