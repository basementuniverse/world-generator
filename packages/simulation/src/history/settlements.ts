import type { HistoryDate, HistoryEvent, People, Settlement } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import { createId } from "../basics/ids.ts";
import { log as ln } from "../basics/math.ts";
import { SEASONS, type Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Troubles } from "./famine.ts";
import type { Cultures } from "./cultures.ts";
import type { Religions } from "./religions.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Figure, Persons } from "./persons.ts";
import type { Market, Population } from "./population.ts";
import type { Realm, Realms } from "./realms.ts";
import type { System } from "./system.ts";
import { noTrade, mainPeople, sizeOf, type Town, type Towns } from "./towns.ts";
import type { Economy, FoodPlan, Prospect } from "./trade.ts";
import type { Travel } from "./travel.ts";

/** Distances are in km of easy travel. */
const FOUNDING = {
  /** Those who live this near can gather in one place, and how many of them it takes. Good sites
   * attract people, and need fewer. */
  gather: 24,
  people: 900,
  /** Least distance from another settlement. */
  apart: 36,
  /** Loads that pass by in a year count as this many people, as travellers need places to stay. */
  passing: 0.5,
  /** How much a perfect site counts for, compared with an ordinary one. */
  site: 1,
  /** Share of those around who come to live in the new settlement. */
  share: 0.1,
  /** Years for which people avoid a place that was abandoned. */
  avoided: 25,
};
/** When miners found a settlement of their own beside a deposit. Distances are as above. */
const MINERS = {
  /** People who could live from it. */
  work: 90,
  /** Least distance from another settlement. */
  apart: 15,
  /** Those who live this near may come, and how many of them there must be. */
  gather: 80,
  people: 500,
  settlers: 80,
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
/** What counts as the reason that a settlement ended: how many years ago, and how many had died. */
const BLOW = { years: 15, share: 0.15 };
/** Years after the last mine closed in which a settlement can still end because of it. */
const EMPTIED = 60;
/** A settlement with fewer people than this is abandoned. */
const ABANDONED = 30;

/** Brings settlements to an end by force. */
export interface Destroyer {
  /** Those who are still alive flee to the land around. */
  destroy: (
    town: Town,
    season: Season,
    battle: HistoryEvent,
    by: Realm,
    deaths: number,
  ) => HistoryEvent;
}

/** Founds settlements where enough people gather, and lets them grow, shrink and fall into ruin. */
export function settlementSystem(
  seed: string,
  map: HistoryMap,
  peoples: readonly People[],
  travel: Travel,
  market: Market,
  population: Population,
  cultures: Cultures,
  religions: Religions,
  troubles: Troubles,
  economy: Economy,
  towns: Towns,
  realms: Realms,
  persons: Persons,
  log: EventLog,
  random: Random,
): System & Destroyer {
  const { people, food } = population;
  /** What each cell could sell in a year. */
  const offered = new Float64Array(map.land.length);
  const { effort } = towns;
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
      travel.visitAgain(town.cell, MARKET_REACH * pull, (cell, distance) => {
        const felt = distance / pull;
        if (map.land[cell] === 0 || felt >= effort[cell]!) return;
        effort[cell] = felt;
        towns.market[cell] = town;
      });
    }
  };

  /** Finds how much food the land around each settlement could sell in a year. */
  const findSupply = () => {
    const supply = new Map<Town, number>(towns.living.map((town) => [town, 0]));
    for (const town of towns.living) town.served = 0;
    for (let cell = 0; cell < offered.length; cell++) {
      const town = towns.market[cell];
      if (!town) continue;
      const count = landPeople(cell);
      town.served += count;
      // People feed little more than themselves, so this is close to what they grow.
      offered[cell] = count * SOLD;
      supply.set(town, supply.get(town)! + offered[cell]!);
    }
    for (const town of towns.living) town.work = town.served * WORK;
    return supply;
  };

  /** Decides how much food each cell sells, from what its settlement eats and sells on. */
  const setShares = (supply: ReadonlyMap<Town, number>) => {
    for (let cell = 0; cell < offered.length; cell++) {
      const town = towns.market[cell];
      if (!town) {
        market.share[cell] = 0;
        continue;
      }
      const { foodIn, foodOut } = town.trade;
      const wanted = sizeOf(town) * (1.1 + STORE.wanted) - town.food + foodOut - foodIn;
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
    const { foodIn, foodOut } = town.trade;
    const goal = Math.min(town.work, town.served * SOLD + foodIn - foodOut);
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
    const { blow, emptied } = town;
    const isStruck =
      blow !== undefined &&
      blow.share >= BLOW.share &&
      blow.event.date.year >= season.year - BLOW.years;
    const isEmpty =
      !isStruck &&
      !isHungry &&
      emptied !== undefined &&
      emptied.date.year >= season.year - EMPTIED &&
      town.trade.mining === 0;
    const reason = isStruck
      ? blow.event.type === "epidemic"
        ? "disease"
        : "disaster"
      : isEmpty
        ? "no-ore"
        : isHungry
          ? "hunger"
          : "no-work";
    const cause = isStruck
      ? blow.event
      : isEmpty
        ? emptied
        : isHungry && famine && isAfter(famine, record.founded)
          ? famine
          : undefined;
    const rival = reason !== "no-work" ? undefined : towns.market[cell];
    const event = log.add({
      type: "abandonment",
      date,
      place: { x: record.x, y: record.y, region: record.region, settlement: town.id },
      participants: [
        { id: town.id, role: "settlement" },
        // Those who leave for lack of work often lost it to a larger neighbour.
        ...(town.realm ? [{ id: town.realm.id, role: "realm" }] : []),
        ...(rival && rival !== town ? [{ id: rival.id, role: "rival" }] : []),
      ],
      peoples: mainPeoples(town),
      causes: cause ? [cause.id] : [],
      outcome: { reason, peak: record.peak.population },
      significance: 0.15 + record.peak.population / 2500,
    });
    ruin(town, event);
  };

  const destroy: Destroyer["destroy"] = (town, season, battle, by, deaths) => {
    const { x, y, region, peak } = town.record;
    const event = log.add({
      type: "abandonment",
      date: dateOf(season),
      place: { x, y, region, settlement: town.id },
      participants: [
        { id: town.id, role: "settlement" },
        ...(town.realm ? [{ id: town.realm.id, role: "realm" }] : []),
        { id: by.id, role: "destroyer" },
      ],
      peoples: mainPeoples(town),
      causes: [battle.id],
      outcome: { reason: "destroyed", deaths, peak: peak.population },
      significance: 0.4 + peak.population / 2500,
    });
    ruin(town, event);
    towns.living = towns.living.filter((other) => other !== town);
    return event;
  };

  /** Leaves a settlement empty. */
  const ruin = (town: Town, event: HistoryEvent) => {
    const { record, cell } = town;
    leave(town, 1);
    food[cell]! += town.food;
    town.food = 0;
    record.abandoned = event.date;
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
      travel.visitAgain(cell, FOUNDING.gather, (other, distance) => {
        // Those who already have a settlement nearer to them stay with it.
        if (distance < effort[other]!) gathered += landPeople(other);
      });
      if (gathered === 0) continue;
      const score =
        (gathered + economy.passing[cell]! * FOUNDING.passing) * (1 + FOUNDING.site * site.value);
      // Travellers alone make no settlement.
      const isEnough = gathered * FOUNDING.share >= ABANDONED * 1.5;
      if (isEnough && score >= FOUNDING.people) candidates.push({ cell, score });
    }
    candidates.sort((a, b) => b.score - a.score || a.cell - b.cell);
    const taken = new Set(towns.living.map(({ cell }) => cell));
    for (const { cell } of candidates) {
      const around: number[] = [];
      let isFar = true;
      travel.visitAgain(cell, FOUNDING.apart, (other, distance) => {
        if (taken.has(other)) isFar = false;
        if (distance <= FOUNDING.gather) around.push(other);
      });
      if (!isFar) continue;
      taken.add(cell);
      let gathered = 0;
      for (const other of around) gathered += landPeople(other);
      settle(cell, around, gathered * FOUNDING.share, season);
    }
    // Miners go where they are needed, even if hardly anyone lives there.
    for (const prospect of economy.prospects()) {
      const { cell, work } = prospect;
      const ruin = ruins.get(cell);
      if (work < MINERS.work) break;
      if (ruin && season.year - ruin.record.abandoned!.year < FOUNDING.avoided) continue;
      const around: number[] = [];
      let isFar = true;
      let near = 0;
      travel.visitAgain(cell, MINERS.gather, (other, distance) => {
        if (distance <= MINERS.apart && taken.has(other)) isFar = false;
        around.push(other);
        near += landPeople(other);
      });
      if (!isFar || near < MINERS.people) continue;
      taken.add(cell);
      settle(cell, around, MINERS.settlers, season, prospect);
    }
  };

  /** Relatives of a ruler who are not in line for much may leave to begin something of their own. */
  const findLeader = (realm: Realm | undefined, date: HistoryDate): Figure | undefined => {
    if (!realm) return undefined;
    const { ruler, general } = realm;
    const near = [ruler, ...ruler.parents].flatMap(({ children }) => children.slice(1));
    const willing = near.filter(
      (person) =>
        person !== ruler &&
        person !== general &&
        !person.death &&
        persons.isAdult(person, date) &&
        person.home === realm.capital &&
        random.chance(person.traits.ambition * 0.5),
    );
    return willing[0];
  };

  const settle = (
    cell: number,
    around: readonly number[],
    count: number,
    season: Season,
    prospect?: Prospect,
  ) => {
    const date = dateOf(season);
    const { x, y, height, place } = prospect
      ? { ...prospect.deposit, height: map.sites[cell]!.height, place: prospect.deposit.id }
      : map.sites[cell]!;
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
    const realm = realms.holder[cell];
    const town: Town = {
      id: "",
      cell,
      record: undefined as unknown as Settlement,
      realm: undefined,
      founder: undefined,
      culture: cultures.among(around)!,
      religion: religions.among(around)!,
      people: new Float64Array(peoples.length),
      food: 0,
      served: 0,
      work: 0,
      hunger: 0,
      losses: { hunger: 0, work: 0 },
      trade: noTrade(),
    };
    attract(town, count, around);
    const { culture, religion } = town;
    town.food = sizeOf(town) * STORE.wanted;
    const settlers = Math.round(sizeOf(town));
    const isFirst = towns.all.length === 0;
    const previous = ruins.get(cell);
    const event = log.add({
      type: "founding",
      date,
      place: { x, y, region },
      participants: [
        ...(realm ? [{ id: realm.id, role: "realm" }] : []),
        { id: culture.id, role: "culture" },
        { id: religion.id, role: "religion" },
        ...(previous ? [{ id: previous.id, role: "ruin" }] : []),
      ],
      peoples: mainPeoples(town),
      causes: [
        ...(prospect ? [prospect.discovery.id] : []),
        ...(famine && refugees > gathered * 0.2 ? [famine.id] : []),
      ],
      outcome: { settlers },
      significance: isFirst ? 0.8 : 0.2,
    });
    town.id = createId("settlement", seed, { founding: event.id });
    event.place.settlement = town.id;
    event.participants.unshift({ id: town.id, role: "settlement" });
    const relative = findLeader(realm, date);
    town.record = {
      id: town.id,
      x,
      y,
      height,
      region,
      ...(place !== undefined && { place }),
      founded: date,
      founding: event.id,
      owners: [],
      cultures: [],
      religions: [],
      ...(previous && { previous: previous.id }),
      peoples: {},
      character: [],
      buildings: [],
      trade: [],
      peak: { year: date.year, population: settlers },
      populations: [{ year: date.year, population: settlers }],
    };
    realms.give(town, realm, event);
    cultures.give(town, culture, event);
    religions.give(town, religion, event);
    const founder =
      relative ??
      persons.introduce({ people: mainPeople(town), home: town, date, why: `founds ${town.id}` });
    founder.home = town;
    town.founder = founder;
    event.participants.push({ id: founder.id, role: "founder" });
    towns.living.push(town);
    towns.all.push(town);
  };

  return {
    name: "settlements",
    destroy,
    run: (season) => {
      for (let cell = 0; cell < market.sold.length; cell++) {
        const town = towns.market[cell];
        if (town) town.food += market.sold[cell]!;
        market.sold[cell] = 0;
      }
      economy.deliver();
      for (const town of towns.living) eat(town);

      // Once a year, after the winter.
      if (season.number === 0) {
        found(season);
        divideLand();
        const cells = new Map<Town, number[]>(towns.living.map((town) => [town, []]));
        towns.market.forEach((town, cell) => town && cells.get(town)!.push(cell));
        const supply = findSupply();
        const planFood = (town: Town): FoodPlan => ({
          offered: supply.get(town)!,
          // It buys enough to grow into its work, but not faster than it can grow.
          wanted: Math.min(town.work, sizeOf(town) * (1 + 2 * CHANGE.grows) + 20) * 1.05,
        });
        economy.plan(season, planFood);
        setShares(supply);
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

function isAfter({ date }: HistoryEvent, other: HistoryDate): boolean {
  return date.year > other.year || (date.year === other.year && date.day >= other.day);
}
