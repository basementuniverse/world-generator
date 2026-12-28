import {
  type Culture as CultureRecord,
  type HistoryEvent,
  type Ruleset,
  type Traits,
  type Values,
  valueNames,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random } from "../basics/random.ts";
import { Followers } from "./followers.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Population } from "./population.ts";
import type { Town } from "./towns.ts";

/** How strangers seem to each other, although they come from the same people. */
const STRANGE = {
  /** For a difference of 1 in every value, and for having no custom in common. */
  values: 1.6,
  customs: 0.35,
  /** The most that those who have a common origin can grow apart. */
  most: 0.7,
};
/** How much each value changes what people are usually like. */
const NATURE: Readonly<Record<keyof Values, Partial<Traits>>> = {
  honour: { honour: 0.5 },
  glory: { boldness: 0.5, ambition: 0.3, warcraft: 0.2 },
  wealth: { stewardship: 0.4 },
  tradition: { ambition: -0.2 },
  openness: {},
  freedom: { ambition: 0.2 },
};
/** How ways change when a new culture begins. */
const DRIFT = {
  /** Most that a value changes by chance. */
  value: 0.25,
  /** Chance that a custom, the building style and the graves change. */
  custom: 0.4,
  style: 0.5,
  graves: 0.25,
  /** Least and most that a way of fighting or a kind of artifact becomes as common as it was. */
  habit: { least: 0.5, most: 1.8 },
};
/** The smallest change of a value that is worth telling. */
const NOTABLE = 0.12;

/** The ways that a culture has, which never change while it lasts. */
type Ways = Pick<CultureRecord, "values" | "customs" | "style" | "fights" | "makes" | "graves">;

/** A culture while the history runs. */
export interface Culture {
  id: string;
  /** Its position in `all`. */
  index: number;
  record: CultureRecord;
  /** How much of it comes from each starting culture. The shares add up to 1. */
  roots: ReadonlyMap<string, number>;
  /** What people who grow up in it are usually like, compared with the first culture of their people. */
  nature: Traits;
  /** For each region where its people drift away from the others, for how many years they have. */
  apart: Map<number, number>;
}

/** Every culture, and who has which. */
export class Cultures extends Followers<Culture> {
  /** The first culture of each people that has come so far. */
  readonly #starting: Culture[] = [];
  readonly #nearness = new Map<number, number>();
  readonly #seed: string;
  readonly #ruleset: Ruleset;

  constructor(seed: string, map: HistoryMap, ruleset: Ruleset, population: Population) {
    super(map, population);
    this.#seed = seed;
    this.#ruleset = ruleset;
  }

  /** The first culture of a people, as a position in the ruleset. It begins when they come. */
  startOf(people: number): Culture {
    return (this.#starting[people] ??= this.#begin(this.#ruleset.peoples[people]!.id));
  }

  #begin(people: string): Culture {
    const { id: root, ...start } = this.#ruleset.cultures.find((own) => own.people === people)!;
    const { values, customs, style, fights, makes, graves } = start;
    return this.#add(
      {
        id: createId("culture", this.#seed, { start: root }),
        people,
        root,
        parents: [],
        began: { year: 0, day: 0 },
        beginning: "",
        region: "",
        changes: [],
      },
      { values, customs: this.#sortCustoms(customs), style, fights, makes, graves },
      new Map([[root, 1]]),
    );
  }

  /** Records how the first culture of a people came to the land. */
  arrive(people: number, { id, date, place }: Pick<HistoryEvent, "id" | "date" | "place">): void {
    Object.assign(this.startOf(people).record, {
      began: date,
      beginning: id,
      region: place.region,
    });
  }

  ofTown({ culture }: Town): Culture {
    return culture;
  }

  /** Gives a settlement the culture that it has from an event on. */
  give(town: Town, culture: Culture, { id, date }: HistoryEvent): void {
    town.culture = culture;
    town.record.cultures.push({ culture: culture.id, from: date, event: id });
    this.settle(town);
  }

  /** How alike two cultures are: 1 for the same one, and 0 for those with nothing in common. */
  nearness(a: Culture, b: Culture): number {
    if (a === b) return 1;
    const key = a.index < b.index ? a.index * 65536 + b.index : b.index * 65536 + a.index;
    let result = this.#nearness.get(key);
    if (result === undefined) {
      this.#nearness.set(key, (result = this.#compare(a, b)));
    }
    return result;
  }

  /** How near the people in a cell are to a culture. Where nobody lives, it counts as half. */
  nearnessAt(cell: number, culture: Culture): number {
    let total = 0;
    let near = 0;
    this.population.people.forEach((values, p) => {
      const count = values[cell]!;
      if (count === 0) return;
      total += count;
      near += count * this.nearness(this.at(p, cell), culture);
    });
    return total === 0 ? 0.5 : near / total;
  }

  /**
   * Begins a culture that grows out of one or two others. `leanings` are how much what happened to its
   * people changes their values, and `materials` how much there is of what they could build with.
   */
  begin(
    id: string,
    parents: readonly [Culture, ...Culture[]],
    leanings: Partial<Values>,
    materials: ReadonlyMap<string, number>,
    random: Random,
  ): Culture {
    const [first, second = first] = parents;
    const values = { ...first.record.values };
    for (const value of valueNames) {
      const middle = (first.record.values[value] + second.record.values[value]) / 2;
      const chance = (random.float() + random.float() - 1) * DRIFT.value;
      values[value] = toShare(middle + chance + (leanings[value] ?? 0));
    }
    const { customs, styles } = this.#ruleset;
    const from = () => (random.chance(0.5) ? first : second).record;
    const fit = ({ value, when }: (typeof customs)[number]) =>
      value === undefined ? 0.4 : when === "high" ? values[value] : 1 - values[value];
    const kinds = [...new Set(customs.map(({ kind }) => kind))];
    const chosen = kinds.map((kind) => {
      const options = customs.filter((custom) => custom.kind === kind);
      const inherited = from().customs.find((custom) => options.some(({ id }) => id === custom))!;
      if (!random.chance(DRIFT.custom)) return inherited;
      return random.pickWeighted(options, (custom) => 0.01 + fit(custom) * fit(custom)).id;
    });
    const usable = styles.map((style) => {
      let sum = 0.01;
      let all = 0.01;
      for (const [material, amount] of materials) {
        sum += amount * (style.materials[material] ?? 1);
        all += amount;
      }
      return { id: style.id, weight: sum / all };
    });
    const style = random.chance(DRIFT.style)
      ? random.pickWeighted(usable, ({ weight }) => weight * weight).id
      : from().style;
    const mixHabits = (name: "fights" | "makes", usual: number, most: number) => {
      const names = [
        ...new Set([first, second].flatMap(({ record }) => Object.keys(record[name]))),
      ];
      return Object.fromEntries(
        names.map((habit) => {
          const own = ({ record }: Culture) => record[name][habit] ?? usual;
          const change = random.range(DRIFT.habit.least, DRIFT.habit.most);
          const value = ((own(first) + own(second)) / 2) * change;
          return [habit, Math.round(Math.min(most, value) * 100) / 100];
        }),
      );
    };
    const others = this.#ruleset.cultures.map(({ graves }) => graves);
    const ways: Ways = {
      values,
      customs: chosen,
      style,
      fights: mixHabits("fights", 1, 3),
      graves: { ...(random.chance(DRIFT.graves) ? random.pick(others) : from().graves) },
      // This comes last, so that nothing else depends on what can be made.
      makes: mixHabits("makes", 0, 1),
    };
    const roots = new Map<string, number>();
    for (const parent of parents) {
      for (const [root, share] of parent.roots) {
        roots.set(root, (roots.get(root) ?? 0) + share / parents.length);
      }
    }
    return this.#add(
      {
        id,
        people: first.record.people,
        root: first.record.root,
        parents: parents.map((parent) => parent.id),
        began: { year: 0, day: 0 },
        beginning: "",
        region: "",
        changes: this.#findChanges(first.record, ways),
      },
      ways,
      roots,
    );
  }

  /** An id for a culture that begins now. */
  createId(why: object): string {
    return createId("culture", this.#seed, { ...why });
  }

  #add(
    start: Omit<CultureRecord, keyof Ways | "sizes">,
    ways: Ways,
    roots: ReadonlyMap<string, number>,
  ): Culture {
    // The first culture of each people is as the ruleset says that they usually are.
    const usual = [...roots].map(([root, share]) => ({
      values: this.#ruleset.cultures.find(({ id }) => id === root)!.values,
      share,
    }));
    const nature: Traits = { ambition: 0, boldness: 0, honour: 0, warcraft: 0, stewardship: 0 };
    for (const value of valueNames) {
      const before = usual.reduce((sum, { values, share }) => sum + values[value] * share, 0);
      for (const [trait, strength] of Object.entries(NATURE[value])) {
        nature[trait as keyof Traits] += (ways.values[value] - before) * strength;
      }
    }
    const culture: Culture = {
      id: start.id,
      index: this.all.length,
      record: { ...start, ...ways, sizes: [] },
      roots,
      nature,
      apart: new Map(),
    };
    this.all.push(culture);
    this.living.push(culture);
    return culture;
  }

  #compare(a: Culture, b: Culture): number {
    let common = 0;
    for (const [root, share] of a.roots) common += Math.min(share, b.roots.get(root) ?? 0);
    const values =
      valueNames.reduce((sum, value) => {
        return sum + Math.abs(a.record.values[value] - b.record.values[value]);
      }, 0) / valueNames.length;
    const { customs } = a.record;
    const different = customs.filter((custom) => !b.record.customs.includes(custom)).length;
    const strange =
      STRANGE.values * values + (STRANGE.customs * different) / Math.max(1, customs.length);
    return common * (1 - Math.min(STRANGE.most, strange));
  }

  /** What is different from an earlier culture, with the largest change first. */
  #findChanges(before: Ways, now: Ways): string[] {
    const { customs } = this.#ruleset;
    const changes = valueNames
      .map((name) => ({
        name: name as string,
        size: Math.abs(now.values[name] - before.values[name]),
      }))
      .filter(({ size }) => size >= NOTABLE);
    if (now.style !== before.style) changes.push({ name: "style", size: 0.5 });
    if (now.graves.home !== before.graves.home) changes.push({ name: "graves", size: 0.4 });
    now.customs.forEach((custom) => {
      if (before.customs.includes(custom)) return;
      changes.push({ name: customs.find(({ id }) => id === custom)!.kind, size: 0.15 });
    });
    return changes.sort((a, b) => b.size - a.size).map(({ name }) => name);
  }

  /** Puts customs in the order of the ruleset, so that those of the same kind have the same place. */
  #sortCustoms(own: readonly string[]): string[] {
    const { customs } = this.#ruleset;
    const kinds = [...new Set(customs.map(({ kind }) => kind))];
    return kinds.map(
      (kind) => customs.find((custom) => custom.kind === kind && own.includes(custom.id))!.id,
    );
  }
}

function toShare(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 100) / 100;
}
