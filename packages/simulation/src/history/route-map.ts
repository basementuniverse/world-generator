import type { Ruleset, Settings } from "@world-generator/schemas";
import type { Land } from "../land/land.ts";

/** The most points along one side of a history cell. More would be slow and add little. */
const DETAIL = 4;
/** Average flow from which a river is in the way of travellers, and from which it carries boats. */
const RIVER = { barrier: 25, boats: 60 };
/** Effort of getting over a river, and of doing so at a ford, in km of easy travel. */
const CROSSING = { usual: 6, ford: 1.5 };
/** Effort of loading goods onto a ship from an open beach, and in the best natural harbours. */
const EMBARK = { beach: 45, harbour: 10, mouth: 16 };
/** Water farther from land than this is open sea, in metres. */
const OFFSHORE = 25_000;

/**
 * The land as travellers see it, as a grid of points that is finer than the history cells. It never
 * changes. Roads are kept elsewhere.
 */
export interface RouteMap {
  columns: number;
  rows: number;
  /** Metres between points. */
  spacing: number;
  /** Whether a point is on water that boats can cross. */
  isWater: Uint8Array;
  /** Whether that water is out of sight of land. */
  isOpen: Uint8Array;
  /** Effort of each km, where open, dry ground is 1. */
  effort: Float64Array;
  /** Metres above the sea. It is 0 at sea. */
  height: Float64Array;
  /** Effort of getting over the river at a point on land, in km of easy travel. 0 without a river. */
  crossing: Float64Array;
  /** Whether boats can follow the river. */
  isNavigable: Uint8Array;
  /** Effort of changing between land and water, in km of easy travel. */
  embark: Float64Array;
}

export function createRouteMap(
  settings: Settings,
  { biomes }: Ruleset,
  land: Land,
  size: number,
  /** Spots that must be on land, because someone might settle there. */
  spots: readonly { x: number; y: number }[],
): RouteMap {
  const side = settings.cellSize / settings.terrainSpacing;
  let detail = Math.min(DETAIL, side);
  while (side % detail !== 0) detail--;
  const step = side / detail;
  const columns = settings.size.columns * detail;
  const rows = settings.size.rows * detail;
  const count = columns * rows;
  const spacing = settings.terrainSpacing * step;
  const terrain = land.height.info;
  const pointOf = (x: number, y: number) =>
    Math.min(rows - 1, Math.floor(y / spacing)) * columns +
    Math.min(columns - 1, Math.floor(x / spacing));

  const dry = new Float64Array(count);
  const dryEffort = new Float64Array(count);
  const wetEffort = new Float64Array(count);
  const height = new Float64Array(count);
  const isDry = biomes.map(({ on = "land" }) => on === "land");
  land.surface.biome.values.forEach((biome, i) => {
    const point =
      Math.floor(Math.floor(i / terrain.columns) / step) * columns +
      Math.floor((i % terrain.columns) / step);
    if (isDry[biome]) {
      dry[point]!++;
      dryEffort[point]! += biomes[biome]!.travel;
      height[point]! += land.height.values[i]!;
    } else wetEffort[point]! += biomes[biome]!.travel;
  });

  const samples = step * step;
  const isLand = new Uint8Array(count);
  for (let i = 0; i < count; i++) if (dry[i]! * 2 >= samples) isLand[i] = 1;
  for (const { x, y } of spots) if (dry[pointOf(x, y)]! > 0) isLand[pointOf(x, y)] = 1;
  const effort = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    effort[i] = isLand[i]
      ? dryEffort[i]! / dry[i]!
      : wetEffort[i]! / Math.max(1, samples - dry[i]!);
    height[i] = isLand[i] ? height[i]! / dry[i]! : 0;
  }

  const crossing = new Float64Array(count);
  const isNavigable = new Uint8Array(count);
  for (const { points } of land.rivers) {
    for (const { x, y, flow } of points) {
      const point = pointOf(x, y);
      if (!isLand[point]) continue;
      if (flow >= RIVER.barrier * size * size) crossing[point] = CROSSING.usual;
      if (flow >= RIVER.boats * size * size) isNavigable[point] = 1;
    }
  }
  const embark = new Float64Array(count).fill(EMBARK.beach);
  for (const { kind, x, y, value } of land.places) {
    const point = pointOf(x, y);
    if (kind === "ford" && crossing[point]! > 0) crossing[point] = CROSSING.ford;
    if (kind !== "harbour" && kind !== "river-mouth") continue;
    const best = kind === "harbour" ? EMBARK.harbour : EMBARK.mouth;
    // A poor harbour is still better than none.
    embark[point] = Math.min(embark[point]!, best * (2 - value));
  }
  const isWater = isLand.map((value) => 1 - value);
  return {
    columns,
    rows,
    spacing,
    isWater,
    isOpen: findOpenWater(isLand, columns, Math.max(1, Math.round((OFFSHORE * size) / spacing))),
    effort,
    height,
    crossing,
    isNavigable,
    embark,
  };
}

/** Marks water that is farther from land than the given number of points. */
export function findOpenWater(isLand: Uint8Array, columns: number, reach: number): Uint8Array {
  const distance = new Uint16Array(isLand.length).fill(0xffff);
  let edge: number[] = [];
  isLand.forEach((value, i) => {
    if (!value) return;
    distance[i] = 0;
    edge.push(i);
  });
  for (let far = 1; far <= reach && edge.length > 0; far++) {
    const next: number[] = [];
    for (const i of edge) {
      const column = i % columns;
      for (const other of [
        i - columns,
        i + columns,
        ...(column > 0 ? [i - 1] : []),
        ...(column < columns - 1 ? [i + 1] : []),
      ]) {
        if (other < 0 || other >= isLand.length || distance[other]! <= far) continue;
        distance[other] = far;
        next.push(other);
      }
    }
    edge = next;
  }
  return Uint8Array.from(distance, (value) => (value > reach ? 1 : 0));
}
