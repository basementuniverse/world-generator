import type { Settings } from "@world-generator/schemas";
import { RandomStreams } from "./basics/random.ts";
import { type Bundle, BundleWriter } from "./bundle/bundle.ts";
import { assertEnoughLand } from "./land/homes.ts";
import { createLand, type Land } from "./land/land.ts";
import { assertUsableRuleset } from "./ruleset.ts";
import { assertUsable } from "./settings.ts";
import { GENERATOR_VERSION } from "./version.ts";

/**
 * Makes a world. The same settings and ruleset always give exactly the same bytes. It stops with an
 * explanation if a people has too little good land.
 */
export function generateWorld(settings: Settings, ruleset: unknown): Bundle {
  assertUsable(settings);
  assertUsableRuleset(ruleset);
  const land = createLand(settings, ruleset, new RandomStreams(settings.seed));
  assertEnoughLand(ruleset, land.homes);
  return writeLand(land).finish(settings, ruleset, GENERATOR_VERSION);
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
