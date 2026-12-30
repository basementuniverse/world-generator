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
  [
    "a special event that builds something unknown",
    ({ specialEvents }) => (specialEvents[0]!.effects = { builds: "tower" }),
    `needs a building "tower"`,
  ],
  [
    "a special event that follows an unknown one",
    ({ specialEvents }) => (specialEvents[0]!.after = { event: "nothing", years: 1 }),
    `needs a special event "nothing"`,
  ],
  [
    "a special event that measures something from another scene",
    ({ specialEvents }) => (specialEvents[0]!.when = [{ measure: "years-known", above: 1 }]),
    `cannot measure "years-known"`,
  ],
  [
    "a nudge without a limit",
    ({ nudges }) => (nudges[0]!.when = { measure: "wars", years: 10 }),
    `needs "above" or "below"`,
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
    "a culture that makes something unknown",
    ({ cultures }) => (cultures[0]!.makes = { lightsaber: 1 }),
    `needs a kind of artifact "lightsaber"`,
  ],
  [
    "a culture with an unknown grave",
    ({ cultures }) => (cultures[0]!.graves.home = "pyramid"),
    `needs a kind of tomb "pyramid"`,
  ],
  [
    "a people without a culture",
    ({ cultures }) => cultures.pop(),
    "needs one culture to begin with",
  ],
  [
    "a culture without a custom of some kind",
    ({ cultures }) => cultures[0]!.customs.pop(),
    "needs one custom of each kind",
  ],
  [
    "a culture with an unknown way of building",
    ({ cultures }) => (cultures[0]!.style = "clouds"),
    `needs a building style "clouds"`,
  ],
  [
    "a way of building with something unknown",
    ({ styles }) => (styles[0]!.materials = { dreams: 1 }),
    `needs a resource "dreams"`,
  ],
  [
    "a culture that fights in an unknown way",
    ({ cultures }) => (cultures[0]!.fights = { scheming: 1 }),
    `needs a manner of fighting "scheming"`,
  ],
  [
    "a custom that is only half explained",
    ({ customs }) => delete customs[1]!.when,
    "needs both a value and when it leads to it",
  ],
  [
    "a god on an unknown axis",
    ({ gods }) => (gods[0]!.alignment["hot-and-cold"] = { least: 0, most: 1 }),
    `needs an axis "hot-and-cold"`,
  ],
  [
    "a god that is more at least than at most",
    ({ gods }) => (gods[0]!.alignment["law-and-chaos"] = { least: 1, most: 0 }),
    "more at least than at most",
  ],
  [
    "a religion without a tenet of some kind",
    ({ religions }) => religions[0]!.tenets.pop(),
    "needs one tenet of each kind",
  ],
  [
    "a people without a religion",
    ({ religions }) => religions.pop(),
    "needs one religion to begin with",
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
  [
    "a lair that nobody lives in",
    ({ dwellers }) => {
      for (const own of dwellers) own.in = own.in.filter((kind) => kind !== "beast-den");
    },
    "beast-den",
  ],
  [
    "someone living in an unknown kind of site",
    ({ dwellers }) => dwellers[0]!.in.push("castle"),
    `needs a kind of site "castle"`,
  ],
  [
    "a ruin with a grave",
    ({ sites }) =>
      (sites.find(({ purpose }) => purpose === "ruin")!.features[0]!.holdsGrave = true),
    "grave",
  ],
  [
    "a mark on an unknown artifact",
    ({ marks }) => (marks[0]!.on = ["teapot"]),
    `needs a kind of artifact "teapot"`,
  ],
  [
    "a rivalry with something that is not in the story",
    ({ stories }) => (stories[0]!.relation!.between[1] = "harbour"),
    `needs a feature "harbour"`,
  ],
  [
    "a story in which nothing fits what led to it",
    ({ stories }) =>
      stories.find(({ what }) => what.every(({ after }) => after))!.after.push("marriage"),
    `nothing that can happen after "marriage"`,
  ],
  [
    "a story that comes after an unknown kind of event",
    ({ stories }) => Object.assign(stories[0]!, { after: ["famin"] }),
    "stories.0.after.0 must be one of arrival, failed-harvest, famine,",
  ],
  [
    "a ruin that people leave for an unknown reason",
    ({ sites }) =>
      (sites.find(({ purpose }) => purpose === "ruin")!.when = { because: ["boredom"] }),
    `can never come from "boredom"`,
  ],
  [
    "a haunting after an unknown way to die",
    ({ hauntings }) => Object.assign(hauntings[0]!, { deaths: ["batle"] }),
    "must be one of old-age,",
  ],
  [
    "a crime that nobody committed",
    ({ stories }) => (stories.find(({ begins }) => begins === "crime")!.groups = []),
    "needs somebody who did it",
  ],
  [
    "no work for everybody who is left over",
    ({ occupations }) => occupations.pop(),
    'occupations needs an entry without "when"',
  ],
  [
    "a ruin with a mural",
    ({ sites }) => (sites.find(({ purpose }) => purpose === "ruin")!.features[0]!.shows = "mural"),
    "cannot have inscriptions or murals",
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
