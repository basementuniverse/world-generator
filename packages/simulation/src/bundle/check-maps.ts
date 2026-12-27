import type { Area, MapEntry, Realm } from "@world-generator/schemas";
import type { Problem } from "./validate.ts";

export const MAPS = "maps/index.ndjson";

/**
 * Checks the index of maps:
 *
 * - M1: the world and every continent, region and realm has one map.
 * - M2: what leaves one map enters the next at exactly the same place.
 */
export function checkMaps(
  maps: readonly MapEntry[],
  areas: readonly Area[],
  realms: readonly Realm[],
  ids: readonly string[],
): Problem[] {
  const problems: Problem[] = [];
  const known = new Set(ids);
  const byArea = new Map<string | undefined, MapEntry>();
  for (const map of maps) {
    if (byArea.has(map.of)) {
      problems.push({ path: MAPS, message: `${map.id} shows the same as another map` });
    }
    byArea.set(map.of, map);
  }
  const expected = [
    undefined,
    ...areas.filter(({ kind }) => kind === "continent" || kind === "region").map(({ id }) => id),
    ...realms.filter(({ ended }) => !ended).map(({ id }) => id),
  ];
  for (const of of expected) {
    if (!byArea.has(of))
      problems.push({ path: MAPS, message: `has no map of ${of ?? "the world"}` });
  }

  // Each crossing between two maps, as it has to be seen from the other side.
  const crossings = new Set<string>();
  const nameOf = (line: string, x: number, y: number, from: string, to: string) =>
    `${line} from ${from} to ${to} at ${x}, ${y}`;
  for (const { of, rivers, roads, routes } of maps) {
    for (const { id, crossings: own } of [...rivers, ...roads, ...routes]) {
      for (const { x, y, enters, other } of own) {
        if (other === undefined || !byArea.has(other)) continue;
        crossings.add(
          `${enters} ${enters ? nameOf(id, x, y, other, of!) : nameOf(id, x, y, of!, other)}`,
        );
      }
    }
  }
  for (const crossing of crossings) {
    const [enters, ...name] = crossing.split(" ");
    if (!crossings.has(`${enters === "false"} ${name.join(" ")}`)) {
      problems.push({ path: MAPS, message: `shows ${name.join(" ")} on only one of the two maps` });
    }
  }

  for (const map of maps) {
    const { id, extent, settlements, sites, features, rivers, roads, routes, neighbours } = map;
    const report = (message: string) => problems.push({ path: MAPS, message: `${id} ${message}` });
    for (const { id: other, x, y } of [...settlements, ...sites, ...features]) {
      const isInside =
        x >= extent.x &&
        y >= extent.y &&
        x <= extent.x + extent.width &&
        y <= extent.y + extent.height;
      if (!isInside) report(`shows ${other}, which is outside it`);
    }
    const lines = [...rivers, ...roads, ...routes];
    const others = [...settlements, ...sites, ...features, ...lines].map((shown) => shown.id);
    for (const other of [...others, ...neighbours]) {
      if (!known.has(other)) report(`shows ${other}, which does not exist`);
    }
  }
  return problems;
}
