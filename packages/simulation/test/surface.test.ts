import type { Ruleset } from "@world-generator/schemas";
import { expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { assertUsableRuleset, RandomStreams, resolveSettings } from "../src/index.ts";
import { createLand } from "../src/land/land.ts";

const ruleset: unknown = rulesetFile;
assertUsableRuleset(ruleset);

/** Makes land from a changed copy of the ruleset. */
function makeLand(seed: string, change: (ruleset: Ruleset) => void = () => {}, columns = 64) {
  const changed = structuredClone(ruleset) as Ruleset;
  change(changed);
  const size = { columns, rows: columns };
  const settings = resolveSettings({ seed, size, terrainSpacing: 1250 });
  return { settings, ...createLand(settings, changed, new RandomStreams(seed)) };
}

const worlds = ["1", "2", "3"].map((seed) => makeLand(seed));

test("every place has a biome that belongs there", () => {
  const places = new Map(ruleset.biomes.map(({ id, on = "land" }) => [id, on]));
  for (const { height, surface } of worlds) {
    const { names } = surface.biome.info;
    const wrong = surface.biome.values.filter(
      (value, i) => (places.get(names![value]!) === "sea") !== height.values[i]! < 0,
    );
    expect(wrong).toHaveLength(0);
  }
});

test("worlds have many biomes, and none takes over the land", () => {
  for (const { height, surface } of worlds) {
    const counts = new Map<number, number>();
    let land = 0;
    surface.biome.values.forEach((biome, i) => {
      if (height.values[i]! < 0) return;
      land++;
      counts.set(biome, (counts.get(biome) ?? 0) + 1);
    });
    const shares = [...counts.values()].map((count) => count / land);
    expect(shares.filter((share) => share > 0.01).length).toBeGreaterThanOrEqual(8);
    expect(Math.max(...shares)).toBeLessThan(0.4);
  }
});

test("soil is better beside rivers", () => {
  for (const { height, surface, rivers } of worlds) {
    const { columns, spacing } = height.info;
    const mean = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const beside = rivers.flatMap(({ points }) =>
      points.map(({ x, y }) => Math.floor(y / spacing) * columns + Math.floor(x / spacing)),
    );
    const land = [...height.values.keys()].filter((i) => height.values[i]! >= 0);
    const soilOf = (samples: number[]) => mean(samples.map((i) => surface.soil.values[i]!));
    expect(soilOf(beside)).toBeGreaterThan(soilOf(land) * 1.1);
  }
});

test("every deposit is on dry land in its own rock, and every kind is somewhere", () => {
  for (const { height, surface, deposits } of worlds) {
    const { columns, spacing } = height.info;
    const { names } = surface.rock.info;
    for (const resource of ruleset.resources) {
      if (resource.kind !== "deposit") continue;
      const own = deposits.filter((deposit) => deposit.resource === resource.id);
      expect(own.length).toBeGreaterThan(0);
      for (const { x, y } of own) {
        const i = Math.floor(y / spacing) * columns + Math.floor(x / spacing);
        expect(height.values[i]).toBeGreaterThanOrEqual(0);
        expect(resource.rocks).toContain(names![surface.rock.values[i]!]);
      }
    }
    expect(new Set(deposits.map(({ id }) => id)).size).toBe(deposits.length);
  }
});

test("a resource is found even in a world without its rock", () => {
  const { deposits } = makeLand(
    "1",
    ({ rocks, resources }) => {
      rocks.unshift({ id: "moon-rock", colour: "#ffffff", when: { height: { min: 100_000 } } });
      for (const resource of resources) {
        if (resource.kind === "deposit") resource.rocks = ["moon-rock"];
      }
    },
    24,
  );
  expect(new Set(deposits.map(({ resource }) => resource)).size).toBe(
    ruleset.resources.filter(({ kind }) => kind === "deposit").length,
  );
});

test("some regions have a resource and others do not", () => {
  for (const { covers } of worlds) {
    const names = covers.map(({ info }) => info.layer);
    expect(names).toEqual(
      ruleset.resources.filter(({ kind }) => kind === "cover").map(({ id }) => `resource-${id}`),
    );
    for (const { values } of covers) {
      expect(Math.max(...values)).toBeLessThanOrEqual(100);
      expect(Math.min(...values)).toBe(0);
    }
    expect(covers.filter(({ values }) => values.some((value) => value > 0)).length).toBeGreaterThan(
      covers.length * 0.7,
    );
  }
});

test("a new resource does not move the others", () => {
  const plain = makeLand("5", undefined, 24);
  const more = makeLand(
    "5",
    (changed) => {
      const [first] = changed.resources;
      changed.resources.unshift({ ...first!, id: "extra" });
    },
    24,
  );
  expect(more.deposits.filter(({ resource }) => resource !== "extra")).toEqual(plain.deposits);
  expect(more.covers).toEqual(plain.covers);
});
