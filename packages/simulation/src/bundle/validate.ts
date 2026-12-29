import {
  bundleFileSchemas,
  bundleLineSchemas,
  type DeepHistory,
  FORMAT_VERSION,
  Manifest,
  Ruleset,
} from "@world-generator/schemas";
import { sha256Hex } from "../basics/sha256.ts";
import { readLines } from "../basics/json.ts";
import { decodeText } from "../basics/text.ts";
import {
  type Bundle,
  createWorldId,
  DEEP_HISTORY_PATH,
  MANIFEST_PATH,
  RULESET_PATH,
} from "./bundle.ts";
import { findMismatches } from "./check.ts";
import { checkRequirements } from "./requirements.ts";
import { gridBytes } from "./grid.ts";

export interface Problem {
  path: string;
  message: string;
}

export interface ValidationResult {
  /** Present when the manifest could be read, even if the bundle has other problems. */
  manifest?: Manifest;
  problems: Problem[];
}

/** Checks a bundle against its schemas, its own manifest and the specification, and lists everything that is wrong. */
export function validateBundle(bundle: Bundle): ValidationResult {
  const problems: Problem[] = [];
  const report = (path: string, message: string) => void problems.push({ path, message });

  /** Reads a JSON file and checks it against its schema. Undefined if either step fails. */
  const readJson = (path: string): unknown => {
    const bytes = bundle.get(path);
    if (!bytes) return undefined;
    let value: unknown;
    try {
      value = JSON.parse(decodeText(bytes));
    } catch {
      report(path, "is not valid JSON");
      return undefined;
    }
    // A different format version explains any mismatch better than a list of properties.
    const version = path === MANIFEST_PATH ? formatVersionOf(value) : undefined;
    if (version !== undefined && version !== FORMAT_VERSION) {
      report(path, `uses format version ${version}, but this program reads ${FORMAT_VERSION}`);
      return undefined;
    }
    const schema = Object.hasOwn(bundleFileSchemas, path) ? bundleFileSchemas[path] : undefined;
    if (!schema) {
      report(path, "has no schema");
      return undefined;
    }
    const mismatches = findMismatches(schema, value);
    for (const mismatch of mismatches) report(path, mismatch);
    return mismatches.length === 0 ? value : undefined;
  };

  const checkLines = (path: string): void => {
    const bytes = bundle.get(path);
    if (!bytes) return;
    const schema = Object.hasOwn(bundleLineSchemas, path) ? bundleLineSchemas[path] : undefined;
    if (!schema) return report(path, "has no schema");
    let line = 0;
    try {
      for (const value of readLines(bytes)) {
        line++;
        for (const mismatch of findMismatches(schema, value)) {
          report(path, `line ${line}: ${mismatch}`);
        }
      }
    } catch {
      report(path, `line ${line + 1} is not valid JSON`);
    }
  };

  if (!bundle.has(MANIFEST_PATH)) {
    report(MANIFEST_PATH, "is missing");
    return { problems };
  }
  const manifest = readJson(MANIFEST_PATH) as Manifest | undefined;
  if (!manifest) return { problems };

  const listed = new Set<string>([MANIFEST_PATH]);
  for (const file of manifest.files) {
    if (listed.has(file.path)) {
      report(file.path, "is listed twice in the manifest");
      continue;
    }
    listed.add(file.path);
    const bytes = bundle.get(file.path);
    if (!bytes) report(file.path, "is missing");
    else if (bytes.length !== file.bytes) {
      report(file.path, `has ${bytes.length} bytes, but the manifest says ${file.bytes}`);
    } else if (sha256Hex(bytes) !== file.sha256) {
      report(file.path, "has changed since the bundle was made");
    }
    if (file.path.endsWith(".json") && ![RULESET_PATH, DEEP_HISTORY_PATH].includes(file.path))
      readJson(file.path);
    if (file.path.endsWith(".ndjson")) checkLines(file.path);
  }
  for (const path of bundle.keys()) {
    if (!listed.has(path)) report(path, "is not listed in the manifest");
  }

  const mapped = new Set<string>();
  for (const grid of manifest.grids) {
    if (mapped.has(grid.path)) report(grid.path, "is described twice in the manifest");
    mapped.add(grid.path);
    if (!listed.has(grid.path))
      report(grid.path, "is a map, but the manifest does not list its file");
    const bytes = bundle.get(grid.path);
    if (bytes && bytes.length !== gridBytes(grid)) {
      report(grid.path, `has ${bytes.length} bytes, but its map needs ${gridBytes(grid)}`);
    }
  }

  if (!listed.has(RULESET_PATH)) report(RULESET_PATH, "is not listed in the manifest");
  const ruleset = readJson(RULESET_PATH) as Ruleset | undefined;
  const deepHistory = readJson(DEEP_HISTORY_PATH) as DeepHistory | undefined;
  const { settings, generatorVersion, year, worldId } = manifest;
  if (
    ruleset &&
    worldId !== createWorldId(settings, ruleset, generatorVersion, year, deepHistory)
  ) {
    report(
      MANIFEST_PATH,
      "has a world id that does not match its settings, ruleset, deep history and version",
    );
  }
  // The files can only be compared with each other once each is right by itself.
  if (problems.length === 0) problems.push(...checkRequirements(bundle, manifest));
  return { manifest, problems };
}

function formatVersionOf(value: unknown): unknown {
  return typeof value === "object" && value !== null && "formatVersion" in value
    ? value.formatVersion
    : undefined;
}
