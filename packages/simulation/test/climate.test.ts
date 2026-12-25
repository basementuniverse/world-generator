import type { GridInfo, Settings } from "@world-generator/schemas";
import { expect, test } from "vitest";
import { RandomStreams, resolveSettings } from "../src/index.ts";
import { createClimate, openClimateNoise } from "../src/land/climate.ts";

const SIZE = 128;
const SPACING = 5000;

/** Makes the climate of a hand-made map, where `heightAt` gives metres for a position in km. */
function climateOf(
  latitude: Settings["latitude"],
  heightAt: (x: number, y: number) => number,
  seed = "1",
) {
  const settings = resolveSettings({
    seed,
    latitude,
    size: { columns: 64, rows: 64 },
    terrainSpacing: SPACING,
  });
  const info: GridInfo = {
    path: "land/height.bin",
    layer: "height",
    meaning: "Test",
    numberType: "float32",
    columns: SIZE,
    rows: SIZE,
    spacing: SPACING,
    origin: { x: SPACING / 2, y: SPACING / 2 },
  };
  const km = SPACING / 1000;
  const height = Float32Array.from({ length: SIZE * SIZE }, (_, i) =>
    heightAt((i % SIZE) * km, Math.floor(i / SIZE) * km),
  );
  const climate = createClimate(settings, openClimateNoise(new RandomStreams(seed)), info, height);
  /** The average of one map over a rectangle, given in km. */
  const average = (
    map: "temperature" | "temperatureRange" | "rainfall",
    [west, east]: [number, number],
    [north, south]: [number, number],
  ) => {
    let sum = 0;
    let count = 0;
    for (let y = north; y < south; y += km) {
      for (let x = west; x < east; x += km) {
        sum += climate[map].values[Math.floor(y / km) * SIZE + Math.floor(x / km)]!;
        count++;
      }
    }
    return sum / count;
  };
  return { climate, average };
}

/** One square of flat land, 400 km across, in the middle of the sea. */
const isLand = (x: number, y: number) => x >= 120 && x < 520 && y >= 120 && y < 520;
const flat = (x: number, y: number) => (isLand(x, y) ? 100 : -1000);
/** The same with a range of mountains from north to south. */
const ridge = (x: number, y: number) =>
  isLand(x, y) ? 100 + Math.max(0, 2500 - Math.abs(x - 300) * 50) : -1000;

const westerlies = { north: 52, south: 44 };
const middle: [number, number] = [200, 440];

test("it is colder toward the poles, and on high ground", () => {
  for (const [latitude, cold, warm] of [
    [{ north: 60, south: 30 }, [130, 170], [470, 510]],
    [{ north: -30, south: -60 }, [470, 510], [130, 170]],
  ] as [Settings["latitude"], [number, number], [number, number]][]) {
    const { average } = climateOf(latitude, flat);
    expect(average("temperature", middle, cold)).toBeLessThan(
      average("temperature", middle, warm) - 100,
    );
  }
  const { average } = climateOf(westerlies, ridge);
  expect(average("temperature", [290, 310], middle)).toBeLessThan(
    average("temperature", [200, 220], middle) - 100,
  );
});

test("seasons differ more far from the sea", () => {
  const { average } = climateOf(westerlies, flat);
  expect(average("temperatureRange", [300, 340], [300, 340])).toBeGreaterThan(
    average("temperatureRange", [120, 140], [300, 340]) + 3,
  );
});

test("mountains take the rain from the wind and leave dry land behind them", () => {
  const windward: [number, number] = [255, 295];
  const leeward: [number, number] = [360, 420];
  for (const seed of ["1", "2", "3"]) {
    const { average } = climateOf(westerlies, ridge, seed);
    expect(average("rainfall", windward, middle)).toBeGreaterThan(
      average("rainfall", leeward, middle) * 2,
    );
    // The same place is wetter when there are no mountains in the way.
    expect(climateOf(westerlies, flat, seed).average("rainfall", leeward, middle)).toBeGreaterThan(
      average("rainfall", leeward, middle) * 1.2,
    );
  }
});

test("the dry side changes with the direction of the wind", () => {
  // Trade winds blow from the east here.
  const { climate, average } = climateOf({ north: 20, south: 12 }, ridge);
  expect(Math.max(...climate.windEast.values)).toBeLessThan(0);
  expect(average("rainfall", [305, 345], middle)).toBeGreaterThan(
    average("rainfall", [180, 240], middle) * 2,
  );
});

test("the north edge must be north of the south edge", () => {
  expect(() => resolveSettings({ latitude: { north: 10, south: 20 } })).toThrow("latitude.north");
});
