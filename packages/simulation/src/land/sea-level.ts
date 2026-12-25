const LEVELS = 0x10000;

export interface Sea {
  /** The level that the sea rises to, in the same units as the ground. */
  level: number;
  /** 1 for each sample covered by the sea. */
  covered: Uint8Array;
}

/**
 * Lets the sea rise from the edges of the map until it covers the requested share. Low ground that it
 * cannot reach stays dry, so all of the sea is connected.
 */
export function raiseSea(
  ground: Float32Array,
  columns: number,
  rows: number,
  seaShare: number,
): Sea {
  let lowest = Infinity;
  let highest = -Infinity;
  for (const value of ground) {
    if (value < lowest) lowest = value;
    if (value > highest) highest = value;
  }
  const step = (highest - lowest) / (LEVELS - 1) || 1;

  // Samples that the sea has reached, listed by the level at which it covers them. Each list is
  // linked through `next`, which avoids sorting.
  const first = new Int32Array(LEVELS).fill(-1);
  const next = new Int32Array(ground.length);
  const reached = new Uint8Array(ground.length);
  let level = 0;
  const reach = (i: number) => {
    if (reached[i]) return;
    reached[i] = 1;
    const own = Math.max(level, Math.floor((ground[i]! - lowest) / step));
    next[i] = first[own]!;
    first[own] = i;
  };
  for (let column = 0; column < columns; column++) {
    reach(column);
    reach((rows - 1) * columns + column);
  }
  for (let row = 0; row < rows; row++) {
    reach(row * columns);
    reach(row * columns + columns - 1);
  }

  const covered = new Uint8Array(ground.length);
  const wanted = seaShare * ground.length;
  const order = new Int32Array(ground.length);
  let count = 0;
  let before = 0;
  for (; count < wanted; level++) {
    before = count;
    while (first[level]! >= 0) {
      const i = first[level]!;
      first[level] = next[i]!;
      covered[i] = 1;
      order[count++] = i;
      const column = i % columns;
      if (column > 0) reach(i - 1);
      if (column < columns - 1) reach(i + 1);
      if (i >= columns) reach(i - columns);
      if (i < ground.length - columns) reach(i + columns);
    }
  }
  // The last step may have flooded a whole basin. Go back if that is closer to the requested share.
  if (wanted - before < count - wanted) {
    while (count > before) covered[order[--count]!] = 0;
    level--;
  }
  return { level: lowest + level * step, covered };
}

/** The distance from each sample on land to the sea, in samples. It is slightly rounded. */
export function distanceToSea(
  covered: Uint8Array,
  columns: number,
  rows: number,
): Float32Array<ArrayBuffer> {
  const distance = new Float32Array(covered.length);
  // Every edge is sea, so each sample on land has eight neighbours.
  for (let i = 0; i < covered.length; i++) {
    if (covered[i]) continue;
    distance[i] = Math.min(
      distance[i - 1]! + 1,
      distance[i - columns]! + 1,
      distance[i - columns - 1]! + Math.SQRT2,
      distance[i - columns + 1]! + Math.SQRT2,
    );
  }
  for (let i = columns * rows - 1; i >= 0; i--) {
    if (covered[i]) continue;
    distance[i] = Math.min(
      distance[i]!,
      distance[i + 1]! + 1,
      distance[i + columns]! + 1,
      distance[i + columns + 1]! + Math.SQRT2,
      distance[i + columns - 1]! + Math.SQRT2,
    );
  }
  return distance;
}
