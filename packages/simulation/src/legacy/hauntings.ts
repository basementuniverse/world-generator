import type { HistoryEvent, Ruleset, Site } from "@world-generator/schemas";
import type { RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import { createFightingFact } from "./facts.ts";
import { createLocalEvent } from "./local-event.ts";

/** How much of the strength of the dead comes from their boldness. The rest is their warcraft. */
const DARING = 0.3;

/**
 * Lets some of the dead haunt their tombs, before the end of the history. It adds what it finds to the
 * tombs, and returns the events in which it began.
 */
export function findHauntings(
  seed: string,
  years: number,
  { hauntings: kinds, manners }: Ruleset,
  { events, persons, artifacts }: History,
  tombs: readonly Site[],
  streams: RandomStreams,
): HistoryEvent[] {
  const people = new Map(persons.map((person) => [person.id, person]));
  const purposes = new Map(artifacts.map(({ id, purpose }) => [id, purpose]));
  const byId = new Map(events.map((event) => [event.id, event]));
  const weaknesses = new Map(manners.map(({ id, weakness }) => [id, weakness]));

  const candidates = tombs.flatMap((site) => {
    const { manner, death } = people.get(site.person!)!;
    const reason = byId.get(death!)!.outcome["reason"];
    const random = streams.open(`legacy/${site.id}/haunting`);
    const kind = kinds.find(({ deaths }) => deaths.some((own) => own === reason));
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
    const { id, manner, death, traits } = people.get(site.person!)!;
    // The last that they got is the one that they died with.
    const wields = site.features
      .flatMap(({ holds }) => holds)
      .findLast((held) => kind.wields !== undefined && purposes.get(held) === kind.wields);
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
    site.haunting = {
      kind: kind.id,
      person: id,
      since,
      event: event.id,
      strength: Math.round((traits.warcraft * (1 - DARING) + traits.boldness * DARING) * 100) / 100,
      ...(wields !== undefined && { wields }),
      weakness: {
        kind: weakness,
        fact: createFightingFact(seed, id, manner.fighting!, events),
      },
    };
  }
  return result;
}
