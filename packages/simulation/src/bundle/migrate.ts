import { type BundleFile, FORMAT_VERSION, type Manifest } from "@world-generator/schemas";
import { formatJson, formatNdjson, readLines } from "../basics/json.ts";
import { sha256Hex } from "../basics/sha256.ts";
import { decodeText, encodeText } from "../basics/text.ts";
import { type Bundle, MANIFEST_PATH } from "./bundle.ts";

type Json = any;

/** What a migration can do to a bundle. It never changes the ruleset, which the world id comes from. */
interface Changes {
  /** The version of the generator that made the bundle. */
  generatorVersion: string;
  /** Changes every line of a file. A bundle that holds only land does not have most files. */
  editLines(path: string, edit: (line: Json) => Json): void;
}

/** How to bring a bundle of each format version to the next one. Never remove one of these. */
const migrations: Record<number, (changes: Changes) => void> = {
  0({ generatorVersion, editLines }) {
    if (!generatorVersion.startsWith("0.39.")) {
      throw new Error(
        `This world was made by version ${generatorVersion}, before the format was fixed. Only worlds of version 0.39.0 can be converted, so make it again.`,
      );
    }
    editLines("records/religions.ndjson", ({ god, ...religion }) => ({ ...religion, power: god }));
    const nameEvent = ({ since, ...rest }: Json) => ({ ...rest, event: since });
    editLines("briefs/settlements.ndjson", ({ must, ...brief }) => ({
      ...brief,
      must: { ...must, relations: must.relations.map(nameEvent) },
    }));
    editLines("briefs/communities.ndjson", ({ must, ...brief }) => ({
      ...brief,
      must: { ...must, tensions: must.tensions.map(nameEvent) },
    }));
  },
};

/** The format version of a bundle, or undefined if it has no manifest that says so. */
export function findFormatVersion(bundle: Bundle): number | undefined {
  const bytes = bundle.get(MANIFEST_PATH);
  if (!bytes) return undefined;
  try {
    const version: unknown = JSON.parse(decodeText(bytes))?.formatVersion;
    return typeof version === "number" ? version : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Brings a bundle of an older format version to the present one. It is still the same world, with the
 * same world id. A bundle that already has the present version is returned as it is.
 */
export function migrateBundle(bundle: Bundle): Bundle {
  const from = findFormatVersion(bundle);
  if (from === undefined) throw new Error("This is not a world, because it has no manifest.");
  if (from === FORMAT_VERSION) return bundle;
  if (from > FORMAT_VERSION) throw new Error(`This world ${describeVersion(from)}.`);

  const files: Bundle = new Map(bundle);
  const manifest = JSON.parse(decodeText(files.get(MANIFEST_PATH)!)) as Manifest;
  // The new manifest will describe the files as they are, which must not hide that one was damaged.
  for (const { path, sha256 } of manifest.files) {
    const bytes = files.get(path);
    if (!bytes || sha256Hex(bytes) !== sha256) {
      throw new Error(`${path} is missing, or has changed since the world was made.`);
    }
  }
  const { generatorVersion } = manifest;
  const editLines = (path: string, edit: (line: Json) => Json): void => {
    const bytes = files.get(path);
    if (bytes) files.set(path, encodeText(formatNdjson([...readLines(bytes)].map(edit))));
  };
  for (let version = from; version < FORMAT_VERSION; version++) {
    migrations[version]!({ generatorVersion, editLines });
  }
  const described = manifest.files.map(({ path }): BundleFile => {
    const bytes = files.get(path)!;
    return { path, bytes: bytes.length, sha256: sha256Hex(bytes) };
  });
  files.set(
    MANIFEST_PATH,
    encodeText(formatJson({ ...manifest, formatVersion: FORMAT_VERSION, files: described })),
  );
  return files;
}

/** Says what to do about a bundle with another format version. */
export function describeVersion(version: unknown): string {
  return typeof version === "number" && version < FORMAT_VERSION
    ? `uses format version ${version}, and this program reads ${FORMAT_VERSION}. Convert it with worldgen migrate`
    : `uses format version ${version}, but this program only reads up to ${FORMAT_VERSION}. Use a newer version of the world generator`;
}
