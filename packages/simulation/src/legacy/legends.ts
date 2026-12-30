import type { HistoryDate, HistoryEvent, Ruleset, Site } from "@world-generator/schemas";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";

/** How likely people are to talk about each kind of thing. From `LEAST` on, it can become a legend. */
const FAME = {
  armedGhost: 0.9,
  ghost: 0.7,
  capital: 0.8,
  upset: 0.4,
  special: 0.9,
  prophecy: 0.65,
  monster: 0.8,
  lostArtifact: 0.7,
};
const LEAST = 0.6;
/** Soldiers in a battle that everybody remembers. */
const HUGE = 4000;
/** Most people that a ruin has to have had, to be remembered for its size. */
const CITY = 5000;

/**
 * G6: decides which few places everybody has heard of. Whatever happens first is remembered, and then
 * nothing else for some years, so an earlier year has the same legends.
 */
export function findLegends(
  { legends }: Ruleset,
  { realms }: History,
  sites: readonly Site[],
  events: ReadonlyMap<string, HistoryEvent>,
): void {
  const capitals = new Set(
    realms.flatMap(({ capitals }) => capitals.map(({ settlement }) => settlement)),
  );
  const candidates: { site: Site; since: HistoryDate; event: string }[] = [];
  for (const site of sites) {
    const { purpose, of, built, building, haunting, lair, features } = site;
    const consider = (fame: number, since: HistoryDate, event: string) => {
      if (fame >= LEAST) candidates.push({ site, since, event });
    };
    if (haunting) {
      const { wields, since, event } = haunting;
      consider(wields === undefined ? FAME.ghost : FAME.armedGhost, since, event);
    }
    if (lair?.sort === "monster") consider(FAME.monster * lair.strength, lair.since, lair.event);
    const { type, outcome, causes } = events.get(building)!;
    if (purpose === "ruin") {
      const size = Number(outcome["peak"]) / CITY;
      consider(Math.max(size, capitals.has(of!) ? FAME.capital : 0), built, building);
    }
    if (purpose === "battlefield") {
      const soldiers = Number(outcome["attackers"]) + Number(outcome["defenders"]);
      const odds = outcome["odds"] === undefined ? 0 : FAME.upset;
      const lost = features.some(({ holds }) => holds.length > 0) ? FAME.lostArtifact : 0;
      consider(Math.max(soldiers / HUGE + odds, lost), built, building);
    }
    if (type === "shrine-building") {
      const reason = events.get(causes[0]!)!.type;
      const fame = reason === "special" || reason === "prophecy" ? FAME[reason] : 0;
      consider(fame, built, building);
    }
  }
  candidates.sort((a, b) => (isBefore(a.since, b.since) ? -1 : isBefore(b.since, a.since) ? 1 : 0));
  let last = -Infinity;
  for (const { site, since, event } of candidates) {
    if (site.legend || since.year - last < legends.apart) continue;
    last = since.year;
    site.legend = { since, event };
  }
}
