import type { Fact, HistoryEvent } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";

/** Events that show how someone fought. */
export const FIGHTS = new Set(["battle", "siege", "heroic-deed"]);

/** States something that is true. The same fact has the same id, wherever it is known. */
export function createFact(seed: string, fact: Omit<Fact, "id">): Fact {
  const { about, kind, value } = fact;
  return { id: createId("fact", seed, { about, kind, value }), ...fact };
}

/** How someone fought, as far as some events show it. */
export function createFightingFact(
  seed: string,
  person: string,
  manner: string,
  events: readonly HistoryEvent[],
): Fact {
  const shown = events.filter(
    ({ type, participants }) => FIGHTS.has(type) && participants.some(({ id }) => id === person),
  );
  return createFact(seed, {
    about: person,
    kind: "fighting",
    value: manner,
    events: shown.map(({ id }) => id),
  });
}
