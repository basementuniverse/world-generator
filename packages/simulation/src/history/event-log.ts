import type { HistoryDate, HistoryEvent } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Season } from "./calendar.ts";

export type NewEvent = Pick<HistoryEvent, "type" | "place"> &
  Partial<Pick<HistoryEvent, "participants" | "peoples" | "causes" | "outcome" | "nudges">> & {
    date: HistoryDate;
    significance: number;
  };

/** Everything that happened. */
export class EventLog {
  /** In the order that it happened, except for what was `recalled`. */
  readonly events: HistoryEvent[] = [];
  readonly #recalled: HistoryEvent[] = [];
  readonly #seed: string;
  readonly #byId = new Map<string, HistoryEvent>();

  constructor(seed: string) {
    this.#seed = seed;
  }

  /**
   * Adds an event. Its outcome can still be changed while it goes on. Two events of the same type, on
   * the same day and at the same spot, must have different participants.
   */
  add(event: NewEvent): HistoryEvent {
    const last = this.events[this.events.length - 1];
    if (last && isBefore(event.date, last.date)) {
      throw new Error(`A ${event.type} was recorded too late`);
    }
    const added = this.#create(event);
    this.events.push(added);
    return added;
  }

  /** Adds something from the past that only matters now, such as the birth of a new ruler. */
  recall(event: NewEvent): HistoryEvent {
    const added = this.#create(event);
    this.#recalled.push(added);
    return added;
  }

  /** Finds an event by its id. */
  find(id: string): HistoryEvent | undefined {
    return this.#byId.get(id);
  }

  /** Every event, in the order that it happened. */
  inOrder(): HistoryEvent[] {
    // Sorting keeps the order of events on the same day.
    return [...this.#recalled, ...this.events].sort(
      (a, b) => a.date.year - b.date.year || a.date.day - b.date.day,
    );
  }

  #create({
    type,
    date,
    place,
    participants = [],
    peoples = [],
    causes = [],
    outcome = {},
    nudges = [],
    significance,
  }: NewEvent): HistoryEvent {
    const id = createId("event", this.#seed, {
      type,
      date,
      place: { x: place.x, y: place.y },
      participants,
    });
    if (this.#byId.has(id)) throw new Error(`The same ${type} was recorded twice`);
    for (const cause of causes) {
      const known = this.#byId.get(cause);
      if (!known || isBefore(date, known.date)) throw new Error(`A ${type} came before its cause`);
    }
    const event: HistoryEvent = {
      id,
      type,
      scope: "world",
      date,
      place,
      participants,
      peoples,
      causes: [...new Set(causes)],
      outcome,
      significance: Math.round(Math.max(0, Math.min(1, significance)) * 100) / 100,
      nudges,
    };
    this.#byId.set(id, event);
    return event;
  }
}

export function isBefore(a: HistoryDate, b: HistoryDate): boolean {
  return a.year < b.year || (a.year === b.year && a.day < b.day);
}

export function dateOf({ year, day }: Season): HistoryDate {
  return { year, day };
}
