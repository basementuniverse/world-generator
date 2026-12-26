import { Ruleset } from "@world-generator/schemas";
import { assertMatches } from "./bundle/check.ts";
import { FOOD } from "./history/trade.ts";

/** Checks a ruleset, including the rules that a schema cannot express. */
export function assertUsableRuleset(value: unknown): asserts value is Ruleset {
  assertMatches(Ruleset, value, "The ruleset");
  const { rocks, biomes, resources, peoples, buildings } = value;
  const problems: string[] = [];

  /** Checks a list in which the first match is used, and returns the names in it. */
  const checkList = (name: string, list: readonly { id: string; when?: object }[]) => {
    const last = list.findIndex(({ when }) => when === undefined);
    if (last < 0) problems.push(`${name} needs an entry without "when", for everything left over`);
    else if (last < list.length - 1) {
      problems.push(
        `${name} has "${list[last + 1]!.id}" after "${list[last]!.id}", so it is never used`,
      );
    }
  };
  const checkNames = (name: string, list: readonly { id: string }[]) => {
    const known = new Set<string>();
    for (const { id } of list) {
      if (known.has(id)) problems.push(`${name} has "${id}" twice`);
      known.add(id);
    }
    return known;
  };

  checkList("rocks", rocks);
  for (const place of ["land", "lake", "sea"] as const) {
    checkList(
      `biomes on ${place}`,
      biomes.filter(({ on = "land" }) => on === place),
    );
  }
  const rockNames = checkNames("rocks", rocks);
  const biomeNames = checkNames("biomes", biomes);
  checkNames("resources", resources);
  for (const resource of resources) {
    if (resource.id === FOOD) problems.push(`no resource can be called "${FOOD}"`);
    const usedRocks =
      resource.kind === "deposit" ? resource.rocks : Object.keys(resource.rocks ?? {});
    const usedBiomes = resource.kind === "cover" ? Object.keys(resource.biomes ?? {}) : [];
    if (usedRocks.length + usedBiomes.length === 0) {
      problems.push(`the resource "${resource.id}" needs biomes or rocks`);
    }
    for (const id of usedRocks) {
      if (!rockNames.has(id)) problems.push(`the resource "${resource.id}" needs a rock "${id}"`);
    }
    for (const id of usedBiomes) {
      if (!biomeNames.has(id)) problems.push(`the resource "${resource.id}" needs a biome "${id}"`);
    }
  }
  checkNames("buildings", buildings);
  for (const { id, material } of buildings) {
    if (!resources.some(({ uses }) => uses.includes(material))) {
      problems.push(`the building "${id}" needs a resource that is used for "${material}"`);
    }
  }
  checkNames("peoples", peoples);
  for (const { id, home, names } of peoples) {
    if (!Object.hasOwn(names.forms, "other")) {
      problems.push(`the people "${id}" needs names of the form "other", for anything left out`);
    }
    for (const name of Object.keys(home.biomes)) {
      if (!biomeNames.has(name)) problems.push(`the people "${id}" needs a biome "${name}"`);
    }
  }
  if (biomes.length > 255 || rocks.length > 255) {
    problems.push("there can be at most 255 rocks and 255 biomes");
  }
  if (problems.length > 0) throw new Error(`The ruleset cannot be used: ${problems.join("; ")}`);
}
