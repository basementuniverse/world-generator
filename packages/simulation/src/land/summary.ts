import type { Area, Manifest, Ruleset } from "@world-generator/schemas";
import { readLines } from "../basics/json.ts";
import { decodeText } from "../basics/text.ts";
import { type Bundle, RULESET_PATH } from "../bundle/bundle.ts";
import { decodeGrid } from "../bundle/grid.ts";
import { countGood } from "./homes.ts";

export interface LandSummary {
  /** Share of the map that is sea, from 0 to 1. */
  seaShare: number;
  /** Metres above the sea. */
  highest: number;
  /** How many areas and places there are of each kind, and how many lakes, rivers and deposits. */
  counts: Record<string, number>;
  /** Good land for each people, in history cells, and how much each needs. */
  peoples: { id: string; good: number; least: number }[];
}

/** Describes the land in a valid bundle with a few numbers. */
export function summariseLand(bundle: Bundle, manifest: Manifest): LandSummary {
  const lines = (path: string) => [...readLines(bundle.get(path)!)];
  const grid = (layer: string) => {
    const info = manifest.grids.find((info) => info.layer === layer)!;
    return decodeGrid(info, bundle.get(info.path)!);
  };
  const height = grid("height");
  let sea = 0;
  let highest = 0;
  for (let i = 0; i < height.length; i++) {
    if (height[i]! < 0) sea++;
    if (height[i]! > highest) highest = height[i]!;
  }
  const counts: Record<string, number> = {};
  for (const path of ["land/areas.ndjson", "land/places.ndjson"]) {
    for (const { kind } of lines(path) as Pick<Area, "kind">[]) {
      counts[kind] = (counts[kind] ?? 0) + 1;
    }
  }
  counts["lake"] = lines("land/lakes.ndjson").length;
  counts["river"] = lines("land/rivers.ndjson").length;
  counts["deposit"] = lines("land/deposits.ndjson").length;
  const { peoples } = JSON.parse(decodeText(bundle.get(RULESET_PATH)!)) as Ruleset;
  return {
    seaShare: sea / height.length,
    highest,
    counts,
    peoples: peoples.map(({ id, home }) => ({
      id,
      good: countGood(grid(`home-${id}`)),
      least: home.least,
    })),
  };
}
