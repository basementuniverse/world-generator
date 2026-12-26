import type { GridInfo, Settings } from "@world-generator/schemas";
import type { GridValues } from "../bundle/grid.ts";

/** A map that is saved again and again during the history. */
export interface SnapshotLayer {
  layer: string;
  meaning: string;
  unit?: string;
  numberType: "uint8" | "uint16" | "uint32";
  /** The value of a cell now. It is rounded, and kept within what the number type can hold. */
  read: (cell: number) => number;
}

const LARGEST = { uint8: 0xff, uint16: 0xffff, uint32: 0xffffffff };
const ARRAYS = { uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array };

/** The years whose start is saved: the first, the last, and those at the set interval between them. */
export function snapshotYears({ years, snapshotYears: every }: Settings): number[] {
  const result: number[] = [];
  for (let year = 0; year < years; year += every) result.push(year);
  return [...result, years];
}

/** Saves maps of gradual change, which is not in the event log. */
export class Snapshots {
  readonly years: readonly number[];
  readonly #layers: readonly SnapshotLayer[];
  readonly #values: GridValues[];
  readonly #settings: Settings;
  readonly #cells: number;
  #taken = 0;

  constructor(settings: Settings, layers: readonly SnapshotLayer[]) {
    this.years = snapshotYears(settings);
    this.#settings = settings;
    this.#layers = layers;
    this.#cells = settings.size.columns * settings.size.rows;
    this.#values = layers.map(
      ({ numberType }) => new ARRAYS[numberType](this.#cells * this.years.length),
    );
  }

  /** Saves every map, if this is the start of a year to save. */
  take(year: number): boolean {
    if (year !== this.years[this.#taken]) return false;
    const start = this.#taken * this.#cells;
    this.#layers.forEach(({ read, numberType }, n) => {
      const values = this.#values[n]!;
      for (let cell = 0; cell < this.#cells; cell++) {
        values[start + cell] = Math.max(0, Math.min(LARGEST[numberType], Math.round(read(cell))));
      }
    });
    this.#taken++;
    return true;
  }

  maps(): { info: GridInfo; values: GridValues }[] {
    if (this.#taken !== this.years.length) throw new Error("The history is not finished");
    const { size, cellSize } = this.#settings;
    return this.#layers.map(({ layer, meaning, unit, numberType }, n) => ({
      info: {
        path: `history/snapshots/${layer}.bin`,
        layer,
        meaning,
        ...(unit !== undefined && { unit }),
        numberType,
        columns: size.columns,
        rows: size.rows,
        years: [...this.years],
        spacing: cellSize,
        origin: { x: cellSize / 2, y: cellSize / 2 },
      },
      values: this.#values[n]!,
    }));
  }
}
