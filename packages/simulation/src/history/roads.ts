import type { Road } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { LowestFirst, NEIGHBOURS } from "../land/drainage.ts";
import type { RouteMap } from "./route-map.ts";

/** Metres of climb that are as hard as one more km of easy travel. */
const CLIMB = 60;
/**
 * Effort of water travel, compared with the effort that the ruleset gives for crossing it. At sea,
 * this is for people who do not know how to sail.
 */
const BOAT = { coast: 0.8, open: 6, river: 0.45 };
/** Effort of land travel on a track and on a road, compared with none. */
const EASE = [1, 0.75, 0.55] as const;
/** Loads a year from which a path becomes a track, and a track a road. */
const WEAR = [15, 150] as const;
/** A track or road is lost when its traffic falls below this share of what made it. */
const LOST = 0.25;
/** How much of last year's average traffic counts, so that one year changes little. */
const MEMORY = 0.92;

/** Kinds of step from a point to one beside it. */
const STEP = { none: 0, land: 1, shore: 2, coast: 3, open: 4 } as const;

interface Edge {
  /** Its two points, with the lower number first. */
  from: number;
  to: number;
  use: number;
  average: number;
  /** 0 for nothing, 1 for a track and 2 for a road. */
  level: number;
  /** The best that it ever was. */
  best: number;
  built: number;
  /** The year in which it was lost, if it is lost now. */
  lost: number | undefined;
}

/** A stretch of track or road that nobody used any more from some year on. */
export interface LostRoad {
  /** The last year in which it was there. */
  year: number;
  quality: Road["quality"];
  /** How long it is, in metres. */
  length: number;
  /** Where its middle is. */
  x: number;
  y: number;
  /** The year in which people used its middle again, if they did. */
  until?: number;
}

/** Finds ways over the map, and turns those that are used into tracks and roads. */
export class Roads {
  readonly map: RouteMap;
  readonly #edges = new Map<number, Edge>();
  readonly #effort: Float64Array;
  readonly #before: Int32Array;
  readonly #seen: Uint32Array;
  readonly #done: Uint32Array;
  /** Whether any track or road touches a point, so that most edges need no lookup. */
  readonly #hasRoad: Uint8Array;
  /**
   * Effort of the step from each point to each of the eight around it, where there is no road. For
   * steps over water, it does not count how good the ships are.
   */
  readonly #steps: Float64Array;
  /** What kind of step each of those is. */
  readonly #kinds: Uint8Array;
  readonly #queue = new LowestFirst();
  readonly #losses: { edge: Edge; road: LostRoad }[] = [];
  #run = 0;

  constructor(map: RouteMap) {
    const count = map.columns * map.rows;
    this.map = map;
    this.#effort = new Float64Array(count);
    this.#before = new Int32Array(count);
    this.#seen = new Uint32Array(count);
    this.#done = new Uint32Array(count);
    this.#hasRoad = new Uint8Array(count);
    this.#steps = new Float64Array(count * 8);
    this.#kinds = new Uint8Array(count * 8);
    this.#measureSteps();
  }

  /** Works out every step once, because the land never changes. */
  #measureSteps(): void {
    const { columns, rows, spacing, isWater, isOpen, effort } = this.map;
    for (let from = 0; from < columns * rows; from++) {
      const column = from % columns;
      const row = Math.floor(from / columns);
      for (let n = 0; n < 8; n++) {
        const { across, down } = NEIGHBOURS[n]!;
        const c = column + across;
        const r = row + down;
        if (c < 0 || r < 0 || c >= columns || r >= rows) continue;
        const to = r * columns + c;
        const distance = n < 4 ? spacing / 1000 : (spacing / 1000) * Math.SQRT2;
        const step = from * 8 + n;
        if (isWater[from] && isWater[to]) {
          this.#kinds[step] = isOpen[from] || isOpen[to] ? STEP.open : STEP.coast;
          this.#steps[step] = (distance * (effort[from]! + effort[to]!)) / 2;
        } else {
          this.#kinds[step] = isWater[from] || isWater[to] ? STEP.shore : STEP.land;
          this.#steps[step] = this.cost(from, to, distance);
        }
      }
    }
  }

  pointAt(x: number, y: number): number {
    const { columns, spacing } = this.map;
    return Math.floor(y / spacing) * columns + Math.floor(x / spacing);
  }

  /** Effort of going from a point to one beside it. `distance` is in km, and `seaEffort` as in `Travel`. */
  cost(from: number, to: number, distance: number, seaEffort = 1): number {
    const { isWater, isOpen, effort, height, crossing, isNavigable, embark } = this.map;
    if (isWater[from] !== isWater[to]) return distance + embark[isWater[from] ? to : from]!;
    const usual = (distance * (effort[from]! + effort[to]!)) / 2;
    if (isWater[from]) {
      return usual * seaEffort * (isOpen[from] || isOpen[to] ? BOAT.open : BOAT.coast);
    }
    const level =
      this.#hasRoad[from] && this.#hasRoad[to]
        ? (this.#edges.get(this.#key(from, to))?.level ?? 0)
        : 0;
    let total = usual * EASE[level]!;
    const climb = Math.abs(height[from]! - height[to]!) / CLIMB;
    total += level > 0 ? climb * 0.7 : climb;
    if (isNavigable[from] && isNavigable[to]) total = Math.min(total, distance * BOAT.river);
    // Half of the river is crossed on the way in, and half on the way out. A road has a bridge.
    else if ((crossing[from] === 0) !== (crossing[to] === 0)) {
      total += ((crossing[from]! + crossing[to]!) / 2) * (level === 2 ? 0.2 : 1);
    }
    return total;
  }

  /**
   * Visits every point within reach, nearest first, until `found` returns false. `pathTo` can then
   * be used until the next visit.
   */
  visit(
    from: number,
    reach: number,
    found: (point: number, effort: number) => boolean | void,
    seaEffort = 1,
  ): void {
    const { columns, spacing } = this.map;
    const offsets = NEIGHBOURS.map(({ across, down }) => down * columns + across);
    const kinds = this.#kinds;
    const steps = this.#steps;
    const hasRoad = this.#hasRoad;
    const efforts = this.#effort;
    const before = this.#before;
    const seen = this.#seen;
    const done = this.#done;
    const coast = BOAT.coast;
    const open = BOAT.open;
    const run = ++this.#run;
    const queue = this.#queue;
    queue.clear();
    const straight = spacing / 1000;
    efforts[from] = 0;
    before[from] = -1;
    seen[from] = run;
    queue.add(from, 0);
    while (!queue.isEmpty) {
      const point = queue.take();
      if (done[point] === run) continue;
      done[point] = run;
      const effort = efforts[point]!;
      if (found(point, effort) === false) return;
      for (let n = 0; n < 8; n++) {
        const kind = kinds[point * 8 + n]!;
        if (kind === STEP.none) continue;
        const next = point + offsets[n]!;
        if (done[next] === run) continue;
        let step = steps[point * 8 + n]!;
        if (kind === STEP.coast) step = step * seaEffort * coast;
        else if (kind === STEP.open) step = step * seaEffort * open;
        else if (kind === STEP.land && hasRoad[point] && hasRoad[next]) {
          step = this.cost(point, next, n < 4 ? straight : straight * Math.SQRT2);
        }
        const total = effort + step;
        if (total > reach || (seen[next] === run && total >= efforts[next]!)) continue;
        seen[next] = run;
        efforts[next] = total;
        before[next] = point;
        queue.add(next, total);
      }
    }
  }

  /** The points on the way from the start of the last visit to one that it found. */
  pathTo(point: number): number[] {
    const path = [point];
    while (this.#before[point]! >= 0) path.push((point = this.#before[point]!));
    return path.reverse();
  }

  /** Counts loads that were carried along a path. */
  use(path: readonly number[], loads: number): void {
    const { isWater } = this.map;
    for (let i = 1; i < path.length; i++) {
      const from = Math.min(path[i - 1]!, path[i]!);
      const to = Math.max(path[i - 1]!, path[i]!);
      if (isWater[from] || isWater[to]) continue;
      const key = this.#key(from, to);
      const edge = this.#edges.get(key);
      if (edge) edge.use += loads;
      else {
        this.#edges.set(key, {
          from,
          to,
          use: loads,
          average: 0,
          level: 0,
          best: 0,
          built: 0,
          lost: undefined,
        });
      }
    }
  }

  /** Improves what was used in the last year, and lets the rest decay. */
  update(year: number): void {
    const lost: Edge[] = [];
    for (const edge of this.#edges.values()) {
      edge.average = edge.average * MEMORY + edge.use * (1 - MEMORY);
      edge.use = 0;
      if (edge.level < 2 && edge.average >= WEAR[edge.level]!) {
        if (edge.level === 0) {
          edge.built = year;
          for (const { edge: other, road } of this.#losses) {
            if (other === edge && road.until === undefined) road.until = year;
          }
        }
        edge.level++;
        edge.best = Math.max(edge.best, edge.level);
        edge.lost = undefined;
        this.#hasRoad[edge.from] = this.#hasRoad[edge.to] = 1;
      } else if (edge.level > 0 && edge.average < WEAR[edge.level - 1]! * LOST) {
        edge.level--;
        if (edge.level === 0) {
          edge.lost = year;
          lost.push(edge);
        }
      }
    }
    if (lost.length > 0) this.#remember(lost, year);
  }

  /** Every stretch that was lost, in order. An earlier year has the same ones, up to then. */
  get lost(): LostRoad[] {
    return this.#losses.map(({ road }) => ({ ...road }));
  }

  /** Joins what was lost in one year into stretches. */
  #remember(lost: readonly Edge[], year: number): void {
    const { columns, spacing } = this.map;
    const at = new Map<number, Edge[]>();
    for (const edge of lost) {
      for (const point of [edge.from, edge.to]) at.set(point, [...(at.get(point) ?? []), edge]);
    }
    const used = new Set<Edge>();
    for (const first of lost) {
      if (used.has(first)) continue;
      used.add(first);
      const stretch = [first];
      for (const edge of stretch) {
        for (const next of [...at.get(edge.from)!, ...at.get(edge.to)!]) {
          if (used.has(next)) continue;
          used.add(next);
          stretch.push(next);
        }
      }
      const place = (point: number) => ({
        x: ((point % columns) + 0.5) * spacing,
        y: (Math.floor(point / columns) + 0.5) * spacing,
      });
      const ends = stretch.map(({ from, to }) => [place(from), place(to)] as const);
      const middle = {
        x: ends.reduce((sum, [a, b]) => sum + a.x + b.x, 0) / (2 * ends.length),
        y: ends.reduce((sum, [a, b]) => sum + a.y + b.y, 0) / (2 * ends.length),
      };
      const away = (i: number) => {
        const { x, y } = ends[i]![0];
        return (x - middle.x) * (x - middle.x) + (y - middle.y) * (y - middle.y);
      };
      const nearest = ends.reduce((best, _, i) => (away(i) < away(best) ? i : best), 0);
      this.#losses.push({
        edge: stretch[nearest]!,
        road: {
          year,
          quality: stretch.some(({ best }) => best === 2) ? "road" : "track",
          length: ends.reduce(
            (sum, [a, b]) => sum + (a.x !== b.x && a.y !== b.y ? spacing * Math.SQRT2 : spacing),
            0,
          ),
          ...ends[nearest]![0],
        },
      });
    }
  }

  /** Whether there is water within a few points. */
  isNearWater(point: number, reach: number): boolean {
    const { columns, rows, isWater } = this.map;
    const column = point % columns;
    const row = Math.floor(point / columns);
    for (let r = Math.max(0, row - reach); r <= Math.min(rows - 1, row + reach); r++) {
      for (let c = Math.max(0, column - reach); c <= Math.min(columns - 1, column + reach); c++) {
        if (isWater[r * columns + c]) return true;
      }
    }
    return false;
  }

  /** How many tracks and roads meet at a point. */
  meetingAt(point: number): number {
    if (!this.#hasRoad[point]) return 0;
    const { columns, rows } = this.map;
    const column = point % columns;
    const row = Math.floor(point / columns);
    let count = 0;
    for (const { across, down } of NEIGHBOURS) {
      const c = column + across;
      const r = row + down;
      if (c < 0 || r < 0 || c >= columns || r >= rows) continue;
      if ((this.#edges.get(this.#key(point, r * columns + c))?.level ?? 0) > 0) count++;
    }
    return count;
  }

  /**
   * Joins all that is or was a track or road into lines. Each has the same quality all along, was
   * built within the same few years, and ends where it meets others.
   */
  records(seed: string, period: number): Road[] {
    const { columns, spacing } = this.map;
    /** Edges that can be parts of the same line have the same group. */
    const groupOf = ({ level, best, built, lost }: Edge) =>
      [
        level,
        best,
        Math.floor(built / period),
        lost === undefined ? "" : Math.floor(lost / period),
      ].join();
    const real = [...this.#edges.values()].filter(({ best }) => best > 0);
    const at = new Map<number, Edge[]>();
    for (const edge of real) {
      for (const point of [edge.from, edge.to]) {
        const known = at.get(point);
        if (known) known.push(edge);
        else at.set(point, [edge]);
      }
    }
    const used = new Set<Edge>();
    /** The next part of a line, or nothing where it ends. */
    const follow = (edge: Edge, point: number) => {
      const others = at.get(point)!;
      if (others.length !== 2) return undefined;
      const next = others[0] === edge ? others[1]! : others[0]!;
      return used.has(next) || groupOf(next) !== groupOf(edge) ? undefined : next;
    };
    const lines: Road[] = [];
    for (const first of real) {
      if (used.has(first)) continue;
      used.add(first);
      const line = [first.from, first.to];
      const parts = [first];
      for (const isForward of [true, false]) {
        let edge = first;
        for (;;) {
          const end = isForward ? line[line.length - 1]! : line[0]!;
          const next = follow(edge, end);
          if (!next) break;
          used.add(next);
          parts.push(next);
          const point = next.from === end ? next.to : next.from;
          if (isForward) line.push(point);
          else line.unshift(point);
          edge = next;
        }
      }
      const points = line.map((point) => ({
        x: ((point % columns) + 0.5) * spacing,
        y: (Math.floor(point / columns) + 0.5) * spacing,
      }));
      const built = Math.min(...parts.map(({ built }) => built));
      const { best, lost } = first;
      lines.push({
        id: createId("road", seed, { from: points[0], to: points[points.length - 1], points }),
        quality: best === 2 ? "road" : "track",
        built,
        ...(lost !== undefined && { abandoned: Math.max(...parts.map(({ lost }) => lost!)) }),
        traffic: Math.round(parts.reduce((sum, { average }) => sum + average, 0) / parts.length),
        points,
      });
    }
    return lines;
  }

  #key(a: number, b: number): number {
    const from = Math.min(a, b);
    const step = Math.abs(a - b);
    // East, south-west, south or south-east.
    const direction = step === 1 ? 0 : step - this.map.columns + 2;
    return from * 4 + direction;
  }
}
