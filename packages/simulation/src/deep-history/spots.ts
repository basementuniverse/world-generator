import type { Settings, Where } from "@world-generator/schemas";
import { NEIGHBOURS } from "../land/drainage.ts";
import type { HistoryMap } from "../history/history-map.ts";
import type { Land } from "../land/land.ts";

/** Says how much of what somebody asked for is true of a history cell, from 0 to 1. */
export type Rate = (cell: number) => number;

/** Finds out how well each history cell fits a description. Cells without land do not fit at all. */
export function createRater(
  { size: { columns, rows }, cellSize }: Settings,
  { height, climate, surface, places }: Land,
  sites: HistoryMap["sites"],
): (where: Where | undefined) => Rate {
  const { info } = height;
  const kinds = new Map(places.map(({ id, kind }) => [id, kind]));
  const toSea = findDistances(sites, columns, rows);
  const { rock, biome } = surface;
  return (where = {}) => {
    const { side } = where;
    return (cell) => {
      const site = sites[cell];
      if (!site) return 0;
      const sample =
        Math.floor(site.y / info.spacing) * info.columns + Math.floor(site.x / info.spacing);
      const across = ((cell % columns) + 0.5) / columns;
      const down = (Math.floor(cell / columns) + 0.5) / rows;
      const isWithin = (value: number, { min = -Infinity, max = Infinity }) =>
        value >= min && value <= max;
      const tests: boolean[] = [];
      if (side) {
        const from = { north: down, south: 1 - down, west: across, east: 1 - across }[side];
        tests.push(from < 1 / 3);
      }
      if (where.height) tests.push(isWithin(site.height, where.height));
      if (where.temperature) {
        tests.push(isWithin(climate.temperature.values[sample]! / 10, where.temperature));
      }
      if (where.fromSea) {
        tests.push(isWithin((toSea[cell]! * cellSize) / 1000, where.fromSea));
      }
      if (where.biomes) {
        tests.push(where.biomes.includes(biome.info.names![biome.values[sample]!]!));
      }
      if (where.rocks) tests.push(where.rocks.includes(rock.info.names![rock.values[sample]!]!));
      if (where.places) {
        const kind = kinds.get(site.place ?? "");
        tests.push(kind !== undefined && where.places.includes(kind));
      }
      // Even where nothing is right, it is still land.
      return (1 + tests.filter(Boolean).length) / (1 + tests.length);
    };
  };
}

/** The distance from each cell to the nearest one without land, in cells. */
function findDistances(
  sites: HistoryMap["sites"],
  columns: number,
  rows: number,
): ArrayLike<number> {
  const distance = new Float64Array(sites.length).fill(Infinity);
  let edge = sites.flatMap((site, cell) => (site ? [] : [cell]));
  for (const cell of edge) distance[cell] = 0;
  for (let steps = 1; edge.length > 0; steps++) {
    const next: number[] = [];
    for (const cell of edge) {
      for (const { across, down } of NEIGHBOURS) {
        const column = (cell % columns) + across;
        const row = Math.floor(cell / columns) + down;
        if (column < 0 || row < 0 || column >= columns || row >= rows) continue;
        const other = row * columns + column;
        if (distance[other] !== Infinity) continue;
        distance[other] = steps;
        next.push(other);
      }
    }
    edge = next;
  }
  return distance;
}
