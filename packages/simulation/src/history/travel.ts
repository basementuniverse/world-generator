import { LowestFirst, NEIGHBOURS } from "../land/drainage.ts";
import type { HistoryMap } from "./history-map.ts";

/** How much harder it is to cross open water without the skill to do it. */
const UNSKILLED = 4;

/** Finds how far people can travel over the map, in km of easy travel. */
export class Travel {
  readonly #map: HistoryMap;
  readonly #effort: Float64Array;
  readonly #seen: Uint32Array;
  readonly #done: Uint32Array;
  #run = 0;

  constructor(map: HistoryMap) {
    this.#map = map;
    this.#effort = new Float64Array(map.land.length);
    this.#seen = new Uint32Array(map.land.length);
    this.#done = new Uint32Array(map.land.length);
  }

  /** Effort of crossing a cell. */
  cost(cell: number, seaEffort = 1): number {
    const { land, travel, cellSize } = this.#map;
    return (travel[cell]! * cellSize * (land[cell]! > 0 ? 1 : UNSKILLED * seaEffort)) / 1000;
  }

  /**
   * Visits every cell within reach, nearest first, starting with `from` itself. `seaEffort` is less
   * than 1 for people who know how to sail.
   */
  visit(
    from: number,
    reach: number,
    found: (cell: number, effort: number) => void,
    seaEffort = 1,
  ): void {
    const { columns, rows } = this.#map;
    const run = ++this.#run;
    const queue = new LowestFirst();
    this.#effort[from] = 0;
    this.#seen[from] = run;
    queue.add(from, 0);
    while (!queue.isEmpty) {
      const cell = queue.take();
      if (this.#done[cell] === run) continue;
      this.#done[cell] = run;
      const effort = this.#effort[cell]!;
      found(cell, effort);
      const column = cell % columns;
      const row = Math.floor(cell / columns);
      const own = this.cost(cell, seaEffort);
      for (let n = 0; n < 8; n++) {
        const { across, down } = NEIGHBOURS[n]!;
        const c = column + across;
        const r = row + down;
        if (c < 0 || r < 0 || c >= columns || r >= rows) continue;
        const next = r * columns + c;
        if (this.#done[next] === run) continue;
        const total = effort + ((own + this.cost(next, seaEffort)) / 2) * (n < 4 ? 1 : Math.SQRT2);
        if (total > reach || (this.#seen[next] === run && total >= this.#effort[next]!)) continue;
        this.#seen[next] = run;
        this.#effort[next] = total;
        queue.add(next, total);
      }
    }
  }
}
