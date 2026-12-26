import type { HistoryDate, HistoryEvent, People, Settlement } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { log as ln } from "../basics/math.ts";
import { SEASONS, type Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Troubles } from "./famine.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Market, Population } from "./population.ts";
import type { System } from "./system.ts";
import type { Travel } from "./travel.ts";

/** Distances are in km of easy travel. */
const FOUNDING = {
  /** Those who live this near can gather in one place, and how many of them it takes. Good sites
   * attract people, and need fewer. */
  gather: 24,
  people: 900,
  /** Least distance from another settlement. */
  apart: 36,
  /** How much a perfect site counts for, compared with an ordinary one. */
  site: 1,
  /** Share of those around who come to live in the new settlement. */
  share: 0.1,
  /** Years for which people avoid a place that was abandoned. */
  avoided: 25,
};
/** Farthest that people carry food to a settlement of 1,000, in km of easy travel. */
const MARKET_REACH = 60;
/** The most of their food that farmers sell. */
const SOLD = 0.12;
/** People in a settlement who find work by serving each person on the land around it. */
const WORK = 0.075;
/** Food that a settlement keeps, in years, and the share of it that spoils each season. */
const STORE = { wanted: 0.4, most: 0.75, spoils: 0.05 };
/** The largest changes in a year, as shares of the settlement. */
const CHANGE = { grows: 0.06, shrinks: 0.05 };
/** Share of people without any food who die, and who leave, each season. */
const HUNGER = { dies: 0.1, leaves: 0.2 };
/** A settlement with fewer people than this is abandoned. */
const ABANDONED = 30;

/** A settlement while the history runs. */
export interface Town {
  id: string;
  cell: number;
  record: Settlement;
  /** How many of each people live in it, in the order of the ruleset. */
  people: Float64Array;
  /** Food in store. A person eats 1 in a year. */
  food: number;
  /** People on the land who bring their food here. */
  served: number;
  /** People that it has work for. */
  work: number;
  /** Share of the food that was missing in the last season. */
  hunger: number;
  /** People who died of hunger or left because of it, and who left for lack of work. */
  losses: { hunger: number; work: number };
}

export interface Towns {
  /** Settlements that people live in, in the order that they were founded. */
  living: Town[];
  /** Every settlement that there ever was, in the same order. */
  all: Town[];
  /** The settlement that each cell sells its food to, if there is one near enough. */
  market: (Town | undefined)[];
}

export function createTowns({ land }: HistoryMap): Towns {
  return { living: [], all: [], market: new Array<undefined>(land.length).fill(undefined) };
}

export function sizeOf({ people }: Town): number {
  let sum = 0;
  for (let p = 0; p < people.length; p++) sum += people[p]!;
  return sum;
}

/** Founds settlements where enough people gather, and lets them grow, shrink and fall into ruin. */
export function settlementSystem(
  seed: string,
  map: HistoryMap,
  peoples: readonly People[],
  travel: Travel,
  market: Market,
  population: Population,
  troubles: Troubles,
  towns: Towns,
  log: EventLog,
): System {
  const { people, food } = population;
  /** What each cell could sell in a year. */
  const offered = new Float64Array(map.land.length);
  /** How far each cell seems to be from its settlement. Larger ones seem nearer. */
  const effort = new Float64Array(map.land.length).fill(Infinity);
  const ruins = new Map<number, Town>();
  const landPeople = (cell: number) => {
    let sum = 0;
    for (const values of people) sum += values[cell]!;
    return sum;
  };

  /** Gives each cell the settlement that is best to sell to. Larger ones draw people from farther. */
  const divideLand = () => {
    towns.market.fill(undefined);
    effort.fill(Infinity);
    for (const town of towns.living) {
      const pull = Math.max(0.4, 1 + 0.25 * ln(Math.max(1, sizeOf(town)) / 1000));
      travel.visit(town.cell, MARKET_REACH * pull, (cell, distance) => {
        const felt = distance / pull;
        if (map.land[cell] === 0 || felt >= effort[cell]!) return;
        effort[cell] = felt;
        towns.market[cell] = town;
      });
    }
  };

  /** Decides how much food each cell sells, from what its settlement needs. */
  const setShares = () => {
    const supply = new Map<Town, number>();
    for (const town of towns.living) town.served = 0;
    for (let cell = 0; cell < offered.length; cell++) {
      const town = towns.market[cell];
      if (!town) continue;
      const count = landPeople(cell);
      town.served += count;
      // People feed little more than themselves, so this is close to what they grow.
      offered[cell] = count * SOLD;
      supply.set(town, (supply.get(town) ?? 0) + offered[cell]!);
    }
    for (const town of towns.living) town.work = town.served * WORK;
    for (let cell = 0; cell < offered.length; cell++) {
      const town = towns.market[cell];
      if (!town) {
        market.share[cell] = 0;
        continue;
      }
      const size = sizeOf(town);
      const wanted = size * (1.1 + STORE.wanted) - town.food;
      const available = supply.get(town)!;
      market.share[cell] = available > 0 ? SOLD * Math.max(0, Math.min(1, wanted / available)) : 0;
    }
  };

  /** Moves people from a settlement to the land that it stands on. */
  const leave = (town: Town, share: number) => {
    for (let p = 0; p < people.length; p++) {
      const count = town.people[p]! * share;
      town.people[p]! -= count;
      people[p]![town.cell]! += count;
    }
  };

  /** Brings people from the land around a settlement to live in it. */
  const attract = (town: Town, count: number, cells: readonly number[]) => {
    let total = 0;
    for (const cell of cells) total += landPeople(cell);
    if (total === 0) return;
    const share = Math.min(0.5, count / total);
    for (const cell of cells) {
      for (let p = 0; p < people.length; p++) {
        const moving = people[p]![cell]! * share;
        people[p]![cell]! -= moving;
        town.people[p]! += moving;
      }
    }
  };

  const eat = (town: Town) => {
    const size = sizeOf(town);
    const need = size / SEASONS;
    const available = town.food * (1 - STORE.spoils);
    const missing = Math.max(0, 1 - available / need);
    town.food = Math.min(size * STORE.most, Math.max(0, available - need));
    town.hunger = missing;
    if (missing === 0) return;
    const dying = missing * HUNGER.dies;
    population.starved[town.cell]! += size * dying;
    for (let p = 0; p < people.length; p++) town.people[p]! *= 1 - dying;
    leave(town, missing * HUNGER.leaves);
    town.losses.hunger += size - sizeOf(town);
  };

  /** Lets a settlement grow or shrink toward the number of people that it has work and food for. */
  const resize = (town: Town, cells: readonly number[]) => {
    const size = sizeOf(town);
    const goal = Math.min(town.work, town.served * SOLD);
    if (goal > size) attract(town, Math.min(goal - size, size * CHANGE.grows + 10), cells);
    else if (goal < size) {
      const leaving = Math.min(size - goal, size * CHANGE.shrinks + 2);
      leave(town, leaving / size);
      town.losses.work += leaving;
    }
    // Old losses matter less than recent ones.
    town.losses.hunger *= 0.95;
    town.losses.work *= 0.95;
  };

  const mainPeoples = ({ people: own }: Town) =>
    peoples
      .map(({ id }, p) => ({ id, count: own[p]! }))
      .filter(({ count }) => count >= 1)
      .sort((a, b) => b.count - a.count)
      .map(({ id }) => id);

  const abandon = (town: Town, season: Season) => {
    const date = dateOf(season);
    const { record, cell } = town;
    const famine = troubles.famineAt(cell, season.year);
    const isHungry = town.losses.hunger > town.losses.work;
    const rival = isHungry ? undefined : towns.market[cell];
    const event = log.add({
      type: "abandonment",
      date,
      place: { x: record.x, y: record.y, region: record.region, settlement: town.id },
      participants: [
        { id: town.id, role: "settlement" },
        // Those who leave for lack of work often lost it to a larger neighbour.
        ...(rival && rival !== town ? [{ id: rival.id, role: "rival" }] : []),
      ],
      peoples: mainPeoples(town),
      causes: isHungry && famine && isAfter(famine, record.founded) ? [famine.id] : [],
      outcome: { reason: isHungry ? "hunger" : "no-work", peak: record.peak.population },
      significance: 0.15 + record.peak.population / 2500,
    });
    leave(town, 1);
    food[cell]! += town.food;
    town.food = 0;
    record.abandoned = date;
    record.abandonment = event.id;
    ruins.set(cell, town);
  };

  const found = (season: Season) => {
    const candidates: { cell: number; score: number }[] = [];
    for (let cell = 0; cell < map.land.length; cell++) {
      const site = map.sites[cell];
      if (!site || landPeople(cell) === 0) continue;
      const ruin = ruins.get(cell);
      if (ruin && season.year - ruin.record.abandoned!.year < FOUNDING.avoided) continue;
      let gathered = 0;
      travel.visit(cell, FOUNDING.gather, (other, distance) => {
        // Those who already have a settlement nearer to them stay with it.
        if (distance < effort[other]!) gathered += landPeople(other);
      });
      const score = gathered * (1 + FOUNDING.site * site.value);
      if (score >= FOUNDING.people) candidates.push({ cell, score });
    }
    candidates.sort((a, b) => b.score - a.score || a.cell - b.cell);
    const taken = new Set(towns.living.map(({ cell }) => cell));
    for (const { cell } of candidates) {
      const around: number[] = [];
      let isFar = true;
      travel.visit(cell, FOUNDING.apart, (other, distance) => {
        if (taken.has(other)) isFar = false;
        if (distance <= FOUNDING.gather) around.push(other);
      });
      if (!isFar) continue;
      taken.add(cell);
      settle(cell, around, season);
    }
  };

  const settle = (cell: number, around: readonly number[], season: Season) => {
    const date = dateOf(season);
    const { x, y, height, place } = map.sites[cell]!;
    const region = map.regions[map.region[cell]!]!.id;
    let gathered = 0;
    let refugees = 0;
    let famine: HistoryEvent | undefined;
    for (const other of around) {
      gathered += landPeople(other);
      const arrived = troubles.refugeesAt(other, season.year);
      if (!arrived) continue;
      refugees += arrived.count;
      famine ??= arrived.famine;
    }
    const town: Town = {
      id: "",
      cell,
      record: undefined as unknown as Settlement,
      people: new Float64Array(peoples.length),
      food: 0,
      served: 0,
      work: 0,
      hunger: 0,
      losses: { hunger: 0, work: 0 },
    };
    attract(town, gathered * FOUNDING.share, around);
    town.food = sizeOf(town) * STORE.wanted;
    const settlers = Math.round(sizeOf(town));
    const isFirst = towns.all.length === 0;
    const previous = ruins.get(cell);
    const event = log.add({
      type: "founding",
      date,
      place: { x, y, region },
      participants: previous ? [{ id: previous.id, role: "ruin" }] : [],
      peoples: mainPeoples(town),
      causes: famine && refugees > gathered * 0.2 ? [famine.id] : [],
      outcome: { settlers },
      significance: isFirst ? 0.8 : 0.2,
    });
    town.id = createId("settlement", seed, { founding: event.id });
    event.place.settlement = town.id;
    event.participants.unshift({ id: town.id, role: "settlement" });
    town.record = {
      id: town.id,
      x,
      y,
      height,
      region,
      ...(place !== undefined && { place }),
      founded: date,
      founding: event.id,
      ...(previous && { previous: previous.id }),
      peoples: {},
      peak: { year: date.year, population: settlers },
      populations: [{ year: date.year, population: settlers }],
    };
    towns.living.push(town);
    towns.all.push(town);
  };

  return {
    name: "settlements",
    run: (season) => {
      for (let cell = 0; cell < market.sold.length; cell++) {
        const town = towns.market[cell];
        if (town) town.food += market.sold[cell]!;
        market.sold[cell] = 0;
      }
      for (const town of towns.living) eat(town);

      // Once a year, after the winter.
      if (season.number === 0) {
        found(season);
        divideLand();
        const cells = new Map<Town, number[]>(towns.living.map((town) => [town, []]));
        towns.market.forEach((town, cell) => town && cells.get(town)!.push(cell));
        setShares();
        for (const town of towns.living) resize(town, cells.get(town)!);
      }
      const isLiving = (town: Town) => sizeOf(town) >= ABANDONED;
      for (const town of towns.living) if (!isLiving(town)) abandon(town, season);
      towns.living = towns.living.filter(isLiving);
      for (const town of towns.living) {
        const { peak } = town.record;
        const size = Math.round(sizeOf(town));
        if (size > peak.population) town.record.peak = { year: season.year, population: size };
      }
    },
  };
}

/** Saves how many people live in each settlement at the start of a year. */
export function saveSizes({ living }: Towns, year: number): void {
  for (const town of living) {
    const { populations } = town.record;
    if (populations[populations.length - 1]!.year === year) continue;
    populations.push({ year, population: Math.round(sizeOf(town)) });
  }
}

/** The finished records of every settlement. */
export function finishRecords({ all }: Towns, peoples: readonly People[]): Settlement[] {
  return all.map(({ record, people }) => ({
    ...record,
    peoples: Object.fromEntries(
      peoples.map(({ id }, p) => [id, record.abandoned ? 0 : Math.round(people[p]!)]),
    ),
  }));
}

function isAfter({ date }: HistoryEvent, other: HistoryDate): boolean {
  return date.year > other.year || (date.year === other.year && date.day >= other.day);
}
