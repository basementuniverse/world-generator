import type { Area, Manifest, MapEntry, Realm, Settlement } from "@world-generator/schemas";
import { beforeAll, expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import {
  type Bundle,
  formatNdjson,
  generateWorld,
  indexMaps,
  readLines,
  readMapSource,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import { checkRequirements } from "../src/bundle/requirements.ts";
import { followLine } from "../src/maps/crossings.ts";

const settings = resolveSettings({
  seed: "7",
  size: { columns: 80, rows: 80 },
  terrainSpacing: 2500,
  years: 300,
});
const MAPS = "maps/index.ndjson";
const linesOf = <T>(from: Bundle, path: string) => [...readLines(from.get(path)!)] as T[];
let bundle: Bundle;
let manifest: Manifest;
let maps: MapEntry[];
beforeAll(() => {
  bundle = generateWorld(settings, rulesetFile);
  manifest = validateBundle(bundle).manifest!;
  maps = linesOf(bundle, MAPS);
});
const linesIn = ({ rivers, roads, routes }: MapEntry) => [...rivers, ...roads, ...routes];

test("a line is followed from one area into the next", () => {
  // Two samples of area 1, then one of area 2, in each of two rows.
  const division = {
    info: { columns: 3, rows: 2, spacing: 10 },
    values: Uint8Array.from([1, 1, 2, 1, 1, 0]),
  };
  const { areas, borders } = followLine(division, [
    { x: 5, y: 5 },
    { x: 25, y: 5 },
    { x: 25, y: 15 },
    { x: 5, y: 15 },
  ]);
  expect([...areas]).toEqual([1, 2, 0]);
  expect(borders).toEqual([
    { x: 20, y: 5, from: 1, to: 2 },
    { x: 25, y: 10, from: 2, to: 0 },
    { x: 20, y: 15, from: 0, to: 1 },
  ]);
});

test("the world and every continent, region and realm has a map", () => {
  const areas = linesOf<Area>(bundle, "land/areas.ndjson");
  const realms = linesOf<Realm>(bundle, "records/realms.ndjson");
  const expected = [
    undefined,
    ...areas.filter(({ kind }) => kind === "continent").map(({ id }) => id),
    ...areas.filter(({ kind }) => kind === "region").map(({ id }) => id),
    ...realms.filter(({ ended }) => !ended).map(({ id }) => id),
  ];
  expect(maps.map(({ of }) => of)).toEqual(expected);
});

test("roads, routes and rivers leave one map where they enter the next", () => {
  const byArea = new Map(maps.map((map) => [map.of, map]));
  let shared = 0;
  for (const map of maps) {
    for (const { id, crossings } of linesIn(map)) {
      // They take turns.
      crossings.slice(1).forEach(({ enters }, i) => expect(enters).toBe(!crossings[i]!.enters));
      for (const { x, y, enters, other } of crossings) {
        const next = other === undefined ? undefined : byArea.get(other);
        if (!next) continue;
        shared++;
        const same = linesIn(next).find((line) => line.id === id)!;
        expect(same.crossings).toContainEqual({ x, y, enters: !enters, other: map.of });
      }
    }
  }
  expect(shared).toBeGreaterThan(20);
});

test("each settlement is on the map of the realm that holds it", () => {
  const towns = new Map(
    linesOf<Settlement>(bundle, "records/settlements.ndjson").map((town) => [town.id, town]),
  );
  const held = maps
    .filter(({ kind }) => kind === "realm")
    .flatMap(({ of, settlements }) => settlements.map(({ id }) => [id, of] as const));
  expect(held.length).toBeGreaterThan(10);
  for (const [id, realm] of held) expect(towns.get(id)!.owners.at(-1)!.realm).toBe(realm);
  const [whole] = maps;
  expect(Math.max(...whole!.settlements.map(({ importance }) => importance))).toBe(1);
});

test("the maps of an earlier year can be made from the whole world", () => {
  const year = 200;
  const source = readMapSource(bundle, manifest.grids);
  const then = generateWorld(settings, rulesetFile, { year });
  // Later things have lines in the files of the whole world too, but the maps leave them out.
  const wanted = linesOf<MapEntry>(then, MAPS).map(({ kind, of, settlements }) => {
    return { kind, of, settlements: settlements.map(({ id }) => id) };
  });
  const found = indexMaps(settings.seed, source, year).map(({ kind, of, settlements }) => {
    return { kind, of, settlements: settlements.map(({ id }) => id) };
  });
  expect(found).toEqual(wanted);
});

test("maps that disagree with the rest are reported", () => {
  const problemsWith = (change: (maps: MapEntry[]) => void) => {
    const changed = structuredClone(maps);
    change(changed);
    const files = new Map(bundle).set(MAPS, new TextEncoder().encode(formatNdjson(changed)));
    return checkRequirements(files, manifest)
      .map(({ message }) => message)
      .join("\n");
  };
  const isShared = ({ other }: { other?: string }) => maps.some(({ of }) => of === other);
  expect(problemsWith(() => {})).toBe("");
  expect(problemsWith((all) => all.pop())).toContain("has no map of");
  expect(problemsWith((all) => (all[1]!.of = all[2]!.of!))).toContain("the same as another");
  expect(
    problemsWith((all) => {
      const crossings = all.flatMap(linesIn).flatMap((line) => line.crossings);
      crossings.find((crossing) => crossing.other !== undefined && isShared(crossing))!.x += 1;
    }),
  ).toContain("only one of the two maps");
  expect(problemsWith((all) => (all[0]!.settlements[0]!.x = -5))).toContain("outside it");
  expect(problemsWith((all) => (all[0]!.settlements[0]!.id = "settlement-x"))).toContain(
    "which does not exist",
  );
});
