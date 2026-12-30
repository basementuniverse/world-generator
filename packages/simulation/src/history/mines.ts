import type { Deposit, EventType, HistoryEvent, Mine, Resource } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random } from "../basics/random.ts";
import type { Season } from "./calendar.ts";
import { dateOf, type EventLog, type NewEvent } from "./event-log.ts";
import type { Town } from "./towns.ts";

/** When less than this share is left, there is less to dig each year, and it ends at the other one. */
const LOW = { less: 0.25, empty: 0.03 };
/** Chance each year that people find more in an empty mine, and the least and most that it can be. */
const VEIN = { chance: 0.004, least: 0.3, most: 0.8 };

interface Pit {
  record: Mine;
  deposit: Deposit;
  /** Share of the ore that is left. */
  left: number;
}

/** The deposits that people dig, until there is nothing left. */
export class Mines {
  /** Deposits that people know and that are not empty, and the events in which they found them. */
  readonly known = new Map<Deposit, HistoryEvent>();
  readonly #pits = new Map<Deposit, Pit>();
  readonly #empty = new Map<Deposit, HistoryEvent>();
  readonly #seed: string;
  readonly #log: EventLog;
  readonly #random: Random;

  constructor(seed: string, log: EventLog, random: Random) {
    this.#seed = seed;
    this.#log = log;
    this.#random = random;
  }

  /** Whether people found a deposit, even if there is nothing left in it. */
  isFound(deposit: Deposit): boolean {
    return this.known.has(deposit) || this.#empty.has(deposit);
  }

  /** How much of its usual output a deposit still gives, from 0 to 1. */
  outputOf(deposit: Deposit): number {
    return Math.min(1, (this.#pits.get(deposit)?.left ?? 1) / LOW.less);
  }

  /** Digs in a deposit for a year. `share` says how much of all that it could give was sold. */
  dig(deposit: Deposit, { trade }: Resource, share: number, town: Town, season: Season): void {
    if (share <= 0) return;
    let pit = this.#pits.get(deposit);
    if (!pit) {
      const { id, resource, x, y } = deposit;
      const discovery = this.known.get(deposit)!;
      const { region } = discovery.place;
      const record: Mine = {
        id: createId("mine", this.#seed, { deposit: id }),
        deposit: id,
        resource,
        x,
        y,
        ...(region !== undefined && { region }),
        discovery: discovery.id,
        opened: season.year,
        settlements: [],
        left: 100,
        exhausted: [],
      };
      this.#pits.set(deposit, (pit = { record, deposit, left: 1 }));
    }
    const { record } = pit;
    if (!record.settlements.includes(town.id)) record.settlements.push(town.id);
    if (trade?.lasts === undefined) return;
    pit.left -= share / trade.lasts;
    if (pit.left >= LOW.empty) return;
    const event = this.#log.add({
      ...this.#describe(pit, "mine-exhausted", season),
      participants: [
        { id: deposit.id, role: "deposit" },
        { id: town.id, role: "settlement" },
      ],
      causes: [this.known.get(deposit)!.id],
      outcome: { empty: deposit.resource, years: season.year - record.opened },
      significance: 0.35,
    });
    record.exhausted.push({ from: event.date, event: event.id });
    this.known.delete(deposit);
    this.#empty.set(deposit, event);
    town.emptied = event;
  }

  /** Lets people find more in empty mines, if there are enough of them around. */
  search(season: Season, nearness: (deposit: Deposit) => number): void {
    for (const [deposit, empty] of this.#empty) {
      if (!this.#random.chance(VEIN.chance * nearness(deposit))) continue;
      const pit = this.#pits.get(deposit)!;
      const event = this.#log.add({
        ...this.#describe(pit, "new-vein", season),
        participants: [{ id: deposit.id, role: "deposit" }],
        causes: [empty.id],
        outcome: { found: deposit.resource },
        significance: 0.3,
      });
      pit.left = this.#random.range(VEIN.least, VEIN.most);
      Object.assign(pit.record.exhausted.at(-1)!, { to: event.date, reopening: event.id });
      this.#empty.delete(deposit);
      this.known.set(deposit, event);
    }
  }

  records(): Mine[] {
    return Array.from(this.#pits.values(), ({ record, left }) => ({
      ...record,
      left: Math.max(0, Math.round((left - LOW.empty) * (100 / (1 - LOW.empty)))),
    }));
  }

  #describe({ record: { x, y, region } }: Pit, type: EventType, season: Season) {
    return {
      type,
      date: dateOf(season),
      place: { x, y, ...(region !== undefined && { region }) },
    } satisfies Partial<NewEvent>;
  }
}
