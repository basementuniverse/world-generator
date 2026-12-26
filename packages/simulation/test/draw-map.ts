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
}

/** Makes a small map from lines of letters, one for each cell, to test one system by itself. */
export function drawMap(
  lines: readonly string[],
  kinds: Readonly<Record<string, CellKind>>,
): HistoryMap {
  const cells = [...lines.join("")].map((letter) => kinds[letter] ?? {});
  const values = (name: "land" | "risk" | "wildFood") =>
    Float64Array.from(cells, (kind) => kind[name] ?? 0);
  const peoples = Math.max(...cells.map(({ homes = [] }) => homes.length));
  return {
    columns: lines[0]!.length,
    rows: lines.length,
    cellSize: 10_000,
    size: 1,
    land: values("land"),
    risk: values("risk"),
    travel: Float64Array.from(cells, ({ travel = 1 }) => travel),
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
  };
}
