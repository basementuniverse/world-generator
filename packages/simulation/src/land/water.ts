import type { GridInfo, Lake, River } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { accumulate, type Drainage, findDrainage, NEIGHBOURS } from "./drainage.ts";

/** Smallest river, in cubic metres a second. Anything less is a stream, and is not recorded. */
const LEAST_FLOW = 8;
/** Smallest lake. Smaller hollows fill with sediment. */
const LEAST_LAKE = { area: 4e6, samples: 4, depth: 2 };
const SECONDS_IN_YEAR = 31_557_600;

export interface Water {
  /** The ground, with no hollows left except lake beds. */
  height: Float32Array<ArrayBuffer>;
  lakes: Lake[];
  isLake: Uint8Array;
  rivers: River[];
}

/**
 * Finds the lakes and rivers. `runoff` is the rain that does not evaporate, in millimetres a year,
 * and `size` is 1 for full-sized land and less for small worlds.
 */
export function createWater(
  seed: string,
  { columns, spacing }: GridInfo,
  ground: Float32Array,
  isSea: Uint8Array,
  runoff: Float32Array,
  size: number,
): Water {
  const { height, level, lakes, lakeAt } = findLakes(seed, ground, isSea, columns, spacing, size);
  const drainage = findDrainage(level, isSea, columns);
  const supply = new Float64Array(ground.length);
  for (const i of drainage.order) {
    supply[i] = (runoff[i]! * spacing * spacing) / 1000 / SECONDS_IN_YEAR;
    // Leaves flat land with a slight fall toward the sea, so that the map agrees with the rivers.
    if (lakeAt[i]! < 0) height[i] = drainage.surface[i]!;
  }
  const flow = accumulate(drainage, supply);
  const least = LEAST_FLOW * size * size;
  const rivers = findRivers(seed, drainage, flow, isSea, lakeAt, lakes, columns, spacing, least);
  const isLake = Uint8Array.from(lakeAt, (lake) => (lake < 0 ? 0 : 1));
  return { height, lakes, isLake, rivers };
}

interface Lakes {
  height: Float32Array<ArrayBuffer>;
  /** Height of the ground, or of the water of a lake. */
  level: Float32Array;
  lakes: Lake[];
  /** The position in `lakes` of the lake at each sample, or -1. */
  lakeAt: Int32Array;
}

/** Turns each hollow in the ground into a lake, or fills it if it is too small to be one. */
function findLakes(
  seed: string,
  ground: Float32Array,
  isSea: Uint8Array,
  columns: number,
  spacing: number,
  size: number,
): Lakes {
  const { order, surface } = findDrainage(ground, isSea, columns);
  const height = ground.slice();
  const level = ground.slice();
  const lakes: Lake[] = [];
  const lakeAt = new Int32Array(ground.length).fill(-1);
  const seen = new Uint8Array(ground.length);
  const leastArea = LEAST_LAKE.area * size * size;
  // The lowest sample of a hollow's water comes first, and is where the lake overflows.
  for (const start of order) {
    if (seen[start] || surface[start]! <= ground[start]!) continue;
    seen[start] = 1;
    const water = surface[start]!;
    const hollow = [start];
    for (const i of hollow) {
      for (const { across, down } of NEIGHBOURS) {
        const next = i + down * columns + across;
        if (seen[next] || isSea[next] || surface[next]! <= ground[next]!) continue;
        seen[next] = 1;
        hollow.push(next);
      }
    }
    let bottom = water;
    for (const i of hollow) bottom = Math.min(bottom, ground[i]!);
    const area = hollow.length * spacing * spacing;
    if (
      hollow.length < LEAST_LAKE.samples ||
      area < leastArea ||
      water - bottom < LEAST_LAKE.depth
    ) {
      for (const i of hollow) height[i] = level[i] = surface[i]!;
      continue;
    }
    for (const i of hollow) {
      lakeAt[i] = lakes.length;
      // The least fall can leave the far side of a wide hollow a few centimetres above the water.
      height[i] = Math.min(ground[i]!, water - 0.01);
      level[i] = water;
    }
    const outline = traceOutline(
      hollow.sort((a, b) => a - b),
      columns,
      spacing,
    );
    lakes.push({
      id: createId("lake", seed, outline[0]![0]),
      surface: round(water, 1000),
      depth: round(water - bottom, 100),
      area,
      outline,
    });
  }
  return { height, level, lakes, lakeAt };
}

/** Follows the edges of a group of samples. Each edge runs with the group on its right. */
export function traceOutline(
  samples: readonly number[],
  columns: number,
  spacing: number,
): { x: number; y: number }[][] {
  const inside = new Set(samples);
  // Corners are numbered like samples, with one more in each row. Edges are kept by where they start.
  const across = columns + 1;
  const edges = new Map<number, number[]>();
  const add = (from: number, to: number) => {
    const others = edges.get(from);
    if (others) others.push(to);
    else edges.set(from, [to]);
  };
  for (const i of samples) {
    const corner = i + Math.floor(i / columns);
    if (!inside.has(i - columns)) add(corner, corner + 1);
    if (!inside.has(i + 1)) add(corner + 1, corner + 1 + across);
    if (!inside.has(i + columns)) add(corner + 1 + across, corner + across);
    if (!inside.has(i - 1)) add(corner + across, corner);
  }
  const outline: { x: number; y: number }[][] = [];
  for (const start of edges.keys()) {
    while (edges.get(start)!.length > 0) {
      const ring: number[] = [];
      let at = start;
      do {
        const next = edges.get(at)!.pop()!;
        ring.push(at);
        at = next;
      } while (at !== start);
      outline.push(straighten(ring, across, spacing));
    }
  }
  return outline;
}

/** Leaves out the corners along a straight shore. */
function straighten(ring: number[], across: number, spacing: number): { x: number; y: number }[] {
  const points = ring.map((corner) => ({
    x: (corner % across) * spacing,
    y: Math.floor(corner / across) * spacing,
  }));
  return points.filter((point, i) => {
    const before = points[(i + points.length - 1) % points.length]!;
    const after = points[(i + 1) % points.length]!;
    return !(
      (before.x === point.x && point.x === after.x) ||
      (before.y === point.y && point.y === after.y)
    );
  });
}

/** Follows each river up from its end, always along the branch with the most water. */
function findRivers(
  seed: string,
  { order, target, surface }: Drainage,
  flow: Float64Array,
  isSea: Uint8Array,
  lakeAt: Int32Array,
  lakes: readonly Lake[],
  columns: number,
  spacing: number,
  leastFlow: number,
): River[] {
  const isRiver = (i: number) => !isSea[i] && lakeAt[i]! < 0 && flow[i]! >= leastFlow;
  // The largest branch into each sample, and whether others join there too.
  const main = new Int32Array(flow.length).fill(-1);
  const joined = new Uint8Array(flow.length);
  for (const i of order) {
    if (flow[i]! < leastFlow) continue;
    const next = target[i]!;
    if (!isRiver(next)) continue;
    if (main[next]! >= 0) joined[next] = 1;
    if (main[next]! < 0 || flow[i]! > flow[main[next]!]!) main[next] = i;
  }

  const riverAt = new Map<number, string>();
  const rivers: River[] = [];
  const place = (i: number) => ({
    x: ((i % columns) + 0.5) * spacing,
    y: (Math.floor(i / columns) + 0.5) * spacing,
  });
  const between = (a: number, b: number) => {
    const from = place(a);
    const to = place(b);
    return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  };
  const measure = (i: number) => ({
    width: round(4.5 * Math.sqrt(flow[i]!), 10),
    flow: round(flow[i]!, 100),
  });
  // From the sea upward, so that a river is always known before those that join it.
  for (const end of order) {
    const next = target[end]!;
    if (!isRiver(end) || (isRiver(next) && main[next] === end)) continue;
    const course = [end];
    let above = main[end]!;
    while (above >= 0 && lakeAt[above]! < 0) {
      course.push(above);
      above = main[above]!;
    }
    // A few samples beside a larger river are part of its valley, not a river of their own.
    if (course.length < 3 && above < 0 && !course.some((i) => joined[i])) continue;

    const id = createId("river", seed, place(end));
    const source = above < 0 ? undefined : lakes[lakeAt[above]!]!;
    for (const i of course) riverAt.set(i, id);
    const points: River["points"] = course
      .reverse()
      .map((i) => ({ ...place(i), height: round(surface[i]!, 1000), ...measure(i) }));
    if (source) {
      points.unshift({
        ...between(above, course[0]!),
        height: source.surface,
        ...measure(course[0]!),
      });
    }
    let to: River["to"];
    if (isSea[next]) {
      to = { kind: "sea" };
      points.push({ ...between(end, next), height: 0, ...measure(end) });
    } else if (lakeAt[next]! >= 0) {
      const lake = lakes[lakeAt[next]!]!;
      to = { kind: "lake", id: lake.id };
      points.push({ ...between(end, next), height: lake.surface, ...measure(end) });
    } else {
      to = { kind: "river", id: riverAt.get(next)! };
      points.push({ ...place(next), height: round(surface[next]!, 1000), ...measure(end) });
    }
    rivers.push({ id, ...(source && { from: source.id }), to, points });
  }
  return rivers;
}

function round(value: number, parts: number): number {
  return Math.round(value * parts) / parts;
}
