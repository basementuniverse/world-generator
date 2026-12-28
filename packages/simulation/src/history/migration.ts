import type { People } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import { NEIGHBOURS } from "../land/drainage.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Skills } from "./knowledge.ts";
import type { Living, Population } from "./population.ts";
import type { System } from "./system.ts";
import type { Travel } from "./travel.ts";

/** Share of a restless people that moves to better land next to theirs each season. */
const DRIFT = 0.03;
/** Share of the hungry who leave each season. */
const FLIGHT = 0.3;
/** The smallest group that sets out together. */
const GROUP = 20;
/** Groups that look for a new home far away. */
const EXPEDITION = {
  /** How many leave each year for every 10,000 of a restless people. */
  rate: 0.5,
  people: { min: 60, max: 240 },
  /** Farthest that they go, in km of easy travel. */
  reach: 260,
  /** Share of a cell's people that can leave at once. */
  share: 0.3,
};

/** Moves people toward good land with room for them, and away from hunger. */
export function migrationSystem(
  map: HistoryMap,
  peoples: readonly People[],
  living: Living,
  travel: Travel,
  population: Population,
  skills: Skills,
  random: Random,
  /** Called whenever a group moves. */
  onMove: (people: number, from: number, to: number, count: number) => void = () => {},
): System {
  const { columns, rows } = map;
  const { people, food, hunger } = population;
  const arrivals = people.map((values) => new Float64Array(values.length));
  const carried = new Float64Array(food.length);
  const near = Array.from({ length: 8 }, () => 0);
  const gains = new Float64Array(8);

  /** Food for each person if a few of a people came to live in a cell. */
  const prospect = (p: number, cell: number, from: number) => {
    const limit = living.limit(p, cell, from);
    return limit < GROUP ? 0 : living.foodAt(living.fullness(cell) + GROUP / limit);
  };

  const move = (p: number, from: number, to: number, count: number) => {
    let total = 0;
    for (const values of people) total += values[from]!;
    // They take their share of the food.
    const share = (food[from]! * count) / total;
    food[from]! -= share;
    carried[to]! += share;
    people[p]![from]! -= count;
    arrivals[p]![to]! += count;
    onMove(p, from, to, count);
  };

  const drift = (p: number, cell: number) => {
    const count = people[p]![cell]!;
    const own = living.foodAt(living.fullness(cell));
    const column = cell % columns;
    const row = Math.floor(cell / columns);
    let options = 0;
    let best = 0;
    let sum = 0;
    for (const { across, down } of NEIGHBOURS) {
      const c = column + across;
      const r = row + down;
      if (c < 0 || r < 0 || c >= columns || r >= rows) continue;
      const next = r * columns + c;
      if (map.land[next] === 0) continue;
      const gain = prospect(p, next, cell) - own + hunger[cell]! * 0.3;
      if (gain <= 0.05) continue;
      const weight = gain / map.travel[next]!;
      near[options] = next;
      gains[options++] = weight;
      sum += weight;
      best = Math.max(best, gain);
    }
    if (options === 0) return;
    const share =
      peoples[p]!.restlessness * DRIFT * Math.min(1, best / 0.4) + hunger[cell]! * FLIGHT;
    let leaving = Math.min(count, count * share);
    if (leaving < GROUP) {
      if (!random.chance(leaving / GROUP)) return;
      leaving = Math.min(count, GROUP);
    }
    let point = random.float() * sum;
    let choice = 0;
    while (choice < options - 1 && (point -= gains[choice]!) > 0) choice++;
    move(p, cell, near[choice]!, leaving);
  };

  const explore = (p: number, cell: number) => {
    const count = people[p]![cell]!;
    const { restlessness } = peoples[p]!;
    const fullness = Math.min(1, living.fullness(cell));
    if (!random.chance((EXPEDITION.rate * restlessness * fullness * count) / 10_000)) return;
    const { min, max } = EXPEDITION.people;
    const leaving = Math.min(count * EXPEDITION.share, random.range(min, max));
    if (leaving < GROUP) return;
    const own = living.foodAt(living.fullness(cell));
    let best = -1;
    let bestValue = 0;
    const visit = (other: number, effort: number) => {
      if (map.land[other] === 0 || living.limit(p, other, cell) < leaving) return;
      const gain = prospect(p, other, cell) - own;
      if (gain <= 0.2) return;
      // They only know roughly what is there, and prefer good land that is not too far.
      const luck = random.range(0.5, 1);
      const value = luck * map.homes[p]![other]! * gain * (1 - (0.6 * effort) / EXPEDITION.reach);
      if (value > bestValue) {
        bestValue = value;
        best = other;
      }
    };
    travel.visit(cell, EXPEDITION.reach, visit, skills.seaEffortAt(cell));
    if (best >= 0) move(p, cell, best, leaving);
  };

  return {
    name: "migration",
    run: ({ number }) => {
      for (let cell = 0; cell < food.length; cell++) {
        for (let p = 0; p < people.length; p++) {
          if (people[p]![cell]! > 0) drift(p, cell);
          // Long journeys begin in spring.
          if (number === 0 && people[p]![cell]! > 0) explore(p, cell);
        }
      }
      // Nobody moves twice in a season, as everyone arrives after all have left.
      for (let cell = 0; cell < food.length; cell++) {
        food[cell]! += carried[cell]!;
        carried[cell] = 0;
        for (let p = 0; p < people.length; p++) {
          people[p]![cell]! += arrivals[p]![cell]!;
          arrivals[p]![cell] = 0;
        }
      }
    },
  };
}
