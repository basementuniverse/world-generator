import type { Random } from "../basics/random.ts";
import { accumulate, findDrainage } from "./drainage.ts";

/** How fast rivers cut down, for each round. Higher values give wider valleys and lower mountains. */
const CUTTING = 0.16;
/** Area drained by the smallest streams, in square metres. It stops hillsides from being too steep. */
const HILLSIDE = 2.5e6;
/** Rounds at the first level, whichever that is. */
const FIRST_ROUNDS = 36;
/** Lowest land after erosion, in metres. Land never becomes sea, so coasts stay where they are. */
const LOWEST = 1;

/**
 * Rounds of erosion at each level of detail. Large valleys form on a coarse map, where it is quick,
 * and finer maps then add their branches.
 */
const LEVELS = [
  { detail: 4, rounds: FIRST_ROUNDS },
  { detail: 2, rounds: 6 },
  { detail: 1, rounds: 2 },
] as const;

/**
 * Wears the land down with rivers while it rises, so that valleys branch through the mountains. Rain
 * is relative, with 1 as the average. `size` and `relief` come from `measureLand`.
 */
export function erode(
  height: Float32Array,
  columns: number,
  rows: number,
  spacing: number,
  rain: Float32Array,
  { size, relief }: { size: number; relief: number },
  random: Random,
): Float32Array<ArrayBuffer> {
  let earlier:
    { start: Float32Array; now: Float32Array; columns: number; rows: number } | undefined;
  let now = height.slice();
  for (const { detail, rounds } of LEVELS) {
    if (detail > 1 && Math.min(columns, rows) / detail < 16) continue;
    const across = Math.ceil(columns / detail);
    const down = Math.ceil(rows / detail);
    const start = shrink(height, columns, rows, detail);
    const supply = shrink(rain, columns, rows, detail);
    const isSea = new Uint8Array(start.length);
    const preference = new Float32Array(start.length);
    for (let i = 0; i < start.length; i++) {
      if (start[i]! < 0) isSea[i] = 1;
      preference[i] = random.range(0.3, 1.7);
    }
    now = start.slice();
    if (earlier) {
      const before = enlarge(earlier.start, earlier.columns, earlier.rows, across, down);
      const after = enlarge(earlier.now, earlier.columns, earlier.rows, across, down);
      for (let i = 0; i < now.length; i++) {
        // Keeps a little of the detail that the coarser map could not show.
        if (!isSea[i]) now[i] = Math.max(LOWEST, after[i]! + (start[i]! - before[i]!) * 0.25);
      }
    } else {
      for (let i = 0; i < now.length; i++) if (!isSea[i]) now[i] = start[i]! * 0.3;
    }
    for (let round = 0; round < (earlier ? rounds : FIRST_ROUNDS); round++) {
      wear(now, start, isSea, across, spacing * detail, supply, size, relief, preference);
    }
    earlier = { start, now, columns: across, rows: down };
  }
  return now;
}

/** One round: the land rises a little, and every stream cuts toward the level of the next sample. */
function wear(
  height: Float32Array,
  start: Float32Array,
  isSea: Uint8Array,
  columns: number,
  spacing: number,
  rain: Float32Array,
  size: number,
  relief: number,
  preference: Float32Array,
): void {
  const drainage = findDrainage(height, isSea, columns, preference);
  const area = (spacing * spacing) / (size * size);
  const supply = new Float64Array(height.length);
  for (const i of drainage.order) supply[i] = rain[i]! * area;
  const water = accumulate(drainage, supply);
  const { order, target, surface } = drainage;
  const lowland = LOWLAND * relief;
  for (const i of order) {
    const next = target[i]!;
    const difference = Math.abs(next - i);
    const distance =
      (difference === 1 || difference === columns ? 1 : Math.SQRT2) * (spacing / size);
    const cut = (CUTTING * Math.sqrt(water[i]! + HILLSIDE)) / distance;
    // Hollows fill with sediment, up to the level at which water would leave them.
    const risen = surface[i]! + (start[i]! * start[i]! * RISE) / (start[i]! + lowland);
    const base = isSea[next] ? 0 : height[next]!;
    height[i] = Math.max(LOWEST, (risen + cut * base) / (1 + cut));
  }
}

/** Share of its final height by which the land rises in each round. */
const RISE = 0.05;
/** Land that starts below about this height, in metres, rises much less and becomes plains. */
const LOWLAND = 200;

/** Averages squares of samples. A square is land if at least half of it is, and sea otherwise. */
function shrink(
  values: Float32Array,
  columns: number,
  rows: number,
  detail: number,
): Float32Array<ArrayBuffer> {
  if (detail === 1) return values.slice();
  const across = Math.ceil(columns / detail);
  const down = Math.ceil(rows / detail);
  const result = new Float32Array(across * down);
  for (let i = 0; i < result.length; i++) {
    const left = (i % across) * detail;
    const top = Math.floor(i / across) * detail;
    let positive = 0;
    let negative = 0;
    let count = 0;
    let all = 0;
    for (let y = top; y < Math.min(rows, top + detail); y++) {
      for (let x = left; x < Math.min(columns, left + detail); x++) {
        all++;
        const value = values[y * columns + x]!;
        if (value >= 0) {
          positive += value;
          count++;
        } else negative += value;
      }
    }
    const column = i % across;
    const atEdge = i < across || i >= result.length - across || column % (across - 1) === 0;
    // The edge of the map stays sea at every level of detail.
    result[i] =
      count * 2 >= all && !atEdge ? positive / count : negative / Math.max(1, all - count);
  }
  return result;
}

/** Blends a coarse map into a finer one. The sea counts as height 0. */
function enlarge(
  values: Float32Array,
  columns: number,
  rows: number,
  across: number,
  down: number,
): Float32Array {
  const result = new Float32Array(across * down);
  // Each level has twice the detail of the one before.
  const scale = 0.5;
  const at = (column: number, row: number) => Math.max(0, values[row * columns + column]!);
  for (let row = 0; row < down; row++) {
    const y = Math.max(0, Math.min(rows - 1.001, (row + 0.5) * scale - 0.5));
    const top = Math.floor(y);
    const ty = y - top;
    for (let column = 0; column < across; column++) {
      const x = Math.max(0, Math.min(columns - 1.001, (column + 0.5) * scale - 0.5));
      const left = Math.floor(x);
      const tx = x - left;
      const north = at(left, top) * (1 - tx) + at(left + 1, top) * tx;
      const south = at(left, top + 1) * (1 - tx) + at(left + 1, top + 1) * tx;
      result[row * across + column] = north + (south - north) * ty;
    }
  }
  return result;
}
