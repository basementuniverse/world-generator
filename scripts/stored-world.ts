import ruleset from "../rulesets/general-fantasy.json" with { type: "json" };
import { presets } from "../packages/schemas/src/index.ts";
import { type Bundle, generateWorld, resolveSettings } from "../packages/simulation/src/index.ts";

/** The world whose manifest is kept in `tests/stored`. The manifest has a hash of every file. */
export function createStoredBundle(): Bundle {
  return generateWorld(resolveSettings({ seed: "stored", size: presets.small }), ruleset);
}
