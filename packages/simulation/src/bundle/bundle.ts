import {
  type BundleFile,
  type DeepHistory,
  FORMAT_VERSION,
  type GridInfo,
  type Manifest,
  type Ruleset,
  type Settings,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { compareText, formatJson, formatNdjson } from "../basics/json.ts";
import { sha256Hex } from "../basics/sha256.ts";
import { encodeText } from "../basics/text.ts";
import { encodeGrid, type GridValues } from "./grid.ts";

export const MANIFEST_PATH = "manifest.json";
export const RULESET_PATH = "ruleset.json";
export const DEEP_HISTORY_PATH = "deep-history.json";

/** The files of a world bundle, by path. It is the same in memory, in a folder and in a browser. */
export type Bundle = Map<string, Uint8Array<ArrayBuffer>>;

/** Two worlds with the same id are the same in every detail. */
export function createWorldId(
  settings: Settings,
  ruleset: Ruleset,
  generatorVersion: string,
  /** The year that it is shown in, unless that is the last one. */
  year?: number,
  /** The facts that are older than the simulation, if it was given any. */
  deepHistory?: DeepHistory,
): string {
  return createId("world", {
    settings,
    ruleset,
    generatorVersion,
    ...(year !== undefined && { year }),
    ...(deepHistory !== undefined && { deepHistory }),
  });
}

/** Collects the files of a bundle, then describes them all in the manifest. */
export class BundleWriter {
  readonly #files: Bundle = new Map();
  readonly #grids: GridInfo[] = [];

  addJson(path: string, value: unknown): void {
    this.#add(path, encodeText(formatJson(value)));
  }

  /** Adds a file with one value on each line. */
  addLines(path: string, values: Iterable<unknown>): void {
    this.#add(path, encodeText(formatNdjson(values)));
  }

  addGrid(info: GridInfo, values: GridValues): void {
    this.#add(info.path, encodeGrid(info, values));
    this.#grids.push(info);
  }

  /** What has been added so far. */
  get added(): { files: Bundle; grids: readonly GridInfo[] } {
    return { files: this.#files, grids: this.#grids };
  }

  finish(
    settings: Settings,
    ruleset: Ruleset,
    generatorVersion: string,
    year?: number,
    deepHistory?: DeepHistory,
  ): Bundle {
    this.addJson(RULESET_PATH, ruleset);
    if (deepHistory) this.addJson(DEEP_HISTORY_PATH, deepHistory);
    const files: BundleFile[] = Array.from(this.#files, ([path, bytes]) => ({
      path,
      bytes: bytes.length,
      sha256: sha256Hex(bytes),
    }));
    const manifest: Manifest = {
      formatVersion: FORMAT_VERSION,
      generatorVersion,
      worldId: createWorldId(settings, ruleset, generatorVersion, year, deepHistory),
      settings,
      ...(year !== undefined && { year }),
      files: files.sort((a, b) => compareText(a.path, b.path)),
      grids: this.#grids.sort((a, b) => compareText(a.path, b.path)),
    };
    this.addJson(MANIFEST_PATH, manifest);
    return this.#files;
  }

  #add(path: string, bytes: Uint8Array<ArrayBuffer>): void {
    if (this.#files.has(path)) throw new Error(`${path} was added to the bundle twice`);
    this.#files.set(path, bytes);
  }
}
