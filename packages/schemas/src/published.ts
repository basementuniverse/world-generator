import type { TSchema } from "typebox";
import { Lake, River } from "./land.ts";
import { Manifest } from "./manifest.ts";
import { Ruleset } from "./ruleset.ts";
import { SettingsFile } from "./settings.ts";

/** The schemas written to `schemas/`, by file name. */
export const publishedSchemas: Record<string, TSchema> = {
  "lake.schema.json": Lake,
  "manifest.schema.json": Manifest,
  "river.schema.json": River,
  "ruleset.schema.json": Ruleset,
  "settings.schema.json": SettingsFile,
};

/** The schema that each JSON file in a bundle follows, by path. */
export const bundleFileSchemas: Record<string, TSchema> = {
  "manifest.json": Manifest,
  "ruleset.json": Ruleset,
};

/** The schema that each line follows, for files in a bundle that hold one JSON value per line. */
export const bundleLineSchemas: Record<string, TSchema> = {
  "land/lakes.ndjson": Lake,
  "land/rivers.ndjson": River,
};
