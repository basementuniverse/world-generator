import type { SettingsFile } from "@world-generator/schemas";
import { expect, test } from "vitest";
import { RandomStreams, resolveSettings } from "../src/index.ts";
import { createHeight } from "../src/land/height.ts";
import { distanceToSea, raiseSea } from "../src/land/sea-level.ts";

const coarse = { size: { columns: 64, rows: 64 }, terrainSpacing: 5000 };

function makeHeight(file: SettingsFile) {
  const settings = resolveSettings(file);
  const { info, values } = createHeight(settings, new RandomStreams(settings.seed));
  return { settings, columns: info.columns, rows: info.rows, values };
}

/** Counts the samples of sea that can be reached from the north-west corner without crossing land. */
function countConnectedSea(values: Float32Array, columns: number): number {
  const seen = new Set([0]);
  for (const i of seen) {
    const column = i % columns;
    const near = [i - columns, i + columns];
    if (column > 0) near.push(i - 1);
    if (column < columns - 1) near.push(i + 1);
    // Outside the map the value is undefined, which is not below 0.
    for (const next of near) if (values[next]! < 0) seen.add(next);
  }
  return seen.size;
}

const worlds: Record<string, SettingsFile> = {
  usual: coarse,
  "mostly land": { ...coarse, seaShare: 0.2 },
  "mostly sea": { ...coarse, seaShare: 0.95 },
  "long and narrow": { size: { columns: 12, rows: 100 }, terrainSpacing: 5000 },
  "a small island": { size: { columns: 20, rows: 20 }, cellSize: 1000, terrainSpacing: 250 },
};

test.each(Object.entries(worlds))(
  "one sea surrounds the land and covers the requested share: %s",
  (_, file) => {
    for (const seed of ["1", "2", "3", "4", "5"]) {
      const { settings, columns, rows, values } = makeHeight({ ...file, seed });
      let sea = 0;
      let landAtEdge = 0;
      let outsideLimits = 0;
      values.forEach((value, i) => {
        if (value < 0) sea++;
        // Written this way round so that NaN counts too.
        if (!(Math.abs(value) <= 5000)) outsideLimits++;
        const column = i % columns;
        const row = Math.floor(i / columns);
        const edge = column === 0 || row === 0 || column === columns - 1 || row === rows - 1;
        if (edge && value >= 0) landAtEdge++;
      });
      expect(outsideLimits).toBe(0);
      expect(landAtEdge).toBe(0);
      expect(Math.abs(sea / values.length - settings.seaShare)).toBeLessThan(0.03);
      expect(countConnectedSea(values, columns)).toBe(sea);
    }
  },
);

test("worlds have both mountains and plenty of low land", () => {
  for (const seed of ["1", "2", "3", "4", "5"]) {
    const land = makeHeight({ ...coarse, seed }).values.filter((value) => value >= 0);
    expect(Math.max(...land)).toBeGreaterThan(1500);
    expect(land.filter((value) => value < 600).length / land.length).toBeGreaterThan(0.35);
  }
});

test("a finer terrain map shows the same land in more detail", () => {
  const low = makeHeight({ ...coarse, terrainSpacing: 5000 });
  const high = makeHeight({ ...coarse, terrainSpacing: 2500 });
  let same = 0;
  low.values.forEach((value, i) => {
    const column = (i % low.columns) * 2;
    const row = Math.floor(i / low.columns) * 2;
    if (value < 0 === high.values[row * high.columns + column]! < 0) same++;
  });
  expect(same / low.values.length).toBeGreaterThan(0.95);
});

test("the sea never fills low ground that it cannot reach", () => {
  // prettier-ignore
  const ground = new Float32Array([
    0, 0, 0, 0, 0,
    0, 9, 9, 9, 0,
    0, 9, 1, 9, 0,
    0, 9, 9, 9, 0,
    0, 0, 0, 0, 0,
  ]);
  const { covered } = raiseSea(ground, 5, 5, 16 / 25);
  expect(covered[12]).toBe(0);
  expect(covered.reduce((sum, value) => sum + value)).toBe(16);
  expect(distanceToSea(covered, 5, 5)[12]).toBe(2);
});
