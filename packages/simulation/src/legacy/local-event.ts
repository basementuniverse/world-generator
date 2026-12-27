import type { HistoryEvent } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";

/** Makes a small event, which never changed the wider history. */
export function createLocalEvent(
  seed: string,
  event: Omit<HistoryEvent, "id" | "scope" | "nudges" | "outcome"> &
    Partial<Pick<HistoryEvent, "outcome">>,
): HistoryEvent {
  const { type, date, place, participants } = event;
  return {
    id: createId("event", seed, { type, date, place: { x: place.x, y: place.y }, participants }),
    scope: "local",
    outcome: {},
    nudges: [],
    ...event,
  };
}
