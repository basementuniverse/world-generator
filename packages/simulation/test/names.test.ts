import type { NamedThing, Settlement } from "@world-generator/schemas";
import { expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { generateWorld, Random, readLines, resolveSettings } from "../src/index.ts";
import { createName } from "../src/names/names.ts";

const style = {
  stems: ["Ash", "Mill"],
  forms: { settlement: ["{}ham"], harbour: ["{}haven"], renewed: ["New {}"], other: ["{}"] },
  persons: { female: ["Una"], male: ["Bo"] },
};
const name = (kinds: string[], taken: string[] = [], base?: string) =>
  createName(style, kinds, new Set(taken), new Random("names"), base);

test("names follow the kind of thing, and are never used twice", () => {
  expect(["Asham", "Millham"]).toContain(name(["settlement"]));
  expect(name(["settlement"], ["Asham"])).toBe("Millham");
  expect(["Ash", "Mill"]).toContain(name(["volcano"]));
  // Longer names are made when the simple ones run out.
  const longer = name(["settlement"], ["Asham", "Millham"]);
  expect(longer).toMatch(/^(Ash|Mill)[a-z]+ham$/);
});

test("a settlement on a ruin takes its name, but only once", () => {
  expect(name(["settlement"], ["Asham"], "Asham")).toBe("New Asham");
  expect(name(["settlement"], ["Asham", "New Asham"], "New Asham")).toBe("Millham");
});

test("a world has a name for every settlement, from every people", () => {
  const settings = resolveSettings({
    size: { columns: 64, rows: 64 },
    terrainSpacing: 2500,
    years: 120,
  });
  const read = <T>(path: string) =>
    [...readLines(generateWorld(settings, rulesetFile).get(path)!)] as T[];
  const names = read<NamedThing>("names/names.ndjson");
  const byId = new Map(names.map((named) => [named.id, named]));
  const settlements = read<Settlement>("records/settlements.ndjson");
  expect(settlements.length).toBeGreaterThan(5);
  for (const { id } of settlements) expect(byId.has(id)).toBe(true);
  expect(new Set(names.map(({ name }) => name)).size).toBe(names.length);
  expect(new Set(names.map(({ people }) => people)).size).toBe(rulesetFile.peoples.length);
});
