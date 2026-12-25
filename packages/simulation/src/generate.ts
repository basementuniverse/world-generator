import type { Settings } from "@world-generator/schemas";
import { RandomStreams } from "./basics/random.ts";
import { type Bundle, BundleWriter } from "./bundle/bundle.ts";
import { assertUsableRuleset } from "./ruleset.ts";
import { createLand } from "./land/land.ts";
import { assertUsable } from "./settings.ts";
import { GENERATOR_VERSION } from "./version.ts";

/** Makes a world. The same settings and ruleset always give exactly the same bytes. */
export function generateWorld(settings: Settings, ruleset: unknown): Bundle {
  assertUsable(settings);
  assertUsableRuleset(ruleset);

  const streams = new RandomStreams(settings.seed);
  const writer = new BundleWriter();
  const land = createLand(settings, ruleset, streams);
  const maps = [
    land.height,
    ...Object.values(land.climate),
    ...Object.values(land.surface),
    ...land.covers,
    ...Object.values(land.areaMaps),
  ];
  for (const { info, values } of maps) writer.addGrid(info, values);
  writer.addLines("land/areas.ndjson", land.areas);
  writer.addLines("land/deposits.ndjson", land.deposits);
  writer.addLines("land/lakes.ndjson", land.lakes);
  writer.addLines("land/places.ndjson", land.places);
  writer.addLines("land/rivers.ndjson", land.rivers);
  return writer.finish(settings, ruleset, GENERATOR_VERSION);
}
