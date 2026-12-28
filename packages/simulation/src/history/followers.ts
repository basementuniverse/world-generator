import type { HistoryDate } from "@world-generator/schemas";
import type { HistoryMap } from "./history-map.ts";
import type { Population } from "./population.ts";
import type { Realm, Realms } from "./realms.ts";
import { sizeOf, type Town, type Towns } from "./towns.ts";

/** Something that people follow together, such as a culture or a religion. */
export interface Followed {
  id: string;
  /** Its position in `all`. */
  index: number;
  record: {
    ended?: HistoryDate;
    ending?: string;
    sizes: { year: number; people: number; settlements: number }[];
  };
}

/** Those in one region who follow the same thing. */
export interface Group {
  people: number;
  cells: { people: number; cell: number }[];
  towns: Town[];
  realms: Map<Realm | undefined, number>;
}

/** Everything of one kind that people follow, and who follows which, on the land and in settlements. */
export abstract class Followers<T extends Followed> {
  /** In the order that they began. */
  readonly all: T[] = [];
  living: T[] = [];
  /** For each people, what those in each cell follow, as a position in `all`, or -1. */
  readonly #of: readonly Int16Array[];
  /** The last settlement that was founded in each cell. */
  readonly #towns = new Map<number, Town>();
  protected readonly map: HistoryMap;
  protected readonly population: Population;

  constructor(map: HistoryMap, population: Population) {
    this.map = map;
    this.population = population;
    this.#of = population.people.map(({ length }) => new Int16Array(length).fill(-1));
  }

  /** What a people follows when the history begins, as a position in the ruleset. */
  abstract startOf(people: number): T;

  /** What most people in a settlement follow. */
  abstract ofTown(town: Town): T;

  /** What one of the peoples in a cell follows. */
  at(people: number, cell: number): T {
    const known = this.#of[people]![cell]!;
    if (known >= 0) return this.all[known]!;
    // They only just moved out of the settlement there, or it is the beginning.
    const town = this.#towns.get(cell);
    const found = town ? this.ofTown(town) : this.startOf(people);
    this.#of[people]![cell] = found.index;
    return found;
  }

  set(people: number, cell: number, followed: T): void {
    this.#of[people]![cell] = followed.index;
  }

  /** Forgets who followed what where nobody is left. */
  tidy(): void {
    this.population.people.forEach((count, p) => {
      const own = this.#of[p]!;
      for (let cell = 0; cell < own.length; cell++) {
        if (count[cell] === 0) own[cell] = -1;
        else this.at(p, cell);
      }
    });
  }

  /** Lets a group bring what it follows to another cell. Those who are outnumbered take up the others'. */
  move(people: number, from: number, to: number, count: number): void {
    const followed = this.at(people, from);
    if (count > this.population.people[people]![to]!) this.set(people, to, followed);
  }

  /** What most people in some cells follow. */
  among(cells: readonly number[]): T | undefined {
    const counts = new Map<T, number>();
    for (const cell of cells) this.countAt(cell, counts);
    return mostIn(counts);
  }

  /** Adds how many people in a cell follow each. */
  countAt(cell: number, counts: Map<T, number>): void {
    this.population.people.forEach((values, p) => {
      if (values[cell]! > 0) addTo(counts, this.at(p, cell), values[cell]!);
    });
  }

  /** Counts everyone, on the land and in settlements. */
  countAll({ living }: Towns): Map<T, number> {
    const counts = new Map<T, number>();
    for (let cell = 0; cell < this.map.land.length; cell++) this.countAt(cell, counts);
    for (const town of living) addTo(counts, this.ofTown(town), sizeOf(town));
    return counts;
  }

  /** Remembers a settlement, so that those who move out of it bring along what they follow there. */
  protected settle(town: Town): void {
    this.#towns.set(town.cell, town);
  }

  /** Ends one that nobody follows any more. */
  end(followed: T, { id, date }: { id: string; date: HistoryDate }): void {
    followed.record.ended = date;
    followed.record.ending = id;
    this.living = this.living.filter((other) => other !== followed);
  }

  /** The line in the records of what a people in a cell follows, counted from 1. */
  lineAt(people: number, cell: number): number {
    return this.population.people[people]![cell]! < 0.5 ? 0 : this.at(people, cell).index + 1;
  }

  /** Saves how many people follow each at the start of a year. */
  saveSizes(towns: Towns, year: number): void {
    const counts = this.countAll(towns);
    const settlements = new Map<T, number>();
    for (const town of towns.living) addTo(settlements, this.ofTown(town), 1);
    for (const followed of this.living) {
      followed.record.sizes.push({
        year,
        people: Math.round(counts.get(followed) ?? 0),
        settlements: settlements.get(followed) ?? 0,
      });
    }
  }

  /** Finds how many people follow each in each region, and where. */
  findGroups(towns: Towns, { holder }: Realms): Map<T, Map<number, Group>> {
    const { region, land } = this.map;
    const groups = new Map<T, Map<number, Group>>(this.living.map((own) => [own, new Map()]));
    const groupOf = (followed: T, region: number) => {
      const own = groups.get(followed)!;
      let group = own.get(region);
      if (!group) own.set(region, (group = { people: 0, cells: [], towns: [], realms: new Map() }));
      return group;
    };
    const counts = new Map<T, number>();
    for (let cell = 0; cell < land.length; cell++) {
      if (region[cell]! < 0) continue;
      counts.clear();
      this.countAt(cell, counts);
      for (const [followed, count] of counts) {
        const group = groupOf(followed, region[cell]!);
        group.people += count;
        group.cells.push({ people: count, cell });
        addTo(group.realms, holder[cell], count);
      }
    }
    for (const town of towns.living) {
      const group = groupOf(this.ofTown(town), region[town.cell]!);
      group.people += sizeOf(town);
      group.towns.push(town);
      addTo(group.realms, town.realm, sizeOf(town));
    }
    return groups;
  }

  /** Makes everyone on the land in some groups who follows one of these follow another. */
  turn(groups: readonly Group[], from: readonly T[], to: T): void {
    for (const { cells } of groups) {
      for (const { cell } of cells) {
        this.population.people.forEach((values, p) => {
          if (values[cell]! > 0 && from.includes(this.at(p, cell))) this.set(p, cell, to);
        });
      }
    }
  }
}

export function addTo<K>(counts: Map<K, number>, key: K, count: number): void {
  counts.set(key, (counts.get(key) ?? 0) + count);
}

/** The one that counts most. Of two that are the same, it is the one that was counted first. */
export function mostIn<K>(counts: ReadonlyMap<K, number>): K | undefined {
  let best: K | undefined;
  let most = 0;
  for (const [key, count] of counts) {
    if (count <= most) continue;
    most = count;
    best = key;
  }
  return best;
}
