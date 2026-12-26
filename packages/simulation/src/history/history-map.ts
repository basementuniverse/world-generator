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

export function createHistoryMap(settings: Settings, { biomes }: Ruleset, land: Land): HistoryMap {
  const { columns, rows } = settings.size;
  const { each, cellOf } = sampleCells(settings);
  const isDry = biomes.map(({ on = "land" }) => on === "land");
  const { temperature, temperatureRange, rainfall } = land.climate;
  const share = new Float64Array(columns * rows);
  const risk = new Float64Array(columns * rows);
  land.surface.biome.values.forEach((biome, i) => {
    if (!isDry[biome]) return;
    const cell = cellOf(i);
    const degrees = temperature.values[i]! / 10;
    const warmest = degrees + temperatureRange.values[i]! / 20;
    const wetness = rainfall.values[i]! / evaporationLimit(degrees);
    share[cell]!++;
    risk[cell]! += Math.max(1 - smoothStep(0.3, 1.1, wetness), 1 - smoothStep(9, 18, warmest));
  });
  for (let cell = 0; cell < share.length; cell++) {
    if (share[cell]! > 0) risk[cell]! /= share[cell]!;
    share[cell]! /= each;
  }
  return {
    columns,
    rows,
    cellSize: settings.cellSize,
    size: measureLand(settings).size,
    land: share,
    risk,
  };
}
