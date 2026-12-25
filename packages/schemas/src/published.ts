import type { TSchema } from "typebox";
import { Manifest } from "./manifest.ts";
import { Ruleset } from "./ruleset.ts";
import { SettingsFile } from "./settings.ts";

/** The schemas written to `schemas/`, by file name. */
export const publishedSchemas: Record<string, TSchema> = {
  "manifest.schema.json": Manifest,
  "ruleset.schema.json": Ruleset,
  "settings.schema.json": SettingsFile,
};

/** The schema that each JSON file in a bundle follows, by path. */
export const bundleFileSchemas: Record<string, TSchema> = {
  "manifest.json": Manifest,
  "ruleset.json": Ruleset,
};
