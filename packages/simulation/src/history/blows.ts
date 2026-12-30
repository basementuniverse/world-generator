import type { DeathReason, HistoryEvent } from "@world-generator/schemas";
import { Random } from "../basics/random.ts";
import type { Season } from "./calendar.ts";
import { dateOf } from "./event-log.ts";
import type { Persons } from "./persons.ts";
import type { Population } from "./population.ts";
import type { Realms } from "./realms.ts";
import type { Successions } from "./rulers.ts";
import type { Town } from "./towns.ts";

/** Years in which people still speak of a disaster or a disease that killed many of them. */
const REMEMBERED = 10;
/** Least share of the people in a settlement who must die for that. */
const HEAVY = 0.05;

/** What disasters and diseases do to people. */
export class Blows {
  readonly #population: Population;
  readonly #persons: Persons;
  readonly #realms: Realms;
  readonly #successions: Successions;

  constructor(population: Population, persons: Persons, realms: Realms, successions: Successions) {
    this.#population = population;
    this.#persons = persons;
    this.#realms = realms;
    this.#successions = successions;
  }

  /** Kills a share of the people in a settlement, who can include its ruler, and returns how many. */
  strikeTown(
    town: Town,
    share: number,
    event: HistoryEvent,
    season: Season,
    how: DeathReason,
  ): number {
    let deaths = 0;
    for (let p = 0; p < town.people.length; p++) {
      const dying = town.people[p]! * share;
      town.people[p]! -= dying;
      deaths += dying;
    }
    if (share >= HEAVY) town.blow = { event, share };
    for (const person of this.#persons.living.filter(({ home }) => home === town)) {
      // Whether somebody dies never depends on who else lives there.
      const luck = new Random(`${event.id}/${person.record.id}`);
      if (person.death || person.record.undying || !luck.chance(share)) continue;
      const death = this.#persons.die(person, dateOf(season), how, [event.id]);
      const realm = this.#realms.living.find(({ ruler }) => ruler === person);
      if (realm) this.#successions.succeed(realm, season, death);
    }
    return deaths;
  }

  /** Kills a share of the people on the land, and returns how many. */
  strikeLand(cell: number, share: number): number {
    let deaths = 0;
    for (const values of this.#population.people) {
      const dying = values[cell]! * share;
      values[cell]! -= dying;
      deaths += dying;
    }
    return deaths;
  }
}

/** The last disaster or disease that people in a settlement still speak of. */
export function blowAt({ blow }: Town, year: number): HistoryEvent | undefined {
  return blow && blow.event.date.year >= year - REMEMBERED ? blow.event : undefined;
}
