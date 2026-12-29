import type {
  Account,
  Era,
  Artifact,
  Hook,
  Organisation,
  HistoryEvent,
  Person,
  Ruleset,
  Site,
  Story,
} from "@world-generator/schemas";
import { RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import type { Land } from "../land/land.ts";
import { writeAccounts } from "./accounts.ts";
import { findEras } from "./eras.ts";
import { findHauntings } from "./hauntings.ts";
import { findHooks } from "./hooks.ts";
import { findLairs } from "./lairs.ts";
import { findLegends } from "./legends.ts";
import { createLibrary } from "./library.ts";
import { writeLives } from "./lives.ts";
import { markArtifacts } from "./marks.ts";
import { foundOrganisations } from "./organisations.ts";
import { spreadRumours } from "./rumours.ts";
import { buildSites } from "./sites.ts";
import { tellStories } from "./stories.ts";
import { writeOnWalls } from "./walls.ts";

/** What a history left behind. */
export interface Legacy {
  /** Everything that happened, now with the small events that this stage adds. */
  events: HistoryEvent[];
  /** As in the history, but those that are buried or lost are in their sites. */
  artifacts: Artifact[];
  persons: Person[];
  sites: Site[];
  organisations: Organisation[];
  accounts: Account[];
  eras: Era[];
  stories: Story[];
  hooks: Hook[];
}

/**
 * Turns a history into things that somebody could find. Whatever is derived from an event depends only
 * on what came before it, so an earlier year of the same world has the same things. Only the eras and
 * the hooks are seen from the end.
 */
export function createLegacy(
  seed: string,
  years: number,
  ruleset: Ruleset,
  land: Land,
  { artifacts: plain, ...rest }: History,
): Legacy {
  // Each stage has its own streams, because one world can need the legacy of two different years.
  const streams = new RandomStreams(seed);
  const history: History = { ...rest, artifacts: markArtifacts(ruleset, plain, streams) };
  const { sites, events: built } = buildSites(seed, years, ruleset, land, history, streams);
  const tombs = sites.filter(({ purpose }) => purpose === "tomb");
  const haunted = findHauntings(seed, years, ruleset, history, tombs, streams);
  const settled = findLairs(seed, years, ruleset, history, sites, streams);
  const known = [...history.events, ...built, ...haunted, ...settled];
  const byId = new Map(known.map((event) => [event.id, event]));
  findLegends(ruleset, history, sites, byId);
  const local = tellStories(seed, years, ruleset, history, sites, streams);
  const { organisations, events: founded } = foundOrganisations(seed, ruleset, history);
  const library = createLibrary(seed, ruleset, history, organisations);
  const books = writeAccounts(seed, years, history, library, streams);
  const lives = writeLives(seed, years, history, library, tombs, books.accounts);
  const walls = writeOnWalls(seed, ruleset, history, sites, built, streams);
  const told = spreadRumours(
    seed,
    years,
    ruleset,
    history,
    history.artifacts,
    sites,
    local.stories,
    new Map([...byId, ...local.events.map((event) => [event.id, event] as const)]),
    streams,
  );
  const graves = new Map(tombs.map((site) => [site.person, site]));
  /** The site that each artifact is in. */
  const holders = new Map(
    sites.flatMap((site) =>
      site.features.flatMap(({ holds }) => holds.map((held) => [held, site] as const)),
    ),
  );
  const spotOf = ({ id, x, y, region, settlement }: Site) => ({
    x,
    y,
    region,
    ...(settlement !== undefined && { settlement }),
    site: id,
  });
  const events = mergeEvents(history.events, [
    ...built,
    ...founded,
    ...haunted,
    ...settled,
    ...books.events,
    ...lives.events,
    ...local.events,
  ]);
  const accounts = [...books.accounts, ...lives.accounts, ...walls, ...told];
  const artifacts = history.artifacts.map((artifact) => {
    const { whereabouts } = artifact;
    const site = holders.get(artifact.id);
    return site ? { ...artifact, whereabouts: { ...whereabouts, place: spotOf(site) } } : artifact;
  });
  return {
    events,
    artifacts,
    persons: history.persons.map((person) => {
      const site = graves.get(person.id);
      return site
        ? { ...person, burial: { event: person.burial!.event, ...spotOf(site) } }
        : person;
    }),
    sites,
    organisations,
    accounts,
    eras: findEras(seed, years, history),
    stories: local.stories,
    hooks: findHooks(
      seed,
      years,
      { ...history, events },
      { artifacts, sites, stories: local.stories, accounts },
    ),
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
