import type {
  Account,
  Era,
  Artifact,
  Organisation,
  HistoryEvent,
  Person,
  Ruleset,
  Site,
} from "@world-generator/schemas";
import { RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import type { Land } from "../land/land.ts";
import { writeAccounts } from "./accounts.ts";
import { findEras } from "./eras.ts";
import { findHauntings } from "./hauntings.ts";
import { createLibrary } from "./library.ts";
import { writeLives } from "./lives.ts";
import { foundOrganisations } from "./organisations.ts";
import { buildTombs } from "./tombs.ts";

/** What a history left behind. */
export interface Legacy {
  /** Everything that happened, now with the small events that this stage adds. */
  events: HistoryEvent[];
  /** As in the history, but those that are buried are in their tombs. */
  artifacts: Artifact[];
  persons: Person[];
  sites: Site[];
  organisations: Organisation[];
  accounts: Account[];
  eras: Era[];
}

/**
 * Turns a history into things that somebody could find. Whatever is derived from an event depends only
 * on what came before it, so an earlier year of the same world has the same things. Only the eras are
 * seen from the end.
 */
export function createLegacy(
  seed: string,
  years: number,
  ruleset: Ruleset,
  land: Land,
  history: History,
): Legacy {
  // Each stage has its own streams, because one world can need the legacy of two different years.
  const streams = new RandomStreams(seed);
  const { sites, events: built } = buildTombs(seed, ruleset, land, history, streams);
  const haunted = findHauntings(seed, years, ruleset, history, sites, streams);
  const { organisations, events: founded } = foundOrganisations(seed, ruleset, history);
  const library = createLibrary(seed, ruleset, history, organisations);
  const books = writeAccounts(seed, years, history, library, streams);
  const lives = writeLives(seed, years, history, library, sites, books.accounts);
  const graves = new Map(sites.map((site) => [site.person, site]));
  const spotOf = ({ id, x, y, region, settlement }: Site) => ({
    x,
    y,
    region,
    ...(settlement !== undefined && { settlement }),
    site: id,
  });
  return {
    events: mergeEvents(history.events, [
      ...built,
      ...founded,
      ...haunted,
      ...books.events,
      ...lives.events,
    ]),
    artifacts: history.artifacts.map((artifact) => {
      const { whereabouts } = artifact;
      const site = graves.get(whereabouts.person ?? "");
      return site
        ? { ...artifact, whereabouts: { ...whereabouts, place: spotOf(site) } }
        : artifact;
    }),
    persons: history.persons.map((person) => {
      const site = graves.get(person.id);
      return site
        ? { ...person, burial: { event: person.burial!.event, ...spotOf(site) } }
        : person;
    }),
    sites,
    organisations,
    accounts: [...books.accounts, ...lives.accounts],
    eras: findEras(seed, years, history),
  };
}

/** Puts small events in their places among the others. On the same day, they come last. */
function mergeEvents(
  events: readonly HistoryEvent[],
  added: readonly HistoryEvent[],
): HistoryEvent[] {
  return [...events, ...added].sort((a, b) =>
    isBefore(a.date, b.date) ? -1 : isBefore(b.date, a.date) ? 1 : 0,
  );
}
