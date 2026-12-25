import { expect, test } from "vitest";
import { math, Random, sha256Hex } from "../src/index.ts";

/** Checks our function against the built-in one, which is accurate but not the same everywhere. */
function compare(
  ours: (x: number) => number,
  builtIn: (x: number) => number,
  min: number,
  max: number,
  tolerance = 4e-16,
): void {
  const random = new Random("math");
  let worst = 0;
  for (let i = 0; i < 100_000; i++) {
    const x = random.range(min, max);
    const expected = builtIn(x);
    const error = Math.abs(ours(x) - expected) / Math.max(Math.abs(expected), 1e-300);
    if (error > worst) worst = error;
  }
  expect(worst).toBeLessThan(tolerance);
}

test("functions agree with the built-in versions", () => {
  compare(math.exp, Math.exp, -5, 5);
  compare(math.exp, Math.exp, -700, 700);
  compare(math.log, Math.log, 0, 10);
  compare(math.log, Math.log, 1, 1e12);
  compare(math.sin, Math.sin, -10, 10);
  compare(math.sin, Math.sin, -1e6, 1e6);
  compare(math.cos, Math.cos, -10, 10);
  compare(math.cos, Math.cos, -1e6, 1e6);
  compare(math.atan, Math.atan, -5, 5);
  compare(
    (x) => math.atan2(x, 1.5),
    (x) => Math.atan2(x, 1.5),
    -9,
    9,
    6e-16,
  );
  compare(
    (x) => math.atan2(x, -1.5),
    (x) => Math.atan2(x, -1.5),
    -9,
    9,
    6e-16,
  );
  compare(
    (x) => math.pow(x, 0.7),
    (x) => Math.pow(x, 0.7),
    0,
    1000,
    3e-15,
  );
  compare(
    (x) => math.pow(x, 12),
    (x) => Math.pow(x, 12),
    -10,
    10,
    3e-15,
  );
});

/** Like toBeCloseTo, but also accepts NaN when NaN is expected. */
function expectClose(actual: number, expected: number, name: string): void {
  if (Number.isNaN(expected)) expect(actual, name).toBeNaN();
  else expect(actual, name).toBeCloseTo(expected, 10);
}

test("special values match the built-in versions", () => {
  const values = [0, -0, 1, -1, 0.5, 2, 3, -3, 65, 1e300, 5e-324, 1e-310, Infinity, -Infinity, NaN];
  for (const x of values) {
    expectClose(math.exp(x), Math.exp(x), `exp(${x})`);
    expectClose(math.log(x), Math.log(x), `log(${x})`);
    expectClose(math.atan(x), Math.atan(x), `atan(${x})`);
    for (const y of values) {
      expectClose(math.atan2(x, y), Math.atan2(x, y), `atan2(${x}, ${y})`);
    }
  }
  for (const [x, y] of [
    [0, 0.5],
    [0, -0.5],
    [-2, 0.5],
    [-1, 65],
    [4, 0.5],
    [2, -3],
    [Infinity, 0.5],
  ] as const) {
    expectClose(math.pow(x, y), Math.pow(x, y), `pow(${x}, ${y})`);
  }
  expect(math.exp(-740)).toBeGreaterThan(0);
  expect(math.exp(709.7)).toBeLessThan(Infinity);
  expect(math.hypot(3, 4)).toBe(5);
});

test("angles that are too large are rejected", () => {
  expect(() => math.sin(1e7)).toThrow(RangeError);
  expect(() => math.cos(NaN)).toThrow(RangeError);
});

test("results are the same to the last bit on every computer", () => {
  const random = new Random("bits");
  const results: number[] = [];
  for (let i = 0; i < 20_000; i++) {
    const x = random.range(-20, 20);
    const y = random.range(0, 50);
    results.push(math.exp(x), math.log(y), math.pow(y, x / 10), math.sin(x), math.cos(x));
    results.push(math.atan(x), math.atan2(x, y - 25), math.hypot(x, y));
  }
  const bytes = new DataView(new ArrayBuffer(results.length * 8));
  results.forEach((result, i) => bytes.setFloat64(i * 8, result, true));
  expect(sha256Hex(new Uint8Array(bytes.buffer))).toMatchInlineSnapshot(
    `"0294515d02905025344162538f36047b56dceb7ca0da553b12cc88a7d1beadde"`,
  );
});
