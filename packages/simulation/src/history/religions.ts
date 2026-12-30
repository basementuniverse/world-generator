import type {
  Alignment,
  HistoryEvent,
  Power,
  Religion as ReligionRecord,
  Ruleset,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random, RandomStreams } from "../basics/random.ts";
import { Followers } from "./followers.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Population } from "./population.ts";
import type { Realm } from "./realms.ts";
import { sizeOf, type Town } from "./towns.ts";

/** How much the character of a ruler counts for the alignment of a realm, next to its people. */
const RULER = 0.3;
/** How far apart two are, on average over all axes, that neither suit nor offend each other. */
const INDIFFERENT = 0.3;
/** Chance that a religion which parts from another changes each thing that it teaches. */
const CHANGES = 0.3;
/** How well people bear other religions if their own says nothing about it. */
const TOLERANCE = 0.5;

/** A religion while the history runs. */
export interface Religion {
  id: string;
  /** Its position in `all`. */
  index: number;
  record: ReligionRecord;
  /** How well its followers bear other religions, from 0 to 1. */
  tolerance: number;
  /** For each region where its people drift away from the others, for how many years they have. */
  apart: Map<number, number>;
}

/** Every religion, the gods that they worship, and who believes in which. */
export class Religions extends Followers<Religion> {
  /** In the order that somebody first worshipped them. */
  readonly powers: Power[] = [];
  /** The first religion of each people that has come so far. */
  readonly #starting: Religion[] = [];
  readonly #seed: string;
  readonly #ruleset: Ruleset;
  readonly #streams: RandomStreams;
  /** Where each realm was this year, as this is asked often. */
  readonly #realms = new Map<Realm, { year: number; alignment: Alignment }>();

  constructor(
    seed: string,
    map: HistoryMap,
    ruleset: Ruleset,
    population: Population,
    streams: RandomStreams,
  ) {
    super(map, population);
    this.#seed = seed;
    this.#ruleset = ruleset;
    this.#streams = streams;
  }

  startOf(people: number): Religion {
    return (this.#starting[people] ??= this.#begin(this.#ruleset.peoples[people]!.id));
  }

  #begin(people: string): Religion {
    const { religions } = this.#ruleset;
    const { id: root, god, tenets } = religions.find((own) => own.people === people)!;
    return this.#add(createId("religion", this.#seed, { start: root }), people, god, tenets);
  }

  ofTown({ religion }: Town): Religion {
    return religion;
  }

  /** Records how the first religion of a people came to the land. */
  arrive(people: number, { id, date, place }: Pick<HistoryEvent, "id" | "date" | "place">): void {
    Object.assign(this.startOf(people).record, {
      began: date,
      beginning: id,
      region: place.region,
    });
  }

  /** Gives a settlement the religion that most of its people have from an event on. */
  give(town: Town, religion: Religion, { id, date }: HistoryEvent): void {
    town.religion = religion;
    town.record.religions.push({ religion: religion.id, from: date, event: id });
    this.settle(town);
  }

  /** The kind of god that a religion worships, as in the ruleset. */
  godOf({ record }: Religion): string {
    return this.powers.find(({ id }) => id === record.power)!.kind;
  }

  createId(why: object): string {
    return createId("religion", this.#seed, { ...why });
  }

  /** Begins a religion that somebody founded for a god. */
  found(id: string, people: string, god: string, random: Random): Religion {
    const { tenets } = this.#ruleset;
    const chosen = this.#kinds().map(
      (kind) => random.pick(tenets.filter((tenet) => tenet.kind === kind)).id,
    );
    return this.#add(id, people, god, chosen);
  }

  /** Begins a religion that parts from another. It teaches something else, but has the same god. */
  part(id: string, from: Religion, random: Random): Religion {
    const { tenets } = this.#ruleset;
    const { record } = from;
    const kinds = this.#kinds();
    /** Whatever else changes, they disagree about this. */
    const reason = kinds.length > 0 ? random.integer(0, kinds.length - 1) : -1;
    const changes: string[] = [];
    const chosen = kinds.map((kind, i) => {
      const before = record.tenets[i]!;
      const others = tenets.filter((tenet) => tenet.kind === kind && tenet.id !== before);
      if (others.length === 0 || (i !== reason && !random.chance(CHANGES))) return before;
      changes.push(kind);
      return random.pick(others).id;
    });
    const religion = this.#add(id, record.people, this.godOf(from), chosen);
    religion.record.parents = [from.id];
    religion.record.changes = changes;
    return religion;
  }

  /** How well two places on the axes go together: 1 for the same, and -1 for opposites. */
  agreement(a: Alignment, b: Alignment): number {
    const axes = this.#ruleset.alignment;
    if (axes.length === 0) return 0;
    const apart = axes.reduce((sum, { id }) => sum + Math.abs((a[id] ?? 0) - (b[id] ?? 0)), 0);
    return Math.max(-1, 1 - apart / axes.length / INDIFFERENT);
  }

  /** Where a realm is on each axis: with its people, but its ruler pulls it one way or another. */
  alignmentOf(realm: Realm, year: number): Alignment {
    const known = this.#realms.get(realm);
    if (known?.year === year) return known.alignment;
    const towns = realm.towns.length > 0 ? realm.towns : [realm.capital];
    const alignment: Alignment = {};
    for (const { id, traits } of this.#ruleset.alignment) {
      let sum = 0;
      let all = 0;
      for (const town of towns) {
        const size = sizeOf(town) + 1;
        sum += size * (town.religion.record.alignment[id] ?? 0);
        all += size;
      }
      let pull = 0;
      for (const [trait, strength = 0] of Object.entries(traits)) {
        pull += strength * (realm.ruler.traits[trait as keyof typeof traits] - 0.5) * 2;
      }
      alignment[id] = toPlace((sum / all) * (1 - RULER) + clamp(pull) * RULER);
    }
    this.#realms.set(realm, { year, alignment });
    return alignment;
  }

  /** Writes down where each realm is. */
  saveAlignments(realms: readonly Realm[], year: number): void {
    for (const realm of realms) realm.record.alignment = { ...this.alignmentOf(realm, year) };
  }

  /** Every kind of tenet, in the order of the ruleset. */
  #kinds(): string[] {
    return [...new Set(this.#ruleset.tenets.map(({ kind }) => kind))];
  }

  #add(id: string, people: string, god: string, own: readonly string[]): Religion {
    const kinds = this.#kinds();
    const tenets = this.#ruleset.tenets
      .filter((tenet) => own.includes(tenet.id))
      .sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind));
    const power = this.findPower(god);
    // The first to worship it.
    power.religion ??= id;
    const alignment: Alignment = {};
    for (const { id: axis } of this.#ruleset.alignment) {
      const shift = tenets.reduce((sum, tenet) => sum + (tenet.alignment?.[axis] ?? 0), 0);
      alignment[axis] = toPlace(clamp((power.alignment[axis] ?? 0) + shift));
    }
    const religion: Religion = {
      id,
      index: this.all.length,
      record: {
        id,
        people,
        power: power.id,
        parents: [],
        began: { year: 0, day: 0 },
        beginning: "",
        region: "",
        tenets: tenets.map((tenet) => tenet.id),
        alignment,
        changes: [],
        sizes: [],
      },
      tolerance: tenets.find(({ tolerance }) => tolerance !== undefined)?.tolerance ?? TOLERANCE,
      apart: new Map(),
    };
    this.all.push(religion);
    this.living.push(religion);
    return religion;
  }

  /** Finds a god that somebody already knows of, or decides what a new one is like in this world. */
  findPower(kind: string): Power {
    const known = this.powers.find((power) => power.kind === kind);
    if (known) return known;
    const { alignment } = this.#ruleset.gods.find(({ id }) => id === kind)!;
    const random = this.#streams.open(`history/powers/${kind}`);
    const power: Power = {
      id: createId("power", this.#seed, { kind }),
      kind,
      alignment: Object.fromEntries(
        this.#ruleset.alignment.map(({ id }) => {
          const { least, most } = alignment[id] ?? { least: 0, most: 0 };
          return [id, toPlace(random.range(least, most))];
        }),
      ),
    };
    this.powers.push(power);
    return power;
  }
}

function clamp(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

/** Two decimals, and never -0. */
function toPlace(value: number): number {
  return Math.round(value * 100) / 100 + 0;
}
