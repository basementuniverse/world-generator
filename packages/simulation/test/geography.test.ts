import type { Area, SettingsFile } from "@world-generator/schemas";
import { expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { assertUsableRuleset, RandomStreams, resolveSettings } from "../src/index.ts";
import { createLand } from "../src/land/land.ts";
import { type Ring, simplify, traceOutlines } from "../src/land/outline.ts";
import { findParts, joinSmall, spread } from "../src/land/partition.ts";

const ruleset: unknown = rulesetFile;
assertUsableRuleset(ruleset);

const files: Record<string, SettingsFile> = {
  "seed 1": { seed: "1", size: { columns: 64, rows: 64 }, terrainSpacing: 1250 },
  "seed 2": { seed: "2", size: { columns: 64, rows: 64 }, terrainSpacing: 1250 },
  "a map that does not divide evenly": {
    seed: "3",
    size: { columns: 33, rows: 27 },
    terrainSpacing: 2000,
  },
  "a small island": {
    seed: "4",
    size: { columns: 20, rows: 20 },
    cellSize: 1000,
    terrainSpacing: 250,
  },
};
const worlds = Object.entries(files).map(([name, file]) => {
  const settings = resolveSettings(file);
  return { name, ...createLand(settings, ruleset as never, new RandomStreams(settings.seed)) };
});

test.each(worlds)("every place is in the areas that it should be: $name", (world) => {
  const { height, areas, areaMaps } = world;
  const wrong = [...height.values.keys()].filter((i) => {
    const mass = areas[areaMaps.landmass.values[i]! - 1]?.kind;
    const region = areaMaps.region.values[i]!;
    if (height.values[i]! < 0) return mass !== "sea" || region !== 0;
    const isLand = mass === "continent" || mass === "island";
    return !isLand || areas[region - 1]?.kind !== "region";
  });
  expect(wrong).toHaveLength(0);
});

test.each(worlds)("the areas agree with each other: $name", ({ areas, areaMaps, rivers }) => {
  const byId = new Map(areas.map((area) => [area.id, area]));
  expect(byId.size).toBe(areas.length);
  expect(areas.filter(({ kind }) => kind === "continent").length).toBeGreaterThan(0);
  const { columns, spacing } = areaMaps.region.info;
  for (const { kind, centre, within, river, area } of areas) {
    expect(area).toBeGreaterThan(0);
    const i = Math.floor(centre.y / spacing) * columns + Math.floor(centre.x / spacing);
    const map = kind === "region" ? areaMaps.region : areaMaps.landmass;
    if (["region", "continent", "island", "sea"].includes(kind)) {
      expect(areas[map.values[i]! - 1]!.centre).toEqual(centre);
    }
    if (within !== undefined) expect(["continent", "island"]).toContain(byId.get(within)?.kind);
    if (kind === "river-basin") expect(rivers.map(({ id }) => id)).toContain(river);
  }
  for (const { to } of rivers) if (to.kind === "sea") expect(byId.get(to.id)?.kind).toBe("sea");
});

test("outlines enclose about the same area as the maps", () => {
  const enclosed = (rings: readonly Ring[]) =>
    rings.reduce((sum, ring) => {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]!;
        sum += (a.x * b.y - b.x * a.y) / 2;
      });
      return sum;
    }, 0);
  const large = worlds.flatMap(({ areas }) => areas).filter(({ area }) => area > 3e9);
  const isOff = ({ area, outline }: Area) => Math.abs(enclosed(outline) / area - 1) > 0.05;
  expect(large.length).toBeGreaterThan(20);
  expect(large.filter(isOff)).toEqual([]);
});

test("natural areas follow the ruleset", () => {
  const kinds = new Set(ruleset.biomes.flatMap(({ area }) => area ?? []));
  const usual = ["continent", "island", "sea", "region", "mountain-range", "river-basin"];
  const found = new Set(worlds.flatMap(({ areas }) => areas.map(({ kind }) => kind)));
  for (const kind of found) expect([...kinds, ...usual]).toContain(kind);
  expect([...kinds].some((kind) => found.has(kind))).toBe(true);
});

test("useful places are where they should be", () => {
  const kinds = new Set<string>();
  for (const { places, areas, areaMaps, height, rivers } of worlds) {
    const { columns, spacing } = height.info;
    expect(new Set(places.map(({ id }) => id)).size).toBe(places.length);
    for (const place of places) {
      kinds.add(place.kind);
      const i = Math.floor(place.y / spacing) * columns + Math.floor(place.x / spacing);
      expect(height.values[i]).toBeGreaterThanOrEqual(0);
      expect(areas[areaMaps.region.values[i]! - 1]!.id).toBe(place.region);
      const river = rivers.find(({ id }) => id === place.river);
      if (["ford", "river-mouth", "confluence"].includes(place.kind)) {
        expect(river?.points.some(({ x, y }) => x === place.x && y === place.y)).toBe(true);
      }
      if (place.kind === "harbour") {
        const beside = [i - 1, i + 1, i - columns, i + columns];
        expect(beside.some((next) => height.values[next]! < 0)).toBe(true);
      }
    }
  }
  expect([...kinds].sort()).toEqual(
    ["confluence", "ford", "harbour", "hill", "pass", "river-mouth"].sort(),
  );
});

test("borders form where travel is hard", () => {
  // Two starts on one line, with a wall that is nearer to the first.
  const { owner, distance } = spread([0, 9], 10, 10, (_, to) => (to === 3 ? 20 : 1));
  expect([owner[2], owner[4]]).toEqual([0, 1]);
  expect(distance[4]).toBe(5);
});

test("small groups join their neighbour with the longest border", () => {
  const groups = Int32Array.from([0, 0, 0, 0, 0, 2, 1, 1, 0, 1, 1, 1]);
  joinSmall(groups, 3, 4, () => true, 2);
  expect([...groups]).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 1]);
});

test("parts that touch only at a corner can be joined or separate", () => {
  const kinds = Int32Array.from([0, -1, -1, 0]);
  expect(findParts(kinds, 2, true).sizes).toEqual([2]);
  expect(findParts(kinds, 2, false).sizes).toEqual([1, 1]);
});

test("outlines reach the edges of the map and leave out small steps", () => {
  const [left, right] = traceOutlines(Int32Array.from([0, 1, 0, 1]), 2, 2, 10);
  expect(left).toHaveLength(1);
  expect(left![0]).toHaveLength(4);
  expect(Math.max(...right![0]!.map(({ x }) => x))).toBe(20);

  const stairs: Ring = [{ x: 0, y: 0 }];
  for (let n = 1; n <= 20; n++) stairs.push({ x: n, y: n - 1 }, { x: n, y: n });
  stairs.push({ x: 0, y: 20 });
  expect(simplify(stairs, 1).length).toBeLessThan(6);
});
