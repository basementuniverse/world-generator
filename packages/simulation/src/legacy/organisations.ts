import type { HistoryDate, HistoryEvent, Organisation, Ruleset } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import { createLocalEvent } from "./local-event.ts";

/** Founds an organisation of each kind wherever people built what it needs. */
export function foundOrganisations(
  seed: string,
  { organisations: kinds }: Ruleset,
  { events, settlements }: History,
): { organisations: Organisation[]; events: HistoryEvent[] } {
  const byId = new Map(events.map((event) => [event.id, event]));
  const result: { organisations: Organisation[]; events: HistoryEvent[] } = {
    organisations: [],
    events: [],
  };
  for (const settlement of settlements) {
    const { id: seat, x, y, region, buildings, abandoned, abandonment } = settlement;
    for (const { id: kind, building, library } of kinds) {
      const house = buildings.find((own) => own.kind === building);
      if (!house) continue;
      const { built, construction } = house;
      const id = createId("organisation", seed, { kind, construction });
      // Those who founded the settlement are the ones whose ways it keeps.
      const [people] = byId.get(settlement.founding)!.peoples;
      const event = createLocalEvent(seed, {
        type: "organisation-founding",
        date: built,
        place: { x, y, region, settlement: seat },
        participants: [
          { id, role: "organisation" },
          { id: seat, role: "settlement" },
        ],
        peoples: [people!],
        causes: [construction],
        outcome: { kind },
        significance: 0.05,
      });
      result.events.push(event);
      result.organisations.push({
        id,
        kind,
        people: people!,
        seat,
        building,
        library,
        founded: built,
        founding: event.id,
        ...(abandoned && { ended: abandoned, ending: abandonment! }),
      });
    }
  }
  return result;
}

export function isActive({ founded, ended }: Organisation, date: HistoryDate): boolean {
  return !isBefore(date, founded) && !(ended && !isBefore(date, ended));
}
