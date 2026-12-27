import type { GridInfo, Point } from "@world-generator/schemas";
import type { GridValues } from "../bundle/grid.ts";

/** Which area each sample of a map is in, as a number. 0 is for none. */
export interface Division {
  info: Pick<GridInfo, "columns" | "rows" | "spacing">;
  values: GridValues;
}

/** A place where a line goes from one area into another. */
export interface Border {
  x: number;
  y: number;
  from: number;
  to: number;
}

/** The area that a place is in. */
export function areaAt({ info, values }: Division, x: number, y: number): number {
  const { columns, rows, spacing } = info;
  const column = Math.max(0, Math.min(columns - 1, Math.floor(x / spacing)));
  const row = Math.max(0, Math.min(rows - 1, Math.floor(y / spacing)));
  return values[row * columns + column]!;
}

/** Follows a line through a division. It gives every area on the way, and every border between them. */
export function followLine(
  division: Division,
  points: readonly Point[],
): { areas: Set<number>; borders: Border[] } {
  const { spacing } = division.info;
  let area = areaAt(division, points[0]!.x, points[0]!.y);
  const areas = new Set([area]);
  const borders: Border[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const width = b.x - a.x;
    const height = b.y - a.y;
    // An area can only change at the edge of a sample.
    const steps = [0, ...cut(a.x, width, spacing), ...cut(a.y, height, spacing), 1];
    steps.sort((one, other) => one - other);
    for (let k = 1; k < steps.length; k++) {
      const at = steps[k - 1]!;
      const middle = (at + steps[k]!) / 2;
      if (steps[k]! === at) continue;
      const next = areaAt(division, a.x + width * middle, a.y + height * middle);
      if (next === area) continue;
      borders.push({
        x: round(a.x + width * at),
        y: round(a.y + height * at),
        from: area,
        to: next,
      });
      areas.add(next);
      area = next;
    }
  }
  return { areas, borders };
}

/** Where a step from a number meets multiples of the spacing, as shares of the step. */
function cut(from: number, step: number, spacing: number): number[] {
  if (step === 0) return [];
  const result: number[] = [];
  const least = Math.min(from, from + step);
  const most = Math.max(from, from + step);
  for (let line = Math.ceil(least / spacing); line * spacing <= most; line++) {
    result.push((line * spacing - from) / step);
  }
  return result;
}

/** To 10 cm. */
function round(value: number): number {
  return Math.round(value * 10) / 10;
}
