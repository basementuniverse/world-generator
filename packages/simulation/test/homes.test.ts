import type { Manifest, Ruleset } from "@world-generator/schemas";
import { beforeAll, expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import {
  type Bundle,
  decodeGrid,
  formatJsonLine,
  generateLand,
  generateWorld,
  readLines,
  resolveSettings,
  summariseLand,
  validateBundle,
} from "../src/index.ts";
import { checkRequirements } from "../src/bundle/requirements.ts";

const settings = resolveSettings({ size: { columns: 64, rows: 64 }, terrainSpacing: 2500 });
let bundle: Bundle;
let manifest: Manifest;
beforeAll(() => {
  bundle = generateLand(settings, rulesetFile);
  const result = validateBundle(bundle);
  expect(result.problems).toEqual([]);
  manifest = result.manifest!;
});

test("ordinary worlds have plenty of good land for every people", () => {
  for (const seed of ["2", "3", "4"]) {
    const land = generateLand({ ...settings, seed }, rulesetFile);
    const { peoples } = summariseLand(land, validateBundle(land).manifest!);
    for (const { good, least } of peoples) expect(good).toBeGreaterThan(least * 5);
  }
});

test("a world stops with an explanation if a people has too little good land", () => {
  const demanding = structuredClone(rulesetFile) as Ruleset;
  demanding.peoples[0]!.home.least = 100_000;
  expect(() => generateWorld(settings, demanding)).toThrow(/people "humans", which needs 100000/);
  // The land can still be made, to see what is wrong with it.
  expect(() => generateLand(settings, demanding)).not.toThrow();
});

test("a world has the same land as when only the land is made", () => {
  const world = generateWorld({ ...settings, years: 1 }, rulesetFile);
  for (const [path, bytes] of generateLand({ ...settings, years: 1 }, rulesetFile)) {
    if (path !== "manifest.json") expect(world.get(path), path).toEqual(bytes);
  }
});

test("a summary counts what is in the bundle", () => {
  const { seaShare, highest, counts } = summariseLand(bundle, manifest);
  expect(seaShare).toBeCloseTo(settings.seaShare, 1);
  expect(highest).toBeGreaterThan(500);
  expect(counts["river"]).toBe([...readLines(bundle.get("land/rivers.ndjson")!)].length);
  expect(counts["region"]).toBeGreaterThan(3);
});

/** Changes one line of a file, and gives the problems that this causes. */
function problemsWith(path: string, change: (values: any[]) => void): string {
  const values = [...readLines(bundle.get(path)!)];
  change(values);
  const text = values.map(formatJsonLine).join("\n");
  const changed = new Map(bundle).set(path, new TextEncoder().encode(text));
  return checkRequirements(changed, manifest)
    .map(({ message }) => message)
    .join("\n");
}

test("rivers that break the rules are reported", () => {
  const path = "land/rivers.ndjson";
  expect(problemsWith(path, ([river]) => (river.points[1].height = 9999))).toContain("uphill");
  expect(problemsWith(path, ([river]) => (river.to = { kind: "sea", id: "sea-x" }))).toContain(
    "does not exist",
  );
  expect(
    problemsWith(path, ([a, b]) => {
      a.to = { kind: "river", id: b.id };
      b.to = { kind: "river", id: a.id };
    }),
  ).toContain("never reaches");
});

test("places outside every area are reported", () => {
  const change = (kind: string) =>
    problemsWith("land/areas.ndjson", (areas) => {
      areas.find((area) => area.kind === kind).kind = "other";
    });
  expect(change("continent")).toContain("without a continent, island or sea");
  expect(change("region")).toContain("on land without a region");
});

test("maps of good land have one value for each history cell", () => {
  for (const { id } of rulesetFile.peoples) {
    const info = manifest.grids.find(({ layer }) => layer === `home-${id}`)!;
    const values = decodeGrid(info, bundle.get(info.path)!);
    expect(values).toHaveLength(64 * 64);
    expect(Math.max(...values)).toBeLessThanOrEqual(100);
  }
});
