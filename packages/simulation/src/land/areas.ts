import type { Area, River, Ruleset } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random, RandomStreams } from "../basics/random.ts";
import type { LandMap } from "./climate.ts";
import type { Drainage } from "./drainage.ts";
import { Noise } from "./noise.ts";
import { traceOutlines } from "./outline.ts";
import { findParts, joinSmall, spread } from "./partition.ts";
import type { Ground, Surface } from "./surface.ts";

const KM2 = 1e6;
/** Sizes on full-sized land, in square metres. */
const CONTINENT = 60_000 * KM2;
const REGION = 16_000 * KM2;
const SEA = 90_000 * KM2;
const NATURAL = { least: 1_200 * KM2, most: 50_000 * KM2 };
const BASIN = 4_000 * KM2;
/** Width of the blocks in which areas are worked out, on full-sized land, in metres. */
const BLOCK = 2_500;

export interface Areas {
  areas: Area[];
  /** The continent, island or sea at each sample, as a position in `areas` counted from 1. */
  landmass: LandMap & { values: Uint16Array<ArrayBuffer> };
  /** The region at each sample, as a position in `areas` counted from 1, or 0 at sea. */
  region: LandMap & { values: Uint16Array<ArrayBuffer> };
  /** 1 for each sample in a mountain range. */
  isMountain: Uint8Array;
}

/** Divides the world into areas that people would have names for. */
export function createAreas(
  seed: string,
  ruleset: Ruleset,
  ground: Ground,
  surface: Surface,
  drainage: Drainage,
  relief: number,
  streams: RandomStreams,
): Areas {
  const { info, isSea, size } = ground;
  const { columns, rows, spacing } = info;
  const count = isSea.length;
  const scale = size * size;
  const areas: Area[] = [];

  /** Adds an area for each group, and gives the position of each in `areas`, or -1 if it is empty. */
  const add = (
    groups: Int32Array,
    total: number,
    width: number,
    spacing: number,
    describe: (group: number, area: number) => Pick<Area, "kind" | "within" | "river">,
  ): number[] => {
    const outlines = traceOutlines(groups, total, width, spacing);
    const { sizes, centres } = measure(groups, total, width);
    return outlines.map((outline, group) => {
      if (outline.length === 0) return -1;
      const area = sizes[group]! * spacing * spacing;
      const { kind, ...links } = describe(group, area);
      const centre = centres[group]!;
      areas.push({
        id: createId(kind, seed, outline[0]![0]),
        kind,
        area,
        centre: {
          x: ((centre % width) + 0.5) * spacing,
          y: (Math.floor(centre / width) + 0.5) * spacing,
        },
        ...links,
        outline,
      });
      return areas.length - 1;
    });
  };

  // Continents and islands.
  const { parts: masses, sizes: massSizes } = findParts(
    Int32Array.from(isSea, (sea) => (sea ? -1 : 0)),
    columns,
    true,
  );
  const largest = massSizes.reduce((best, own) => Math.max(best, own), 0);
  const massAreas = add(masses, massSizes.length, columns, spacing, (group, area) => ({
    kind: massSizes[group] === largest || area >= CONTINENT * scale ? "continent" : "island",
  }));

  // Regions and seas are worked out in blocks, which is much quicker. Uneven borders then hide them.
  const blocks = createBlocks(ground, masses);
  const regionOf = findRegions(blocks, massSizes, scale, relief, streams.open("land/regions"));
  const seaOf = findSeas(blocks, scale);
  const uneven = new Noise(streams.open("land/borders"));
  const regions = new Int32Array(count).fill(-1);
  const seas = new Int32Array(count).fill(-1);
  const wander = 0.9 * blocks.width;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const i = row * columns + column;
      const x = column / (blocks.side * 3);
      const y = row / (blocks.side * 3);
      const across = column * spacing + uneven.layered(x, y, 2) * wander;
      const down = row * spacing + uneven.layered(x + 1000.5, y, 2) * wander;
      const toBlock = (metres: number, limit: number) =>
        Math.max(0, Math.min(limit - 1, Math.floor(metres / blocks.width)));
      const block = toBlock(down, blocks.rows) * blocks.columns + toBlock(across, blocks.columns);
      if (isSea[i]) seas[i] = seaOf[block]!;
      else regions[i] = regionOf[block]!;
    }
  }
  const seaAreas = add(seas, highest(seas) + 1, columns, spacing, () => ({ kind: "sea" }));
  /** Finds the continent or island that holds most of each group. */
  const findMasses = (groups: Int32Array, massAt: (i: number) => number, total: number) => {
    const held = Array.from({ length: total }, () => new Map<number, number>());
    groups.forEach((group, i) => {
      if (group < 0) return;
      const mass = massAt(i);
      if (mass >= 0) held[group]!.set(mass, (held[group]!.get(mass) ?? 0) + 1);
    });
    return held.map((counts) => {
      let best = -1;
      let most = 0;
      for (const [mass, samples] of counts) {
        if (samples > most) [best, most] = [mass, samples];
      }
      return best < 0 ? {} : { within: areas[massAreas[best]!]!.id };
    });
  };
  const regionTotal = highest(regions) + 1;
  const regionMasses = findMasses(regions, (i) => masses[i]!, regionTotal);
  const regionAreas = add(regions, regionTotal, columns, spacing, (group) => ({
    kind: "region",
    ...regionMasses[group]!,
  }));

  // Mountains, forests and other natural areas. They can overlap, and do not cover everything.
  const addNatural = (kinds: Int32Array, names: readonly string[], split: boolean) => {
    const area = blocks.width * blocks.width;
    let { parts, sizes } = findParts(kinds, blocks.columns, false);
    if (split) {
      // The largest are divided by region, because nobody would call half a continent one forest.
      const divided = kinds.map((kind, block) => {
        const isLarge = kind >= 0 && sizes[parts[block]!]! * area > NATURAL.most * scale;
        return isLarge ? kind + names.length * (regionOf[block]! + 1) : kind;
      });
      ({ parts, sizes } = findParts(divided, blocks.columns, false));
    }
    parts.forEach((part, block) => {
      if (part >= 0 && sizes[part]! * area < NATURAL.least * scale) parts[block] = -1;
    });
    const kindOf = new Map<number, string>();
    parts.forEach((part, block) => part >= 0 && kindOf.set(part, names[kinds[block]!]!));
    const within = findMasses(parts, (block) => blocks.mass[block]!, sizes.length);
    add(parts, sizes.length, blocks.columns, blocks.width, (group) => ({
      kind: kindOf.get(group)!,
      ...within[group]!,
    }));
    return parts;
  };
  const mountains = addNatural(findMountains(blocks, relief), ["mountain-range"], false);
  const named = [...new Set(ruleset.biomes.flatMap(({ area }) => area ?? []))];
  if (named.length > 0) addNatural(findLandscapes(ruleset, surface, blocks, named), named, true);

  // River basins.
  const { basins, mains } = findBasins(ground, drainage, (BASIN * scale) / (spacing * spacing));
  const basinMasses = findMasses(basins, (i) => masses[i]!, mains.length);
  add(basins, mains.length, columns, spacing, (group) => ({
    kind: "river-basin",
    ...basinMasses[group]!,
    river: mains[group]!.id,
  }));

  const isMountain = new Uint8Array(count);
  const landmass = new Uint16Array(count);
  const region = new Uint16Array(count);
  for (let i = 0; i < count; i++) {
    landmass[i] = (isSea[i] ? seaAreas[seas[i]!]! : massAreas[masses[i]!]!) + 1;
    if (isSea[i]) continue;
    region[i] = regionAreas[regions[i]!]! + 1;
    if (mountains[blocks.blockOf(i)]! >= 0) isMountain[i] = 1;
  }
  const map = (layer: string, meaning: string) => ({
    path: `land/${layer}.bin`,
    layer,
    meaning,
    numberType: "uint16" as const,
    columns,
    rows,
    spacing,
    origin: info.origin,
  });
  return {
    areas,
    landmass: {
      info: map(
        "landmass",
        "The continent, island or sea, as a line of `land/areas.ndjson`, counted from 1.",
      ),
      values: landmass,
    },
    region: {
      info: map(
        "region",
        "The region, as a line of `land/areas.ndjson`, counted from 1. It is 0 at sea.",
      ),
      values: region,
    },
    isMountain,
  };
}

function highest(groups: Int32Array): number {
  return groups.reduce((most, group) => Math.max(most, group), -1);
}

/** Counts the samples in each group, and finds the one that is nearest to its middle. */
function measure(groups: Int32Array, total: number, columns: number) {
  const sizes = new Float64Array(total);
  const across = new Float64Array(total);
  const down = new Float64Array(total);
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i]!;
    if (group < 0) continue;
    sizes[group]!++;
    across[group]! += i % columns;
    down[group]! += Math.floor(i / columns);
  }
  const centres = new Int32Array(total);
  const nearest = new Float64Array(total).fill(Infinity);
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i]!;
    if (group < 0) continue;
    const x = (i % columns) - across[group]! / sizes[group]!;
    const y = Math.floor(i / columns) - down[group]! / sizes[group]!;
    if (x * x + y * y >= nearest[group]!) continue;
    nearest[group] = x * x + y * y;
    centres[group] = i;
  }
  return { sizes, centres };
}

/** The land in square blocks of samples. */
interface Blocks {
  /** Samples along each side of a block, and its width in metres. */
  side: number;
  width: number;
  columns: number;
  rows: number;
  blockOf: (sample: number) => number;
  /** Average height of the land. */
  height: Float32Array;
  isSea: Uint8Array;
  /** The continent or island that covers most of it, or -1 for sea. */
  mass: Int32Array;
  /** Flow of the largest river in it, in cubic metres a second. */
  flow: Float32Array;
}

function createBlocks({ info, height, isSea, rivers, size }: Ground, masses: Int32Array): Blocks {
  const { spacing } = info;
  const side = Math.max(1, Math.round((BLOCK * size) / spacing));
  const columns = Math.ceil(info.columns / side);
  const rows = Math.ceil(info.rows / side);
  const blockOf = (i: number) =>
    Math.floor(Math.floor(i / info.columns) / side) * columns +
    Math.floor((i % info.columns) / side);
  const land = new Float32Array(columns * rows);
  const all = new Float32Array(columns * rows);
  const sum = new Float32Array(columns * rows);
  const mass = new Int32Array(columns * rows).fill(-1);
  for (let i = 0; i < isSea.length; i++) {
    const block = blockOf(i);
    all[block]!++;
    if (isSea[i]) continue;
    land[block]!++;
    sum[block]! += height[i]!;
    mass[block] = masses[i]!;
  }
  const flow = new Float32Array(columns * rows);
  for (const { points } of rivers) {
    for (const point of points) {
      const block =
        Math.floor(point.y / spacing / side) * columns + Math.floor(point.x / spacing / side);
      flow[block] = Math.max(flow[block]!, point.flow);
    }
  }
  const sea = Uint8Array.from(land, (samples, block) => (samples * 2 < all[block]! ? 1 : 0));
  return {
    side,
    width: side * spacing,
    columns,
    rows,
    blockOf,
    height: sum.map((metres, block) => (land[block]! > 0 ? metres / land[block]! : 0)),
    isSea: sea,
    mass: mass.map((own, block) => (sea[block] ? -1 : own)),
    flow,
  };
}

/** Gives every block a region, at sea as well, so that islands belong to the nearest one. */
function findRegions(
  { columns, rows, side, width, height, isSea, mass, flow }: Blocks,
  massSizes: readonly number[],
  scale: number,
  relief: number,
  random: Random,
): Int32Array {
  const count = columns * rows;
  const usual = (REGION * scale) / (width * width);
  const step = Math.sqrt(usual);
  // One start in each square of a wide grid, if enough of it is land.
  const starts: number[] = [];
  for (let top = 0; top < rows; top += step) {
    for (let left = 0; left < columns; left += step) {
      const dry: number[] = [];
      let all = 0;
      for (let row = Math.ceil(top); row < Math.min(rows, top + step); row++) {
        for (let column = Math.ceil(left); column < Math.min(columns, left + step); column++) {
          all++;
          if (!isSea[row * columns + column]) dry.push(row * columns + column);
        }
      }
      if (dry.length > 0 && dry.length > all * 0.3) starts.push(random.pick(dry));
    }
  }
  // Every large island has a region of its own, and so does the largest land in any world.
  const started = new Set(starts.map((start) => mass[start]!));
  const fromSea = spread(
    Array.from({ length: count }, (_, block) => block).filter((block) => isSea[block]),
    count,
    columns,
    () => 1,
  ).distance;
  const largest = massSizes.reduce((best, own, n) => (own > massSizes[best]! ? n : best), 0);
  massSizes.forEach((samples, n) => {
    if (started.has(n) || (n !== largest && samples / (side * side) < usual * 0.3)) return;
    let middle = -1;
    for (let block = 0; block < count; block++) {
      if (mass[block] !== n) continue;
      if (middle < 0 || fromSea[block]! > fromSea[middle]!) middle = block;
    }
    if (middle >= 0) starts.push(middle);
  });
  // The land can be too small to fill half a block.
  if (starts.length === 0) starts.push(0);

  const largeRiver = 250 * scale;
  const { owner } = spread(starts, count, columns, (from, to) => {
    if (isSea[to]) return 3;
    const climb = Math.abs(height[to]! - height[from]!);
    const river = flow[to]! >= largeRiver ? 5 : 0;
    return 1 + Math.max(0, height[to]!) / (500 * relief) + climb / (60 * relief) + river;
  });
  joinSmall(owner, starts.length, columns, (block) => !isSea[block], usual * 0.25);
  return owner;
}

/** Gives every block a sea, on land as well. Seas meet where the water is narrow. */
function findSeas({ columns, rows, width, isSea }: Blocks, scale: number): Int32Array {
  const count = columns * rows;
  const all = Array.from({ length: count }, (_, block) => block);
  const { distance } = spread(
    all.filter((block) => !isSea[block]),
    count,
    columns,
    () => 1,
  );
  // Starts are in the middle of open water, and well apart.
  const usual = (SEA * scale) / (width * width);
  const apart = usual * 1.4;
  const starts: number[] = [];
  const order = all
    .filter((block) => isSea[block])
    .sort((a, b) => distance[b]! - distance[a]! || a - b);
  for (const block of order) {
    const isFar = starts.every((start) => {
      const across = (block % columns) - (start % columns);
      const down = Math.floor(block / columns) - Math.floor(start / columns);
      return across * across + down * down >= apart;
    });
    if (isFar) starts.push(block);
  }
  const { owner } = spread(starts, count, columns, (_, to) =>
    isSea[to] ? 1 + 20 / (1 + distance[to]!) : 40,
  );
  joinSmall(owner, starts.length, columns, (block) => isSea[block] === 1, usual * 0.2);
  return owner;
}

/** Removes ragged edges and single blocks, by giving each on land the most common kind around it. */
function smooth(kinds: Int32Array, { columns, isSea }: Blocks, passes: number): Int32Array {
  const rows = kinds.length / columns;
  let result = kinds;
  for (let pass = 0; pass < passes; pass++) {
    const before = result;
    result = before.map((own, block) => {
      const column = block % columns;
      const row = Math.floor(block / columns);
      if (isSea[block]) return -1;
      if (column === 0 || row === 0 || column === columns - 1 || row === rows - 1) return own;
      const counts = new Map<number, number>();
      for (let r = -1; r <= 1; r++) {
        for (let c = -1; c <= 1; c++) {
          const kind = before[block + r * columns + c]!;
          counts.set(kind, (counts.get(kind) ?? 0) + 1);
        }
      }
      for (const [kind, samples] of counts) if (samples >= 5) return kind;
      return own;
    });
  }
  return result;
}

/** Blocks whose surroundings rise steeply are 0, and all others -1. */
function findMountains(blocks: Blocks, relief: number): Int32Array {
  const { columns, rows, width, height, isSea } = blocks;
  const reach = Math.max(1, Math.round((BLOCK * 3) / width));
  const kinds = new Int32Array(columns * rows).fill(-1);
  for (let row = reach; row < rows - reach; row++) {
    for (let column = reach; column < columns - reach; column++) {
      const block = row * columns + column;
      if (isSea[block]) continue;
      let low = Infinity;
      let high = -Infinity;
      for (let r = -reach; r <= reach; r++) {
        for (let c = -reach; c <= reach; c++) {
          const metres = height[block + r * columns + c]!;
          if (metres < low) low = metres;
          if (metres > high) high = metres;
        }
      }
      if (high - low > 600 * relief && height[block]! > 400 * relief) kinds[block] = 0;
    }
  }
  return smooth(kinds, blocks, 3);
}

/** The position in `names` of what the ruleset calls most of each block, or -1 for nothing. */
function findLandscapes(
  { biomes }: Ruleset,
  { biome }: Surface,
  blocks: Blocks,
  names: readonly string[],
): Int32Array {
  const { columns, rows, blockOf, isSea } = blocks;
  const nameOf = biomes.map(({ area }) => (area === undefined ? -1 : names.indexOf(area)));
  const counts = new Uint32Array(columns * rows * (names.length + 1));
  const { values } = biome;
  for (let i = 0; i < values.length; i++) {
    counts[blockOf(i) * (names.length + 1) + nameOf[values[i]!]! + 1]!++;
  }
  const kinds = new Int32Array(columns * rows);
  for (let block = 0; block < kinds.length; block++) {
    let best = 0;
    for (let name = 1; name <= names.length; name++) {
      const start = block * (names.length + 1);
      if (counts[start + name]! > counts[start + best]!) best = name;
    }
    kinds[block] = isSea[block] ? -1 : best - 1;
  }
  return smooth(kinds, blocks, 3);
}

/** Finds the land that drains into each large river, and the river itself. */
function findBasins(
  { info, rivers }: Ground,
  { order, target }: Drainage,
  least: number,
): { basins: Int32Array; mains: River[] } {
  const { columns, spacing } = info;
  const basins = new Int32Array(info.columns * info.rows).fill(-1);
  const toSea = rivers.filter(({ to }) => to.kind === "sea");
  toSea.forEach(({ points }, n) => {
    // The last point is on the shore, so the one before is the last on land.
    const { x, y } = points[points.length - 2]!;
    basins[Math.floor(y / spacing) * columns + Math.floor(x / spacing)] = n;
  });
  const sizes = new Float64Array(toSea.length);
  // The order starts at the coast, so the way down from each sample is always known already.
  for (const i of order) {
    if (basins[i]! < 0) basins[i] = basins[target[i]!]!;
    if (basins[i]! >= 0) sizes[basins[i]!]!++;
  }
  const mains: River[] = [];
  const kept = toSea.map((river, n) => (sizes[n]! >= least ? mains.push(river) - 1 : -1));
  return { basins: basins.map((basin) => (basin < 0 ? -1 : kept[basin]!)), mains };
}
