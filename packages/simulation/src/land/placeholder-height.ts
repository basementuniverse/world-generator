import type { GridInfo, Settings } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import { terrainSize } from "../settings.ts";

const HIGHEST = 3000;
const DEEPEST = -4000;
const OCTAVES = 7;

/**
 * Simple noise surrounded by sea. It stands in for the land stage, so that settings, random numbers,
 * maps, checks and the viewer can be tested together. Milestone 1 replaces it.
 */
export function createPlaceholderHeight(
  settings: Settings,
  random: Random,
): { info: GridInfo; values: Float32Array<ArrayBuffer> } {
  const { columns, rows } = terrainSize(settings);
  const values = new Float32Array(columns * rows);

  const longest = Math.max(columns, rows);
  for (let octave = 0; octave < OCTAVES; octave++) {
    addNoise(values, columns, rows, longest / (4 * (1 << octave)), 1 / (2 << octave), random);
  }

  // Lower the edges, so that the sea always surrounds the land.
  const margin = Math.min(columns, rows) * 0.2;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const edge = Math.min(column, row, columns - 1 - column, rows - 1 - row);
      if (edge < margin) values[row * columns + column]! -= 1 - smooth(edge / margin);
    }
  }

  // Choose the sea level that gives the requested share of sea.
  const sorted = values.slice().sort();
  const lowest = sorted[0]!;
  const highest = sorted[sorted.length - 1]!;
  const seaLevel = sorted[Math.round(settings.seaShare * (sorted.length - 1))]!;
  for (let i = 0; i < values.length; i++) {
    const above = values[i]! - seaLevel;
    values[i] =
      above >= 0
        ? (above / (highest - seaLevel)) * HIGHEST
        : (above / (lowest - seaLevel)) * DEEPEST;
  }

  const spacing = settings.terrainSpacing;
  return {
    info: {
      path: "land/height.bin",
      layer: "height",
      meaning: "Height above sea level. Placeholder noise until the land stage is built.",
      unit: "m",
      numberType: "float32",
      columns,
      rows,
      spacing,
      origin: { x: spacing / 2, y: spacing / 2 },
    },
    values,
  };
}

/** Adds random values placed `period` samples apart, with smooth curves between them. */
function addNoise(
  values: Float32Array,
  columns: number,
  rows: number,
  period: number,
  strength: number,
  random: Random,
): void {
  const across = Math.floor((columns - 1) / period) + 2;
  const down = Math.floor((rows - 1) / period) + 2;
  const points = Float64Array.from({ length: across * down }, () => random.float() * strength);

  for (let row = 0; row < rows; row++) {
    const y = row / period;
    const top = Math.floor(y);
    const ty = smooth(y - top);
    for (let column = 0; column < columns; column++) {
      const x = column / period;
      const left = Math.floor(x);
      const tx = smooth(x - left);
      const p = top * across + left;
      const north = points[p]! + (points[p + 1]! - points[p]!) * tx;
      const south = points[p + across]! + (points[p + across + 1]! - points[p + across]!) * tx;
      values[row * columns + column]! += north + (south - north) * ty;
    }
  }
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}
