import { expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import {
  decodeGrid,
  generateWorld,
  Random,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import { seasonsOf } from "../src/history/calendar.ts";
import { snapshotYears, Snapshots } from "../src/history/snapshots.ts";
import { createWeather, weatherSystem } from "../src/history/weather.ts";
import { drawMap } from "./draw-map.ts";

const settings = resolveSettings({ size: { columns: 64, rows: 64 }, terrainSpacing: 2500 });

test("time passes one season at a time", () => {
  const seasons = [...seasonsOf({ ...settings, years: 2, calendar: { daysPerYear: 112 } })];
  expect(seasons).toHaveLength(8);
  expect(seasons[0]).toEqual({ year: 0, number: 0, day: 0 });
  expect(seasons[7]).toEqual({ year: 1, number: 3, day: 84 });
});

test("the first and last years are always saved", () => {
  expect(snapshotYears({ ...settings, years: 30 })).toEqual([0, 10, 20, 30]);
  expect(snapshotYears({ ...settings, years: 25 })).toEqual([0, 10, 20, 25]);
  expect(snapshotYears({ ...settings, years: 5 })).toEqual([0, 5]);
});

test("saved maps keep the value that each cell had at the time", () => {
  const small = { ...settings, size: { columns: 8, rows: 8 }, years: 20 };
  let value = 0;
  const snapshots = new Snapshots(small, [
    { layer: "test", meaning: "Test", numberType: "uint8", read: (cell) => value + cell },
  ]);
  for (let year = 0; year <= 20; year++) {
    value = year * 10;
    expect(snapshots.take(year)).toBe(year % 10 === 0);
  }
  const [{ info, values }] = snapshots.maps() as [ReturnType<Snapshots["maps"]>[number]];
  expect(info.years).toEqual([0, 10, 20]);
  expect(values).toHaveLength(3 * 64);
  expect([values[1], values[64], values[64 + 5], values[128]]).toEqual([1, 100, 105, 200]);
  // Too large for the number type.
  expect(values[191]).toBe(255);
});

test("harvests vary around the usual one, more where it is dry or cold", () => {
  const map = drawMap(["gggggggggg", "dddddddddd"], {
    g: { land: 1, risk: 0 },
    d: { land: 1, risk: 1 },
  });
  const weather = createWeather(map);
  const system = weatherSystem(map, weather, new Random("weather"));
  const sums = { safe: 0, risky: 0, safeChange: 0, riskyChange: 0 };
  const years = 2000;
  for (let year = 0; year < years; year++) {
    system.run({ year, number: 0, day: 0 });
    const [safe, risky] = [weather.harvest[4]!, weather.harvest[14]!];
    sums.safe += safe / years;
    sums.risky += risky / years;
    sums.safeChange += Math.abs(safe - 1) / years;
    sums.riskyChange += Math.abs(risky - 1) / years;
    // Neighbours have much the same weather.
    expect(Math.abs(weather.harvest[4]! - weather.harvest[5]!)).toBeLessThan(0.15);
  }
  expect(sums.safe).toBeCloseTo(1, 1);
  expect(sums.risky).toBeCloseTo(1, 1);
  expect(sums.riskyChange).toBeGreaterThan(sums.safeChange * 2);
});

test("a world has a history, with maps that change over time", () => {
  const reported: number[] = [];
  const bundle = generateWorld({ ...settings, years: 40 }, rulesetFile, {
    onYear: (year) => reported.push(year),
  });
  expect(reported).toEqual(Array.from({ length: 40 }, (_, year) => year));
  const { manifest, problems } = validateBundle(bundle);
  expect(problems).toEqual([]);
  const info = manifest!.grids.find(({ layer }) => layer === "harvest")!;
  expect(info.years).toEqual([0, 10, 20, 30, 40]);
  const values = decodeGrid(info, bundle.get(info.path)!);
  const cells = 64 * 64;
  expect(values.subarray(cells, 2 * cells)).not.toEqual(values.subarray(2 * cells, 3 * cells));
});
