import type { Settings } from "@world-generator/schemas";
import { RandomStreams } from "./basics/random.ts";
import { type Bundle, BundleWriter } from "./bundle/bundle.ts";
import { assertEnoughLand } from "./land/homes.ts";
import { assertUsableDeepHistory } from "./deep-history/check.ts";
import { createPast } from "./deep-history/deep-history.ts";
import { createHistoryMap } from "./history/history-map.ts";
import { type History, type OnYear, simulate } from "./history/history.ts";
import { writeBriefs } from "./legacy/briefs.ts";
import { createLegacy, type Legacy } from "./legacy/legacy.ts";
import { createLand, type Land } from "./land/land.ts";
import { indexMaps } from "./maps/index-maps.ts";
import { readMapSource } from "./maps/map-source.ts";
import { createNames } from "./names/names.ts";
import { assertUsableRuleset } from "./ruleset.ts";
import { assertUsable } from "./settings.ts";
import { GENERATOR_VERSION } from "./version.ts";

/**
 * Makes a world and its history. The same settings and ruleset always give exactly the same bytes. It
 * throws a `NotEnoughLandError` if a people has too little good land.
 *
 * With `year`, the bundle shows the world as it stood at the start of that year. The whole history is
 * still simulated, so that everything has the same name as in the finished world.
 */
export function generateWorld(
  settings: Settings,
  ruleset: unknown,
  {
    year,
    onYear,
    deepHistory,
  }: {
    year?: number | undefined;
    onYear?: OnYear;
    /** Facts that are older than the simulation, from a file. */
    deepHistory?: unknown;
  } = {},
): Bundle {
  assertUsable(settings);
  assertUsableRuleset(ruleset);
  if (deepHistory !== undefined) assertUsableDeepHistory(deepHistory, ruleset);
  const { years } = settings;
  if (year !== undefined && !(Number.isInteger(year) && year >= 1 && year <= years)) {
    throw new Error(`The year must be a whole number from 1 to ${years}, but it is ${year}`);
  }
  const streams = new RandomStreams(settings.seed);
  const land = createLand(settings, ruleset, streams);
  assertEnoughLand(ruleset, land.homes);
  const map = createHistoryMap(settings, ruleset, land);
  const shownYear = year ?? years;
  const { shown: history, whole } = simulate(settings, ruleset, map, streams, {
    shownYear,
    onYear,
    ...(deepHistory !== undefined && {
      createPast: (log, findPower) =>
        createPast(settings, deepHistory, land, map, log, findPower, streams),
    }),
  });
  const writer = writeLand(land);
  for (const { info, values } of history.snapshots) writer.addGrid(info, values);
  const derive = (from: History, until: number) =>
    createLegacy(settings.seed, until, ruleset, land, from);
  const legacy = derive(history, shownYear);
  const wholeLegacy = history === whole ? legacy : derive(whole, years);
  writer.addLines("history/events.ndjson", legacy.events);
  const later = findRecorded(whole);
  for (const id of findLeft(wholeLegacy)) later.add(id);
  for (const id of findRecorded(history)) later.delete(id);
  for (const id of findLeft(legacy)) later.delete(id);
  const named = createNames(ruleset, land, whole, wholeLegacy, settings.seed, streams);
  const names = named.at(shownYear).filter(({ id }) => !later.has(id));
  const languages = named.languages.filter(({ culture }) => !later.has(culture));
  const briefs = writeBriefs(settings.seed, shownYear, land, history, legacy, names, ruleset);
  writer.addLines("briefs/accounts.ndjson", briefs.accounts);
  writer.addLines("briefs/artifacts.ndjson", briefs.artifacts);
  writer.addLines("briefs/people.ndjson", briefs.people);
  writer.addLines("briefs/sites.ndjson", briefs.sites);
  writer.addLines("languages/languages.ndjson", languages);
  writer.addLines("legacy/accounts.ndjson", legacy.accounts);
  writer.addLines("legacy/grievances.ndjson", history.grievances);
  writer.addLines("legacy/tales.ndjson", history.tales);
  writer.addLines("names/names.ndjson", names);
  writer.addLines("records/ancient-sites.ndjson", history.ancientSites);
  writer.addLines("records/artifacts.ndjson", legacy.artifacts);
  writer.addLines("records/cultures.ndjson", history.cultures);
  writer.addLines("records/magic.ndjson", history.magic);
  writer.addLines("records/mines.ndjson", history.mines);
  writer.addLines("records/organisations.ndjson", legacy.organisations);
  writer.addLines("records/people.ndjson", legacy.persons);
  writer.addLines("records/powers.ndjson", history.powers);
  writer.addLines("records/realms.ndjson", history.realms);
  writer.addLines("records/religions.ndjson", history.religions);
  writer.addLines("records/roads.ndjson", history.roads);
  writer.addLines("records/routes.ndjson", history.routes);
  writer.addLines("records/settlements.ndjson", history.settlements);
  writer.addLines("records/sites.ndjson", legacy.sites);
  writer.addLines("records/treaties.ndjson", history.treaties);
  writer.addLines("records/wars.ndjson", history.wars);
  const { files, grids } = writer.added;
  const source = readMapSource(files, grids);
  writer.addLines("maps/index.ndjson", indexMaps(settings.seed, source, shownYear));
  return writer.finish(
    settings,
    ruleset,
    GENERATOR_VERSION,
    shownYear < years ? shownYear : undefined,
    deepHistory,
  );
}

/** Everything in a history that has a name. */
function findRecorded({
  settlements,
  cultures,
  religions,
  powers,
  ancientSites,
  realms,
  persons,
  wars,
  artifacts,
}: History): Set<string> {
  return new Set([
    ...[
      ...settlements,
      ...cultures,
      ...religions,
      ...powers.filter(({ religion }) => religion),
      ...ancientSites.filter(({ found }) => found),
      ...realms,
      ...persons,
      ...wars,
      ...artifacts,
    ].map(({ id }) => id),
    ...persons.map(({ family }) => family),
  ]);
}

/** Everything in a legacy that has a name. */
function findLeft({ sites, organisations, accounts }: Legacy): string[] {
  return [...sites, ...organisations, ...accounts].map(({ id }) => id);
}

/** Makes only the land, even if there is too little of it for some peoples. */
export function generateLand(settings: Settings, ruleset: unknown): Bundle {
  assertUsable(settings);
  assertUsableRuleset(ruleset);
  const land = createLand(settings, ruleset, new RandomStreams(settings.seed));
  return writeLand(land).finish(settings, ruleset, GENERATOR_VERSION);
}

function writeLand(land: Land): BundleWriter {
  const writer = new BundleWriter();
  const maps = [
    land.height,
    ...Object.values(land.climate),
    ...Object.values(land.surface),
    ...land.covers,
    ...Object.values(land.areaMaps),
    ...land.homes,
  ];
  for (const { info, values } of maps) writer.addGrid(info, values);
  writer.addLines("land/areas.ndjson", land.areas);
  writer.addLines("land/deposits.ndjson", land.deposits);
  writer.addLines("land/lakes.ndjson", land.lakes);
  writer.addLines("land/places.ndjson", land.places);
  writer.addLines("land/rivers.ndjson", land.rivers);
  return writer;
}
