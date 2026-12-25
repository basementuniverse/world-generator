import { expect, test } from "vitest";
import { Random, RandomStreams } from "../src/index.ts";

test("the same seed gives the same numbers", () => {
  const random = new Random("seed");
  expect([random.uint32(), random.uint32(), random.float()]).toMatchInlineSnapshot(`
    [
      3902379813,
      2446402409,
      0.09813167357364783,
    ]
  `);
});

test("streams do not affect each other", () => {
  const first = new RandomStreams("seed");
  first.open("trade").uint32();
  const expected = first.open("land").uint32();

  expect(new RandomStreams("seed").open("land").uint32()).toBe(expected);
  expect(new RandomStreams("other").open("land").uint32()).not.toBe(expected);
});

test("a stream cannot be opened twice", () => {
  const streams = new RandomStreams("seed");
  streams.open("land");
  expect(() => streams.open("land")).toThrow("already open");
});

test("whole numbers cover their range evenly", () => {
  const random = new Random("integers");
  const counts = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 60_000; i++) counts[random.integer(-2, 3) + 2]!++;
  for (const count of counts) expect(Math.abs(count - 10_000)).toBeLessThan(500);

  expect(random.integer(7, 7)).toBe(7);
  expect(random.integer(0, 0xffffffff)).toBeGreaterThanOrEqual(0);
  expect(() => random.integer(1, 0)).toThrow(RangeError);
  expect(() => random.integer(0, 0.5)).toThrow(RangeError);
});

test("fractions stay from 0 up to 1 and average a half", () => {
  const random = new Random("floats");
  let total = 0;
  for (let i = 0; i < 100_000; i++) {
    const value = random.float();
    if (value < 0 || value >= 1) throw new Error(`${value} is out of range`);
    total += value;
  }
  expect(total / 100_000).toBeCloseTo(0.5, 2);
});

test("weighted picks follow the weights", () => {
  const random = new Random("weights");
  const weights: Record<string, number> = { never: 0, rare: 1, common: 3, last: 0 };
  const counts: Record<string, number> = { never: 0, rare: 0, common: 0, last: 0 };
  for (let i = 0; i < 40_000; i++) {
    counts[random.pickWeighted(Object.keys(weights), (name) => weights[name]!)]!++;
  }
  expect(counts.never).toBe(0);
  expect(counts.last).toBe(0);
  expect(counts.common! / counts.rare!).toBeCloseTo(3, 0);
  expect(() => random.pickWeighted(["a"], () => 0)).toThrow(RangeError);
  expect(() => random.pickWeighted(["a"], () => NaN)).toThrow(RangeError);
});

test("shuffling keeps every item", () => {
  const items = Array.from({ length: 50 }, (_, i) => i);
  const shuffled = new Random("shuffle").shuffle([...items]);
  expect(shuffled).not.toEqual(items);
  expect(shuffled.sort((a, b) => a - b)).toEqual(items);
});
