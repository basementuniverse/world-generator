import type { People } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import { GOOD_LAND } from "../land/homes.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Living, Population } from "./population.ts";
import type { Travel } from "./travel.ts";

/** How full the cells of a homeland are at first. */
const FULLNESS = 0.5;
/** Share of the possible homelands that are good enough to choose from. */
const CHOICE = 0.2;

/** Gives each people a homeland on some of the best land for them, and returns its middle cell. */
export function settleHomelands(
  map: HistoryMap,
  peoples: readonly People[],
  living: Living,
  travel: Travel,
  population: Population,
  random: Random,
): number[] {
  const taken = new Set<number>();
  return peoples.map(({ start }, p) => {
    const home = map.homes[p]!;
    const candidates: { cell: number; value: number }[] = [];
    for (let cell = 0; cell < home.length; cell++) {
      if (home[cell]! * 100 < GOOD_LAND) continue;
      let value = 0;
      travel.visit(cell, start.reach, (other) => {
        // Land that someone already lives on is worth much less.
        value += living.limit(p, other) * (living.fullness(other) > 0 ? 0.2 : 1);
      });
      candidates.push({ cell, value });
    }
    candidates.sort((a, b) => b.value - a.value || a.cell - b.cell);
    const chosen = random.pick(
      candidates.slice(0, Math.max(1, Math.ceil(candidates.length * CHOICE))),
    );
    // Two peoples never begin in the very same place, unless there is no other.
    const { cell: middle } = taken.has(chosen.cell)
      ? (candidates.find(({ cell }) => !taken.has(cell)) ?? chosen)
      : chosen;
    taken.add(middle);

    let left = start.people;
    travel.visit(middle, start.reach, (cell) => {
      const room = Math.max(0, FULLNESS - living.fullness(cell)) * living.limit(p, cell);
      const count = Math.min(left, room);
      if (count < 1) return;
      population.people[p]![cell]! += count;
      // Enough food to last until the first harvest.
      population.food[cell]! += count * 0.25;
      left -= count;
    });
    return middle;
  });
}
