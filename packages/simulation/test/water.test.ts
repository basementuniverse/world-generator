import type { GridInfo, Lake, River, SettingsFile } from "@world-generator/schemas";
import { expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { assertUsableRuleset, RandomStreams, resolveSettings } from "../src/index.ts";
import { accumulate, findDrainage } from "../src/land/drainage.ts";
import { createHeight } from "../src/land/height.ts";
import { createLand } from "../src/land/land.ts";
import { traceOutline } from "../src/land/outline.ts";
import { createWater } from "../src/land/water.ts";

const ruleset: unknown = rulesetFile;
assertUsableRuleset(ruleset);

const worlds: Record<string, SettingsFile> = {
  usual: { size: { columns: 64, rows: 64 }, terrainSpacing: 1250 },
  "a map that does not divide evenly": { size: { columns: 33, rows: 27 }, terrainSpacing: 2000 },
  "a small island": { size: { columns: 20, rows: 20 }, cellSize: 1000, terrainSpacing: 250 },
};

test.each(Object.entries(worlds))(
  "every river flows down to the sea, a lake or another river: %s",
  (_, file) => {
    let rivers = 0;
    for (const seed of ["1", "2", "3"]) {
      const land = createLand(resolveSettings({ ...file, seed }), ruleset, new RandomStreams(seed));
      checkWater(land.height.info, land.height.values, land.lakes, land.rivers);
      rivers += land.rivers.length;
    }
    expect(rivers).toBeGreaterThan(5);
  },
);

test("a river does not rise as it leaves a wide lake", () => {
  const seed = "1153";
  const file = { seed, size: { columns: 20, rows: 20 }, terrainSpacing: 2500 };
  const land = createLand(resolveSettings(file), ruleset, new RandomStreams(seed));
  checkWater(land.height.info, land.height.values, land.lakes, land.rivers);
});

/** Checks requirement L1, and that the height map agrees with the lakes and rivers. */
function checkWater(info: GridInfo, height: Float32Array, lakes: Lake[], rivers: River[]): void {
  const sampleAt = ({ x, y }: { x: number; y: number }) =>
    Math.floor(y / info.spacing) * info.columns + Math.floor(x / info.spacing);
  const lakesById = new Map(lakes.map((lake) => [lake.id, lake]));
  const riversById = new Map(rivers.map((river) => [river.id, river]));
  expect(lakesById.size + riversById.size).toBe(lakes.length + rivers.length);

  const problems: string[] = [];
  for (const { id, from, to, points } of rivers) {
    const last = points[points.length - 1]!;
    points.forEach((point, i) => {
      if (i > 0 && point.height > points[i - 1]!.height) problems.push(`${id} flows uphill`);
      const isMiddle = i > 0 && i < points.length - 1;
      if (isMiddle && Math.abs(height[sampleAt(point)]! - point.height) > 0.01) {
        problems.push(`${id} is not on the ground`);
      }
    });
    if (from !== undefined && lakesById.get(from)?.surface !== points[0]!.height) {
      problems.push(`${id} does not start at its lake`);
    }
    if (to.kind === "sea" && last.height !== 0) problems.push(`${id} does not reach the sea`);
    if (to.kind === "lake" && lakesById.get(to.id!)?.surface !== last.height) {
      problems.push(`${id} does not reach its lake`);
    }
    if (to.kind === "river") {
      const joined = riversById
        .get(to.id!)
        ?.points.some(({ x, y }) => x === last.x && y === last.y);
      if (!joined || to.id === id) problems.push(`${id} does not reach its river`);
    }
  }
  for (const { id, outline, area } of lakes) {
    // Adding the signed area of each shore takes islands away from the lake.
    let enclosed = 0;
    for (const shore of outline) {
      shore.forEach((a, i) => {
        const b = shore[(i + 1) % shore.length]!;
        enclosed += (a.x * b.y - b.x * a.y) / 2;
      });
    }
    if (enclosed !== area) problems.push(`${id} has an outline of the wrong size`);
  }
  expect(problems).toEqual([]);
}

test("erosion leaves the coast where it was, and heights within their limits", () => {
  const settings = resolveSettings(worlds.usual);
  const before = createHeight(settings, new RandomStreams(settings.seed)).values;
  const after = createLand(settings, ruleset, new RandomStreams(settings.seed)).height.values;
  let moved = 0;
  let outside = 0;
  after.forEach((value, i) => {
    if (value < 0 !== before[i]! < 0) moved++;
    if (!(Math.abs(value) <= 5000)) outside++;
  });
  expect([moved, outside]).toEqual([0, 0]);
});

/** A slope that falls to the west, with a deep hollow in it, surrounded by sea. */
const info: GridInfo = {
  path: "land/height.bin",
  layer: "height",
  meaning: "Test",
  numberType: "float32",
  columns: 20,
  rows: 11,
  spacing: 1000,
  origin: { x: 500, y: 500 },
};
const slope = Float32Array.from({ length: 20 * 11 }, (_, i) => {
  const column = i % 20;
  const row = Math.floor(i / 20);
  if (column === 0 || row === 0 || column === 19 || row === 10) return -100;
  if (column >= 8 && column <= 11 && row >= 4 && row <= 6) return 20;
  // The land slopes a little toward the middle, so that water gathers there.
  return column * 10 + Math.abs(row - 5) * 3;
});
const slopeSea = Uint8Array.from(slope, (value) => (value < 0 ? 1 : 0));

test("a deep hollow becomes a lake, with a river flowing out of it", () => {
  const wet = new Float32Array(slope.length).fill(20_000);
  const { height, lakes, rivers } = createWater("1", info, slope, slopeSea, wet, 1);
  checkWater(info, height, lakes, rivers);
  expect(lakes).toHaveLength(1);
  expect(lakes[0]!.surface).toBeCloseTo(70, 0);
  expect(lakes[0]!.depth).toBeCloseTo(50, 0);
  expect(rivers.some(({ from, to }) => from === lakes[0]!.id && to.kind === "sea")).toBe(true);
});

test("dry land has lakes but no rivers", () => {
  const dry = new Float32Array(slope.length);
  expect(createWater("1", info, slope, slopeSea, dry, 1).rivers).toEqual([]);
});

test("all the rain reaches the sea", () => {
  const drainage = findDrainage(slope, slopeSea, 20);
  const rain = Float64Array.from(slopeSea, (sea) => (sea ? 0 : 1));
  const total = accumulate(drainage, rain);
  const arrived = total.reduce((sum, value, i) => sum + (slopeSea[i] ? value : 0), 0);
  expect(arrived).toBe(drainage.order.length);
});

test("an outline goes round a lake and round its island", () => {
  // A ring of eight samples with a hole in the middle.
  const ring = [6, 7, 8, 11, 13, 16, 17, 18];
  const outline = traceOutline(ring, 5, 10);
  expect(outline).toHaveLength(2);
  expect(outline.map((shore) => shore.length)).toEqual([4, 4]);
  expect(outline[0]).toContainEqual({ x: 10, y: 10 });
  expect(outline[0]).toContainEqual({ x: 40, y: 40 });
});
