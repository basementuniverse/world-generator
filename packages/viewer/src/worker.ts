// Makes and checks worlds away from the page, so that the page never freezes.
import type { SettingsFile } from "@world-generator/schemas";
import {
  type Bundle,
  generateWorld,
  resolveSettings,
  validateBundle,
  type ValidationResult,
} from "@world-generator/simulation";
import ruleset from "../../../rulesets/general-fantasy.json";

export type Request = { settings: SettingsFile } | { files: Bundle };
export type Reply = ({ bundle: Bundle } & ValidationResult) | { error: string };

addEventListener("message", ({ data }: MessageEvent<Request>) => {
  let reply: Reply;
  try {
    const bundle =
      "files" in data ? data.files : generateWorld(resolveSettings(data.settings), ruleset);
    reply = { bundle, ...validateBundle(bundle) };
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) };
  }
  postMessage(reply);
});
