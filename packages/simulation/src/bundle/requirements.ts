import type { Area, Lake, Manifest, River } from "@world-generator/schemas";
import { readLines } from "../basics/json.ts";
import type { Bundle } from "./bundle.ts";
import { decodeGrid } from "./grid.ts";
import type { Problem } from "./validate.ts";

const RIVERS = "land/rivers.ndjson";
const LAKES = "land/lakes.ndjson";
const AREAS = "land/areas.ndjson";

/**
 * Checks the requirements in the specification that need more than one file, or more than a schema.
 * Every file must already match its schema. Older bundles that lack some files are not checked for
 * what those contain.
 */
export function checkRequirements(bundle: Bundle, manifest: Manifest): Problem[] {
  const read = <T>(path: string) => {
    const bytes = bundle.get(path);
    return bytes && ([...readLines(bytes)] as T[]);
  };
  const rivers = read<River>(RIVERS);
  const lakes = read<Lake>(LAKES);
  const areas = read<Area>(AREAS);
  return [
    ...(rivers && lakes && areas ? checkRivers(rivers, lakes, areas) : []),
    ...(areas ? checkAreas(bundle, manifest, areas) : []),
  ];
}

/** L1: every river ends in a lake or the sea and never flows uphill. */
function checkRivers(
  rivers: readonly River[],
  lakes: readonly Lake[],
  areas: readonly Area[],
): Problem[] {
  const problems: Problem[] = [];
  const ends = {
    river: new Map(rivers.map((river) => [river.id, river])),
    lake: new Set(lakes.map(({ id }) => id)),
    sea: new Set(areas.filter(({ kind }) => kind === "sea").map(({ id }) => id)),
  };
  for (const { id, to, points } of rivers) {
    const report = (message: string) =>
      problems.push({ path: RIVERS, message: `${id} ${message}` });
    if (points.some(({ height }, i) => i > 0 && height > points[i - 1]!.height)) {
      report("flows uphill");
    }
    if (!ends[to.kind].has(to.id)) {
      report(`ends in the ${to.kind} ${to.id}, which does not exist`);
      continue;
    }
    // A river can end in another, but following them must lead to a lake or the sea.
    const passed = new Set([id]);
    let end = to;
    while (end.kind === "river" && !passed.has(end.id)) {
      passed.add(end.id);
      end = ends.river.get(end.id)?.to ?? { kind: "sea", id: "" };
    }
    if (end.kind === "river") report("never reaches a lake or the sea");
  }
  return problems;
}

/** L4: every place on land has a continent or island and a region, and every place at sea a sea. */
function checkAreas(bundle: Bundle, manifest: Manifest, areas: readonly Area[]): Problem[] {
  const grid = (layer: string) => {
    const info = manifest.grids.find((info) => info.layer === layer);
    const bytes = info && bundle.get(info.path);
    return bytes && decodeGrid(info, bytes);
  };
  const height = grid("height");
  const landmass = grid("landmass");
  const region = grid("region");
  if (!height || !landmass || !region) return [];
  if (landmass.length !== height.length || region.length !== height.length) {
    return [{ path: AREAS, message: "has maps that differ in size from the height map" }];
  }
  let withoutMass = 0;
  let withoutRegion = 0;
  for (let i = 0; i < height.length; i++) {
    const mass = areas[landmass[i]! - 1]?.kind;
    if (height[i]! < 0) {
      if (mass !== "sea") withoutMass++;
      continue;
    }
    if (mass !== "continent" && mass !== "island") withoutMass++;
    if (areas[region[i]! - 1]?.kind !== "region") withoutRegion++;
  }
  const problems: Problem[] = [];
  const report = (count: number, what: string) => {
    if (count > 0) problems.push({ path: AREAS, message: `leaves ${count} samples ${what}` });
  };
  report(withoutMass, "without a continent, island or sea");
  report(withoutRegion, "on land without a region");
  return problems;
}
