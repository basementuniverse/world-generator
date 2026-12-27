import type { Ruleset } from "@world-generator/schemas";
import { expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { assertUsableRuleset } from "../src/index.ts";

const check = (change: (ruleset: Ruleset) => void) => {
  const changed = structuredClone(rulesetFile) as Ruleset;
  change(changed);
  return () => assertUsableRuleset(changed);
};

test("the supplied ruleset can be used", () => {
  expect(check(() => {})).not.toThrow();
});

test.each<[string, (ruleset: Ruleset) => void, string]>([
  ["nothing for places that are left over", ({ rocks }) => rocks.pop(), "rocks needs an entry"],
  [
    "no biome for lakes",
    (ruleset) => (ruleset.biomes = ruleset.biomes.filter(({ on }) => on !== "lake")),
    "biomes on lake needs an entry",
  ],
  [
    "a rock that is never used",
    ({ rocks }) => rocks.push({ id: "extra", colour: "#000000" }),
    `rocks has "extra" after`,
  ],
  ["the same name twice", ({ biomes }) => biomes.unshift(biomes[0]!), "twice"],
  [
    "a deposit in an unknown rock",
    ({ resources }) => {
      for (const resource of resources)
        if (resource.kind === "deposit") resource.rocks = ["cheese"];
    },
    `needs a rock "cheese"`,
  ],
  [
    "a cover in an unknown biome",
    ({ resources }) => {
      for (const resource of resources)
        if (resource.kind === "cover") resource.biomes = { moon: 1 };
    },
    `needs a biome "moon"`,
  ],
  [
    "a people in an unknown biome",
    ({ peoples }) => (peoples[0]!.home.biomes = { moon: 1 }),
    `needs a biome "moon"`,
  ],
  [
    "a building of something that nothing is used for",
    ({ buildings }) => (buildings[0]!.material = "dreams"),
    `used for "dreams"`,
  ],
  [
    "a people who know something unknown",
    ({ peoples }) => (peoples[0]!.knows = ["flying"]),
    `needs a knowledge "flying"`,
  ],
  [
    "an artifact of something that nothing is used for",
    ({ artifacts }) => (artifacts[0]!.material = "dreams"),
    `used for "dreams"`,
  ],
  [
    "a people who make something unknown",
    ({ peoples }) => (peoples[0]!.makes = { lightsaber: 1 }),
    `needs a kind of artifact "lightsaber"`,
  ],
  [
    "a people with an unknown grave",
    ({ peoples }) => (peoples[0]!.graves.home = "pyramid"),
    `needs a kind of site "pyramid"`,
  ],
  ["a tomb without a grave", ({ sites }) => sites[0]!.features.pop(), "one feature for the grave"],
  [
    "someone who can haunt but not be defeated",
    ({ manners }) => {
      for (const manner of manners) delete manner.weakness;
    },
    "needs a weakness",
  ],
  [
    "a weakness that is not explained",
    ({ weaknesses }) => weaknesses.pop(),
    `needs a weakness "lay-down-arms"`,
  ],
  [
    "a grave that is not on the way",
    ({ sites }) => (sites[0]!.features.at(-1)!.place = "side"),
    "needs a way from its first feature",
  ],
  [
    "fewer at most than at least",
    ({ sites }) => (sites[1]!.features[2]!.count = { least: 3, most: 2 }),
    "more at least than at most",
  ],
  ["no way to fight", (ruleset) => (ruleset.manners = []), "needs one of fighting"],
  ["a resource called food", ({ resources }) => (resources[0]!.id = "food"), "can be called"],
  [
    "a condition on something that is not measured",
    ({ biomes }) => Object.assign(biomes[0]!, { when: { magic: { min: 1 } } }),
    "The ruleset",
  ],
])("a ruleset is refused if it has %s", (_, change, message) => {
  expect(check(change)).toThrow(message);
});
