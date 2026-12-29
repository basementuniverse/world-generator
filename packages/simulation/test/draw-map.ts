import type { Deposit } from "@world-generator/schemas";
import type { HistoryMap } from "../src/history/history-map.ts";

/** What a letter in a drawn map stands for. Anything left out is 0. */
export interface CellKind {
  land?: number;
  risk?: number;
  /** Effort of crossing it. It is 1 if left out. */
  travel?: number;
  /** How well each people could live here. */
  homes?: readonly number[];
  wildFood?: number;
  /** How much better than usual it is for a settlement. */
  site?: number;
  /** Share of it that is under trees. */
  forest?: number;
  /** How much each resource covers of it, from 0 to 100. */
  covers?: Readonly<Record<string, number>>;
}

/** Makes a small map from lines of letters, one for each cell, to test one system by itself. */
export function drawMap(
  lines: readonly string[],
  kinds: Readonly<Record<string, CellKind>>,
  deposits: readonly Deposit[] = [],
): HistoryMap {
  const cells = [...lines.join("")].map((letter) => kinds[letter] ?? {});
  const values = (name: "land" | "risk" | "wildFood" | "forest") =>
    Float64Array.from(cells, (kind) => kind[name] ?? 0);
  const peoples = Math.max(...cells.map(({ homes = [] }) => homes.length));
  const count = cells.length;
  const isWater = Uint8Array.from(cells, ({ land = 0 }) => (land > 0 ? 0 : 1));
  const travel = Float64Array.from(cells, ({ travel = 1 }) => travel);
  const covered = new Set(cells.flatMap(({ covers = {} }) => Object.keys(covers)));
  return {
    columns: lines[0]!.length,
    rows: lines.length,
    cellSize: 10_000,
    size: 1,
    land: values("land"),
    risk: values("risk"),
    travel,
    isSouth: new Uint8Array(cells.length),
    homes: Array.from({ length: peoples }, (_, p) =>
      Float64Array.from(cells, ({ homes = [] }) => homes[p] ?? 0),
    ),
    wildFood: values("wildFood"),
    // All of the map is in one region.
    region: Int32Array.from(cells, ({ land = 0 }) => (land > 0 ? 0 : -1)),
    regions: [{ id: "region-test", x: 0, y: 0 }],
    sites: cells.map(({ land = 0, site = 0 }, cell) => {
      if (land === 0) return undefined;
      const x = ((cell % lines[0]!.length) + 0.5) * 10_000;
      const y = (Math.floor(cell / lines[0]!.length) + 0.5) * 10_000;
      return { x, y, height: 10, value: site, ...(site > 0 && { place: `place-${cell}` }) };
    }),
    deposits,
    forest: values("forest"),
    dangers: new Map(),
    covers: new Map(
      [...covered].map((id) => [id, cells.map(({ covers = {} }) => covers[id] ?? 0)] as const),
    ),
    // With one point for each cell.
    routes: {
      columns: lines[0]!.length,
      rows: lines.length,
      spacing: 10_000,
      isWater,
      isOpen: new Uint8Array(count),
      effort: travel,
      height: new Float64Array(count),
      crossing: new Float64Array(count),
      isNavigable: new Uint8Array(count),
      embark: new Float64Array(count).fill(5),
    },
  };
}
