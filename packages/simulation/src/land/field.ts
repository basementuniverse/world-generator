/**
 * A coarse map of something that changes gradually, such as how strongly the ground is being pushed
 * up. Positions are in samples, and values between samples are blended.
 */
export class Field {
  readonly columns: number;
  readonly rows: number;
  readonly values: Float64Array;

  constructor(columns: number, rows: number) {
    this.columns = columns;
    this.rows = rows;
    this.values = new Float64Array(columns * rows);
  }

  /** Adds to the nearest sample. Positions outside the field are ignored. */
  add(x: number, y: number, amount: number): void {
    const column = Math.round(x);
    const row = Math.round(y);
    if (column < 0 || row < 0 || column >= this.columns || row >= this.rows) return;
    this.values[row * this.columns + column]! += amount;
  }

  /** Spreads values out to about `distance` samples, keeping their total. Close to a Gaussian blur. */
  blur(distance: number): this {
    // Three passes with a box of this half-width have the wanted spread.
    const half = Math.max(1, Math.round((Math.sqrt(4 * distance * distance + 1) - 1) / 2));
    const line = new Float64Array(Math.max(this.columns, this.rows));
    for (let pass = 0; pass < 3; pass++) {
      for (let row = 0; row < this.rows; row++) {
        blurLine(this.values, row * this.columns, 1, this.columns, half, line);
      }
      for (let column = 0; column < this.columns; column++) {
        blurLine(this.values, column, this.columns, this.rows, half, line);
      }
    }
    return this;
  }

  at(x: number, y: number): number {
    const { columns, rows, values } = this;
    x = Math.max(0, Math.min(columns - 1.001, x));
    y = Math.max(0, Math.min(rows - 1.001, y));
    const left = Math.floor(x);
    const top = Math.floor(y);
    const tx = x - left;
    const ty = y - top;
    const p = top * columns + left;
    const north = values[p]! + (values[p + 1]! - values[p]!) * tx;
    const south = values[p + columns]! + (values[p + columns + 1]! - values[p + columns]!) * tx;
    return north + (south - north) * ty;
  }
}

/** Replaces each value in one row or column with the average of those around it. */
function blurLine(
  values: Float64Array,
  start: number,
  step: number,
  count: number,
  half: number,
  line: Float64Array,
): void {
  for (let i = 0; i < count; i++) line[i] = values[start + i * step]!;
  const last = count - 1;
  let sum = 0;
  for (let i = -half; i <= half; i++) sum += line[Math.max(0, Math.min(last, i))]!;
  for (let i = 0; i < count; i++) {
    values[start + i * step] = sum / (2 * half + 1);
    sum += line[Math.min(last, i + half + 1)]! - line[Math.max(0, i - half)]!;
  }
}
