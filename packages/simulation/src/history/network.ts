import type { TradeLeg } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { LowestFirst } from "../land/drainage.ts";
import type { Skills } from "./knowledge.ts";
import type { Roads } from "./roads.ts";
import { sizeOf, type Town } from "./towns.ts";

/** Farthest that two settlements can be apart and still trade directly, in km of easy travel. */
const REACH = 150;
/**
 * Most settlements to look for around one, as those farther away are reached through these. People
 * who can sail look farther, because ships pass by the places between.
 */
const NEAREST = 16;
/** Effort at sea, compared with those who cannot sail, below which people send ships. */
const SAILS = 0.75;
/** Farthest from the sea that a settlement can have ships, in points of the route map. */
const SHORE = 3;
/** A direct way must be this much shorter than the way through others to be worth keeping. */
const WORTH = 1.12;
/** Years after which the ways from a settlement are looked for again, as new roads change them. */
const RENEWED = 15;
/** Loads carried between neighbours each year by ordinary travellers, for each person in the smaller. */
const VISITS = 0.12;

/** The way between two settlements that trade directly. */
export interface Link {
  from: Town;
  to: Town;
  cost: number;
  /** Points on the route map, from one settlement to the other. */
  path: readonly number[];
  /** Km by land, river and sea. */
  distance: { land: number; river: number; sea: number };
  /** Whether goods change to or from a ship at each end. */
  isPort: { from: boolean; to: boolean };
  /** Loads carried this year, by good. */
  loads: Map<string, number>;
}

/** A settlement as the search for ways sees it. */
interface Node {
  town: Town;
  steps: { link: Link; next: Node }[];
  /** What the last search found, which is out of date unless `run` is the number of this one. */
  run: number;
  isDone: boolean;
  cost: number;
  before: { town: Town; link: Link } | undefined;
}

/** A settlement that can be reached along the links, and the last part of the way to it. */
export interface Reached {
  town: Town;
  cost: number;
  /** Nothing for the start itself. */
  before: { from: Reached; link: Link } | undefined;
}

interface Leg {
  record: TradeLeg;
  /** Loads since the last saved year, by good. */
  sums: Map<string, number>;
}

/** The settlements and the ways between them. */
export class Network {
  readonly roads: Roads;
  readonly #seed: string;
  readonly #skills: Skills;
  readonly #links = new Map<Town, Link[]>();
  readonly #nodes = new Map<Town, Node>();
  readonly #queue = new LowestFirst(64);
  /** What `reachable` found since the links last changed. */
  readonly #reachable = new Map<Town, { reach: number; found: Reached[] }>();
  #run = 0;
  readonly #points = new Map<number, Town>();
  readonly #legs = new Map<string, Leg>();
  #lastSaved = 0;

  constructor(seed: string, roads: Roads, skills: Skills) {
    this.#skills = skills;
    this.#seed = seed;
    this.roads = roads;
  }

  linksOf(town: Town): readonly Link[] {
    return this.#links.get(town) ?? [];
  }

  /** Brings the ways up to date with the settlements and roads of a new year. */
  update(living: readonly Town[], year: number): void {
    this.#reachable.clear();
    const alive = new Set(living);
    for (const town of [...this.#links.keys()]) {
      if (!alive.has(town)) this.#remove(town);
    }
    for (const town of living) {
      const isNew = !this.#links.has(town);
      if (isNew) {
        this.#links.set(town, []);
        const unseen = { run: 0, isDone: false, cost: 0, before: undefined };
        this.#nodes.set(town, { town, steps: [], ...unseen });
        this.#points.set(this.#pointOf(town), town);
      }
      if (isNew || (year - town.record.founded.year) % RENEWED === 0) this.#connect(town);
    }
  }

  /** Counts goods carried along a link. */
  carry(link: Link, good: string, loads: number): void {
    link.loads.set(good, (link.loads.get(good) ?? 0) + loads);
  }

  /** Turns the traffic of a year into tracks and roads, and adds it to the records of trade. */
  finishYear(year: number): void {
    for (const [town, links] of this.#links) {
      for (const link of links) {
        if (link.from !== town) continue;
        let total = VISITS * Math.min(sizeOf(link.from), sizeOf(link.to));
        for (const loads of link.loads.values()) total += loads;
        this.roads.use(link.path, total);
        if (link.loads.size > 0) this.#record(link);
        link.loads.clear();
      }
    }
    this.roads.update(year);
  }

  /** Saves the average traffic since the last saved year. */
  save(year: number): void {
    const years = year - this.#lastSaved;
    if (years <= 0) return;
    this.#lastSaved = year;
    for (const { record, sums } of this.#legs.values()) {
      const goods: Record<string, number> = {};
      for (const [good, loads] of sums) {
        const average = Math.round(loads / years);
        if (average > 0) goods[good] = average;
      }
      if (Object.keys(goods).length > 0) record.traffic.push({ year, goods });
      sums.clear();
    }
  }

  /** Every link that carried a regular amount of goods. */
  records(): TradeLeg[] {
    return [...this.#legs.values()]
      .map(({ record }) => record)
      .filter(({ traffic }) => traffic.length > 0);
  }

  /**
   * Visits settlements from the nearest to the farthest, within reach along the links, until
   * `found` returns false.
   */
  visit(
    start: Town,
    reach: number,
    found: (
      town: Town,
      cost: number,
      before: { town: Town; link: Link } | undefined,
    ) => boolean | void,
  ): void {
    const run = ++this.#run;
    const queue = this.#queue;
    queue.clear();
    const first = this.#nodes.get(start);
    if (!first) {
      found(start, 0, undefined);
      return;
    }
    first.run = run;
    first.isDone = false;
    first.cost = 0;
    first.before = undefined;
    const numbered = [first];
    queue.add(0, 0);
    while (!queue.isEmpty) {
      const node = numbered[queue.take()]!;
      if (node.isDone) continue;
      node.isDone = true;
      const { town, cost } = node;
      if (found(town, cost, node.before) === false) return;
      for (const { link, next } of node.steps) {
        const total = cost + link.cost;
        if (total > reach || (next.run === run && (next.isDone || total >= next.cost))) continue;
        next.run = run;
        next.isDone = false;
        next.cost = total;
        next.before = { town, link };
        queue.add(numbered.push(next) - 1, total);
      }
    }
  }

  /**
   * The settlements within reach along the links, from the nearest to the farthest, with the way to
   * each. It remembers them until the links change, because every good is traded over the same ways.
   */
  reachable(start: Town, reach: number): readonly Reached[] {
    let known = this.#reachable.get(start);
    if (!known || known.reach < reach) {
      const found: Reached[] = [];
      const byTown = new Map<Town, Reached>();
      this.visit(start, reach, (town, cost, before) => {
        const from = before && byTown.get(before.town)!;
        const reached: Reached = { town, cost, before: from && { from, link: before.link } };
        byTown.set(town, reached);
        found.push(reached);
      });
      this.#reachable.set(start, (known = { reach, found }));
    }
    if (known.reach === reach) return known.found;
    return known.found.filter(({ cost }) => cost <= reach);
  }

  #pointOf({ record }: Town): number {
    return this.roads.pointAt(record.x, record.y);
  }

  #remove(town: Town): void {
    for (const link of [...(this.#links.get(town) ?? [])]) this.#drop(link);
    this.#links.delete(town);
    this.#nodes.delete(town);
    if (this.#points.get(this.#pointOf(town)) === town) this.#points.delete(this.#pointOf(town));
  }

  #drop(link: Link): void {
    for (const town of [link.from, link.to]) {
      const links = this.#links.get(town);
      if (links) links.splice(links.indexOf(link), 1);
      const steps = this.#nodes.get(town)?.steps;
      if (steps) {
        const at = steps.findIndex((step) => step.link === link);
        steps.splice(at, 1);
      }
    }
  }

  /** Finds the best ways to the settlements around one, and forgets the old ones. */
  #connect(town: Town): void {
    for (const link of [...this.#links.get(town)!]) this.#drop(link);
    const found: { other: Town; cost: number }[] = [];
    const seaEffort = this.#skills.seaEffortAt(town.cell);
    const hasShips = seaEffort < SAILS && this.roads.isNearWater(this.#pointOf(town), SHORE);
    const visit = (point: number, cost: number) => {
      const other = this.#points.get(point);
      if (other && other !== town) found.push({ other, cost });
      return hasShips || found.length < NEAREST;
    };
    this.roads.visit(this.#pointOf(town), REACH, visit, seaEffort);
    for (const { other, cost } of found) {
      let isWorth = true;
      this.visit(town, cost * WORTH, (reached) => {
        if (reached === other) isWorth = false;
        return isWorth;
      });
      if (!isWorth) continue;
      const path = this.roads.pathTo(this.#pointOf(other));
      const link: Link = {
        from: town,
        to: other,
        cost,
        path,
        distance: this.#measure(path),
        isPort: { from: this.#embarksAt(path), to: this.#embarksAt([...path].reverse()) },
        loads: new Map(),
      };
      this.#links.get(town)!.push(link);
      this.#links.get(other)!.push(link);
      const [node, next] = [this.#nodes.get(town)!, this.#nodes.get(other)!];
      node.steps.push({ link, next });
      next.steps.push({ link, next: node });
    }
  }

  /** Whether a path goes from its start straight onto the water. */
  #embarksAt(path: readonly number[]): boolean {
    return path.slice(1, 4).some((point) => this.roads.map.isWater[point]);
  }

  #measure(path: readonly number[]): Link["distance"] {
    const { isWater, isNavigable, columns, spacing } = this.roads.map;
    const distance = { land: 0, river: 0, sea: 0 };
    for (let i = 1; i < path.length; i++) {
      const [from, to] = [path[i - 1]!, path[i]!];
      const step = Math.abs(from - to);
      const isStraight = step === 1 || step === columns;
      const km = (spacing / 1000) * (isStraight ? 1 : Math.SQRT2);
      if (isWater[from] || isWater[to]) distance.sea += km;
      else if (isNavigable[from] && isNavigable[to]) distance.river += km;
      else distance.land += km;
    }
    return distance;
  }

  #record(link: Link): void {
    const [a, b] = link.from.id < link.to.id ? [link.from, link.to] : [link.to, link.from];
    const key = `${a.id} ${b.id}`;
    let leg = this.#legs.get(key);
    if (!leg) {
      const id = createId("route", this.#seed, { between: [a.id, b.id] });
      const record: TradeLeg = {
        id,
        between: [a.id, b.id],
        distance: link.distance,
        points: [],
        traffic: [],
      };
      this.#legs.set(key, (leg = { record, sums: new Map() }));
    }
    for (const [good, loads] of link.loads) leg.sums.set(good, (leg.sums.get(good) ?? 0) + loads);
    // The way that was used last is the one that is recorded.
    const { columns, spacing } = this.roads.map;
    const path = link.from === a ? link.path : [...link.path].reverse();
    const round = (km: number) => Math.round(km * 10) / 10;
    leg.record.distance = {
      land: round(link.distance.land),
      river: round(link.distance.river),
      sea: round(link.distance.sea),
    };
    leg.record.points = path.map((point, i) => {
      if (i === 0) return { x: a.record.x, y: a.record.y };
      if (i === path.length - 1) return { x: b.record.x, y: b.record.y };
      return {
        x: ((point % columns) + 0.5) * spacing,
        y: (Math.floor(point / columns) + 0.5) * spacing,
      };
    });
  }
}
