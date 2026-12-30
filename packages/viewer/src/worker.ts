// Makes and checks worlds away from the page, so that the page never freezes.
import type { SettingsFile } from "@world-generator/schemas";
import {
  type Bundle,
  generateLand,
  generateWorld,
  migrateBundle,
  NotEnoughLandError,
  resolveSettings,
  validateBundle,
  type ValidationResult,
} from "@world-generator/simulation";
import generalFantasy from "../../../deep-histories/general-fantasy.json";
import ruleset from "../../../rulesets/general-fantasy.json";

/** The deep histories that can be chosen, by the values of the list on the page. */
const deepHistories: Record<string, unknown> = { "general-fantasy": generalFantasy };

export type Request = { settings: SettingsFile; deepHistory: string } | { files: Bundle };
export type Reply =
  { progress: string } | ({ bundle: Bundle } & ValidationResult) | { error: string };

addEventListener("message", ({ data }: MessageEvent<Request>) => {
  let reply: Reply;
  try {
    reply =
      "files" in data
        ? check(migrateBundle(data.files))
        : generate(data.settings, data.deepHistory);
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) };
  }
  postMessage(reply);
});

function check(bundle: Bundle) {
  return { bundle, ...validateBundle(bundle) };
}

function generate(file: SettingsFile, deepHistory: string): Reply {
  const settings = resolveSettings(file);
  try {
    return check(
      generateWorld(settings, ruleset, {
        deepHistory: deepHistories[deepHistory],
        onYear: (year, years) => {
          if (year % 10 !== 0) return;
          const progress: Reply = { progress: `Simulating year ${year} of ${years}…` };
          postMessage(progress);
        },
      }),
    );
  } catch (error) {
    if (!(error instanceof NotEnoughLandError)) throw error;
    // The land can still be looked at, to see what is wrong with it.
    const land = check(generateLand(settings, ruleset));
    return { ...land, problems: [{ path: "This is only land.", message: error.message }] };
  }
}
