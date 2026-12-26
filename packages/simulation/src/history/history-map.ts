import type { Ruleset, Settings } from "@world-generator/schemas";
import { evaporationLimit } from "../land/climate.ts";
import { measureLand, smoothStep } from "../land/height.ts";
import type { Land } from "../land/land.ts";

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
    risk[cell]! += Math.max(1 - smoothStep(0.3, 1.1, wetness), 1 - smoothStep(9, 18, warmest));
  });
  const travel = new Float64Array(columns * rows);
  for (let cell = 0; cell < share.length; cell++) {
    const samples = share[cell]!;
    travel[cell] = samples > 0 ? ground[cell]! / samples : water[cell]! / each;
    if (samples > 0) risk[cell]! /= samples;
    share[cell]! /= each;
  }
  return {
    columns,
    rows,
    cellSize: settings.cellSize,
    size: measureLand(settings).size,
    land: share,
    risk,
    travel,
    isSouth: findSouth(settings),
    homes: land.homes.map(({ values }) => Float64Array.from(values, (value) => value / 100)),
    wildFood: findWildFood(settings, ruleset, land, share),
  };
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
