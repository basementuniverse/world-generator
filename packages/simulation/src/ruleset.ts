import { eventMeasures, Ruleset, siteReasons } from "@world-generator/schemas";
import { assertMatches } from "./bundle/check.ts";
import { FOOD } from "./history/trade.ts";

/** Checks a ruleset, including the rules that a schema cannot express. */
export function assertUsableRuleset(value: unknown): asserts value is Ruleset {
  assertMatches(Ruleset, value, "The ruleset");
  const {
    rocks,
    biomes,
    resources,
    peoples,
    cultures,
    languages,
    soundChanges,
    customs,
    styles,
    buildings,
    knowledge,
    manners,
    weaknesses,
    artifacts,
    sites,
    hauntings,
    dwellers,
    stories,
    occupations,
    marks,
    organisations,
    alignment,
    gods,
    tenets,
    religions,
    disasters,
    diseases,
    nudges,
    specialEvents,
  } = value;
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
  checkNames("diseases", diseases);
  checkNames("disasters", disasters);
  checkNames("nudges", nudges);
  for (const { id, when } of nudges) {
    if (when.above === undefined && when.below === undefined) {
      problems.push(`the nudge "${id}" needs "above" or "below"`);
    }
  }
  for (const { id, where } of disasters) {
    for (const rock of where.rocks ?? []) {
      if (!rockNames.has(rock)) problems.push(`the disaster "${id}" needs a rock "${rock}"`);
    }
    for (const biome of where.biomes ?? []) {
      if (!biomeNames.has(biome)) problems.push(`the disaster "${id}" needs a biome "${biome}"`);
    }
  }
  checkNames("buildings", buildings);
  checkNames("knowledge", knowledge);
  /** Reports a name that is used somewhere but not defined. */
  const checkKnown = (user: string, id: string, items: readonly { id: string }[], kind: string) => {
    if (!items.some((item) => item.id === id)) {
      problems.push(`${user} needs ${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind} "${id}"`);
    }
  };
  for (const { id, needs } of knowledge) {
    for (const resource of needs?.resources ?? []) checkKnown(id, resource, resources, "resource");
  }
  checkNames("specialEvents", specialEvents);
  for (const { id, scene, when, after, god, effects } of specialEvents) {
    const user = `the special event "${id}"`;
    if (after) checkKnown(user, after.event, specialEvents, "special event");
    for (const axis of Object.keys(god?.alignment ?? {})) checkKnown(user, axis, alignment, "axis");
    if (effects.builds !== undefined) checkKnown(user, effects.builds, buildings, "building");
    const measures: readonly string[] = eventMeasures[scene];
    for (const { measure } of when) {
      if (!measures.includes(measure)) problems.push(`${user} cannot measure "${measure}"`);
    }
    const hasRealm = scene === "war" || scene === "realm";
    for (const effect of ["undying", "ends"] as const) {
      if (effects[effect] !== undefined && !hasRealm) {
        problems.push(`${user} has the effect "${effect}", which needs a realm`);
      }
    }
    if (scene === "ancient-site" && (effects.army ?? effects.unity) !== undefined) {
      problems.push(`${user} has an effect on a realm, but is about an ancient site`);
    }
    if (scene === "ancient-site" && effects.harvest && effects.harvest.reach === undefined) {
      problems.push(`${user} needs a "reach" for what it does to the land`);
    }
    if (effects.wakes !== undefined && scene !== "ancient-site") {
      problems.push(`${user} has the effect "wakes", which needs an ancient site`);
    }
    for (const lasts of [effects.army?.lasts, effects.harvest?.lasts]) {
      if (lasts === "war" && scene !== "war") problems.push(`${user} lasts for a war without one`);
      if (lasts === "reign" && scene === "ancient-site") {
        problems.push(`${user} lasts for a reign without one`);
      }
    }
  }
  for (const { id, knowledge: needed } of resources) {
    if (needed !== undefined) checkKnown(id, needed, knowledge, "knowledge");
  }
  for (const { id, knows = [] } of peoples) {
    for (const known of knows) checkKnown(id, known, knowledge, "knowledge");
  }
  for (const effect of ["sea"] as const) {
    if (knowledge.reduce((sum, { effects }) => sum + (effects[effect] ?? 0), 0) >= 1) {
      problems.push("all knowledge together must save less than all of the effort at sea");
    }
  }
  for (const { id, material } of buildings) {
    if (!resources.some(({ uses }) => uses.includes(material))) {
      problems.push(`the building "${id}" needs a resource that is used for "${material}"`);
    }
  }
  checkNames("manners", manners);
  for (const kind of ["ruling", "fighting"] as const) {
    if (!manners.some((manner) => manner.of === kind))
      problems.push(`manners needs one of ${kind}`);
  }
  for (const { id, of, weakness } of manners) {
    if (hauntings.length > 0 && of === "fighting" && weakness === undefined) {
      problems.push(`the manner "${id}" needs a weakness, because there are hauntings`);
    }
  }
  checkNames("weaknesses", weaknesses);
  for (const { id, weakness } of manners) {
    if (weakness !== undefined) checkKnown(id, weakness, weaknesses, "weakness");
  }
  checkNames("hauntings", hauntings);
  for (const { id, after } of hauntings) {
    if (after.least > after.most) problems.push(`the haunting "${id}" begins before it can`);
  }
  checkNames("organisations", organisations);
  for (const { id, building } of organisations) checkKnown(id, building, buildings, "building");
  checkNames("sites", sites);
  const special = specialEvents.map((event) => event.id);
  const reasonsFor: Record<string, readonly string[]> = {
    ...siteReasons,
    monument: [...siteReasons.monument, ...special],
    shrine: [...siteReasons.shrine, ...special],
    mine: resources.filter(({ kind }) => kind === "deposit").map((deposit) => deposit.id),
  };
  for (const { id, purpose, when, material, features } of sites) {
    // An empty list switches off all special events, so sites that remember one can stay.
    const canBeSpecial = purpose === "monument" || purpose === "shrine";
    const isOff = canBeSpecial && specialEvents.length === 0;
    // Otherwise a misspelt word would only mean that the site never appears.
    for (const reason of when?.because ?? []) {
      if (!isOff && !reasonsFor[purpose]?.includes(reason)) {
        problems.push(`the site "${id}" can never come from "${reason}"`);
      }
    }
    checkNames(`the site "${id}"`, features);
    if (material !== undefined && !resources.some(({ uses }) => uses.includes(material))) {
      problems.push(`the site "${id}" needs a resource that is used for "${material}"`);
    }
    const graves = features.filter(({ holdsGrave }) => holdsGrave);
    const [first, ...rest] = features.filter(({ place }) => place !== "open");
    if (purpose === "tomb" && (graves.length !== 1 || graves[0]!.chance < 1)) {
      problems.push(`the site "${id}" needs one feature for the grave that is always there`);
    }
    if (purpose !== "tomb" && graves.length > 0) {
      problems.push(`the site "${id}" has a grave, but is not a tomb`);
    }
    if (graves.some(({ place }) => place !== "way") || (first && first.place !== "way")) {
      problems.push(`the site "${id}" needs a way from its first feature to the grave`);
    }
    if (first && first.chance < 1 && rest.length > 0) {
      problems.push(`the site "${id}" needs its first way "${first.id}" to be always there`);
    }
    const lost = features.filter(({ holdsLost }) => holdsLost);
    if (purpose === "battlefield" && (lost.length !== 1 || lost[0]!.chance < 1)) {
      problems.push(`the site "${id}" needs one feature for what was lost that is always there`);
    }
    const canShow = purpose === "tomb" || purpose === "monument" || purpose === "shrine";
    if (!canShow && features.some(({ shows }) => shows)) {
      problems.push(`the site "${id}" cannot have inscriptions or murals`);
    }
    if (purpose === "lair" && !dwellers.some((own) => own.in.includes(id))) {
      problems.push(`the site "${id}" needs somebody who can live there`);
    }
    if (features.every(({ chance }) => chance < 1)) {
      problems.push(`the site "${id}" needs a feature that is always there`);
    }
    for (const { id: feature, count, closed = [], hides = [], trap = [] } of features) {
      const ranges = [count, ...[...closed, ...hides, ...trap].map(({ strength }) => strength)];
      if (ranges.some((range) => range && range.least > range.most)) {
        problems.push(`the site "${id}" has a "${feature}" with more at least than at most`);
      }
    }
  }
  checkNames("dwellers", dwellers);
  for (const { id, in: places, after, count, strength } of dwellers) {
    for (const kind of places) checkKnown(id, kind, sites, "kind of site");
    if ([after, count, strength].some(({ least, most }) => least > most)) {
      problems.push(`the dwellers "${id}" have more at least than at most`);
    }
  }
  checkNames("stories", stories);
  for (const { id, begins, people, building, features, groups = [], relation, ...own } of stories) {
    if (building !== undefined) checkKnown(id, building, buildings, "building");
    const ranges = [
      own.later,
      own.lasts,
      ...groups.flatMap(({ count, strength }) => [count, strength]),
    ];
    const closed = features.flatMap(({ closed = [] }) => closed.map(({ strength }) => strength));
    if ([...ranges, ...closed].some(({ least, most }) => least > most)) {
      problems.push(`the story "${id}" has more at least than at most`);
    }
    if (people?.most !== undefined && people.least > people.most) {
      problems.push(`the story "${id}" needs more people at least than at most`);
    }
    checkNames(`what begins the story "${id}"`, own.what);
    for (const { id: what, after } of own.what) {
      for (const type of after ?? []) {
        if (!own.after.includes(type)) {
          problems.push(`the story "${id}" never comes after "${type}", as "${what}" needs`);
        }
      }
    }
    for (const type of own.after) {
      if (!own.what.some(({ after }) => !after || after.includes(type))) {
        problems.push(`the story "${id}" has nothing that can happen after "${type}"`);
      }
    }
    checkNames(`the features of the story "${id}"`, features);
    const before: { id: string }[] = [];
    for (const feature of features) {
      if (feature.from !== undefined) {
        checkKnown(id, feature.from, before, "feature before it");
      }
      before.push(feature);
    }
    for (const place of [...groups.map((group) => group.in), ...(relation?.between ?? [])]) {
      checkKnown(id, place, features, "feature");
    }
    if (relation && relation.between[0] === relation.between[1]) {
      problems.push(`the story "${id}" has a relation of something with itself`);
    }
    if (begins === "crime" && groups.length === 0) {
      problems.push(`the story "${id}" needs somebody who did it`);
    }
  }
  checkNames("occupations", occupations);
  checkList("occupations", occupations);
  const added = stories.flatMap(({ features }) => features.map(({ kind }) => ({ id: kind })));
  for (const { id, when, runs } of occupations) {
    if (when?.building !== undefined) checkKnown(id, when.building, buildings, "building");
    if (runs !== undefined) checkKnown(id, runs, added, "place in a story called");
  }
  checkNames("marks", marks);
  for (const { id, on } of marks) {
    for (const kind of on) checkKnown(id, kind, artifacts, "kind of artifact");
  }
  checkNames("artifacts", artifacts);
  for (const { id, material } of artifacts) {
    if (!resources.some(({ uses }) => uses.includes(material))) {
      problems.push(`the artifact "${id}" needs a resource that is used for "${material}"`);
    }
  }
  checkNames("peoples", peoples);
  for (const { id, home } of peoples) {
    if (cultures.filter(({ people }) => people === id).length !== 1) {
      problems.push(`the people "${id}" needs one culture to begin with`);
    }
    for (const name of Object.keys(home.biomes)) {
      if (!biomeNames.has(name)) problems.push(`the people "${id}" needs a biome "${name}"`);
    }
  }
  checkNames("languages", languages);
  for (const { id, forms, stems, sayings } of languages) {
    if (!Object.hasOwn(forms, "other")) {
      problems.push(`the language "${id}" needs names of the form "other", for anything left out`);
    }
    if (new Set(stems.map(({ form }) => form)).size < stems.length) {
      problems.push(`the language "${id}" has a stem twice`);
    }
    if (sayings.some(({ value, when }) => (value === undefined) !== (when === undefined))) {
      problems.push(`a saying in "${id}" needs both a value and when it fits, or neither`);
    }
  }
  checkNames("soundChanges", soundChanges);
  for (const { id, from, to } of soundChanges) {
    if (from === to) problems.push(`the sound change "${id}" changes nothing`);
  }
  checkNames("customs", customs);
  for (const { id, value, when } of customs) {
    if ((value === undefined) !== (when === undefined)) {
      problems.push(`the custom "${id}" needs both a value and when it leads to it, or neither`);
    }
  }
  checkNames("styles", styles);
  for (const { id, materials } of styles) {
    for (const material of Object.keys(materials)) checkKnown(id, material, resources, "resource");
  }
  const customKinds = new Set(customs.map(({ kind }) => kind));
  const fighting = manners.filter(({ of }) => of === "fighting");
  checkNames("cultures", cultures);
  for (const { id, people, language, customs: own, style, fights, makes, graves } of cultures) {
    checkKnown(id, people, peoples, "people");
    checkKnown(id, language, languages, "language");
    checkKnown(id, style, styles, "building style");
    for (const custom of own) checkKnown(id, custom, customs, "custom");
    for (const manner of Object.keys(fights)) {
      checkKnown(id, manner, fighting, "manner of fighting");
    }
    const tombs = sites.filter(({ purpose }) => purpose === "tomb");
    for (const kind of Object.values(graves)) checkKnown(id, kind, tombs, "kind of tomb");
    for (const kind of Object.keys(makes)) checkKnown(id, kind, artifacts, "kind of artifact");
    const kinds = customs.filter((custom) => own.includes(custom.id)).map(({ kind }) => kind);
    if (kinds.length !== customKinds.size || new Set(kinds).size !== customKinds.size) {
      problems.push(`the culture "${id}" needs one custom of each kind`);
    }
  }
  const axes = checkNames("alignment", alignment);
  const checkAxes = (user: string, places: object) => {
    for (const axis of Object.keys(places)) {
      if (!axes.has(axis)) problems.push(`${user} needs an axis "${axis}" in alignment`);
    }
  };
  checkNames("gods", gods);
  for (const { id, alignment: places } of gods) {
    checkAxes(id, places);
    if (Object.values(places).some(({ least, most }) => least > most)) {
      problems.push(`the god "${id}" has more at least than at most`);
    }
  }
  checkNames("tenets", tenets);
  for (const { id, alignment: places = {} } of tenets) checkAxes(id, places);
  const tenetKinds = new Set(tenets.map(({ kind }) => kind));
  checkNames("religions", religions);
  for (const { id, people, god, tenets: own } of religions) {
    checkKnown(id, people, peoples, "people");
    checkKnown(id, god, gods, "god");
    for (const tenet of own) checkKnown(id, tenet, tenets, "tenet");
    const kinds = tenets.filter((tenet) => own.includes(tenet.id)).map(({ kind }) => kind);
    if (kinds.length !== tenetKinds.size || new Set(kinds).size !== tenetKinds.size) {
      problems.push(`the religion "${id}" needs one tenet of each kind`);
    }
  }
  for (const { id } of peoples) {
    if (religions.filter(({ people }) => people === id).length !== 1) {
      problems.push(`the people "${id}" needs one religion to begin with`);
    }
  }
  if (biomes.length > 255 || rocks.length > 255) {
    problems.push("there can be at most 255 rocks and 255 biomes");
  }
  if (problems.length > 0) throw new Error(`The ruleset cannot be used: ${problems.join("; ")}`);
}
