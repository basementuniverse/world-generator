import type { Area, Place, River } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { cos, sin } from "../basics/math.ts";
import type { Areas } from "./areas.ts";
import { type Drainage, NEIGHBOURS } from "./drainage.ts";
import type { Ground, Surface } from "./surface.ts";

/** Least distance between two of a kind on full-sized land, in metres. The better one is kept. */
const APART = { harbour: 35_000, ford: 40_000, pass: 32_000, hill: 50_000 };
/** Flow of rivers that matter, in cubic metres a second, on full-sized land. */
const MOUTH = 40;
const CONFLUENCE = 25;
const FORD = { least: 25, most: 350 };

/** A place that might be recorded. `value` is from 0 to 1. */
interface Candidate {
  /** The sample on land that it is at, or beside. */
  sample: number;
  value: number;
  river?: string;
}

/** Finds the natural places that people make use of, and that shape where they settle and fight. */
export function findPlaces(
  seed: string,
  ground: Ground,
  surface: Surface,
  drainage: Drainage,
  { areas, region, isMountain }: Areas,
  relief: number,
): Place[] {
  const { info, height, size } = ground;
  const { columns, spacing } = info;
  const places: Place[] = [];
  const add = (kind: Place["kind"], candidates: readonly Candidate[], apart = 0) => {
    for (const { sample, value, river } of keepBest(
      candidates,
      columns,
      (apart * size) / spacing,
    )) {
      const x = ((sample % columns) + 0.5) * spacing;
      const y = (Math.floor(sample / columns) + 0.5) * spacing;
      places.push({
        id: createId(kind, seed, { x, y, ...(river !== undefined && { river }) }),
        kind,
        x,
        y,
        height: Math.round(height[sample]! * 10) / 10,
        value: Math.round(value * 100) / 100,
        region: (areas[region.values[sample]! - 1] as Area).id,
        ...(river !== undefined && { river }),
      });
    }
  };
  const mouths = findMouths(ground);
  add("harbour", findHarbours(ground, surface, mouths), APART.harbour);
  add("river-mouth", mouths);
  add("confluence", findConfluences(ground));
  add("ford", findFords(ground), APART.ford);
  add("pass", findPasses(ground, drainage, isMountain, relief), APART.pass);
  add("hill", findHills(ground, surface, isMountain), APART.hill);
  return places;
}

/** Keeps the best places, and leaves out any that are too close to a better one. */
function keepBest(candidates: readonly Candidate[], columns: number, apart: number): Candidate[] {
  const sorted = [...candidates].sort((a, b) => b.value - a.value || a.sample - b.sample);
  if (apart <= 1) return sorted;
  // Only the squares around a place can hold others that are too close.
  const kept = new Map<string, Candidate[]>();
  const result: Candidate[] = [];
  for (const candidate of sorted) {
    const x = candidate.sample % columns;
    const y = Math.floor(candidate.sample / columns);
    const across = Math.floor(x / apart);
    const down = Math.floor(y / apart);
    let isFar = true;
    for (let r = down - 1; r <= down + 1 && isFar; r++) {
      for (let c = across - 1; c <= across + 1 && isFar; c++) {
        isFar = (kept.get(`${c},${r}`) ?? []).every(({ sample }) => {
          const dx = (sample % columns) - x;
          const dy = Math.floor(sample / columns) - y;
          return dx * dx + dy * dy >= apart * apart;
        });
      }
    }
    if (!isFar) continue;
    const square = `${across},${down}`;
    kept.set(square, [...(kept.get(square) ?? []), candidate]);
    result.push(candidate);
  }
  return result;
}

/** Gives the sample at each of a river's points. */
function samplesOf({ points }: River, { info }: Ground): number[] {
  return points.map(
    ({ x, y }) => Math.floor(y / info.spacing) * info.columns + Math.floor(x / info.spacing),
  );
}

/** How important a river is, from 0 to 1. */
function importance(flow: number, size: number): number {
  return Math.min(1, Math.sqrt(flow / (1500 * size * size)));
}

function findMouths(ground: Ground): Candidate[] {
  const { rivers, size } = ground;
  return rivers.flatMap((river) => {
    const { flow } = river.points[river.points.length - 1]!;
    if (river.to.kind !== "sea" || flow < MOUTH * size * size) return [];
    const samples = samplesOf(river, ground);
    // The last point is on the shore, so the one before is the last on land.
    return [
      { sample: samples[samples.length - 2]!, value: importance(flow, size), river: river.id },
    ];
  });
}

function findConfluences(ground: Ground): Candidate[] {
  const { rivers, size } = ground;
  return rivers.flatMap((river) => {
    // Its flow at the end is only its own, as the last point is on the larger river.
    const { flow } = river.points[river.points.length - 1]!;
    if (river.to.kind !== "river" || flow < CONFLUENCE * size * size) return [];
    const samples = samplesOf(river, ground);
    return [
      { sample: samples[samples.length - 1]!, value: importance(flow, size), river: river.id },
    ];
  });
}

/** Finds shores that are mostly surrounded by land, but where ships can still come in. */
function findHarbours(
  { info, height, isSea }: Ground,
  { soil }: Surface,
  mouths: readonly Candidate[],
): Candidate[] {
  const { columns, rows } = info;
  const reach = 10;
  const near = 3;
  const rays = Array.from({ length: 16 }, (_, n) => {
    const angle = (n * Math.PI) / 8;
    return Array.from({ length: reach }, (_, step) => ({
      across: Math.round(cos(angle) * (step + 1)),
      down: Math.round(sin(angle) * (step + 1)),
    }));
  });
  const result: Candidate[] = [];
  for (let row = reach; row < rows - reach; row++) {
    for (let column = reach; column < columns - reach; column++) {
      const i = row * columns + column;
      if (!isSea[i]) continue;
      const beside = NEIGHBOURS.slice(0, 4).map(({ across, down }) => i + down * columns + across);
      if (beside.every((next) => isSea[next])) continue;
      let closed = 0;
      for (const ray of rays) {
        if (ray.some(({ across, down }) => !isSea[i + down * columns + across])) closed++;
      }
      // A straight coast has about 8 of 16 directions closed.
      if (closed < 11 || closed > 15) continue;

      let deepest = 0;
      let shore = -1;
      let growth = 0;
      let land = 0;
      for (let r = -near; r <= near; r++) {
        for (let c = -near; c <= near; c++) {
          const other = i + r * columns + c;
          const metres = height[other]!;
          if (isSea[other]) deepest = Math.min(deepest, metres);
          else {
            land++;
            growth += soil.values[other]!;
          }
        }
      }
      for (const next of beside) {
        if (!isSea[next] && (shore < 0 || height[next]! < height[shore]!)) shore = next;
      }
      // Ships need some depth, and people need somewhere to land.
      if (deepest > -4 || height[shore]! > 40) continue;
      const hasRiver = mouths.some(({ sample }) => {
        const across = Math.abs((sample % columns) - column);
        return Math.max(across, Math.abs(Math.floor(sample / columns) - row)) <= 6;
      });
      const value =
        0.3 + ((closed - 10) / 5) * 0.3 + (hasRiver ? 0.2 : 0) + (growth / land / 100) * 0.2;
      result.push({ sample: shore, value });
    }
  }
  return result;
}

/** Finds low, gentle banks where a river is large enough to be in the way, but can be crossed. */
function findFords(ground: Ground): Candidate[] {
  const { rivers, height, isLake, size, info } = ground;
  const { columns, spacing } = info;
  const result: Candidate[] = [];
  for (const river of rivers) {
    const samples = samplesOf(river, ground);
    for (let n = 2; n < samples.length - 2; n++) {
      const { flow, height: water } = river.points[n]!;
      if (flow < FORD.least * size * size || flow > FORD.most * size * size) continue;
      const sample = samples[n]!;
      let steepest = 0;
      let isWet = false;
      for (const { across, down } of NEIGHBOURS) {
        const next = sample + down * columns + across;
        if (isLake[next]) isWet = true;
        steepest = Math.max(steepest, height[next]! - water);
      }
      const banks = steepest / spacing;
      if (isWet || banks > 0.08) continue;
      // Water is shallow where it runs faster than elsewhere.
      const fall = (river.points[n - 2]!.height - river.points[n + 2]!.height) / (4 * spacing);
      const shallow = Math.min(1, fall / 0.004);
      const value = 0.4 * (1 - banks / 0.08) + 0.35 * shallow + 0.25 * importance(flow, size) * 2;
      result.push({ sample, value: Math.min(1, value), river: river.id });
    }
  }
  return result;
}

/** Finds the lowest ways between neighbouring valleys in the mountains. */
function findPasses(
  ground: Ground,
  { order, target }: Drainage,
  isMountain: Uint8Array,
  relief: number,
): Candidate[] {
  const { info, height, rivers } = ground;
  const { columns } = info;
  // Each sample is in the valley of the first river that its water reaches.
  const valley = new Int32Array(height.length).fill(-1);
  rivers.forEach((river, n) => {
    for (const sample of samplesOf(river, ground).slice(0, -1)) valley[sample] = n;
  });
  for (const i of order) if (valley[i]! < 0) valley[i] = valley[target[i]!]!;

  // The ridge between each pair of valleys: its length, average height and lowest point.
  const ridges = new Map<number, { length: number; sum: number; sample: number }>();
  for (const i of order) {
    const own = valley[i]!;
    if (own < 0 || !isMountain[i]) continue;
    for (const next of [i + 1, i + columns]) {
      const other = valley[next]!;
      if (other < 0 || other === own) continue;
      const top = height[next]! > height[i]! ? next : i;
      const key = Math.min(own, other) * rivers.length + Math.max(own, other);
      const ridge = ridges.get(key);
      if (!ridge) ridges.set(key, { length: 1, sum: height[top]!, sample: top });
      else {
        ridge.length++;
        ridge.sum += height[top]!;
        if (height[top]! < height[ridge.sample]!) ridge.sample = top;
      }
    }
  }
  const result: Candidate[] = [];
  for (const { length, sum, sample } of ridges.values()) {
    const saved = sum / length - height[sample]!;
    if (length < 8 || height[sample]! < 300 * relief || saved < 250 * relief) continue;
    result.push({ sample, value: Math.min(1, saved / (900 * relief)) });
  }
  return result;
}

/** Finds hills that stand alone above land that is worth defending. */
function findHills(
  { info, height, isSea, isLake }: Ground,
  { soil }: Surface,
  isMountain: Uint8Array,
): Candidate[] {
  const { columns, rows, spacing } = info;
  const reach = Math.max(2, Math.min(6, Math.round(2_500 / spacing)));
  const result: Candidate[] = [];
  for (let row = reach; row < rows - reach; row++) {
    for (let column = reach; column < columns - reach; column++) {
      const i = row * columns + column;
      const top = height[i]!;
      if (isSea[i] || isLake[i] || isMountain[i]) continue;
      if (NEIGHBOURS.some(({ across, down }) => height[i + down * columns + across]! >= top)) {
        continue;
      }
      let sum = 0;
      let growth = 0;
      let samples = 0;
      for (let r = -reach; r <= reach; r++) {
        for (let c = -reach; c <= reach; c++) {
          // Only the edge of the square, which is the land that the hill looks down on.
          if (Math.max(Math.abs(r), Math.abs(c)) !== reach) continue;
          const other = i + r * columns + c;
          sum += Math.max(0, height[other]!);
          growth += soil.values[other]!;
          samples++;
        }
      }
      const above = top - sum / samples;
      if (above < 30) continue;
      const value = 0.5 * Math.min(1, above / 150) + 0.5 * (growth / samples / 100);
      if (value >= 0.35) result.push({ sample: i, value });
    }
  }
  return result;
}
