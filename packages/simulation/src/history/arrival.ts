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

export interface Wishes {
  /** How well a cell fits what the people look for, where more is better. */
  rate?: ((cell: number) => number) | undefined;
  /** How full they make the land. Those who come late have to live closer to others. */
  fullness?: number;
}

/** Gives a people a homeland on some of the best land for them, and returns its middle cell. */
export type Settle = (people: number, random: Random, wishes?: Wishes) => number;

export function createSettler(
  map: HistoryMap,
  peoples: readonly People[],
  living: Living,
  travel: Travel,
  population: Population,
): Settle {
  const taken = new Set<number>();
  return (p, random, { rate = () => 1, fullness = FULLNESS } = {}) => {
    const { start } = peoples[p]!;
    const home = map.homes[p]!;
    let good: number[] = [];
    for (let cell = 0; cell < home.length; cell++) {
      if (home[cell]! * 100 >= GOOD_LAND) good.push(cell);
    }
    const best = good.reduce((most, cell) => Math.max(most, rate(cell)), 0);
    good = good.filter((cell) => rate(cell) === best);
    const candidates = good.map((cell) => {
      let value = 0;
      travel.visit(cell, start.reach, (other) => {
        // Land that someone already lives on is worth much less.
        value += living.limit(p, other) * (living.fullness(other) > 0 ? 0.2 : 1);
      });
      return { cell, value };
    });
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
      const room = Math.max(0, fullness - living.fullness(cell)) * living.limit(p, cell);
      const count = Math.min(left, room);
      if (count < 1) return;
      population.people[p]![cell]! += count;
      // Enough food to last until the first harvest.
      population.food[cell]! += count * 0.25;
      left -= count;
    });
    return middle;
  };
}
