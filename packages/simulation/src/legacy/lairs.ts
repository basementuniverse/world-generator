import type {
  DwellerKind,
  HistoryDate,
  HistoryEvent,
  Ruleset,
  Site,
} from "@world-generator/schemas";
import type { Random, RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import { createLocalEvent } from "./local-event.ts";

/** Lets some of the dwellers in the ruleset move into a site, and returns the event. */
export function moveIn(
  seed: string,
  site: Omit<Site, "building" | "features">,
  { id: kind, sort, count, strength }: DwellerKind,
  since: HistoryDate,
  causes: readonly string[],
  random: Random,
): HistoryEvent {
  const { id, x, y, region, people } = site;
  const event = createLocalEvent(seed, {
    type: "lair",
    date: since,
    place: { x, y, region, site: id },
    participants: [{ id, role: "site" }],
    // Beasts and monsters are none of the peoples.
    peoples: sort === "people" ? [people] : [],
    causes: [...causes],
    outcome: { kind },
    significance: 0.15,
  });
  site.lair = {
    kind,
    sort,
    since,
    event: event.id,
    count: random.integer(Math.max(1, count.least), Math.max(1, count.most)),
    strength: Math.round(random.range(strength.least, strength.most) * 100) / 100,
  };
  return event;
}

/** Lets dwellers move into places that people have left, before the end of the history. */
export function findLairs(
  seed: string,
  years: number,
  { dwellers }: Ruleset,
  { mines }: History,
  sites: readonly Site[],
  streams: RandomStreams,
): HistoryEvent[] {
  const pits = new Map(mines.map((mine) => [mine.id, mine]));
  /** From when until when a place stands empty, and why. */
  const emptyFrom = ({ purpose, of, built, building, ended }: Site) => {
    if (purpose !== "mine") return { from: built, to: ended, event: building };
    const [first] = pits.get(of!)!.exhausted;
    return first && { from: first.from, to: first.to, event: first.event };
  };
  const candidates = sites.flatMap((site) => {
    if (site.lair) return [];
    const random = streams.open(`legacy/${site.id}/lair`);
    const empty = emptyFrom(site);
    const kind = dwellers.find((own) => own.in.includes(site.kind) && random.chance(own.chance));
    if (!empty || !kind) return [];
    const { least, most } = kind.after;
    const since = { year: empty.from.year + random.integer(least, most), day: empty.from.day };
    if (since.year >= years || (empty.to && !isBefore(since, empty.to))) return [];
    return [{ site, kind, since, random, until: empty.to, cause: empty.event }];
  });
  candidates.sort((a, b) => (isBefore(a.since, b.since) ? -1 : isBefore(b.since, a.since) ? 1 : 0));

  const last = new Map<string, number>();
  const result: HistoryEvent[] = [];
  for (const { site, kind, since, random, until, cause } of candidates) {
    if (since.year - (last.get(kind.id) ?? -Infinity) < kind.apart) continue;
    last.set(kind.id, since.year);
    result.push(moveIn(seed, site, kind, since, [cause], random));
    if (until) site.lair!.until = until;
  }
  return result;
}
