import { createRater } from "../deep-history/spots.ts";
import type { Deposit, Disaster, Ruleset, Settings } from "@world-generator/schemas";
import { evaporationLimit } from "../land/climate.ts";
import { measureLand, smoothStep } from "../land/height.ts";
import type { Land } from "../land/land.ts";
import { createRouteMap, type RouteMap } from "./route-map.ts";

/**
 * The land as the history sees it, by history cell. It never changes. Simulation systems use nothing
 * else about the land, so that a test can give them a small map made by hand.
 */
export interface HistoryMap {
  columns: number;
  rows: number;
  /** Width of a cell in metres. */
  cellSize: number;
  /** 1 for full-sized land, and less for small worlds. */
  size: number;
  /** Share of each cell that is dry land, from 0 to 1. */
  land: Float64Array;
  /** How much harvests vary from year to year, from 0 to 1. It is high where it is dry or cold. */
  risk: Float64Array;
  /** Effort of crossing each cell, where open, dry ground is 1. Cells without land are crossed by boat. */
  travel: Float64Array;
  /** Whether the seasons are the other way round. */
  isSouth: Uint8Array;
  /** How well each people could live in each cell, from 0 to 1, in the order of the ruleset. */
  homes: readonly Float64Array[];
  /** People that fish and similar resources could feed in each cell. */
  wildFood: Float64Array;
  /** The region that most of each cell is in, as a position in `regions`, or -1 at sea. */
  region: Int32Array;
  regions: readonly Region[];
  /** The best spot for a settlement in each cell that has land. */
  sites: readonly (Site | undefined)[];
  deposits: readonly Deposit[];
  /** How much each resource that is spread over the land covers of each cell, from 0 to 100. */
  covers: ReadonlyMap<string, ArrayLike<number>>;
  /** Share of each cell that trees cover by nature, from 0 to 1. */
  forest: Float64Array;
  /** The cells where each kind of disaster can strike. */
  dangers: ReadonlyMap<string, readonly number[]>;
  /** A finer map, for finding ways. */
  routes: RouteMap;
}

export interface Region {
  id: string;
  x: number;
  y: number;
}

export interface Site {
  x: number;
  y: number;
  height: number;
  /** How much better it is than ordinary ground, from 0 to 1. */
  value: number;
  /** The natural place that is here, such as a harbour. */
  place?: string;
}

/** The terrain samples in every history cell. */
export interface CellSamples {
  /** Terrain samples in one cell. */
  each: number;
  /** The cell that a sample is in. */
  cellOf: (sample: number) => number;
}

export function sampleCells(settings: Settings): CellSamples {
  const side = settings.cellSize / settings.terrainSpacing;
  const { columns } = settings.size;
  return {
    each: side * side,
    cellOf: (sample) =>
      Math.floor(Math.floor(sample / (columns * side)) / side) * columns +
      Math.floor((sample % (columns * side)) / side),
  };
}

export function createHistoryMap(settings: Settings, ruleset: Ruleset, land: Land): HistoryMap {
  const { biomes } = ruleset;
  const { columns, rows } = settings.size;
  const { each, cellOf } = sampleCells(settings);
  const isDry = biomes.map(({ on = "land" }) => on === "land");
  const { temperature, temperatureRange, rainfall } = land.climate;
  const share = new Float64Array(columns * rows);
  const risk = new Float64Array(columns * rows);
  const ground = new Float64Array(columns * rows);
  const water = new Float64Array(columns * rows);
  const forest = new Float64Array(columns * rows);
  land.surface.biome.values.forEach((biome, i) => {
    const cell = cellOf(i);
    const effort = biomes[biome]!.travel;
    if (!isDry[biome]) {
      water[cell]! += effort;
      return;
    }
    ground[cell]! += effort;
    const degrees = temperature.values[i]! / 10;
    const warmest = degrees + temperatureRange.values[i]! / 20;
    const wetness = rainfall.values[i]! / evaporationLimit(degrees);
    share[cell]!++;
    forest[cell]! += (biomes[biome]!.trees ?? 0) / each;
    risk[cell]! += Math.max(1 - smoothStep(0.3, 1.1, wetness), 1 - smoothStep(9, 18, warmest));
  });
  const travel = new Float64Array(columns * rows);
  for (let cell = 0; cell < share.length; cell++) {
    const samples = share[cell]!;
    travel[cell] = samples > 0 ? ground[cell]! / samples : water[cell]! / each;
    if (samples > 0) risk[cell]! /= samples;
    share[cell]! /= each;
  }
  const sites = findSites(settings, land, isDry);
  const { size } = measureLand(settings);
  const rate = createRater(settings, land, sites);
  const findDanger = ({ where }: Disaster) => {
    const fits = rate(where);
    return sites.flatMap((_, cell) => (fits(cell) === 1 ? [cell] : []));
  };
  const spots = [...sites.filter((site) => site !== undefined), ...land.deposits];
  return {
    columns,
    rows,
    cellSize: settings.cellSize,
    size,
    land: share,
    risk,
    travel,
    isSouth: findSouth(settings),
    homes: land.homes.map(({ values }) => Float64Array.from(values, (value) => value / 100)),
    wildFood: findWildFood(settings, ruleset, land, share),
    ...findRegions(settings, land),
    sites,
    deposits: land.deposits,
    covers: new Map(
      land.covers.map(({ info, values }) => [info.layer.replace(/^resource-/, ""), values]),
    ),
    forest,
    dangers: new Map(ruleset.disasters.map((disaster) => [disaster.id, findDanger(disaster)])),
    routes: createRouteMap(settings, ruleset, land, size, spots),
  };
}

function findRegions(settings: Settings, { areas, areaMaps }: Land) {
  const { cellOf } = sampleCells(settings);
  const regions: Region[] = [];
  /** The position in `regions` of each area. */
  const numbers = areas.map(({ id, kind, centre }) =>
    kind === "region" ? regions.push({ id, x: centre.x, y: centre.y }) - 1 : -1,
  );
  const counts = new Map<number, Map<number, number>>();
  areaMaps.region.values.forEach((area, i) => {
    if (area === 0) return;
    const cell = cellOf(i);
    let inCell = counts.get(cell);
    if (!inCell) counts.set(cell, (inCell = new Map()));
    const region = numbers[area - 1]!;
    inCell.set(region, (inCell.get(region) ?? 0) + 1);
  });
  const region = new Int32Array(settings.size.columns * settings.size.rows).fill(-1);
  for (const [cell, inCell] of counts) {
    region[cell] = [...inCell].sort(([a, x], [b, y]) => y - x || a - b)[0]![0];
  }
  return { region, regions };
}

/** How much each kind of natural place helps a settlement, compared with a perfect spot. */
const PLACE_VALUE = {
  harbour: 1,
  "river-mouth": 0.9,
  confluence: 0.8,
  ford: 0.7,
  pass: 0.4,
  hill: 0.3,
} as const;

function findSites(settings: Settings, land: Land, isDry: readonly boolean[]) {
  const { cellOf } = sampleCells(settings);
  const { columns, spacing } = land.height.info;
  const { values: height } = land.height;
  const biome = land.surface.biome.values;
  const soil = land.surface.soil.values;
  const sites = new Array<Site | undefined>(settings.size.columns * settings.size.rows).fill(
    undefined,
  );
  const best = new Float64Array(sites.length).fill(-1);
  for (let i = 0; i < height.length; i++) {
    if (!isDry[biome[i]!]) continue;
    // Good soil also means flat ground, usually beside a river. Low ground breaks ties.
    const value = soil[i]! / 100 - height[i]! / 1e6;
    const cell = cellOf(i);
    if (value <= best[cell]!) continue;
    best[cell] = value;
    sites[cell] = {
      x: ((i % columns) + 0.5) * spacing,
      y: (Math.floor(i / columns) + 0.5) * spacing,
      height: Math.round(height[i]! * 10) / 10,
      value: 0,
    };
  }
  for (const { id, kind, x, y, height, value: quality } of land.places) {
    const sample = Math.floor(y / spacing) * columns + Math.floor(x / spacing);
    const cell = cellOf(sample);
    const value = PLACE_VALUE[kind] * quality;
    if (value > (sites[cell]?.value ?? 1)) sites[cell] = { x, y, height, value, place: id };
  }
  return sites;
}

function findSouth({ size, latitude }: Settings): Uint8Array {
  const { columns, rows } = size;
  return Uint8Array.from({ length: columns * rows }, (_, cell) => {
    const down = (Math.floor(cell / columns) + 0.5) / rows;
    return latitude.north + (latitude.south - latitude.north) * down < 0 ? 1 : 0;
  });
}

/** Share of what a cell and the four beside it offer that people in the cell can use. */
const WILD_SHARE = 0.35;

function findWildFood(
  settings: Settings,
  { resources }: Ruleset,
  { covers }: Land,
  share: Float64Array,
): Float64Array {
  const { columns, rows } = settings.size;
  const area = (settings.cellSize * settings.cellSize) / 1e6;
  const result = new Float64Array(share.length);
  for (const resource of resources) {
    if (resource.kind !== "cover" || !resource.feeds) continue;
    const { values } = covers.find(({ info }) => info.layer === `resource-${resource.id}`)!;
    const each = (resource.feeds * area * WILD_SHARE) / 100;
    for (let cell = 0; cell < share.length; cell++) {
      if (share[cell] === 0) continue;
      const column = cell % columns;
      let sum = values[cell]!;
      if (column > 0) sum += values[cell - 1]!;
      if (column < columns - 1) sum += values[cell + 1]!;
      if (cell >= columns) sum += values[cell - columns]!;
      if (cell < columns * (rows - 1)) sum += values[cell + columns]!;
      result[cell]! += sum * each;
    }
  }
  return result;
}
