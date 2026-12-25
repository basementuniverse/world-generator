import { Ruleset, type Settings } from "@world-generator/schemas";
import { RandomStreams } from "./basics/random.ts";
import { type Bundle, BundleWriter } from "./bundle/bundle.ts";
import { assertMatches } from "./bundle/check.ts";
import { createLand } from "./land/land.ts";
import { assertUsable } from "./settings.ts";
import { GENERATOR_VERSION } from "./version.ts";

/** Makes a world. The same settings and ruleset always give exactly the same bytes. */
export function generateWorld(settings: Settings, ruleset: Ruleset): Bundle {
  assertUsable(settings);
  assertMatches(Ruleset, ruleset, "The ruleset");

  const streams = new RandomStreams(settings.seed);
  const writer = new BundleWriter();
  const { height, climate, lakes, rivers } = createLand(settings, streams);
  for (const { info, values } of [height, ...Object.values(climate)]) writer.addGrid(info, values);
  writer.addLines("land/lakes.ndjson", lakes);
  writer.addLines("land/rivers.ndjson", rivers);
  return writer.finish(settings, ruleset, GENERATOR_VERSION);
}
