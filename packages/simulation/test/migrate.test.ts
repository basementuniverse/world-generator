import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { bundleLineSchemas, FORMAT_VERSION, type Manifest } from "@world-generator/schemas";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import {
  type Bundle,
  decodeText,
  encodeText,
  findFormatVersion,
  formatJson,
  migrateBundle,
  readLines,
  validateBundle,
} from "../src/index.ts";

const samples = new URL("../../../tests/samples/", import.meta.url);

function readSample(version: number): Bundle {
  const folder = fileURLToPath(new URL(`format-${version}/`, samples));
  return new Map(
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        const name = relative(folder, path).split(sep).join("/");
        return [name, new Uint8Array(readFileSync(path))];
      }),
  );
}

const manifestOf = (bundle: Bundle) =>
  JSON.parse(decodeText(bundle.get("manifest.json")!)) as Manifest;

test("there is a sample of every format version", () => {
  const versions = Array.from({ length: FORMAT_VERSION + 1 }, (_, version) => version);
  for (const version of versions) {
    expect(findFormatVersion(readSample(version)), `format ${version}`).toBe(version);
  }
});

// If this fails, the change to the format is a breaking one. Section 9.4 of the specification says
// what to do then. The samples themselves never change.
describe.each(Array.from({ length: FORMAT_VERSION + 1 }, (_, version) => version))(
  "the sample of format version %i",
  (version) => {
    const old = readSample(version);
    const bundle = migrateBundle(old);

    test("is valid now", () => {
      expect(validateBundle(bundle).problems).toEqual([]);
    });

    test("is still the same world", () => {
      const { formatVersion, files, ...before } = manifestOf(old);
      const { formatVersion: now, files: _, ...after } = manifestOf(bundle);
      expect(formatVersion).toBe(version);
      expect(now).toBe(FORMAT_VERSION);
      expect(after).toEqual(before);
      expect([...bundle.keys()]).toEqual([...old.keys()]);
    });
  },
);

test("a converted world is the same as one that was made in the next format", () => {
  const converted = migrateBundle(readSample(0));
  const made = readSample(1);
  for (const [path, bytes] of made) {
    if (path === "manifest.json") continue;
    expect(Buffer.compare(converted.get(path)!, bytes), path).toBe(0);
  }
  expect(converted.size).toBe(made.size);
});

test("a world that already has the present format is left as it is", () => {
  const sample = readSample(FORMAT_VERSION);
  expect(migrateBundle(sample)).toBe(sample);
});

test("some worlds cannot be converted", () => {
  const convertAfter = (change: (bundle: Bundle) => void) => () => {
    const bundle = readSample(0);
    change(bundle);
    return migrateBundle(bundle);
  };
  const edit = (change: Partial<Manifest>) => (bundle: Bundle) =>
    void bundle.set("manifest.json", encodeText(formatJson({ ...manifestOf(bundle), ...change })));
  expect(convertAfter((bundle) => bundle.delete("manifest.json"))).toThrow("no manifest");
  expect(convertAfter(edit({ formatVersion: 99 }))).toThrow("Use a newer version");
  expect(convertAfter(edit({ generatorVersion: "0.24.0" }))).toThrow("make it again");
  expect(convertAfter((bundle) => bundle.set("land/height.bin", new Uint8Array(4)))).toThrow(
    "land/height.bin is missing, or has changed",
  );
  expect(validateBundle(readSample(0)).problems).toEqual([
    { path: "manifest.json", message: expect.stringContaining("worldgen migrate") },
  ]);
});

// Another program has copies of the published schemas, and may be older than the generator.
test("a bundle can have words and properties that a program does not know yet", () => {
  const ajv = new Ajv2020();
  const compile = (name: string) =>
    ajv.compile(JSON.parse(readFileSync(new URL(`../../schemas/${name}`, samples), "utf8")));
  const sample = readSample(FORMAT_VERSION);
  const read = (path: string) => JSON.parse(decodeText(sample.get(path)!));

  const ruleset = read("ruleset.json");
  const newer = structuredClone(ruleset);
  newer.moods = ["hopeful"];
  newer.sites[0].purpose = "lighthouse";
  expect(compile("bundle-ruleset.schema.json")(newer)).toBe(true);
  // Whoever writes a ruleset does want to hear about a mistake.
  expect(compile("ruleset.schema.json")(ruleset)).toBe(true);
  expect(compile("ruleset.schema.json")(newer)).toBe(false);

  const manifest = read("manifest.json");
  manifest.settings.climate = "ice";
  expect(compile("manifest.schema.json")(manifest)).toBe(true);

  const [hook] = [...readLines(sample.get("legacy/hooks.ndjson")!)] as [Record<string, unknown>];
  expect(compile("hook.schema.json")({ ...hook, kind: "new-kind", outcomes: [] })).toBe(true);
  expect(compile("hook.schema.json")({ ...hook, kind: 5 })).toBe(false);
});

test("the sample has something in almost every file", () => {
  const sample = readSample(FORMAT_VERSION);
  const empty = Object.keys(bundleLineSchemas).filter((path) => !sample.get(path)?.length);
  expect(empty).toEqual(["land/lakes.ndjson"]);
});
