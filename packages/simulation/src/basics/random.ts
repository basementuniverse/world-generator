import { formatJsonLine } from "./json.ts";
import { sha256Words } from "./sha256.ts";

/** Repeatable random numbers from the sfc32 generator. */
export class Random {
  #a: number;
  #b: number;
  #c: number;
  #counter = 1;

  constructor(seed: string) {
    const words = sha256Words(seed);
    this.#a = words[0]! | 0;
    this.#b = words[1]! | 0;
    this.#c = words[2]! | 0;
    for (let i = 0; i < 12; i++) this.uint32();
  }

  /** A whole number from 0 to 4,294,967,295. */
  uint32(): number {
    const result = (this.#a + this.#b + this.#counter) | 0;
    this.#counter = (this.#counter + 1) | 0;
    this.#a = this.#b ^ (this.#b >>> 9);
    this.#b = (this.#c + (this.#c << 3)) | 0;
    this.#c = (((this.#c << 21) | (this.#c >>> 11)) + result) | 0;
    return result >>> 0;
  }

  /** A number from 0 up to but not including 1, with 53 random bits. */
  float(): number {
    const high = this.uint32() >>> 5;
    const low = this.uint32() >>> 6;
    return (high * 0x4000000 + low) / 0x20000000000000;
  }

  /** A number from `min` up to `max`. */
  range(min: number, max: number): number {
    return min + (max - min) * this.float();
  }

  /** A whole number from `min` to `max`, including both, with every value equally likely. */
  integer(min: number, max: number): number {
    const count = max - min + 1;
    if (
      !Number.isSafeInteger(min) ||
      !Number.isSafeInteger(max) ||
      count < 1 ||
      count > 0x100000000
    ) {
      throw new RangeError(`Cannot choose a whole number from ${min} to ${max}`);
    }
    // Drop the few highest values, which would make some results more likely than others.
    const limit = 0x100000000 - (0x100000000 % count);
    let value = this.uint32();
    while (value >= limit) value = this.uint32();
    return min + (value % count);
  }

  /** True with the given probability. */
  chance(probability: number): boolean {
    return this.float() < probability;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError("Cannot pick from an empty list");
    return items[this.integer(0, items.length - 1)] as T;
  }

  /** Picks an item with a probability proportional to its weight. */
  pickWeighted<T>(items: readonly T[], weight: (item: T) => number): T {
    let total = 0;
    let lastPossible = -1;
    const weights = items.map((item, i) => {
      const value = weight(item);
      if (!(value >= 0 && value < Infinity)) throw new RangeError(`${value} is not a weight`);
      if (value > 0) lastPossible = i;
      total += value;
      return value;
    });
    if (lastPossible < 0) throw new RangeError("Cannot pick when no item has a weight above 0");
    let remaining = this.float() * total;
    for (let i = 0; i < lastPossible; i++) {
      remaining -= weights[i]!;
      if (remaining < 0) return items[i] as T;
    }
    return items[lastPossible] as T;
  }

  /** Puts the list itself into a random order, and returns it. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.integer(0, i);
      [items[i], items[j]] = [items[j] as T, items[i] as T];
    }
    return items;
  }
}

/**
 * Gives each part of the generator its own random numbers, so that an extra random choice in one part
 * does not change any other.
 */
export class RandomStreams {
  readonly #seed: string;
  readonly #opened = new Set<string>();

  constructor(seed: string) {
    this.#seed = seed;
  }

  /** Opens a stream such as `land/height`. Opening one twice is an error, as it would repeat itself. */
  open(name: string): Random {
    if (this.#opened.has(name)) throw new Error(`The random stream "${name}" is already open`);
    this.#opened.add(name);
    return new Random(formatJsonLine([this.#seed, name]));
  }
}
