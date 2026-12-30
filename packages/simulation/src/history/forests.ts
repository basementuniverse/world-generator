import type { EventType, HistoryEvent, Resource } from "@world-generator/schemas";
import type { Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Living } from "./population.ts";
import type { System } from "./system.ts";
import type { Towns } from "./towns.ts";

/** Share of the trees that go when the land is as full as it can be, and the least that is left. */
const CLEARED = { full: 1.2, least: 0.08 };
/** Share of the difference that is cut in a year, and that grows back. */
const SPEED = { cut: 0.03, grows: 0.012 };
/** Share of the trees cut each year if all the timber that the land offers is sold. */
const TIMBER = 0.012;
/** Regions with less forest than this share of their land, or fewer cells, are not remembered for it. */
const FOREST = { share: 0.25, cells: 5 };
/** Shares of a region's trees that are left when its forests count as cleared, and as back again. */
const LEFT = { cleared: 0.5, back: 0.75 };

/** The trees that are left of those that would grow by nature. */
export interface Forests extends System {
  /** For each cell, from 0 to 1. */
  left: Float64Array;
  /** How much of a cell a resource covers now, from 0 to 1. */
  coverOf: (resource: Resource, cell: number) => number;
  /** Notes which share of the timber that a cell offers was sold this year. */
  fell: (cell: number, share: number) => void;
  burn: (cell: number, share: number) => void;
  /** When the forests around a cell were cleared, if they still are. */
  clearedAt: (cell: number) => HistoryEvent | undefined;
}

/** Lets people clear the land that they live on, and lets trees come back when they are gone. */
export function forestSystem(
  map: HistoryMap,
  living: Living,
  towns: Towns,
  log: EventLog,
): Forests {
  const { land, forest, region, regions, covers } = map;
  const left = new Float64Array(land.length).fill(1);
  const felled = new Float64Array(land.length);
  /** The trees of each region by nature, and its land, in cells. */
  const natural = new Float64Array(regions.length);
  const size = new Float64Array(regions.length);
  region.forEach((r, cell) => {
    if (r < 0) return;
    natural[r]! += forest[cell]!;
    size[r]! += land[cell]!;
  });
  const cleared = new Map<number, HistoryEvent>();

  const record = (type: EventType, r: number, share: number, causes: string[], season: Season) => {
    const { x, y, id } = regions[r]!;
    return log.add({
      type,
      date: dateOf(season),
      place: { x, y, region: id },
      causes,
      outcome: { left: Math.round(share * 100) },
      significance: 0.3,
    });
  };

  return {
    name: "forests",
    left,
    coverOf: (resource, cell) => {
      const cover = covers.get(resource.id)![cell]! / 100;
      return resource.kind === "cover" && resource.needsForest ? cover * left[cell]! : cover;
    },
    fell: (cell, share) => {
      felled[cell]! += share;
    },
    burn: (cell, share) => {
      left[cell]! *= 1 - share;
    },
    clearedAt: (cell) => cleared.get(region[cell]!),
    run: (season) => {
      // Once a year, in winter, when there is time to cut wood.
      if (season.number !== 3) return;
      const now = new Float64Array(regions.length);
      for (let cell = 0; cell < left.length; cell++) {
        if (forest[cell] === 0) continue;
        const goal = Math.max(CLEARED.least, 1 - CLEARED.full * living.fullness(cell));
        const change = goal - left[cell]!;
        const next = left[cell]! + change * (change < 0 ? SPEED.cut : SPEED.grows);
        left[cell] = next * (1 - TIMBER * Math.min(1, felled[cell]!));
        now[region[cell]!]! += forest[cell]! * left[cell]!;
      }
      felled.fill(0);
      for (let r = 0; r < regions.length; r++) {
        if (natural[r]! < FOREST.cells || natural[r]! < size[r]! * FOREST.share) continue;
        const share = now[r]! / natural[r]!;
        const before = cleared.get(r);
        if (!before && share < LEFT.cleared) {
          // It began with those who settled there first.
          const first = towns.living.find(({ cell }) => region[cell] === r);
          const causes = first ? [first.record.founding] : [];
          cleared.set(r, record("forest-cleared", r, share, causes, season));
        } else if (before && share > LEFT.back) {
          const ruin = towns.all.findLast(
            ({ cell, record }) => region[cell] === r && record.abandonment !== undefined,
          );
          const causes = [before.id, ...(ruin ? [ruin.record.abandonment!] : [])];
          record("forest-return", r, share, causes, season);
          cleared.delete(r);
        }
      }
    },
  };
}
