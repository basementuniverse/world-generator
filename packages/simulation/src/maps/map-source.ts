import type {
  Area,
  GridInfo,
  Lake,
  Place,
  Realm,
  River,
  Road,
  Settlement,
  Site,
  TradeLeg,
} from "@world-generator/schemas";
import { readLines } from "../basics/json.ts";
import type { Bundle } from "../bundle/bundle.ts";
import { decodeGrid, type GridValues } from "../bundle/grid.ts";

/** Everything that can be on a map. */
export interface MapSource {
  areas: Area[];
  rivers: River[];
  lakes: Lake[];
  places: Place[];
  settlements: Settlement[];
  realms: Realm[];
  roads: Road[];
  routes: TradeLeg[];
  sites: Site[];
  grids: readonly GridInfo[];
  landmass: SavedMap;
  region: SavedMap;
  /** Which realm holds each history cell, in every saved year. */
  control: SavedMap;
}

export interface SavedMap {
  info: GridInfo;
  values: GridValues;
}

/** Reads what maps need from the files of a bundle that has a history. */
export function readMapSource(bundle: Bundle, grids: readonly GridInfo[]): MapSource {
  const read = <T>(path: string) => {
    const bytes = bundle.get(path);
    return bytes ? ([...readLines(bytes)] as T[]) : [];
  };
  return {
    areas: read("land/areas.ndjson"),
    rivers: read("land/rivers.ndjson"),
    lakes: read("land/lakes.ndjson"),
    places: read("land/places.ndjson"),
    settlements: read("records/settlements.ndjson"),
    realms: read("records/realms.ndjson"),
    roads: read("records/roads.ndjson"),
    routes: read("records/routes.ndjson"),
    sites: read("records/sites.ndjson"),
    grids,
    landmass: readSavedMap(bundle, grids, "landmass"),
    region: readSavedMap(bundle, grids, "region"),
    control: readSavedMap(bundle, grids, "control"),
  };
}

/** Reads one map of a bundle, by its layer. */
export function readSavedMap(bundle: Bundle, grids: readonly GridInfo[], layer: string): SavedMap {
  const info = grids.find((grid) => grid.layer === layer);
  if (!info) throw new Error(`The world has no map of ${layer}`);
  return { info, values: decodeGrid(info, bundle.get(info.path)!) };
}

/** The last saved year that is not after a year, of a map that was saved during the history. */
export function pickYear({ info, values }: SavedMap, year: number): SavedMap & { year: number } {
  const { years = [0], columns, rows } = info;
  const index = Math.max(
    0,
    years.findLastIndex((saved) => saved <= year),
  );
  const size = columns * rows;
  const { years: _, ...more } = info;
  return {
    year: years[index]!,
    info: more,
    values: values.subarray(index * size, (index + 1) * size),
  };
}
