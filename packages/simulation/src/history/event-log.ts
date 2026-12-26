import type { HistoryDate, HistoryEvent } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Season } from "./calendar.ts";

export type NewEvent = Pick<HistoryEvent, "type" | "place"> &
  Partial<Pick<HistoryEvent, "participants" | "peoples" | "causes" | "outcome">> & {
    date: HistoryDate;
    significance: number;
  };

/** Everything that happened, in the order that it happened. */
export class EventLog {
  readonly events: HistoryEvent[] = [];
  readonly #seed: string;
  readonly #dates = new Map<string, HistoryDate>();

  constructor(seed: string) {
    this.#seed = seed;
  }

  /**
   * Adds an event. Its outcome can still be changed while it goes on. Two events of the same type, on
   * the same day and at the same spot, must have different participants.
   */
  add({
    type,
    date,
    place,
    participants = [],
    peoples = [],
    causes = [],
    outcome = {},
    significance,
  }: NewEvent): HistoryEvent {
    const id = createId("event", this.#seed, {
      type,
      date,
      place: { x: place.x, y: place.y },
      participants,
    });
    if (this.#dates.has(id)) throw new Error(`The same ${type} was recorded twice`);
    const last = this.events[this.events.length - 1];
    if (last && isBefore(date, last.date)) throw new Error(`A ${type} was recorded too late`);
    for (const cause of causes) {
      const known = this.#dates.get(cause);
      if (!known || isBefore(date, known)) throw new Error(`A ${type} came before its cause`);
    }
    this.#dates.set(id, date);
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
      nudges: [],
    };
    this.events.push(event);
    return event;
  }
}

export function isBefore(a: HistoryDate, b: HistoryDate): boolean {
  return a.year < b.year || (a.year === b.year && a.day < b.day);
}

export function dateOf({ year, day }: Season): HistoryDate {
  return { year, day };
}
