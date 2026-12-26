import type { Settings } from "@world-generator/schemas";
import { RandomStreams } from "./basics/random.ts";
import { type Bundle, BundleWriter } from "./bundle/bundle.ts";
import { assertEnoughLand } from "./land/homes.ts";
import { createHistoryMap } from "./history/history-map.ts";
import { type OnYear, simulate } from "./history/history.ts";
import { createLand, type Land } from "./land/land.ts";
import { createNames } from "./names/names.ts";
import { assertUsableRuleset } from "./ruleset.ts";
import { assertUsable } from "./settings.ts";
import { GENERATOR_VERSION } from "./version.ts";

/**
 * Makes a world and its history. The same settings and ruleset always give exactly the same bytes. It
 * throws a `NotEnoughLandError` if a people has too little good land.
 */
export function generateWorld(settings: Settings, ruleset: unknown, onYear?: OnYear): Bundle {
  assertUsable(settings);
  assertUsableRuleset(ruleset);
  const streams = new RandomStreams(settings.seed);
  const land = createLand(settings, ruleset, streams);
  assertEnoughLand(ruleset, land.homes);
  const map = createHistoryMap(settings, ruleset, land);
  const history = simulate(settings, ruleset, map, streams, onYear);
  const writer = writeLand(land);
  for (const { info, values } of history.snapshots) writer.addGrid(info, values);
  writer.addLines("history/events.ndjson", history.events);
  const names = createNames(ruleset, land, history, streams);
  writer.addLines("legacy/grievances.ndjson", history.grievances);
  writer.addLines("names/names.ndjson", names);
  writer.addLines("records/people.ndjson", history.persons);
  writer.addLines("records/realms.ndjson", history.realms);
  writer.addLines("records/roads.ndjson", history.roads);
  writer.addLines("records/routes.ndjson", history.routes);
  writer.addLines("records/settlements.ndjson", history.settlements);
  writer.addLines("records/treaties.ndjson", history.treaties);
  writer.addLines("records/wars.ndjson", history.wars);
  return writer.finish(settings, ruleset, GENERATOR_VERSION);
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
