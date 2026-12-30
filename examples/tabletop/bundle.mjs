// Reads a world bundle. This is all that a program needs to begin with, and it uses nothing else from
// this project.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FORMAT_VERSION = 1;

export function openBundle(folder) {
  const readText = (path) => readFileSync(join(folder, path), "utf8");
  const manifest = JSON.parse(readText("manifest.json"));
  if (manifest.formatVersion !== FORMAT_VERSION) {
    throw new Error(
      `This reads format version ${FORMAT_VERSION}, but the world has ${manifest.formatVersion}.`,
    );
  }

  const files = new Map();
  /** Every line of a file. A bundle of only the land has fewer files. */
  const list = (path) => {
    if (!files.has(path)) {
      if (!manifest.files.some((file) => file.path === path)) {
        throw new Error(`This world has no ${path}. Was only its land made?`);
      }
      const lines = readText(path).split("\n").filter(Boolean);
      files.set(
        path,
        lines.map((line) => JSON.parse(line)),
      );
    }
    return files.get(path);
  };

  const indexes = new Map();
  /** One line of a file, by its id, or by another property such as the subject of a brief. */
  const find = (path, id, property = "id") => {
    const key = `${path} ${property}`;
    if (!indexes.has(key)) {
      indexes.set(key, new Map(list(path).map((line) => [line[property], line])));
    }
    return indexes.get(key).get(id);
  };

  return {
    manifest,
    /** The year that the bundle shows, which is now. */
    now: manifest.year ?? manifest.settings.years,
    ruleset: JSON.parse(readText("ruleset.json")),
    list,
    find,
    nameOf: (id) => find("names/names.ndjson", id)?.name,
    briefOf: (kind, subject) => find(`briefs/${kind}.ndjson`, subject, "subject"),
  };
}
