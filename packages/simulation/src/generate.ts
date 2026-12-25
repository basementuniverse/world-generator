import { Ruleset, type Settings } from "@world-generator/schemas";
import { RandomStreams } from "./basics/random.ts";
import { type Bundle, BundleWriter } from "./bundle/bundle.ts";
import { assertMatches } from "./bundle/check.ts";
import { createClimate } from "./land/climate.ts";
import { createHeight } from "./land/height.ts";
import { assertUsable } from "./settings.ts";
import { GENERATOR_VERSION } from "./version.ts";

/** Makes a world. The same settings and ruleset always give exactly the same bytes. */
export function generateWorld(settings: Settings, ruleset: Ruleset): Bundle {
  assertUsable(settings);
  assertMatches(Ruleset, ruleset, "The ruleset");

  const streams = new RandomStreams(settings.seed);
  const writer = new BundleWriter();
  const height = createHeight(settings, streams);
  writer.addGrid(height.info, height.values);
  const climate = createClimate(settings, streams, height.info, height.values);
  for (const { info, values } of Object.values(climate)) writer.addGrid(info, values);
  return writer.finish(settings, ruleset, GENERATOR_VERSION);
}
