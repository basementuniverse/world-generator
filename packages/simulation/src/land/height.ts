import type { GridInfo, Settings } from "@world-generator/schemas";
import { exp } from "../basics/math.ts";
import { RandomStreams } from "../basics/random.ts";
import { terrainSize } from "../settings.ts";
import { Field } from "./field.ts";
import { Noise } from "./noise.ts";
import { createPlateFields, createPlates, FIELD_DETAIL } from "./plates.ts";
import { distanceToSea, raiseSea } from "./sea-level.ts";

/** Heights and depths never go beyond this, in metres. */
const LIMIT = 5000;
/** How far apart plates are on average, in metres. */
const PLATE_WIDTH = 200_000;

/** What moved the ground, at a position in metres. Each value is from 0 to about 1. */
export interface Geology {
  youngMountains: (x: number, y: number) => number;
  oldMountains: (x: number, y: number) => number;
  rift: (x: number, y: number) => number;
}

/** How large the features of the land are. */
export function measureLand(settings: Settings) {
  // Small worlds have smaller plates, so that even one valley or island has a varied shape.
  const { columns, rows } = terrainSize(settings);
  const width = Math.sqrt(columns * rows) * settings.terrainSpacing;
  const plateWidth = Math.min(PLATE_WIDTH, width / Math.sqrt(8));
  return {
    plateWidth,
    /** 1 for full-sized features, and less in small worlds. */
    size: plateWidth / PLATE_WIDTH,
    /** Small worlds also have lower mountains, which would otherwise be impossibly steep. */
    relief: Math.min(1, Math.sqrt(plateWidth / 100_000)),
  };
}

/** Makes the ground, before rivers wear it down. */
export function createHeight(
  settings: Settings,
  streams: RandomStreams,
): { info: GridInfo; values: Float32Array<ArrayBuffer>; geology: Geology } {
  const { columns, rows } = terrainSize(settings);
  const spacing = settings.terrainSpacing;
  const worldWidth = columns * spacing;
  const worldHeight = rows * spacing;

  const { plateWidth, relief } = measureLand(settings);
  const width = worldWidth / plateWidth;
  const height = worldHeight / plateWidth;
  const sample = spacing / plateWidth;

  const shape = new Noise(streams.open("land/shape"));
  const landShare = 1 - settings.seaShare;
  const plates = createPlates(width, height, landShare, streams.open("land/plates"));
  const now = createPlateFields(width, height, plates, shape);
  // An older set of plates, long since joined, leaves worn mountains far from today's boundaries.
  const oldShape = new Noise(streams.open("land/old-shape"));
  const oldPlates = createPlates(width, height, 1, streams.open("land/old-plates"));
  const old = createPlateFields(width, height, oldPlates, oldShape);

  const coast = new Noise(streams.open("land/coast"));
  const hills = new Noise(streams.open("land/hills"));
  const crests = new Noise(streams.open("land/crests"));
  /** Layers needed for bumps of a given size to reach the smallest that the map can show. */
  const octaves = (size: number) => {
    let count = 1;
    while (size > sample * 4 && count < 12) {
      size /= 2;
      count++;
    }
    return count;
  };
  const coastOctaves = octaves(1 / 0.9);
  const raggedOctaves = octaves(1 / 7);
  const hillOctaves = octaves(1 / 6);
  const crestOctaves = octaves(1 / 5);

  // How readily each place stays above the sea. It has no unit until the sea level is known.
  const ground = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) * sample;
    for (let column = 0; column < columns; column++) {
      const x = (column + 0.5) * sample;
      const fx = x * FIELD_DETAIL;
      const fy = y * FIELD_DETAIL;
      ground[row * columns + column] =
        now.crust.at(fx, fy) +
        coast.layered(x * 0.9, y * 0.9, coastOctaves) * 0.6 +
        // Some coasts are ragged, and others smooth.
        coast.layered(x * 7 + 11, y * 7, raggedOctaves) *
          smoothStep(-0.3, 0.6, hills.at(x * 1.3, y * 1.3 + 60)) *
          0.16 +
        now.uplift.at(fx, fy) * 0.45 +
        old.uplift.at(fx, fy) * 0.12 -
        now.rift.at(fx, fy) * 0.3;
    }
  }
  sinkEdges(ground, columns, rows, settings.seaShare, sample, coast);
  const sea = raiseSea(ground, columns, rows, settings.seaShare);

  const toSea = distanceToSea(sea.covered, columns, rows);
  // Distances have creases, which would show as stripes on mountains near the sea.
  const inlandness = new Field(now.crust.columns, now.crust.rows);
  for (let row = 0; row < inlandness.rows; row++) {
    const nearestRow = Math.min(rows - 1, Math.floor(row / FIELD_DETAIL / sample));
    for (let column = 0; column < inlandness.columns; column++) {
      const nearestColumn = Math.min(columns - 1, Math.floor(column / FIELD_DETAIL / sample));
      inlandness.values[row * inlandness.columns + column] =
        toSea[nearestRow * columns + nearestColumn]! * sample;
    }
  }
  inlandness.blur(2);

  const detail = FIELD_DETAIL / plateWidth;
  const values = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) * sample;
    for (let column = 0; column < columns; column++) {
      const x = (column + 0.5) * sample;
      const fx = x * FIELD_DETAIL;
      const fy = y * FIELD_DETAIL;
      const i = row * columns + column;
      const uplift = now.uplift.at(fx, fy);
      let metres: number;
      if (sea.covered[i]) {
        const depth = sea.level - ground[i]!;
        // A shallow shelf, then a steep slope to the ocean floor.
        const floor =
          3600 +
          hills.layered(x * 2, y * 2, 4) * 500 +
          now.trench.at(fx, fy) * 1800 -
          now.rift.at(fx, fy) * 1000 -
          uplift * 1200;
        metres = -1 - Math.min(1, depth / 0.12) * 140 - smoothStep(0.1, 0.6, depth) * floor;
      } else {
        // Using the distance, not the level, keeps low ground that the sea never reached dry.
        const beach = smoothStep(0, 0.03, toSea[i]! * sample);
        const distance = inlandness.at(fx, fy);
        const inland = beach * smoothStep(0, 0.14, distance);
        const upland = now.upland.at(fx, fy);
        const oldUplift = old.uplift.at(fx, fy);
        const ridge = crests.ridged(x * 5, y * 5, crestOctaves);
        const rough = smoothStep(-0.2, 0.9, hills.at(x * 1.7 + 30, y * 1.7) + upland * 0.7);
        const bumps = 0.5 + 0.5 * hills.layered(x * 6, y * 6, hillOctaves);
        metres =
          1 +
          beach * (distance / (distance + 0.3)) * 300 +
          inland *
            (rough * Math.max(0, bumps) * 420 +
              upland * 500 +
              uplift * (700 + ridge * 4200) +
              oldUplift * (150 + ridge * 1300));
      }
      values[i] = limit(metres) * relief;
    }
  }

  return {
    info: {
      path: "land/height.bin",
      layer: "height",
      meaning: "Height above sea level. Everything below 0 is sea.",
      unit: "m",
      numberType: "float32",
      columns,
      rows,
      spacing,
      origin: { x: spacing / 2, y: spacing / 2 },
    },
    values,
    geology: {
      youngMountains: (x, y) => now.uplift.at(x * detail, y * detail),
      oldMountains: (x, y) => old.uplift.at(x * detail, y * detail),
      rift: (x, y) => now.rift.at(x * detail, y * detail),
    },
  };
}

/** Compresses the largest heights and depths, so that they approach the limit but never reach it. */
export function limit(metres: number): number {
  const size = Math.abs(metres);
  const free = LIMIT * 0.6;
  if (size <= free) return metres;
  const over = (size - free) / (LIMIT - free);
  return Math.sign(metres) * (free + (LIMIT - free) * (over / (1 + over)));
}

/** Lowers the ground toward the edges of the map, by an uneven distance, so that they are always sea. */
function sinkEdges(
  ground: Float32Array,
  columns: number,
  rows: number,
  seaShare: number,
  sample: number,
  shape: Noise,
): void {
  let lowest = Infinity;
  for (const value of ground) lowest = Math.min(lowest, value);
  // Wide enough to hide the edge, but never so wide that it needs more sea than there should be.
  const margin = Math.min(columns, rows) * (1 - Math.sqrt(1 - seaShare)) * 0.35;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const across = Math.min(column, columns - 1 - column) / margin;
      const down = Math.min(row, rows - 1 - row) / margin;
      if (across >= 8 && down >= 8) continue;
      const uneven = exp(shape.layered(column * sample + 70, row * sample + 20, 4) * 1.6);
      const keep = smoothStep(0, 1, across * uneven) * smoothStep(0, 1, down * uneven);
      const i = row * columns + column;
      ground[i] = lowest + (ground[i]! - lowest) * keep;
    }
  }
}

/** Rises smoothly from 0 at `from` to 1 at `to`. */
export function smoothStep(from: number, to: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}
