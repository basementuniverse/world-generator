import type { Biome, GridInfo, River, Rock, Ruleset } from "@world-generator/schemas";
import type { RandomStreams } from "../basics/random.ts";
import { type Climate, evaporationLimit, type LandMap } from "./climate.ts";
import { type Geology, smoothStep } from "./height.ts";
import { Noise } from "./noise.ts";

export interface Surface {
  /** The position of each sample's rock in the ruleset. */
  rock: LandMap & { values: Uint8Array<ArrayBuffer> };
  /** The position of each sample's biome in the ruleset. */
  biome: LandMap & { values: Uint8Array<ArrayBuffer> };
  soil: LandMap & { values: Uint8Array<ArrayBuffer> };
}

export interface Ground {
  info: GridInfo;
  height: Float32Array;
  isSea: Uint8Array;
  isLake: Uint8Array;
  rivers: readonly River[];
  climate: Climate;
  geology: Geology;
  /** 1 for full-sized land, and less for small worlds. */
  size: number;
}

/** Farthest that a river improves the soil, in metres, and the most samples to look at. */
const VALLEY = { distance: 6000, samples: 10 };

/** Finds the rock, biome and soil at every sample, by the conditions in the ruleset. */
export function createSurface(ruleset: Ruleset, ground: Ground, streams: RandomStreams): Surface {
  const { info, height, isSea, isLake, climate, geology, size } = ground;
  const { columns, spacing } = info;
  const rockNoise = new Noise(streams.open("land/rock"));
  const biomeNoise = new Noise(streams.open("land/biome"));
  const rockAt = createChooser<Rock>(ruleset.rocks, rockVariables);
  const choosers = {
    land: createChooser<Biome>(biomesOn(ruleset, "land"), biomeVariables),
    lake: createChooser<Biome>(biomesOn(ruleset, "lake"), biomeVariables),
    sea: createChooser<Biome>(biomesOn(ruleset, "sea"), biomeVariables),
  };
  const biomeNumbers = {
    land: biomesOn(ruleset, "land").map((biome) => ruleset.biomes.indexOf(biome)),
    lake: biomesOn(ruleset, "lake").map((biome) => ruleset.biomes.indexOf(biome)),
    sea: biomesOn(ruleset, "sea").map((biome) => ruleset.biomes.indexOf(biome)),
  };

  const rock = new Uint8Array(height.length);
  const biome = new Uint8Array(height.length);
  const soil = new Uint8Array(height.length);
  const silt = findSilt(ground);
  const rockValues = new Float64Array(rockVariables.length);
  const biomeValues = new Float64Array(biomeVariables.length);
  for (let i = 0; i < height.length; i++) {
    const column = i % columns;
    const row = Math.floor(i / columns);
    const x = (column + 0.5) * spacing;
    const y = (row + 0.5) * spacing;
    const metres = height[i]!;

    rockValues[0] = geology.youngMountains(x, y);
    rockValues[1] = geology.oldMountains(x, y);
    rockValues[2] = geology.rift(x, y);
    rockValues[3] = metres;
    rockValues[4] = toShare(rockNoise.layered(x / (90_000 * size), y / (90_000 * size), 4));
    rock[i] = rockAt(rockValues);

    const place = isSea[i] ? "sea" : isLake[i] ? "lake" : "land";
    const slope = place === "land" ? slopeAt(height, i, columns, spacing) : 0;
    const patch = biomeNoise.layered(x / (14_000 * size), y / (14_000 * size), 3);
    // Uneven borders look more natural than ones that follow the climate exactly.
    const temperature = climate.temperature.values[i]! / 10 + patch * 0.8;
    const half = climate.temperatureRange.values[i]! / 2;
    const rainfall = climate.rainfall.values[i]! * (1 + patch * 0.1);
    biomeValues[0] = temperature;
    biomeValues[1] = temperature + half;
    biomeValues[2] = temperature - half;
    biomeValues[3] = rainfall;
    biomeValues[4] = rainfall / evaporationLimit(temperature);
    biomeValues[5] = metres;
    biomeValues[6] = slope;
    biomeValues[7] = toShare(patch);
    const number = biomeNumbers[place][choosers[place](biomeValues)]!;
    biome[i] = number;

    const natural = ruleset.biomes[number]!.soil;
    if (natural > 0) {
      const flat = 1 - smoothStep(0.02, 0.22, slope);
      soil[i] = Math.round(100 * Math.min(1, natural + silt[i]! * 0.4) * flat);
    }
  }

  const terrain = {
    numberType: "uint8" as const,
    columns,
    rows: info.rows,
    spacing,
    origin: info.origin,
  };
  return {
    rock: {
      info: {
        path: "land/rock.bin",
        layer: "rock",
        meaning: "The rock below the soil, as a position in `names`, counted from 0.",
        names: ruleset.rocks.map(({ id }) => id),
        ...terrain,
      },
      values: rock,
    },
    biome: {
      info: {
        path: "land/biome.bin",
        layer: "biome",
        meaning: "The biome, as a position in `names`, counted from 0.",
        names: ruleset.biomes.map(({ id }) => id),
        ...terrain,
      },
      values: biome,
    },
    soil: {
      info: {
        path: "land/soil.bin",
        layer: "soil",
        meaning: "How well crops can grow before anyone clears or farms the land, from 0 to 100.",
        ...terrain,
      },
      values: soil,
    },
  };
}

const rockVariables = ["youngMountains", "oldMountains", "rift", "height", "variation"] as const;
const biomeVariables = [
  "temperature",
  "warmest",
  "coldest",
  "rainfall",
  "wetness",
  "height",
  "slope",
  "variation",
] as const;

function biomesOn(ruleset: Ruleset, place: "land" | "lake" | "sea"): Biome[] {
  return ruleset.biomes.filter(({ on = "land" }) => on === place);
}

type Condition = { min?: number; max?: number };

/** Makes a function that gives the position of the first item whose conditions all hold. */
function createChooser<T extends { when?: { [name: string]: Condition } | object }>(
  items: readonly T[],
  variables: readonly string[],
): (values: Float64Array) => number {
  const tests = items.map(({ when = {} }) =>
    Object.entries(when as { [name: string]: Condition }).map(([name, { min, max }]) => ({
      variable: variables.indexOf(name),
      min: min ?? -Infinity,
      max: max ?? Infinity,
    })),
  );
  return (values) => {
    for (let item = 0; item < tests.length; item++) {
      const conditions = tests[item]!;
      let holds = true;
      for (let c = 0; c < conditions.length && holds; c++) {
        const { variable, min, max } = conditions[c]!;
        const value = values[variable]!;
        holds = value >= min && value <= max;
      }
      if (holds) return item;
    }
    // A usable ruleset always has an item without conditions.
    throw new Error("Nothing in the ruleset matches this place");
  };
}

/** How much good soil rivers have left at each sample, from 0 to 1. */
function findSilt({ info, height, isSea, rivers, size }: Ground): Float32Array {
  const { columns, rows, spacing } = info;
  const silt = new Float32Array(height.length);
  const reach = Math.min(VALLEY.samples, Math.ceil((VALLEY.distance * size) / spacing));
  for (const { points } of rivers) {
    for (const { x, y, height: water, flow } of points) {
      const column = Math.floor(x / spacing);
      const row = Math.floor(y / spacing);
      // Larger rivers make richer and wider plains.
      const strength = Math.min(1, 0.35 + Math.sqrt(flow / (size * size)) / 25);
      for (let r = Math.max(0, row - reach); r <= Math.min(rows - 1, row + reach); r++) {
        for (let c = Math.max(0, column - reach); c <= Math.min(columns - 1, column + reach); c++) {
          const i = r * columns + c;
          if (isSea[i]) continue;
          const across = (c - column) * (c - column) + (r - row) * (r - row);
          const near = 1 - Math.sqrt(across) / (reach + 1);
          if (near <= 0) continue;
          // Floods only reach ground that is not far above the water.
          const low = 1 - Math.max(0, height[i]! - water) / 40;
          silt[i] = Math.max(silt[i]!, strength * near * Math.max(0, low));
        }
      }
    }
  }
  return silt;
}

/** Metres of climb for each metre along. */
function slopeAt(height: Float32Array, i: number, columns: number, spacing: number): number {
  // Every sample on land has neighbours, as the edge of the map is sea.
  const x = Math.max(0, height[i + 1]!) - Math.max(0, height[i - 1]!);
  const y = Math.max(0, height[i + columns]!) - Math.max(0, height[i - columns]!);
  return Math.sqrt(x * x + y * y) / (2 * spacing);
}

/** Turns noise into values that are spread fairly evenly from 0 to 1. */
export function toShare(noise: number): number {
  return Math.max(0, Math.min(1, 0.5 + noise * 0.8));
}
