import type {
  Area,
  Deposit,
  GridInfo,
  Lake,
  Place,
  River,
  Ruleset,
  Settings,
} from "@world-generator/schemas";
import type { Random, RandomStreams } from "../basics/random.ts";
import {
  type Climate,
  type LandMap,
  createClimate,
  evaporationLimit,
  openClimateNoise,
} from "./climate.ts";
import { createAreas } from "./areas.ts";
import { erode } from "./erosion.ts";
import { createHeight, limit, measureLand, smoothStep } from "./height.ts";
import { Noise } from "./noise.ts";
import { findHomes } from "./homes.ts";
import { findPlaces } from "./places.ts";
import { createResources } from "./resources.ts";
import { createSurface, type Ground, type Surface } from "./surface.ts";
import { createWater } from "./water.ts";

export interface Land {
  height: { info: GridInfo; values: Float32Array<ArrayBuffer> };
  climate: Climate;
  lakes: Lake[];
  /** 1 for every sample in a lake. */
  isLake: Uint8Array;
  rivers: River[];
  surface: Surface;
  deposits: Deposit[];
  covers: LandMap[];
  areas: Area[];
  /** The continent, island or sea of every sample, and the region of those on land. */
  areaMaps: { landmass: LandMap; region: LandMap };
  places: Place[];
  /** How well each people could live in each history cell, in the order of the ruleset. */
  homes: LandMap[];
}

/** Makes the land: its shape, weather, water, rock, biomes, soil, resources and geography. */
export function createLand(settings: Settings, ruleset: Ruleset, streams: RandomStreams): Land {
  const { info, values: uplifted, geology } = createHeight(settings, streams);
  const { size, relief } = measureLand(settings);
  const isSea = new Uint8Array(uplifted.length);
  for (let i = 0; i < isSea.length; i++) if (uplifted[i]! < 0) isSea[i] = 1;

  // Rivers follow the rain, and the rain follows the mountains, so the weather comes first. It is
  // worked out again afterwards, because the finished land is lower and has valleys.
  const noise = openClimateNoise(streams);
  const early = createClimate(settings, noise, info, uplifted);
  const eroded = erode(
    uplifted,
    info.columns,
    info.rows,
    info.spacing,
    relativeRain(early, isSea),
    { size, relief },
    streams.open("land/erosion"),
  );
  for (let i = 0; i < eroded.length; i++) {
    if (!isSea[i]) eroded[i] = limit(eroded[i]! / relief) * relief;
  }
  const temperature = early.temperature.values;
  digBasins(eroded, isSea, info, temperature, { size, relief }, streams.open("land/basins"));

  const wet = createClimate(settings, noise, info, eroded);
  const { height, lakes, isLake, rivers, drainage } = createWater(
    settings.seed,
    info,
    eroded,
    isSea,
    findRunoff(wet),
    size,
  );
  const ground: Ground = {
    info,
    height,
    isSea,
    isLake,
    rivers,
    climate: wet,
    geology,
    size,
  };
  const surface = createSurface(ruleset, ground, streams);
  const { deposits, covers } = createResources(settings, ruleset, ground, surface, streams);
  const geography = createAreas(settings.seed, ruleset, ground, surface, drainage, relief, streams);
  const { areas, landmass, region } = geography;
  nameSeas(rivers, info, areas, landmass);
  const places = findPlaces(settings.seed, ground, surface, drainage, geography, relief);
  return {
    height: { info, values: height },
    climate: wet,
    lakes,
    isLake,
    rivers,
    surface,
    deposits,
    covers,
    areas,
    areaMaps: { landmass, region },
    places,
    homes: findHomes(settings, ruleset, ground, surface, geography.isMountain),
  };
}

/** Records which sea each river ends in. The seas are only known once the rivers are. */
function nameSeas(
  rivers: readonly River[],
  { columns, spacing }: GridInfo,
  areas: readonly Area[],
  landmass: LandMap,
): void {
  for (const { to, points } of rivers) {
    if (to.kind !== "sea") continue;
    // The last point is on the shore, half way between a sample on land and one at sea.
    const end = points[points.length - 1]!;
    const before = points[points.length - 2]!;
    const column = Math.floor((2 * end.x - before.x) / spacing);
    const row = Math.floor((2 * end.y - before.y) / spacing);
    to.id = areas[landmass.values[row * columns + column]! - 1]!.id;
  }
}

/** Rain as a multiple of the average on land. */
function relativeRain({ rainfall }: Climate, isSea: Uint8Array): Float32Array {
  const { values } = rainfall;
  let sum = 0;
  let land = 0;
  for (let i = 0; i < values.length; i++) {
    if (isSea[i]) continue;
    sum += values[i]!;
    land++;
  }
  const result = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) result[i] = (values[i]! * land) / sum;
  return result;
}

/** Rain that reaches rivers, in millimetres a year. Turc's formula gives the part that evaporates. */
function findRunoff({ rainfall, temperature }: Climate): Float32Array {
  const result = new Float32Array(rainfall.values.length);
  for (let i = 0; i < result.length; i++) {
    const mm = rainfall.values[i]!;
    const degrees = temperature.values[i]! / 10;
    const ratio = mm / evaporationLimit(degrees);
    result[i] = Math.max(0, mm - mm / Math.sqrt(0.9 + ratio * ratio));
  }
  return result;
}

/**
 * Lowers patches of ground, which can then hold lakes. Erosion alone would drain them all. Most are
 * in cold places, where ice once dug them out.
 */
function digBasins(
  height: Float32Array,
  isSea: Uint8Array,
  { columns, spacing }: GridInfo,
  temperature: { [i: number]: number },
  { size, relief }: { size: number; relief: number },
  random: Random,
): void {
  const patches = new Noise(random);
  const width = 22_000 * size;
  for (let i = 0; i < height.length; i++) {
    if (isSea[i]) continue;
    const x = ((i % columns) * spacing) / width;
    const y = (Math.floor(i / columns) * spacing) / width;
    const cold = 1 - smoothStep(20, 120, temperature[i]!);
    const patch = patches.layered(x, y, 3) - 0.75 + cold * 0.25;
    if (patch > 0) height[i] = Math.max(1, height[i]! - patch * 260 * relief);
  }
}
