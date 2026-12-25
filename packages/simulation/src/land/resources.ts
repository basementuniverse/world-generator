import type {
  Biome,
  CoverResource,
  Deposit,
  DepositResource,
  Ruleset,
  Settings,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { exp } from "../basics/math.ts";
import type { Random, RandomStreams } from "../basics/random.ts";
import type { LandMap } from "./climate.ts";
import { Noise } from "./noise.ts";
import type { Ground, Surface } from "./surface.ts";

/** Typical size of a region that has a resource, in metres. */
const REGION = 260_000;

export interface Resources {
  deposits: Deposit[];
  /** One map for each resource that covers an area, by history cell. */
  covers: LandMap[];
}

/** Places the ruleset's resources. Each gathers in some regions and is missing from others. */
export function createResources(
  settings: Settings,
  ruleset: Ruleset,
  ground: Ground,
  surface: Surface,
  streams: RandomStreams,
): Resources {
  const cells = countCells(settings, ruleset, ground, surface);
  const deposits: Deposit[] = [];
  const covers: LandMap[] = [];
  for (const resource of ruleset.resources) {
    // Each resource has its own random numbers, so adding one does not move the others.
    const random = streams.open(`land/resources/${resource.id}`);
    const noise = new Noise(random);
    const width = (REGION * ground.size) / settings.cellSize;
    const { columns } = settings.size;
    const regions = Float64Array.from({ length: cells.count }, (_, i) =>
      noise.layered((i % columns) / width, Math.floor(i / columns) / width, 3),
    );
    if (resource.kind === "deposit") {
      deposits.push(...placeDeposits(settings, resource, cells, regions, ground, surface, random));
    } else {
      covers.push(createCover(settings, resource, ruleset.biomes, cells, regions));
    }
  }
  return { deposits, covers };
}

/** What is in each history cell. */
interface Cells {
  count: number;
  /** Terrain samples along one side of a cell, and in all of it. */
  side: number;
  samples: number;
  /** Samples of dry land in each cell. */
  land: Uint32Array;
  /** Adds up a weight for every sample in each cell, given its rock and biome. */
  weigh: (weightOf: (rock: string, biome: string) => number) => Float64Array;
}

function countCells(
  settings: Settings,
  { rocks, biomes }: Ruleset,
  { info, isSea, isLake }: Ground,
  surface: Surface,
): Cells {
  const count = settings.size.columns * settings.size.rows;
  const side = settings.cellSize / settings.terrainSpacing;
  const land = new Uint32Array(count);
  // Counts for every pair of rock and biome, which answers any question about a cell.
  const pairs = new Map<number, Uint32Array>();
  for (let i = 0; i < isSea.length; i++) {
    const row = Math.floor(Math.floor(i / info.columns) / side);
    const cell = row * settings.size.columns + Math.floor((i % info.columns) / side);
    if (!isSea[i] && !isLake[i]) land[cell]!++;
    const pair = surface.rock.values[i]! * 256 + surface.biome.values[i]!;
    let counts = pairs.get(pair);
    if (!counts) pairs.set(pair, (counts = new Uint32Array(count)));
    counts[cell]!++;
  }
  return {
    count,
    side,
    samples: side * side,
    land,
    weigh: (weightOf) => {
      const total = new Float64Array(count);
      for (const [pair, counts] of pairs) {
        const weight = weightOf(rocks[pair >> 8]!.id, biomes[pair & 255]!.id);
        if (weight > 0) counts.forEach((samples, cell) => (total[cell]! += samples * weight));
      }
      return total;
    },
  };
}

/**
 * Finds the regional value that a cell needs, so that the given share of all suitable places has the
 * resource.
 */
function findThreshold(suitable: Float64Array, regions: Float64Array, share: number): number {
  const order = Array.from(suitable.keys())
    .filter((cell) => suitable[cell]! > 0)
    .sort((a, b) => regions[b]! - regions[a]! || a - b);
  let wanted = share * suitable.reduce((sum, value) => sum + value, 0);
  for (const cell of order) {
    wanted -= suitable[cell]!;
    if (wanted <= 0) return regions[cell]!;
  }
  return -Infinity;
}

function placeDeposits(
  settings: Settings,
  resource: DepositResource,
  cells: Cells,
  regions: Float64Array,
  { info, isSea, isLake, size }: Ground,
  surface: Surface,
  random: Random,
): Deposit[] {
  const names = surface.rock.info.names!;
  let allowed = new Set(resource.rocks);
  const isDry = (i: number) => !isSea[i] && !isLake[i];
  /** The samples in a cell where a deposit could be. */
  const spots = (cell: number) => {
    const left = (cell % settings.size.columns) * cells.side;
    const top = Math.floor(cell / settings.size.columns) * cells.side;
    const found: number[] = [];
    for (let row = top; row < top + cells.side; row++) {
      for (let column = left; column < left + cells.side; column++) {
        const i = row * info.columns + column;
        if (isDry(i) && allowed.has(names[surface.rock.values[i]!]!)) found.push(i);
      }
    }
    return found;
  };
  const measure = () =>
    Float64Array.from(cells.land, (land, cell) => (land > 0 ? spots(cell).length : 0));
  let suitable = measure();
  if (!suitable.some((value) => value > 0)) {
    // None of its rocks are in this world, and it would be worse to have none of the resource.
    allowed = new Set(names);
    suitable = measure();
  }
  const threshold = findThreshold(suitable, regions, resource.regions);
  const open = Array.from(suitable.keys()).filter(
    (cell) => suitable[cell]! > 0 && regions[cell]! >= threshold,
  );

  const land = cells.land.reduce((sum, samples) => sum + samples, 0);
  const area = (land * info.spacing * info.spacing) / (size * size);
  const wanted = Math.max(1, Math.round((resource.density * area) / 1e11));
  const deposits: Deposit[] = [];
  while (deposits.length < wanted && open.length > 0) {
    const cell = random.pickWeighted(open, (cell) => suitable[cell]!);
    open.splice(open.indexOf(cell), 1);
    const i = random.pick(spots(cell));
    const x = ((i % info.columns) + 0.5) * info.spacing;
    const y = (Math.floor(i / info.columns) + 0.5) * info.spacing;
    deposits.push({
      id: createId("deposit", settings.seed, resource.id, { x, y }),
      resource: resource.id,
      x,
      y,
      amount: Math.round(exp(random.range(-1.2, 1.2)) * 100) / 100,
    });
  }
  return deposits;
}

function createCover(
  settings: Settings,
  resource: CoverResource,
  allBiomes: readonly Biome[],
  cells: Cells,
  regions: Float64Array,
): LandMap {
  const { biomes, rocks } = resource;
  const own = (weights: Record<string, number> | undefined, name: string) =>
    weights === undefined ? 1 : Object.hasOwn(weights, name) ? weights[name]! : 0;
  const inWater = new Set(allBiomes.filter(({ on = "land" }) => on !== "land").map(({ id }) => id));
  const suitable = cells.weigh((rock, biome) => {
    // Rock can be used only on land.
    if (rocks && inWater.has(biome)) return 0;
    return own(rocks, rock) * own(biomes, biome);
  });
  const threshold = findThreshold(suitable, regions, resource.regions);
  const values = Uint8Array.from(suitable, (value, cell) => {
    const above = regions[cell]! - threshold;
    if (value === 0 || above < 0) return 0;
    // Thinner near the edge of its region, but never less than something.
    const thickness = Math.min(1, 0.4 + above * 3);
    return Math.max(1, Math.round((100 * value * thickness) / cells.samples));
  });
  return {
    info: {
      path: `land/resources/${resource.id}.bin`,
      layer: `resource-${resource.id}`,
      meaning: "How much of the resource the history cell has, from 0 to 100.",
      numberType: "uint8",
      columns: settings.size.columns,
      rows: settings.size.rows,
      spacing: settings.cellSize,
      origin: { x: settings.cellSize / 2, y: settings.cellSize / 2 },
    },
    values,
  };
}
