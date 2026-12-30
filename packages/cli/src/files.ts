import { mkdir, readdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import {
  type Bundle,
  MANIFEST_PATH,
  migrateBundle,
  validateBundle,
} from "@world-generator/simulation";

/** Reads every file in a folder. Paths use forward slashes on every system. */
export async function readBundle(folder: string): Promise<Bundle> {
  const bundle: Bundle = new Map();
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    const file = join(entry.parentPath, entry.name);
    bundle.set(relative(folder, file).split(sep).join("/"), new Uint8Array(await readFile(file)));
  }
  return bundle;
}

/**
 * Writes a bundle to a folder. A folder that already has something in it is an error, unless
 * `replace` is set and it holds an earlier bundle and nothing else.
 */
export async function writeBundle(folder: string, bundle: Bundle, replace: boolean): Promise<void> {
  await mkdir(folder, { recursive: true });
  if ((await readdir(folder)).length > 0) {
    if (!replace) {
      throw new Error(`${folder} is not empty. Use --replace to replace the world in it.`);
    }
    await removeBundle(folder);
  }
  for (const [path, bytes] of bundle) {
    const file = join(folder, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
}

async function removeBundle(folder: string): Promise<void> {
  const old = await readBundle(folder);
  const { manifest } = validateBundle(asPresent(old));
  if (!manifest) throw new Error(`${folder} does not hold a world that can be replaced.`);
  const known = new Set([MANIFEST_PATH, ...manifest.files.map((file) => file.path)]);
  const others = [...old.keys()].filter((path) => !known.has(path));
  if (others.length > 0) {
    throw new Error(`${folder} also holds other files, such as ${others[0]}. Nothing was changed.`);
  }

  // The manifest goes last, so that an interrupted removal can be repeated.
  const files = [...old.keys()].filter((path) => path !== MANIFEST_PATH);
  for (const path of files) await rm(join(folder, path));
  const folders = (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort((a, b) => b.length - a.length);
  for (const path of folders) await rmdir(path);
  await rm(join(folder, MANIFEST_PATH));
}

/** A world of an older format as it would be now, or as it is if it cannot be converted. */
function asPresent(bundle: Bundle): Bundle {
  try {
    return migrateBundle(bundle);
  } catch {
    return bundle;
  }
}

export async function readJson(file: string): Promise<unknown> {
  const text = await readFile(file, "utf8");
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${(error as Error).message}`);
  }
}
