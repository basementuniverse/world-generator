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
import type { HistoryMap } from "./history-map.ts";
import type { Figure, Persons } from "./persons.ts";
import type { Population } from "./population.ts";
import type { System } from "./system.ts";
import { sizeOf, type Town, type Towns } from "./towns.ts";
import type { Travel } from "./travel.ts";

/** How a settlement spreads the influence of its realm. Distances are in km of easy travel. */
const INFLUENCE = {
  /** People at which a settlement has the usual influence. Those on its land count for less. */
  people: 250,
  land: 0.1,
  least: 0.4,
  most: 2.5,
  reach: 75,
  /** Distance from the capital at which a settlement passes on only half of its influence. */
  authority: 180,
  /** Influence over people who are all of another kind, compared with the realm's own. */
  strangers: 0.45,
  /** Influence over a cell that the realm already holds, compared with one that it does not. */
  held: 1.25,
  /** Below this, a cell belongs to nobody. */
  border: 0.06,
};
/** What an independent settlement needs to begin a realm, and its chance of doing so each year. */
const FOUNDING = { people: 170, served: 1800, chance: 0.12 };
/** Influence at which an independent settlement may join a realm, and its chance each year. */
const JOINING = { influence: 0.3, chance: 0.12 };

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
}

/** Every realm, and what each of them holds. */
export class Realms {
  living: Realm[] = [];
  readonly all: Realm[] = [];
  /** The realm that holds each cell of the land, if there is one. */
  readonly holder: (Realm | undefined)[];

  constructor({ land }: HistoryMap) {
    this.holder = new Array<undefined>(land.length).fill(undefined);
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
  crown(realm: Realm, person: Figure, { id, date }: HistoryEvent): void {
    this.depose(realm, date);
    realm.ruler = person;
    person.home = realm.capital;
    realm.record.rulers.push({ person: person.id, from: date, event: id });
  }

  /** Ends the reign of the present ruler. */
  depose({ record: { rulers } }: Realm, date: HistoryDate): void {
    const last = rulers[rulers.length - 1];
    if (last && !last.to) last.to = date;
  }

  moveCapital(realm: Realm, town: Town, { id, date }: HistoryEvent): void {
    realm.capital = town;
    realm.ruler.home = town;
    realm.record.capitals.push({ settlement: town.id, from: date, event: id });
  }

  end(realm: Realm, { id, date }: HistoryEvent): void {
    this.depose(realm, date);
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
    causes: readonly string[],
  ) => Realm;
}

/** Spreads the influence of realms, and lets settlements begin them, join them and bring them to an end. */
export function realmSystem(
  seed: string,
  map: HistoryMap,
  peoples: readonly People[],
  travel: Travel,
  population: Population,
  towns: Towns,
  realms: Realms,
  persons: Persons,
  log: EventLog,
  random: Random,
): System & RealmFounder {
  const cells = map.land.length;
  /** Effort of getting to each cell from a capital, which never changes. */
  const efforts = new Map<number, Float64Array>();
  const best = new Float64Array(cells);
  const own = new Float64Array(cells);
  const next = new Array<Realm | undefined>(cells).fill(undefined);

  const effortsFrom = (cell: number) => {
    let result = efforts.get(cell);
    if (!result) {
      result = new Float64Array(cells).fill(Infinity);
      travel.visit(cell, 1500, (other, effort) => (result![other] = effort));
      efforts.set(cell, result);
    }
    return result;
  };

  /** Share of the people in a cell who are of one kind. Where nobody lives, it counts as half. */
  const shareOf = (p: number, cell: number) => {
    let total = 0;
    for (const values of population.people) total += values[cell]!;
    return total === 0 ? 0.5 : population.people[p]![cell]! / total;
  };

  /** Finds the influence of a realm on every cell. The result is only valid until the next call. */
  const findInfluence = (realm: Realm) => {
    own.fill(0);
    const effort = effortsFrom(realm.capital.cell);
    for (const town of realm.towns) {
      const people = sizeOf(town) + town.served * INFLUENCE.land;
      const weight = Math.max(
        INFLUENCE.least,
        Math.min(INFLUENCE.most, Math.sqrt(people / INFLUENCE.people)),
      );
      const authority = 1 / (1 + effort[town.cell]! / INFLUENCE.authority);
      const reach = INFLUENCE.reach * Math.sqrt(weight);
      travel.visit(town.cell, reach, (cell, distance) => {
        const near = 1 - distance / reach;
        own[cell]! += weight * authority * near * near;
      });
    }
    const { strangers } = INFLUENCE;
    for (let cell = 0; cell < cells; cell++) {
      if (own[cell]! === 0) continue;
      own[cell]! *= strangers + (1 - strangers) * shareOf(realm.people, cell);
    }
    return own;
  };

  /** Decides who holds each cell, and returns the realm with the most influence on each, and how much. */
  const spread = () => {
    best.fill(0);
    next.fill(undefined);
    for (const realm of realms.living) {
      const influence = findInfluence(realm);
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
  };

  const mainPeople = (town: Town) => {
    let main = 0;
    for (let p = 1; p < town.people.length; p++) {
      if (town.people[p]! > town.people[main]!) main = p;
    }
    return main;
  };

  const found: RealmFounder["found"] = (capital, members, season, causes) => {
    const date = dateOf(season);
    const { x, y, region } = capital.record;
    const people = mainPeople(capital);
    const founder = persons.introduce(people, capital, date, `rules from ${capital.id}`);
    const id = createId("realm", seed, { founder: founder.id });
    const event = log.add({
      type: "realm-founding",
      date,
      place: { x, y, region, settlement: capital.id },
      participants: [
        { id, role: "realm" },
        { id: founder.id, role: "founder" },
        { id: capital.id, role: "capital" },
        ...members
          .filter((town) => town !== capital)
          .map((town) => ({ id: town.id, role: "settlement" })),
      ],
      peoples: [peoples[people]!.id],
      causes: [...causes],
      significance: 0.7,
    });
    const realm: Realm = {
      id,
      record: {
        id,
        people: peoples[people]!.id,
        founded: date,
        founding: event.id,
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
    };
    realms.all.push(realm);
    realms.living.push(realm);
    realms.moveCapital(realm, capital, event);
    realms.crown(realm, founder, event);
    for (const town of members) realms.give(town, realm, event);
    return realm;
  };

  /** Lets go of settlements that were abandoned. A realm that has lost all of them is no more. */
  const loseRuins = (season: Season) => {
    const date = dateOf(season);
    for (const realm of realms.living) {
      const lost = realm.towns.filter(({ record }) => record.abandoned);
      if (lost.length === 0) continue;
      realm.towns = realm.towns.filter(({ record }) => !record.abandoned);
      if (!realm.capital.record.abandoned) continue;
      const { x, y, region, abandonment } = realm.capital.record;
      const causes = [abandonment!];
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
        realms.end(realm, event);
        continue;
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
    run: (season) => {
      loseRuins(season);
      // Once a year, after new settlements are founded.
      if (season.number !== 0) return;
      spread();
      for (const town of towns.living) {
        if (town.realm) continue;
        const realm = next[town.cell];
        if (realm && best[town.cell]! >= JOINING.influence) {
          if (random.chance(JOINING.chance)) join(town, realm, season);
        } else if (sizeOf(town) >= FOUNDING.people && town.served >= FOUNDING.served) {
          if (random.chance(FOUNDING.chance)) found(town, [town], season, [town.record.founding]);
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
