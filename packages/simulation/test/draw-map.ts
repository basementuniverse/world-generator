import type { HistoryMap } from "../src/history/history-map.ts";

/** What a letter in a drawn map stands for. Anything left out is 0. */
export interface CellKind {
  land?: number;
  risk?: number;
}

/** Makes a small map from lines of letters, one for each cell, to test one system by itself. */
export function drawMap(
  lines: readonly string[],
  kinds: Readonly<Record<string, CellKind>>,
): HistoryMap {
  const cells = [...lines.join("")].map((letter) => kinds[letter] ?? {});
  const values = (name: keyof CellKind) => Float64Array.from(cells, (kind) => kind[name] ?? 0);
  return {
    columns: lines[0]!.length,
    rows: lines.length,
    cellSize: 10_000,
    size: 1,
    land: values("land"),
    risk: values("risk"),
  };
}
