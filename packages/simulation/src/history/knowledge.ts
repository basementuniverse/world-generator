import type { Deposit, HistoryEvent, Knowledge, Ruleset } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import { NEIGHBOURS } from "../land/drainage.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Troubles } from "./famine.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Population } from "./population.ts";
import type { System } from "./system.ts";
import { sizeOf, type Towns } from "./towns.ts";

/** How fast people teach others in the same place, compared with learning from neighbours. */
const OWN = 0.7;
/** How much they learn from a partner in trade, compared with neighbours, and the loads it takes. */
const TRADE = { share: 0.6, loads: 60 };
/** Share of what they know that is forgotten each year where it has no use or too few keep it. */
const FORGOTTEN = 0.05;
/** Below this, nobody is left who really knows it. */
const LEAST = 0.01;
/** Share of the people in one place who know something as soon as someone there works it out. */
const FIRST = 0.25;
/** How much of its land must have a resource for people to be used to working with it, in %. */
const COVERED = 15;
/** How much people want of what they cannot make use of by themselves, compared with those who can. */
const STRANGERS = 0.2;
/** Shares of a region's people at which it counts as knowing something, and as having lost it. */
const REGION = { knows: 0.5, lost: 0.12, people: 300 };

/** What the people in each cell know. */
export class Skills {
  readonly all: readonly Knowledge[];
  /** Share of the people in each cell who know each thing, from 0 to 1. */
  readonly levels: readonly Float64Array[];
  /** For each thing, the event behind the first people in each region who learned it. */
  readonly sources: readonly Map<number, HistoryEvent>[];
  readonly #region: ArrayLike<number>;
  /** How much more food people find than without any knowledge, as a share. */
  readonly #food: Float64Array;
  readonly #index: ReadonlyMap<string, number>;
  readonly #population: Population;

  constructor({ region }: HistoryMap, { knowledge }: Ruleset, population: Population) {
    const count = population.food.length;
    this.all = knowledge;
    this.levels = knowledge.map(() => new Float64Array(count));
    this.sources = knowledge.map(() => new Map());
    this.#region = region;
    this.#food = new Float64Array(count);
    this.#index = new Map(knowledge.map(({ id }, k) => [id, k]));
    this.#population = population;
  }

  /** Share of the people in a cell who can use something. Everyone can if it needs no knowledge. */
  canUse({ knowledge }: { knowledge?: string }, cell: number): number {
    return knowledge === undefined ? 1 : this.levels[this.#index.get(knowledge)!]![cell]!;
  }

  /** Share of the usual demand for something in a cell. */
  demandFor(item: { knowledge?: string }, cell: number): number {
    return STRANGERS + (1 - STRANGERS) * this.canUse(item, cell);
  }

  /** How much more food people from a cell find than without any knowledge, as a share. */
  foodAt(cell: number): number {
    return this.#food[cell]!;
  }

  /** Effort of going by sea for people from a cell, compared with those who know nothing of it. */
  seaEffortAt(cell: number): number {
    return 1 - this.#sum("sea", cell);
  }

  /** How much better people from a cell fight than without any knowledge, as a share. */
  warAt(cell: number): number {
    return this.#sum("war", cell);
  }

  /** Mixes what newcomers know with what the people of a cell know. Call it before they arrive. */
  bring(from: number, to: number, count: number): void {
    let there = 0;
    for (const values of this.#population.people) there += values[to]!;
    this.levels.forEach((values, k) => {
      if (values[from]! > values[to]!) this.trace(k, from, to);
      values[to] = (values[to]! * there + values[from]! * count) / (there + count);
    });
    this.update(to);
  }

  /** Remembers how something first came to a region, so that later events can say why. */
  trace(k: number, from: number, to: number): void {
    const sources = this.sources[k]!;
    const source = sources.get(this.#region[from]!);
    if (source && !sources.has(this.#region[to]!)) sources.set(this.#region[to]!, source);
  }

  /** Works out the effects again after what people know in a cell has changed. */
  update(cell: number): void {
    this.#food[cell] = this.#sum("food", cell);
  }

  #sum(effect: "food" | "sea" | "war", cell: number): number {
    let sum = 0;
    this.all.forEach(({ effects }, k) => (sum += (effects[effect] ?? 0) * this.levels[k]![cell]!));
    return sum;
  }
}

export interface KnowledgeSystem extends System {
  /** Lets a people that just came bring what it has known for as long as anyone remembers. */
  arrive(people: number, arrival: HistoryEvent): void;
}

/** Lets people work things out, learn from others, and forget what they cannot keep up. */
export function knowledgeSystem(
  map: HistoryMap,
  { peoples }: Ruleset,
  skills: Skills,
  population: Population,
  towns: Towns,
  /** Deposits that people have found. */
  found: ReadonlyMap<Deposit, HistoryEvent>,
  troubles: Troubles,
  /** For each people, the event in which it came, if it is there from the start. */
  arrivals: readonly (HistoryEvent | undefined)[],
  log: EventLog,
  random: Random,
): KnowledgeSystem {
  const { columns, rows, land, region, regions } = map;
  const cells = land.length;
  const { all, levels, sources } = skills;
  const count = new Float64Array(cells);
  const near = new Float64Array(cells);
  const before = new Float64Array(cells);
  /** The event that brought each thing to each region, for the regions that know it now. */
  const known = all.map(() => new Map<number, HistoryEvent>());

  const visitNear = (cell: number, visit: (other: number) => void) => {
    const column = cell % columns;
    const row = Math.floor(cell / columns);
    for (const { across, down } of NEIGHBOURS) {
      const c = column + across;
      const r = row + down;
      if (c >= 0 && r >= 0 && c < columns && r < rows) visit(r * columns + c);
    }
  };
  const isShore = land.map((share, cell) => {
    let isNear = share > 0 && share < 1;
    if (share > 0) visitNear(cell, (other) => (isNear ||= land[other] === 0));
    return isNear ? 1 : 0;
  });

  /** Lets a people know what it has known for as long as anyone remembers. */
  const teach = (p: number, arrival: HistoryEvent) => {
    const { knows = [] } = peoples[p]!;
    for (const id of knows) {
      const k = all.findIndex((other) => other.id === id);
      population.people[p]!.forEach((people, cell) => {
        if (people === 0) return;
        let total = 0;
        for (const values of population.people) total += values[cell]!;
        levels[k]![cell]! += people / total;
        skills.update(cell);
        const r = region[cell]!;
        sources[k]!.set(r, arrival);
        known[k]!.set(r, arrival);
      });
    }
  };
  arrivals.forEach((arrival, p) => {
    if (arrival) teach(p, arrival);
  });

  const countPeople = () => {
    count.fill(0);
    for (const values of population.people) {
      for (let cell = 0; cell < cells; cell++) count[cell]! += values[cell]!;
    }
    for (const town of towns.living) count[town.cell]! += sizeOf(town);
    for (let cell = 0; cell < cells; cell++) {
      let sum = count[cell]!;
      if (land[cell]! > 0) visitNear(cell, (other) => (sum += count[other]!));
      near[cell] = sum;
    }
  };

  /** Cells where people get to work with something, whether they dig it, gather it or buy it. */
  const findUseful = ({ needs }: Knowledge): ArrayLike<number> | undefined => {
    if (needs?.shore) return isShore;
    if (!needs?.resources) return undefined;
    const useful = new Uint8Array(cells);
    for (const id of needs.resources) {
      const cover = map.covers.get(id);
      if (cover) for (let i = 0; i < cells; i++) if (cover[i]! >= COVERED) useful[i] = 1;
      for (const { resource, x, y } of found.keys()) {
        if (resource !== id) continue;
        const cell = Math.floor(y / map.cellSize) * columns + Math.floor(x / map.cellSize);
        useful[cell] = 1;
        visitNear(cell, (other) => (useful[other] = 1));
      }
      towns.market.forEach((town, cell) => {
        if (town?.trade.bought.has(id) || town?.trade.sold.has(id)) useful[cell] = 1;
      });
    }
    return useful;
  };

  const spread = (k: number) => {
    const { spread: speed, keptBy } = all[k]!;
    const level = levels[k]!;
    const useful = findUseful(all[k]!);
    const support = (cell: number) =>
      useful && !useful[cell] ? 0 : Math.min(1, near[cell]! / keptBy);
    before.set(level);
    for (let cell = 0; cell < cells; cell++) {
      if (count[cell] === 0) {
        level[cell] = 0;
        continue;
      }
      let sum = 0;
      let weight = 0;
      let teacher = -1;
      let most = 0;
      visitNear(cell, (other) => {
        const people = count[other]!;
        const teachers = people * before[other]!;
        sum += teachers;
        weight += people;
        if (teachers > most) {
          most = teachers;
          teacher = other;
        }
      });
      const own = before[cell]!;
      const share = support(cell);
      const learned = weight > 0 ? Math.max(0, sum / weight - own) : 0;
      let next = own + speed * share * (learned + OWN * own * (1 - own));
      next -= FORGOTTEN * (1 - share) * own;
      level[cell] = next < LEAST ? 0 : Math.min(1, next);
      if (own === 0 && level[cell]! > 0) skills.trace(k, teacher, cell);
    }
    // Traders bring knowledge much farther than neighbours do.
    for (const town of towns.living) {
      const partners = new Map<number, number>();
      for (const goods of [town.trade.bought, town.trade.sold]) {
        for (const others of goods.values()) {
          for (const [{ cell }, loads] of others) {
            partners.set(cell, (partners.get(cell) ?? 0) + loads);
          }
        }
      }
      for (const [other, loads] of partners) {
        const gap = before[other]! - level[town.cell]!;
        if (gap <= 0) continue;
        const strength = speed * TRADE.share * Math.min(1, loads / TRADE.loads);
        const learned = gap * strength * support(town.cell);
        if (learned < LEAST) continue;
        if (level[town.cell] === 0) skills.trace(k, other, town.cell);
        level[town.cell]! += learned;
      }
    }
    return useful;
  };

  return {
    name: "knowledge",
    arrive: (p, arrival) => {
      // Those who live there already do not know what the newcomers do.
      population.people[p]!.forEach((people, cell) => {
        if (people === 0) return;
        let total = 0;
        for (const values of population.people) total += values[cell]!;
        for (const values of levels) values[cell]! *= (total - people) / total;
        skills.update(cell);
      });
      teach(p, arrival);
    },
    run: (season) => {
      // Once a year, in winter, when people have time to learn.
      if (season.number !== 3) return;
      countPeople();
      const date = dateOf(season);
      all.forEach((item, k) => {
        const useful = spread(k);
        const level = levels[k]!;
        for (let cell = 0; cell < cells; cell++) {
          if (level[cell] !== 0 || (useful && !useful[cell])) continue;
          if (count[cell] === 0 || near[cell]! < item.begins.people) continue;
          if (!random.chance(item.begins.chance)) continue;
          level[cell] = FIRST;
          const r = region[cell]!;
          if (sources[k]!.has(r)) continue;
          const { x, y } = map.sites[cell]!;
          const town = towns.living.find((other) => other.cell === cell);
          const event = log.add({
            type: "invention",
            date,
            place: {
              x,
              y,
              region: regions[r]!.id,
              ...(town && { settlement: town.id }),
            },
            participants: [
              { id: item.id, role: "knowledge" },
              ...(town ? [{ id: town.id, role: "settlement" }] : []),
            ],
            peoples: peoplesAt((other) => other === cell),
            significance: 0.6,
          });
          sources[k]!.set(r, event);
        }
        compareRegions(k, season.year, date);
      });
      for (let cell = 0; cell < cells; cell++) skills.update(cell);
    },
  };

  /** The peoples in some cells, with the most numerous first. */
  function peoplesAt(isIn: (cell: number) => boolean): string[] {
    return peoples
      .map(({ id }, p) => ({
        id,
        people: population.people[p]!.reduce((sum, n, cell) => (isIn(cell) ? sum + n : sum), 0),
      }))
      .filter(({ people }) => people > 0)
      .sort((a, b) => b.people - a.people)
      .map(({ id }) => id);
  }

  /** Records when most people in a region have learned something, and when it is lost there. */
  function compareRegions(k: number, year: number, date: HistoryEvent["date"]): void {
    const totals = new Float64Array(regions.length);
    const knowing = new Float64Array(regions.length);
    for (let cell = 0; cell < cells; cell++) {
      const r = region[cell]!;
      if (r < 0) continue;
      totals[r]! += count[cell]!;
      knowing[r]! += count[cell]! * levels[k]![cell]!;
    }
    const participants = [{ id: all[k]!.id, role: "knowledge" }];
    regions.forEach(({ id, x, y }, r) => {
      const total = totals[r]!;
      const share = total > 0 ? knowing[r]! / total : 0;
      const earlier = known[k]!.get(r);
      if (!earlier) {
        if (share < REGION.knows || total < REGION.people) return;
        const source = sources[k]!.get(r);
        const event = log.add({
          type: "adoption",
          date,
          place: { x, y, region: id },
          peoples: peoplesAt((cell) => region[cell] === r),
          causes: source ? [source.id] : [],
          participants,
          significance: 0.3,
        });
        known[k]!.set(r, event);
        sources[k]!.set(r, event);
      } else if (share < REGION.lost) {
        const isEmpty = total < REGION.people;
        const famine = troubles.famineAt(map.region.indexOf(r), year);
        log.add({
          type: "loss",
          date,
          place: { x, y, region: id },
          peoples: peoplesAt((cell) => region[cell] === r),
          causes: isEmpty && famine ? [famine.id] : [],
          participants,
          outcome: { reason: isEmpty ? "too-few-people" : "no-use" },
          significance: 0.4,
        });
        known[k]!.delete(r);
        sources[k]!.delete(r);
      }
    });
  }
}
