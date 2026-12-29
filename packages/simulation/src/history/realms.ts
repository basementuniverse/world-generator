import type {
  HistoryDate,
  HistoryEvent,
  People,
  Realm as RealmRecord,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random } from "../basics/random.ts";
import type { Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Cultures } from "./cultures.ts";
import type { HistoryMap } from "./history-map.ts";
import { type Figure, type Persons, spouseOf } from "./persons.ts";
import type { Population } from "./population.ts";
import type { Relations } from "./relations.ts";
import type { System } from "./system.ts";
import { mainPeople, sizeOf, type Town, type Towns } from "./towns.ts";
import type { Travel } from "./travel.ts";
import { byUnity, NEW } from "./unity.ts";

/** How a settlement spreads the influence of its realm. Distances are in km of easy travel. */
const INFLUENCE = {
  /** People at which a settlement has the usual influence. Those on its land count for less. */
  people: 250,
  land: 0.1,
  least: 0.4,
  most: 2.5,
  reach: 75,
  /** Distance from the capital at which half of its influence is left, in a divided and a united realm. */
  authority: [125, 270],
  /** Influence over people who have nothing in common with the realm, compared with its own. */
  strangers: 0.45,
  /** Influence over a cell that the realm already holds, compared with one that it does not. */
  held: 1.25,
  /** Below this, a cell belongs to nobody. */
  border: 0.06,
  /** How much of its influence a realm keeps under the worst ruler, or a child, and the best one. */
  ruler: { worst: 0.82, best: 1.18 },
} as const;
/** What an independent settlement needs to begin a realm, and its chance of doing so each year. */
const FOUNDING = { people: 120, served: 1200, chance: 0.2 };
/** Influence at which an independent settlement may join a realm, and its chance each year. */
const JOINING = { influence: 0.5, chance: 0.1 };

/** Beyond this, places have nothing to do with each other, in km of easy travel. */
const FARTHEST = 1500;

/** A realm while the history runs. */
export interface Realm {
  id: string;
  record: RealmRecord;
  /** The people who founded it, as a position in the ruleset. */
  people: number;
  capital: Town;
  /** In the order that they came to it. */
  towns: Town[];
  ruler: Figure;
  /** The family of the ruler before this one. */
  formerFamily: string | undefined;
  founding: HistoryEvent;
  /** Everyone who lives in it, at the start of the year. */
  strength: number;
  /** Who leads its army. */
  general: Figure | undefined;
  /** Those who became famous in its wars. */
  heroes: Figure[];
  /** How well it holds together, from 0 to 1. */
  unity: number;
  /** What makes its armies stronger for a time, and the special event that did it. */
  aid?: { times: number; event: HistoryEvent } | undefined;
}

/** Every realm, and what each of them holds. */
export class Realms {
  living: Realm[] = [];
  readonly all: Realm[] = [];
  /** The realm that holds each cell of the land, if there is one. */
  readonly holder: (Realm | undefined)[];

  readonly #persons: Persons;
  readonly #travel: Travel;
  /** Effort of getting to each cell from another, which never changes. */
  readonly #efforts = new Map<number, Float64Array>();

  constructor({ land }: HistoryMap, persons: Persons, travel: Travel) {
    this.#persons = persons;
    this.#travel = travel;
    this.holder = new Array<undefined>(land.length).fill(undefined);
  }

  /** Effort of getting to each cell from one of them, in km of easy travel. */
  effortsFrom(cell: number): Float64Array {
    let result = this.#efforts.get(cell);
    if (!result) {
      result = new Float64Array(this.holder.length).fill(Infinity);
      this.#travel.visit(cell, FARTHEST, (other, effort) => (result![other] = effort));
      this.#efforts.set(cell, result);
    }
    return result;
  }

  /** Gives a settlement to a realm, or makes it independent, because of an event. */
  give(town: Town, realm: Realm | undefined, { id, date }: HistoryEvent): void {
    if (town.realm) town.realm.towns = town.realm.towns.filter((other) => other !== town);
    town.realm = realm;
    town.record.owners.push({ ...(realm && { realm: realm.id }), from: date, event: id });
    if (!realm) return;
    realm.towns.push(town);
    this.holder[town.cell] = realm;
  }

  /** Puts someone in power. */
  crown(realm: Realm, person: Figure, event: HistoryEvent): void {
    const { id, date } = event;
    this.depose(realm, date);
    if (realm.record.rulers.length > 0) realm.formerFamily = realm.ruler.record.family;
    realm.ruler = person;
    this.#persons.appoint(person, "ruler", realm, event);
    const spouse = spouseOf(person);
    if (spouse) spouse.home = realm.capital;
    person.home = realm.capital;
    realm.record.rulers.push({ person: person.id, from: date, event: id });
  }

  /** Ends the reign of the present ruler. */
  depose(realm: Realm, date: HistoryDate): void {
    const { rulers } = realm.record;
    this.#persons.dismiss(realm.ruler, "ruler", realm, date);
    const last = rulers[rulers.length - 1];
    if (last && !last.to) last.to = date;
  }

  moveCapital(realm: Realm, town: Town, { id, date }: HistoryEvent): void {
    realm.capital = town;
    realm.ruler.home = town;
    realm.record.capitals.push({ settlement: town.id, from: date, event: id });
  }

  /** Puts someone in charge of the army, or nobody. */
  entrust(realm: Realm, person: Figure | undefined, event: HistoryEvent): void {
    if (realm.general) this.#persons.dismiss(realm.general, "general", realm, event.date);
    realm.general = person;
    if (person) this.#persons.appoint(person, "general", realm, event);
  }

  end(realm: Realm, event: HistoryEvent): void {
    const { id, date } = event;
    this.depose(realm, date);
    this.entrust(realm, undefined, event);
    realm.record.ended = date;
    realm.record.ending = id;
    this.living = this.living.filter((other) => other !== realm);
    for (let cell = 0; cell < this.holder.length; cell++) {
      if (this.holder[cell] === realm) this.holder[cell] = undefined;
    }
  }
}

/** What is needed to begin a realm. */
export interface RealmFounder {
  found: (
    town: Town,
    /** Settlements that belong to it from the start, with the capital first. */
    towns: readonly Town[],
    season: Season,
    why: {
      causes: readonly string[];
      /** The realm that it breaks away from. */
      parent?: Realm;
      leader?: Figure | undefined;
      outcome?: HistoryEvent["outcome"];
      nudges?: string[];
    },
  ) => Realm;
  /** Moves the capital to the largest settlement that is left, or ends the realm if there is none. */
  relocate: (realm: Realm, season: Season, causes: string[]) => void;
}

/** Spreads the influence of realms, and lets settlements begin them, join them and bring them to an end. */
export function realmSystem(
  seed: string,
  map: HistoryMap,
  peoples: readonly People[],
  travel: Travel,
  population: Population,
  cultures: Cultures,
  towns: Towns,
  realms: Realms,
  relations: Relations,
  persons: Persons,
  log: EventLog,
  random: Random,
): System & RealmFounder {
  const cells = map.land.length;
  const best = new Float64Array(cells);
  const own = new Float64Array(cells);
  const next = new Array<Realm | undefined>(cells).fill(undefined);

  /** Finds the influence of a realm on every cell. The result is only valid until the next call. */
  const findInfluence = (realm: Realm, date: HistoryDate) => {
    own.fill(0);
    const { worst, best } = INFLUENCE.ruler;
    const { ruler } = realm;
    const skill = persons.isAdult(ruler, date) ? ruler.traits.stewardship : 0;
    const effort = realms.effortsFrom(realm.capital.cell);
    const distance = byUnity(realm, INFLUENCE.authority);
    for (const town of realm.towns) {
      const people = sizeOf(town) + town.served * INFLUENCE.land;
      const weight = Math.max(
        INFLUENCE.least,
        Math.min(INFLUENCE.most, Math.sqrt(people / INFLUENCE.people)),
      );
      const authority = (worst + (best - worst) * skill) / (1 + effort[town.cell]! / distance);
      const reach = INFLUENCE.reach * Math.sqrt(weight);
      travel.visitAgain(town.cell, reach, (cell, distance) => {
        const near = 1 - distance / reach;
        own[cell]! += weight * authority * near * near;
      });
    }
    const { strangers } = INFLUENCE;
    for (let cell = 0; cell < cells; cell++) {
      if (own[cell]! === 0) continue;
      own[cell]! *= strangers + (1 - strangers) * cultures.nearnessAt(cell, realm.capital.culture);
    }
    return own;
  };

  /** Decides who holds each cell, and returns the realm with the most influence on each, and how much. */
  const spread = (date: HistoryDate) => {
    best.fill(0);
    next.fill(undefined);
    for (const realm of realms.living) {
      const influence = findInfluence(realm, date);
      for (let cell = 0; cell < cells; cell++) {
        if (map.land[cell] === 0) continue;
        const felt = influence[cell]! * (realms.holder[cell] === realm ? INFLUENCE.held : 1);
        if (felt <= best[cell]!) continue;
        best[cell] = felt;
        next[cell] = realm;
      }
    }
    for (let cell = 0; cell < cells; cell++) {
      realms.holder[cell] = best[cell]! >= INFLUENCE.border ? next[cell] : undefined;
    }
    // Whoever rules a settlement holds the ground that it stands on.
    for (const town of towns.living) realms.holder[town.cell] = town.realm;
    for (const realm of realms.living) {
      realm.strength = realm.towns.reduce((sum, town) => sum + sizeOf(town), 0);
    }
    realms.holder.forEach((realm, cell) => {
      if (realm) for (const values of population.people) realm.strength += values[cell]!;
    });
  };

  const found: RealmFounder["found"] = (capital, members, season, why) => {
    const { causes, parent, leader, outcome = {}, nudges = [] } = why;
    const date = dateOf(season);
    const { x, y, region } = capital.record;
    const people = mainPeople(capital);
    const founder =
      leader ??
      persons.introduce({
        people,
        home: capital,
        date,
        // A settlement can break away more than once.
        why: `rules from ${capital.id} from ${date.year}`,
        hasFamily: true,
        known: ["ambition"],
      });
    const id = createId("realm", seed, { founder: founder.id, capital: capital.id, date });
    const event = log.add({
      type: parent ? "split" : "realm-founding",
      date,
      place: { x, y, region, settlement: capital.id },
      participants: [
        { id, role: "realm" },
        { id: founder.id, role: "founder" },
        { id: capital.id, role: "capital" },
        ...members
          .filter((town) => town !== capital)
          .map((town) => ({ id: town.id, role: "settlement" })),
        ...(parent
          ? [
              { id: parent.id, role: "parent" },
              { id: parent.ruler.id, role: "former-ruler" },
            ]
          : []),
      ],
      peoples: [peoples[people]!.id],
      causes: [...causes],
      outcome,
      nudges,
      significance: 0.7,
    });
    const realm: Realm = {
      id,
      record: {
        id,
        people: peoples[people]!.id,
        culture: capital.culture.id,
        founded: date,
        founding: event.id,
        ...(parent && { parent: parent.id }),
        succession: peoples[people]!.succession,
        rulers: [],
        capitals: [],
        settlements: [],
        sizes: [],
      },
      people,
      capital,
      towns: [],
      ruler: founder,
      formerFamily: undefined,
      founding: event,
      strength: 0,
      general: undefined,
      heroes: [],
      unity: outcome["how"] === "rebellion" ? NEW.rebels : NEW.free,
    };
    realms.all.push(realm);
    realms.living.push(realm);
    realms.moveCapital(realm, capital, event);
    realms.crown(realm, founder, event);
    // Nobody leads the army of one realm and rules another.
    for (const other of realms.living) {
      if (other.general === founder) realms.entrust(other, undefined, event);
    }
    for (const town of members) realms.give(town, realm, event);
    realm.strength = realm.towns.reduce((sum, town) => sum + sizeOf(town) + town.served, 0);
    return realm;
  };

  const relocate: RealmFounder["relocate"] = (realm, season, causes) => {
    const date = dateOf(season);
    const { x, y, region } = realm.capital.record;
    const [largest] = [...realm.towns].sort((a, b) => sizeOf(b) - sizeOf(a));
    if (!largest) {
      const event = log.add({
        type: "realm-end",
        date,
        place: { x, y, region },
        participants: [
          { id: realm.id, role: "realm" },
          { id: realm.ruler.id, role: "ruler" },
        ],
        peoples: [realm.record.people],
        causes,
        outcome: { reason: "deserted", years: season.year - realm.record.founded.year },
        significance: 0.6,
      });
      relations.close(realm, undefined, event);
      realms.end(realm, event);
      return;
    }
    const { record } = largest;
    const event = log.add({
      type: "capital-move",
      date,
      place: { x: record.x, y: record.y, region: record.region, settlement: largest.id },
      participants: [
        { id: realm.id, role: "realm" },
        { id: largest.id, role: "capital" },
        { id: realm.capital.id, role: "former-capital" },
      ],
      peoples: [realm.record.people],
      causes,
      significance: 0.4,
    });
    realms.moveCapital(realm, largest, event);
  };

  /** Lets go of settlements that were abandoned. A realm that has lost all of them is no more. */
  const loseRuins = (season: Season) => {
    for (const realm of realms.living) {
      const lost = realm.towns.filter(({ record }) => record.abandoned);
      if (lost.length === 0) continue;
      realm.towns = realm.towns.filter(({ record }) => !record.abandoned);
      const { abandoned, abandonment } = realm.capital.record;
      if (abandoned) relocate(realm, season, [abandonment!]);
    }
  };

  const join = (town: Town, realm: Realm, season: Season) => {
    const { x, y, region } = town.record;
    const event = log.add({
      type: "joining",
      date: dateOf(season),
      place: { x, y, region, settlement: town.id },
      participants: [
        { id: town.id, role: "settlement" },
        { id: realm.id, role: "realm" },
        { id: realm.ruler.id, role: "ruler" },
      ],
      peoples: [peoples[mainPeople(town)]!.id],
      causes: [realm.record.founding],
      outcome: { people: Math.round(sizeOf(town)) },
      significance: 0.2 + sizeOf(town) / 5000,
    });
    realms.give(town, realm, event);
  };

  return {
    name: "realms",
    found,
    relocate,
    run: (season) => {
      loseRuins(season);
      // Once a year, after new settlements are founded.
      if (season.number !== 0) return;
      spread(dateOf(season));
      for (const town of towns.living) {
        if (town.realm) continue;
        const realm = next[town.cell];
        if (realm && best[town.cell]! >= JOINING.influence) {
          if (random.chance(JOINING.chance)) join(town, realm, season);
        } else if (sizeOf(town) >= FOUNDING.people && town.served >= FOUNDING.served) {
          if (random.chance(FOUNDING.chance))
            found(town, [town], season, { causes: [town.record.founding] });
        }
      }
    },
  };
}

/** Saves how large every realm is at the start of a year. */
export function saveRealmSizes(
  { living, holder }: Realms,
  { land, cellSize }: HistoryMap,
  { people }: Population,
  year: number,
): void {
  const areas = new Map(living.map((realm) => [realm, 0]));
  const counts = new Map(living.map((realm) => [realm, 0]));
  holder.forEach((realm, cell) => {
    if (!realm) return;
    areas.set(realm, areas.get(realm)! + land[cell]!);
    let sum = 0;
    for (const values of people) sum += values[cell]!;
    counts.set(realm, counts.get(realm)! + sum);
  });
  const area = (cellSize * cellSize) / 1e6;
  for (const realm of living) {
    const inTowns = realm.towns.reduce((sum, town) => sum + sizeOf(town), 0);
    realm.record.sizes.push({
      year,
      settlements: realm.towns.length,
      area: Math.round(areas.get(realm)! * area),
      people: Math.round(counts.get(realm)! + inTowns),
      unity: Math.round(realm.unity * 100),
    });
  }
}

/** The finished records of every realm. */
export function finishRealms({ all }: Realms): RealmRecord[] {
  return all.map(({ record, towns }) => ({
    ...record,
    settlements: record.ended ? [] : towns.map(({ id }) => id),
  }));
}
