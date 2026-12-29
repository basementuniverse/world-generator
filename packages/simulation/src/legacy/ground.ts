import type { Ground, Point } from "@world-generator/schemas";
import { compass } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import type { Land } from "../land/land.ts";

/** Metres in each direction over which a slope is measured. */
const SLOPE = 2000;
/** From this slope on, in metres over 100 metres, the land falls somewhere, and a front faces that way. */
const STEEP = { falls: 0.5, faces: 3 };
/** Farthest that water counts as near, in metres. */
const NEAR = 15_000;

type Direction = Ground["falls"] & string;
type Water = NonNullable<Ground["water"]>;

/** One straight part of a river or a shore. */
interface Stretch {
  kind: "river" | "lake";
  id: string;
  from: Point;
  to: Point;
}

/** A free place on dry land. */
export interface Spot extends Point {
  height: number;
  region: string;
}

/** What `findSpot` has to look for. */
export interface Wish {
  /** Metres from the place that it belongs to. */
  least: number;
  most: number;
  stands: "high" | "level" | "low";
}

/** Fewest metres between two sites, so that a game can bring them closer together. */
const APART = 2000;
/** Metres around a place that it is compared with, because a high one should be seen from afar. */
const VIEW = 1500;
/** How much of that is chance, in metres of height. */
const TASTE = 40;
/** How many metres of height a rise of 1 metre over 100 is worth, for something that stands level. */
const LEVEL = 40;

/** Knows the land well enough to find places for sites, and to say what is around them. */
export class Surroundings {
  readonly #land: Land;
  readonly #used: Point[] = [];
  /** Rivers and shores, by the square of `NEAR` metres that they are in. */
  readonly #stretches = new Map<string, Stretch[]>();

  constructor(land: Land) {
    this.#land = land;
    const add = (kind: Stretch["kind"], id: string, points: readonly Point[]) => {
      for (let i = 1; i < points.length; i++) {
        const { x, y } = points[i]!;
        const before = points[i - 1]!;
        const stretch = { kind, id, from: { x: before.x, y: before.y }, to: { x, y } };
        const [west, east] = [Math.min(before.x, x), Math.max(before.x, x)].map(squareOf);
        const [north, south] = [Math.min(before.y, y), Math.max(before.y, y)].map(squareOf);
        for (let c = west!; c <= east!; c++) {
          for (let r = north!; r <= south!; r++) {
            const known = this.#stretches.get(`${c} ${r}`);
            if (known) known.push(stretch);
            else this.#stretches.set(`${c} ${r}`, [stretch]);
          }
        }
      }
    };
    for (const { id, points } of land.rivers) add("river", id, points);
    for (const { id, outline } of land.lakes) for (const shore of outline) add("lake", id, shore);
  }

  /** The height and region of a place that is already known. */
  spotAt({ x, y }: Point): Spot {
    const { height, areas, areaMaps } = this.#land;
    const sample = this.#sampleAt(x, y);
    return {
      x,
      y,
      height: Math.round(height.values[sample]! * 10) / 10,
      region: areas[areaMaps.region.values[sample]! - 1]!.id,
    };
  }

  isDry({ x, y }: Point): boolean {
    const { columns, rows, spacing } = this.#land.height.info;
    if (x < 0 || y < 0 || x >= columns * spacing || y >= rows * spacing) return false;
    return this.#isDry(this.#sampleAt(x, y));
  }

  /** Keeps others away from a place. */
  take({ x, y }: Point): void {
    this.#used.push({ x, y });
  }

  /** Finds a place on dry land near another, where nothing else stands, and takes it. */
  findSpot({ x, y }: Point, { least, most, stands }: Wish, random: Random): Spot | undefined {
    const { height } = this.#land;
    const { columns, rows, spacing } = height.info;
    const column = Math.floor(x / spacing);
    const row = Math.floor(y / spacing);
    // On an island or a narrow coast, it has to be farther away.
    const farthest = Math.max(most, spacing * 1.5);
    for (let reach = farthest; reach <= most * 8; reach *= 2) {
      const samples = Math.ceil(reach / spacing);
      let best = -1;
      let highest = -Infinity;
      for (let r = Math.max(0, row - samples); r <= Math.min(rows - 1, row + samples); r++) {
        for (
          let c = Math.max(0, column - samples);
          c <= Math.min(columns - 1, column + samples);
          c++
        ) {
          const across = (c + 0.5) * spacing - x;
          const down = (r + 0.5) * spacing - y;
          const distance = Math.sqrt(across * across + down * down);
          const sample = r * columns + c;
          if (distance < least || distance > reach) continue;
          if (!this.#isDry(sample) || !this.#isFree(c, r)) continue;
          const rise = this.#riseOf(c, r);
          const fit =
            stands === "high" ? rise : stands === "low" ? -rise : -LEVEL * this.#fallAt(c, r).slope;
          const value = fit + random.float() * TASTE;
          if (value <= highest) continue;
          highest = value;
          best = sample;
        }
      }
      if (best < 0) continue;
      const spot = this.spotAt({
        x: ((best % columns) + 0.5) * spacing,
        y: (Math.floor(best / columns) + 0.5) * spacing,
      });
      this.take(spot);
      return spot;
    }
    return undefined;
  }

  /** Describes the land around a place. Its front faces downhill, or else what it belongs to. */
  describe(place: Point, near: Point | undefined, random: Random): Ground {
    const { spacing } = this.#land.height.info;
    const [column, row] = [Math.floor(place.x / spacing), Math.floor(place.y / spacing)];
    const { slope, east, south } = this.#fallAt(column, row);
    const falls = slope >= STEEP.falls ? directionOf(east, south) : undefined;
    const water = this.#findWater(place);
    const chance = random.pick(compass);
    const towards =
      near && (near.x !== place.x || near.y !== place.y)
        ? directionOf(near.x - place.x, near.y - place.y)
        : undefined;
    return {
      slope: Math.round(slope * 10) / 10,
      ...(falls && { falls }),
      faces: (slope >= STEEP.faces ? falls : undefined) ?? towards ?? water?.towards ?? chance,
      ...(water && { water }),
    };
  }

  #sampleAt(x: number, y: number): number {
    const { columns, spacing } = this.#land.height.info;
    return Math.floor(y / spacing) * columns + Math.floor(x / spacing);
  }

  #isDry(sample: number): boolean {
    const { height, areaMaps, isLake } = this.#land;
    return (
      height.values[sample]! > 0 && areaMaps.region.values[sample]! > 0 && isLake[sample] === 0
    );
  }

  #isFree(column: number, row: number): boolean {
    const { spacing } = this.#land.height.info;
    return this.#used.every((other) => {
      const across = (column + 0.5) * spacing - other.x;
      const down = (row + 0.5) * spacing - other.y;
      return across * across + down * down >= APART * APART;
    });
  }

  /** Metres that a place rises above those around it. */
  #riseOf(column: number, row: number): number {
    const { info, values } = this.#land.height;
    const { columns, rows, spacing } = info;
    const view = Math.max(1, Math.round(VIEW / spacing));
    let sum = 0;
    let count = 0;
    for (let down = -view; down <= view; down += view) {
      for (let across = -view; across <= view; across += view) {
        const [c, r] = [column + across, row + down];
        if (c < 0 || r < 0 || c >= columns || r >= rows) continue;
        // The bottom of the sea cannot be seen, so a low shore does not count as high.
        sum += Math.max(0, values[r * columns + c]!);
        count++;
      }
    }
    return values[row * columns + column]! - sum / count;
  }

  /** How steep the land is, in metres over 100 metres, and which way it goes down. */
  #fallAt(column: number, row: number): { slope: number; east: number; south: number } {
    const { info, values } = this.#land.height;
    const { columns, rows, spacing } = info;
    const reach = Math.max(1, Math.round(SLOPE / spacing));
    const [west, right] = [Math.max(0, column - reach), Math.min(columns - 1, column + reach)];
    const [north, bottom] = [Math.max(0, row - reach), Math.min(rows - 1, row + reach)];
    const heightAt = (c: number, r: number) => Math.max(0, values[r * columns + c]!);
    const east = (heightAt(west, row) - heightAt(right, row)) / ((right - west) * spacing);
    const south =
      (heightAt(column, north) - heightAt(column, bottom)) / ((bottom - north) * spacing);
    return { slope: Math.sqrt(east * east + south * south) * 100, east, south };
  }

  /** The nearest river, lake or sea. */
  #findWater({ x, y }: Point): Water | undefined {
    let least = NEAR;
    let found: { kind: Water["kind"]; id: string; x: number; y: number } | undefined;
    for (let c = squareOf(x) - 1; c <= squareOf(x) + 1; c++) {
      for (let r = squareOf(y) - 1; r <= squareOf(y) + 1; r++) {
        for (const { kind, id, from, to } of this.#stretches.get(`${c} ${r}`) ?? []) {
          const [across, down] = [to.x - from.x, to.y - from.y];
          const length = across * across + down * down;
          const along = length === 0 ? 0 : ((x - from.x) * across + (y - from.y) * down) / length;
          const part = Math.max(0, Math.min(1, along));
          const nearest = { x: from.x + across * part, y: from.y + down * part };
          const distance = distanceBetween({ x, y }, nearest);
          if (distance >= least) continue;
          least = distance;
          found = { kind, id, ...nearest };
        }
      }
    }
    const { height, areas, areaMaps } = this.#land;
    const { columns, rows, spacing } = height.info;
    const reach = Math.ceil(least / spacing) + 1;
    const [column, row] = [Math.floor(x / spacing), Math.floor(y / spacing)];
    for (let r = Math.max(0, row - reach); r <= Math.min(rows - 1, row + reach); r++) {
      for (let c = Math.max(0, column - reach); c <= Math.min(columns - 1, column + reach); c++) {
        const sample = r * columns + c;
        if (height.values[sample]! >= 0) continue;
        const middle = { x: (c + 0.5) * spacing, y: (r + 0.5) * spacing };
        // The shore is about half way to the next sample.
        const distance = Math.max(0, distanceBetween({ x, y }, middle) - spacing / 2);
        if (distance >= least) continue;
        least = distance;
        found = { kind: "sea", id: areas[areaMaps.landmass.values[sample]! - 1]!.id, ...middle };
      }
    }
    if (!found) return undefined;
    const { kind, id } = found;
    const distance = Math.round(least);
    return {
      kind,
      id,
      distance,
      ...(distance > 0 && { towards: directionOf(found.x - x, found.y - y) }),
    };
  }
}

function squareOf(metres: number): number {
  return Math.floor(metres / NEAR);
}

export function distanceBetween(a: Point, b: Point): number {
  return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
}

/** The nearest of the eight directions. The tangent of 22.5 degrees divides them. */
export function directionOf(east: number, south: number): Direction {
  const TANGENT = Math.SQRT2 - 1;
  const isAcross = Math.abs(east) > Math.abs(south) * TANGENT;
  const isDown = Math.abs(south) > Math.abs(east) * TANGENT;
  const vertical = south > 0 ? "south" : "north";
  const horizontal = east > 0 ? "east" : "west";
  if (isAcross && isDown) return `${vertical}-${horizontal}`;
  return isAcross ? horizontal : vertical;
}
