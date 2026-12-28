/** Steps to the eight samples around one. The last four are diagonal. */
export const NEIGHBOURS = [
  { across: 0, down: -1 },
  { across: -1, down: 0 },
  { across: 1, down: 0 },
  { across: 0, down: 1 },
  { across: -1, down: -1 },
  { across: 1, down: -1 },
  { across: -1, down: 1 },
  { across: 1, down: 1 },
] as const;

/** Where water goes. Samples are numbered along the rows, as in every map. */
export interface Drainage {
  /** Every sample on land, from the lowest water level to the highest. */
  order: Int32Array;
  /** The sample that each sample on land drains to, which is always lower. It can be in the sea. */
  target: Int32Array;
  /** Height of the ground, or of the water standing on it. */
  surface: Float32Array;
}

/** The smallest fall between a sample and the next, in metres. It keeps water moving over flat land. */
export const LEAST_FALL = 0.002;

/**
 * Finds the way from every sample on land to the sea. Hollows are treated as full of water, so that
 * nothing drains into a dead end. Every sample at the edge of the map must be sea.
 *
 * Water takes the steepest way down. A `preference` for some samples over others, around 1, makes it
 * wander, which hides the eight directions of the grid.
 */
export function findDrainage(
  height: Float32Array,
  isSea: Uint8Array,
  columns: number,
  preference?: Float32Array,
): Drainage {
  const count = height.length;
  const steps = Int32Array.from(NEIGHBOURS, ({ across, down }) => down * columns + across);
  const surface = new Float32Array(count);
  const target = new Int32Array(count).fill(-1);
  const reached = new Uint8Array(count);
  const queue = new LowestFirst();

  // Water rises from the coast inland, always continuing from the lowest place it has reached.
  let land = 0;
  for (let i = 0; i < count; i++) {
    if (isSea[i]) {
      reached[i] = 1;
      continue;
    }
    land++;
    for (let s = 0; s < 8; s++) {
      if (!isSea[i + steps[s]!]) continue;
      reached[i] = 1;
      surface[i] = Math.max(height[i]!, LEAST_FALL);
      queue.add(i, surface[i]!);
      break;
    }
  }
  const order = new Int32Array(land);
  for (let n = 0; n < land; n++) {
    const i = queue.take();
    order[n] = i;
    const least = surface[i]! + LEAST_FALL;
    for (let s = 0; s < 8; s++) {
      const next = i + steps[s]!;
      if (reached[next]) continue;
      reached[next] = 1;
      surface[next] = Math.max(height[next]!, least);
      queue.add(next, surface[next]!);
    }
  }

  for (let n = 0; n < land; n++) {
    const i = order[n]!;
    const own = surface[i]!;
    let steepest = 0;
    let best = -1;
    for (let s = 0; s < 8; s++) {
      const next = i + steps[s]!;
      let fall = own - surface[next]!;
      if (fall <= 0) continue;
      // The last four neighbours are diagonal, and so farther away.
      if (s >= 4) fall /= Math.SQRT2;
      if (preference) fall *= preference[next]!;
      if (fall > steepest) {
        steepest = fall;
        best = next;
      }
    }
    target[i] = best;
  }
  return { order, target, surface };
}

/** Adds up what flows through each sample, given what each one supplies. */
export function accumulate({ order, target }: Drainage, supply: Float64Array): Float64Array {
  const total = supply.slice();
  for (let n = order.length - 1; n >= 0; n--) {
    const i = order[n]!;
    total[target[i]!]! += total[i]!;
  }
  return total;
}

/** A queue of samples that gives the lowest first. Equal ones come in the order of their numbers. */
export class LowestFirst {
  get isEmpty(): boolean {
    return this.#count === 0;
  }

  #items: Int32Array;
  #levels: Float32Array;
  #count = 0;

  /** The queue grows when it needs to, so this is only the room to start with. */
  constructor(room = 4096) {
    this.#items = new Int32Array(room);
    this.#levels = new Float32Array(room);
  }

  /** Empties the queue, so that it can be used again. */
  clear(): void {
    this.#count = 0;
  }

  add(item: number, level: number): void {
    if (this.#count === this.#items.length) this.#grow();
    const items = this.#items;
    const levels = this.#levels;
    let at = this.#count++;
    while (at > 0) {
      const above = (at - 1) >> 1;
      const other = levels[above]!;
      if (other < level || (other === level && items[above]! < item)) break;
      items[at] = items[above]!;
      levels[at] = other;
      at = above;
    }
    items[at] = item;
    levels[at] = level;
  }

  take(): number {
    const items = this.#items;
    const levels = this.#levels;
    const result = items[0]!;
    const count = --this.#count;
    const item = items[count]!;
    const level = levels[count]!;
    let at = 0;
    for (;;) {
      let below = 2 * at + 1;
      if (below >= count) break;
      let other = levels[below]!;
      if (below + 1 < count) {
        const right = levels[below + 1]!;
        if (right < other || (right === other && items[below + 1]! < items[below]!)) {
          below++;
          other = right;
        }
      }
      if (level < other || (level === other && item < items[below]!)) break;
      items[at] = items[below]!;
      levels[at] = other;
      at = below;
    }
    items[at] = item;
    levels[at] = level;
    return result;
  }

  #grow(): void {
    const items = new Int32Array(this.#count * 2);
    const levels = new Float32Array(this.#count * 2);
    items.set(this.#items);
    levels.set(this.#levels);
    this.#items = items;
    this.#levels = levels;
  }
}
