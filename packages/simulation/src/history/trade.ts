import type { Deposit, HistoryEvent, Resource, Ruleset } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import { SEASONS, type Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Forests } from "./forests.ts";
import type { HistoryMap } from "./history-map.ts";
import { Mines } from "./mines.ts";
import type { Skills } from "./knowledge.ts";
import type { Link, Network, Reached } from "./network.ts";
import type { Population } from "./population.ts";
import { noTrade, sizeOf, type Town, type Towns } from "./towns.ts";

/** The name that food has in records of trade. Resources in the ruleset cannot use it. */
export const FOOD = "food";
/** Food for one person for a year is this many loads. */
const FOOD_LOADS = 0.25;
/** Farthest that it is worth carrying food, in km of easy travel. */
const FOOD_CARRY = 110;
/** Farthest from a settlement that its people work a mine, in km of easy travel. */
const MINE_REACH = 15;
/** People who live from each load that passes through a settlement, and more if it changes to a ship. */
const HANDLING = { passing: 0.12, port: 0.3 };
/** People who live from each worker who produces goods, with the worker. */
const FAMILY = 2.5;
/** Chance of finding a deposit each year with this many people around it. */
const DISCOVERY = { chance: 0.04, people: 300 };
/** How much more work there is when people have all the goods that they want. */
const GOODS = 0.35;

/** A deposit that nobody works yet, although people would buy from it. */
export interface Prospect {
  deposit: Deposit;
  cell: number;
  /** People who could live from it. */
  work: number;
  discovery: HistoryEvent;
}

/** What settlements need to know about trade. */
export interface Economy {
  /** Deposits that people have found and that are not empty, and the events in which they did. */
  found: ReadonlyMap<Deposit, HistoryEvent>;
  /** Loads that pass through each cell in a year. More people settle where there are more. */
  passing: Float64Array;
  mines: Mines;
  prospects: () => Prospect[];
  /** Works out the trade of a year, once it is known who lives where. */
  plan: (season: Season, foodFor: (town: Town) => FoodPlan) => void;
  /** Moves the food that was bought in a season. */
  deliver: () => void;
}

/** Food that the land around a settlement can sell in a year, and what the settlement would eat. */
export interface FoodPlan {
  offered: number;
  wanted: number;
}

interface Good {
  id: string;
  carry: number;
}

type Traded = Resource & { trade: NonNullable<Resource["trade"]> };

export function createEconomy(
  seed: string,
  map: HistoryMap,
  { peoples, resources }: Ruleset,
  population: Population,
  towns: Towns,
  network: Network,
  skills: Skills,
  forests: Pick<Forests, "coverOf" | "fell">,
  log: EventLog,
  random: Random,
): Economy {
  const traded = resources.filter((resource): resource is Traded => resource.trade !== undefined);
  const mines = new Mines(seed, log, random);
  const { known } = mines;
  const passing = new Float64Array(map.land.length);
  const area = (map.cellSize * map.cellSize) / 1e6;
  const cellAt = ({ x, y }: { x: number; y: number }) =>
    Math.floor(y / map.cellSize) * map.columns + Math.floor(x / map.cellSize);
  const unmet = new Map<string, number>();
  let meals: { from: Town; to: Town; amount: number }[] = [];

  /** People living in a cell and those beside it. */
  const peopleNear = (cell: number) => {
    const column = cell % map.columns;
    let sum = 0;
    for (let down = -1; down <= 1; down++) {
      for (let across = -1; across <= 1; across++) {
        const other = cell + down * map.columns + across;
        if (column + across < 0 || column + across >= map.columns) continue;
        for (const values of population.people) sum += values[other] ?? 0;
      }
    }
    return sum;
  };

  const discover = (season: Season) => {
    for (const deposit of map.deposits) {
      if (mines.isFound(deposit)) continue;
      const cell = cellAt(deposit);
      const near = Math.min(1, peopleNear(cell) / DISCOVERY.people);
      if (!random.chance(DISCOVERY.chance * near)) continue;
      const finders = population.people
        .map((values, p) => ({ id: peoples[p]!.id, count: values[cell]! }))
        .filter(({ count }) => count > 0)
        .sort((a, b) => b.count - a.count);
      const region = map.regions[map.region[cell]!]?.id;
      const event = log.add({
        type: "discovery",
        date: dateOf(season),
        place: { x: deposit.x, y: deposit.y, ...(region !== undefined && { region }) },
        participants: [{ id: deposit.id, role: "deposit" }],
        peoples: finders.map(({ id }) => id),
        outcome: { found: deposit.resource },
        significance: 0.15 + Math.min(0.25, deposit.amount * 0.08),
      });
      known.set(deposit, event);
    }
    mines.search(season, (deposit) => Math.min(1, peopleNear(cellAt(deposit)) / DISCOVERY.people));
  };

  /** Loads of a good that each settlement could supply in a year, and where they come from. */
  const findSupply = (resource: Traded) => {
    const supply = new Map<Town, number>();
    const sources: { town: Town; from: Deposit | number; share: number }[] = [];
    /** Adds a source. `share` is how much of all that it could ever give in a year this is. */
    const add = (town: Town | undefined, loads: number, from: Deposit | number, share = 1) => {
      if (!town) return;
      supply.set(town, (supply.get(town) ?? 0) + loads);
      sources.push({ town, from, share });
    };
    if (resource.kind === "deposit") {
      for (const deposit of known.keys()) {
        if (deposit.resource !== resource.id) continue;
        const cell = cellAt(deposit);
        if (towns.effort[cell]! <= MINE_REACH) {
          const loads = deposit.amount * resource.trade.output;
          const share = skills.canUse(resource, cell) * mines.outputOf(deposit);
          add(towns.market[cell], loads * share, deposit, share);
        }
      }
      return { supply, sources };
    }
    towns.market.forEach((town, cell) => {
      if (!town) return;
      const cover = forests.coverOf(resource, cell);
      if (cover > 0) add(town, cover * area * resource.trade.output, cell);
    });
    return { supply, sources };
  };

  /** Sends goods from those who have them to those who want them, over the shortest ways first. */
  const allocate = (
    good: Good,
    supply: Map<Town, number>,
    demand: Map<Town, number>,
    done: (from: Town, to: Town, amount: number) => void,
    loadsFor = 1,
  ) => {
    const offers: { from: Town; to: Town; cost: number; reached: Reached }[] = [];
    for (const from of supply.keys()) {
      for (const reached of network.reachable(from, good.carry)) {
        const { town: to, cost } = reached;
        if ((demand.get(to) ?? 0) > 0) offers.push({ from, to, cost, reached });
      }
    }
    const order = new Map(towns.living.map((town, i) => [town, i]));
    offers.sort(
      (a, b) =>
        a.cost - b.cost ||
        order.get(a.from)! - order.get(b.from)! ||
        order.get(a.to)! - order.get(b.to)!,
    );
    for (const { from, to, reached } of offers) {
      const amount = Math.min(supply.get(from)!, demand.get(to)!);
      if (amount <= 1e-6) continue;
      supply.set(from, supply.get(from)! - amount);
      demand.set(to, demand.get(to)! - amount);
      done(from, to, amount);
      const loads = amount * loadsFor;
      // Nothing is carried anywhere if it is used where it was made.
      if (!reached.before) continue;
      const way: Link[] = [];
      const via = [to];
      for (let at: Reached = reached; at.before; at = at.before.from) {
        way.unshift(at.before.link);
        via.unshift(at.before.from.town);
      }
      for (const town of via) town.trade.loads += loads;
      way.forEach((link, i) => {
        network.carry(link, good.id, loads);
        const [start, end] = [via[i]!, via[i + 1]!];
        const isFrom = link.from === start;
        if (isFrom ? link.isPort.from : link.isPort.to) start.trade.shipped += loads;
        if (isFrom ? link.isPort.to : link.isPort.from) end.trade.shipped += loads;
      });
      note(from.trade.sold, good.id, to, loads);
      note(to.trade.bought, good.id, from, loads);
    }
  };

  const countPassing = () => {
    passing.fill(0);
    const { roads } = network;
    const { columns, spacing, isWater } = roads.map;
    for (const town of towns.living) {
      for (const link of network.linksOf(town)) {
        if (link.from !== town) continue;
        let loads = 0;
        for (const value of link.loads.values()) loads += value;
        if (loads < 1) continue;
        let last = -1;
        link.path.forEach((point, i) => {
          if (isWater[point]) return;
          const x = ((point % columns) + 0.5) * spacing;
          const y = (Math.floor(point / columns) + 0.5) * spacing;
          const cell = cellAt({ x, y });
          if (cell !== last) passing[cell]! += loads;
          last = cell;
          // Where goods change to ships, there is much more to do.
          const isShore = isWater[link.path[i - 1] ?? point] || isWater[link.path[i + 1] ?? point];
          if (isShore) passing[cell]! += loads * 3;
        });
      }
    }
  };

  return {
    found: known,
    mines,
    passing,
    plan: (season, foodFor) => {
      discover(season);
      network.update(towns.living, season.year);
      for (const town of towns.living) town.trade = noTrade();
      const wanted = new Map<Town, number>();
      const got = new Map<Town, number>();
      for (const resource of traded) {
        const { need, labour, carry } = resource.trade;
        const { supply, sources } = findSupply(resource);
        const offered = new Map(supply);
        const demand = new Map(
          towns.living.map((town) => [
            town,
            (skills.demandFor(resource, town.cell) *
              (town.served * need.land + sizeOf(town) * need.settlements)) /
              1000,
          ]),
        );
        for (const [town, loads] of demand) {
          if (loads > 0) wanted.set(town, (wanted.get(town) ?? 0) + 1);
        }
        const total = new Map(demand);
        allocate({ id: resource.id, carry }, supply, demand, (from, _, loads) => {
          const workers = loads * labour * FAMILY;
          from.trade.work += workers;
          if (resource.kind === "deposit") from.trade.mining += workers;
        });
        for (const { town, from, share } of sources) {
          const all = offered.get(town)!;
          if (all <= 0) continue;
          const sold = (1 - supply.get(town)! / all) * share;
          if (typeof from !== "number") mines.dig(from, resource, sold, town, season);
          else if (resource.kind === "cover" && resource.needsForest) forests.fell(from, sold);
        }
        let missing = 0;
        for (const [town, loads] of total) {
          const left = demand.get(town)!;
          missing += left;
          if (loads > 0) got.set(town, (got.get(town) ?? 0) + 1 - left / loads);
        }
        unmet.set(resource.id, missing);
      }
      for (const town of towns.living) {
        const { trade } = town;
        trade.supplied = (got.get(town) ?? 0) / Math.max(1, wanted.get(town) ?? 0);
        trade.work += trade.loads * HANDLING.passing + trade.shipped * HANDLING.port;
        town.work = town.work * (1 + GOODS * trade.supplied) + trade.work;
      }

      // Food comes last, because it depends on how many people have work.
      const supply = new Map<Town, number>();
      const demand = new Map<Town, number>();
      for (const town of towns.living) {
        const { offered, wanted } = foodFor(town);
        if (offered > wanted) supply.set(town, offered - wanted);
        else demand.set(town, wanted - offered);
      }
      meals = [];
      const good = { id: FOOD, carry: FOOD_CARRY };
      allocate(
        good,
        supply,
        demand,
        (from, to, amount) => {
          from.trade.foodOut += amount;
          to.trade.foodIn += amount;
          meals.push({ from, to, amount });
        },
        FOOD_LOADS,
      );
      countPassing();
      network.finishYear(season.year);
    },
    deliver: () => {
      for (const { from, to, amount } of meals) {
        // A settlement never sells the last of its food.
        const sent = Math.min(amount / SEASONS, from.food * 0.5);
        from.food -= sent;
        to.food += sent;
      }
    },
    prospects: () => {
      const found: Prospect[] = [];
      for (const [deposit, discovery] of known) {
        const resource = traded.find(({ id }) => id === deposit.resource);
        const cell = cellAt(deposit);
        if (!resource || towns.effort[cell]! <= MINE_REACH) continue;
        const { output, labour } = resource.trade;
        const loads = Math.min(deposit.amount * output, unmet.get(resource.id) ?? 0);
        found.push({ deposit, cell, work: loads * labour * FAMILY, discovery });
      }
      return found.sort((a, b) => b.work - a.work || a.cell - b.cell);
    },
  };
}

function note(
  goods: Map<string, Map<Town, number>>,
  good: string,
  partner: Town,
  loads: number,
): void {
  let partners = goods.get(good);
  if (!partners) goods.set(good, (partners = new Map()));
  partners.set(partner, (partners.get(partner) ?? 0) + loads);
}
