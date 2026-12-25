import { type GridInfo, numberTypes, presets } from "@world-generator/schemas";
import { expect, test } from "vitest";
import ruleset from "../../../rulesets/general-fantasy.json" with { type: "json" };
import {
  type Bundle,
  decodeGrid,
  decodeText,
  encodeGrid,
  encodeText,
  formatJson,
  generateWorld,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";

const tiny = resolveSettings({
  seed: "tiny",
  size: { columns: 12, rows: 8 },
  terrainSpacing: 2000,
});

function problemsAfter(change: (bundle: Bundle) => void): string[] {
  const bundle = generateWorld(tiny, ruleset);
  change(bundle);
  return validateBundle(bundle).problems.map(({ path, message }) => `${path} ${message}`);
}

function editManifest(bundle: Bundle, edit: (manifest: any) => void): void {
  const manifest = JSON.parse(decodeText(bundle.get("manifest.json")!));
  edit(manifest);
  bundle.set("manifest.json", encodeText(formatJson(manifest)));
}

test("a new bundle is valid", () => {
  expect(problemsAfter(() => {})).toEqual([]);
});

test("the same inputs give the same bundle, and a different seed does not", () => {
  expect(generateWorld(tiny, ruleset)).toEqual(generateWorld(tiny, ruleset));
  const other = generateWorld({ ...tiny, seed: "other" }, ruleset);
  expect(other.get("land/height.bin")).not.toEqual(
    generateWorld(tiny, ruleset).get("land/height.bin"),
  );
});

test("validation finds damaged bundles", () => {
  expect(problemsAfter((b) => b.delete("manifest.json"))).toEqual(["manifest.json is missing"]);
  expect(problemsAfter((b) => b.set("manifest.json", encodeText("{")))).toEqual([
    "manifest.json is not valid JSON",
  ]);
  expect(problemsAfter((b) => b.delete("land/height.bin"))).toEqual(["land/height.bin is missing"]);
  expect(problemsAfter((b) => b.get("land/height.bin")![0]!++)).toEqual([
    "land/height.bin has changed since the bundle was made",
  ]);
  expect(problemsAfter((b) => b.set("notes.txt", encodeText("hello")))).toEqual([
    "notes.txt is not listed in the manifest",
  ]);
  expect(problemsAfter((b) => editManifest(b, (m) => (m.grids[0].columns = 5)))).toEqual([
    expect.stringContaining("but its map needs"),
  ]);
  expect(problemsAfter((b) => editManifest(b, (m) => (m.settings.seed = "changed")))).toEqual([
    expect.stringContaining("world id"),
  ]);
  expect(problemsAfter((b) => editManifest(b, (m) => (m.formatVersion = 99)))).toEqual([
    "manifest.json uses format version 99, but this program reads 0",
  ]);
  expect(problemsAfter((b) => editManifest(b, (m) => (m.files[0].path = "../secrets")))).toEqual([
    expect.stringContaining("files.0.path"),
  ]);
});

test("unknown properties in a manifest are allowed, so that later versions can add them", () => {
  expect(problemsAfter((b) => editManifest(b, (m) => (m.added = true)))).toEqual([]);
});

test("settings are checked, with defaults for anything left out", () => {
  expect(resolveSettings({}).size).toEqual(presets.standard);
  expect(() => resolveSettings({ seeed: "1" })).toThrow("seeed");
  const manyMistakes = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`x${i}`, i]));
  expect(() => resolveSettings(manyMistakes)).toThrow("x0 is not a known property");
  expect(() => resolveSettings({ seaShare: 2 })).toThrow("seaShare must be");
  expect(() => resolveSettings([])).toThrow();
  expect(() => resolveSettings({ terrainSpacing: 999 })).toThrow("divide");
  expect(() => resolveSettings({ terrainSpacing: 10 })).toThrow("too large");
});

test("maps keep their values, in little-endian order", () => {
  const info = (numberType: GridInfo["numberType"]): GridInfo => ({
    path: "test.bin",
    layer: "test",
    meaning: "Test",
    numberType,
    columns: 2,
    rows: 1,
    spacing: 1,
    origin: { x: 0, y: 0 },
  });
  expect([...encodeGrid(info("uint16"), new Uint16Array([1, 0x1234]))]).toEqual([1, 0, 0x34, 0x12]);

  const values = new Float32Array([-1.5, 3000.25]);
  // An odd offset, as when a file is part of a larger one.
  const shifted = new Uint8Array(9);
  shifted.set(encodeGrid(info("float32"), values), 1);
  expect(decodeGrid(info("float32"), shifted.subarray(1))).toEqual(values);

  expect(() => encodeGrid(info("uint8"), values)).toThrow("uint8");
  expect(() => encodeGrid(info("float32"), new Float32Array(3))).toThrow("3 values");
  expect(() => decodeGrid(info("int32"), new Uint8Array(3))).toThrow("3 bytes");
  expect(Object.keys(numberTypes)).toHaveLength(6);
});

test("sea surrounds the land and covers the requested share", () => {
  const bundle = generateWorld(tiny, ruleset);
  const { manifest } = validateBundle(bundle);
  const grid = manifest!.grids[0]!;
  const height = decodeGrid(grid, bundle.get(grid.path)!);
  const { columns, rows } = grid;
  height.forEach((value, i) => {
    const column = i % columns;
    const row = Math.floor(i / columns);
    const edge = column === 0 || row === 0 || column === columns - 1 || row === rows - 1;
    if (edge) expect(value).toBeLessThan(0);
  });
  const sea = Array.from(height).filter((value) => value < 0).length;
  expect(sea / height.length).toBeCloseTo(tiny.seaShare, 2);
});
