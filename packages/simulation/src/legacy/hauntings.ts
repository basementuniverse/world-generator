import type { HistoryEvent, Ruleset, Site } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import { createLocalEvent } from "./local-event.ts";

/** Events that show how someone fought. */
const FIGHTS = new Set(["battle", "siege", "heroic-deed"]);

/**
 * Lets some of the dead haunt their tombs, before the end of the history. It adds what it finds to the
 * sites, and returns the events in which it began.
 */
export function findHauntings(
  seed: string,
  years: number,
  { hauntings: kinds, manners }: Ruleset,
  { events, persons }: History,
  sites: readonly Site[],
  streams: RandomStreams,
): HistoryEvent[] {
  const people = new Map(persons.map((person) => [person.id, person]));
  const byId = new Map(events.map((event) => [event.id, event]));
  const weaknesses = new Map(manners.map(({ id, weakness }) => [id, weakness]));

  const candidates = sites.flatMap((site) => {
    const { manner, death } = people.get(site.person)!;
    const reason = String(byId.get(death!)!.outcome["reason"]);
    const random = streams.open(`legacy/${site.id}/haunting`);
    const kind = kinds.find(({ deaths }) => deaths.includes(reason));
    const weakness = weaknesses.get(manner.fighting ?? "");
    if (!kind || weakness === undefined || !random.chance(kind.chance)) return [];
    const { least, most } = kind.after;
    const since = { year: site.built.year + random.integer(least, most), day: site.built.day };
    return since.year < years ? [{ site, kind, weakness, since }] : [];
  });
  candidates.sort((a, b) => (isBefore(a.since, b.since) ? -1 : isBefore(b.since, a.since) ? 1 : 0));

  /** The year in which each kind last appeared, because they should stay rare. */
  const last = new Map<string, number>();
  const result: HistoryEvent[] = [];
  for (const { site, kind, weakness, since } of candidates) {
    if (since.year - (last.get(kind.id) ?? -Infinity) < kind.apart) continue;
    last.set(kind.id, since.year);
    const { id, manner, death } = people.get(site.person)!;
    const { x, y, region } = site;
    const event = createLocalEvent(seed, {
      type: "haunting",
      date: since,
      place: { x, y, region, site: site.id },
      participants: [
        { id: site.id, role: "site" },
        { id, role: "person" },
      ],
      peoples: [site.people],
      causes: [death!, site.building],
      outcome: { kind: kind.id },
      significance: 0.3,
    });
    result.push(event);
    const fights = events.filter(
      ({ type, participants }) => FIGHTS.has(type) && participants.some((other) => other.id === id),
    );
    const fact = { about: id, kind: "fighting", value: manner.fighting! };
    site.haunting = {
      kind: kind.id,
      person: id,
      since,
      event: event.id,
      weakness: {
        kind: weakness,
        fact: { id: createId("fact", seed, fact), ...fact, events: fights.map(({ id }) => id) },
      },
    };
  }
  return result;
}
