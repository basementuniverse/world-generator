import type { Random } from "../basics/random.ts";
import { NEIGHBOURS } from "../land/drainage.ts";
import { addTo, type Followed, type Followers } from "./followers.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Population } from "./population.ts";
import type { Realms } from "./realms.ts";
import { sizeOf, type Town, type Towns } from "./towns.ts";

/** What makes people take up what others follow. */
export interface Pulls<T> {
  /** People of another kind count for this much of their number. */
  strangers: number;
  /** Those in the next cells count for this much, and a settlement for its people times this. */
  near: number;
  town: number;
  /** What the ruler follows, compared with everyone in the cell. */
  ruler: number;
  /** In a settlement, what its own people follow, and what the ruler does, for each of its people. */
  inTown: { own: number; ruler: number };
  /** What those follow who supply a settlement, for each load that it buys. It is usually 0. */
  trade?: number;
  /** How much stronger the others have to be than what people follow already. */
  stronger: number;
  /** Chance each year in a cell and in a settlement. */
  chance: number;
  townChance: number;
  /** How much more each one attracts others than its number says. It is usually 1. */
  appeal?: (followed: T, year: number) => number;
  /** How ready people are to give up what they follow. It is usually about 1. */
  willing: (own: T, place: { people: number; cell: number } | { town: Town }) => number;
}

/** Lets people take up what most of those around them follow, or what their ruler does. */
export function createAdoption<T extends Followed>(
  map: HistoryMap,
  followers: Followers<T>,
  { people }: Population,
  towns: Towns,
  realms: Realms,
  rules: Pulls<T>,
  random: Random,
) {
  const { columns, rows } = map;
  const { appeal = () => 1, trade = 0 } = rules;

  /** Finds what people would take up, if it is strong enough. */
  const findPull = (own: T, pulls: ReadonlyMap<T, number>, year: number) => {
    const strengthOf = (followed: T) => (pulls.get(followed) ?? 0) * appeal(followed, year);
    const [strongest, second] = [...pulls.keys()].sort((a, b) => strengthOf(b) - strengthOf(a));
    const best = strongest === own ? second : strongest;
    return best && strengthOf(best) >= strengthOf(own) * rules.stronger ? best : undefined;
  };

  return {
    onLand: (year: number) => {
      const changes: { p: number; cell: number; to: T }[] = [];
      const pulls = new Map<T, number>();
      for (let cell = 0; cell < map.land.length; cell++) {
        const town = towns.market[cell];
        const realm = realms.holder[cell];
        for (let p = 0; p < people.length; p++) {
          const count = people[p]![cell]!;
          if (count === 0) continue;
          const own = followers.at(p, cell);
          pulls.clear();
          const add = (other: number, weight: number) => {
            for (let q = 0; q < people.length; q++) {
              const near = people[q]![other]!;
              if (near === 0) continue;
              const kind = q === p ? 1 : rules.strangers;
              addTo(pulls, followers.at(q, other), near * weight * kind);
            }
          };
          add(cell, 1);
          const column = cell % columns;
          const row = Math.floor(cell / columns);
          for (const { across, down } of NEIGHBOURS) {
            const c = column + across;
            const r = row + down;
            if (c < 0 || r < 0 || c >= columns || r >= rows) continue;
            add(r * columns + c, rules.near);
          }
          if (town && town.cell === cell) {
            addTo(pulls, followers.ofTown(town), sizeOf(town) * rules.town);
          }
          if (realm) addTo(pulls, followers.ofTown(realm.capital), count * rules.ruler);
          // Where all are alike, nothing changes.
          if (pulls.size < 2) continue;
          const to = findPull(own, pulls, year);
          if (to && random.chance(rules.chance * rules.willing(own, { people: p, cell }))) {
            changes.push({ p, cell, to });
          }
        }
      }
      for (const { p, cell, to } of changes) followers.set(p, cell, to);
    },
    /** Calls `onChange` for each settlement that takes up something else. */
    inTowns: (year: number, onChange: (town: Town, to: T) => void) => {
      const around = new Map<Town, Map<T, number>>(towns.living.map((town) => [town, new Map()]));
      towns.market.forEach((town, cell) => {
        const counts = town && around.get(town);
        if (counts) followers.countAt(cell, counts);
      });
      for (const town of towns.living) {
        const pulls = around.get(town)!;
        const size = sizeOf(town);
        const own = followers.ofTown(town);
        addTo(pulls, own, size * rules.inTown.own);
        if (town.realm) {
          addTo(pulls, followers.ofTown(town.realm.capital), size * rules.inTown.ruler);
        }
        if (trade > 0) {
          for (const partners of town.trade.bought.values()) {
            for (const [other, loads] of partners) {
              if (!other.record.abandoned) addTo(pulls, followers.ofTown(other), loads * trade);
            }
          }
        }
        const to = findPull(own, pulls, year);
        if (to && random.chance(rules.townChance * rules.willing(own, { town })))
          onChange(town, to);
      }
    },
  };
}
