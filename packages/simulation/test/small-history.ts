import type {
  Building,
  Deposit,
  Knowledge,
  People,
  Resource,
  Ruleset,
  SpecialEvent,
} from "@world-generator/schemas";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { RandomStreams } from "../src/basics/random.ts";
import { buildingSystem } from "../src/history/building.ts";
import { cultureSystem } from "../src/history/culture-change.ts";
import { Cultures } from "../src/history/cultures.ts";
import { EventLog } from "../src/history/event-log.ts";
import { famineSystem } from "../src/history/famine.ts";
import { forestSystem } from "../src/history/forests.ts";
import { knowledgeSystem, Skills } from "../src/history/knowledge.ts";
import { Network } from "../src/history/network.ts";
import {
  createMarket,
  createPopulation,
  Living,
  populationSystem,
} from "../src/history/population.ts";
import { Persons } from "../src/history/persons.ts";
import { Realms, realmSystem } from "../src/history/realms.ts";
import { rulerSystem } from "../src/history/rulers.ts";
import { religionSystem } from "../src/history/religion-change.ts";
import { Religions } from "../src/history/religions.ts";
import { Relations } from "../src/history/relations.ts";
import { diplomacySystem } from "../src/history/diplomacy.ts";
import { nudgeSystem } from "../src/history/nudges.ts";
import type { AncientSites } from "../src/history/ancient-sites.ts";
import { specialEventSystem } from "../src/history/special-events.ts";
import { unitySystem } from "../src/history/unity.ts";
import { unrestSystem } from "../src/history/unrest.ts";
import { Roads } from "../src/history/roads.ts";
import { settlementSystem } from "../src/history/settlements.ts";
import { createTowns } from "../src/history/towns.ts";
import { createEconomy } from "../src/history/trade.ts";
import type { System } from "../src/history/system.ts";
import { Travel } from "../src/history/travel.ts";
import { warSystem } from "../src/history/war.ts";
import { createWeather } from "../src/history/weather.ts";
import { type CellKind, drawMap } from "./draw-map.ts";

export interface SmallSetting {
  resources?: Resource[];
  buildings?: Building[];
  knowledge?: Knowledge[];
  /** What everyone knows at the beginning. */
  knows?: string[];
  deposits?: Deposit[];
  specialEvents?: SpecialEvent[];
  /** Ancient sites that people know of. */
  ancientSites?: AncientSites["found"];
}

/** Runs farming, trade, settlements, buildings and famines on a hand-made map, without migration. */
export function runSmall(
  lines: readonly string[],
  kinds: Readonly<Record<string, CellKind>>,
  {
    resources = [],
    buildings = [],
    deposits = [],
    knowledge = [],
    knows = [],
    specialEvents = [],
    ancientSites = [],
  }: SmallSetting = {},
) {
  const map = drawMap(lines, kinds, deposits);
  const peoples = [{ ...rulesetFile.peoples[0], density: 14, knows } as unknown as People];
  const { manners, cultures: ways, customs, styles, alignment, gods, tenets } = rulesetFile;
  const ruleset = {
    peoples,
    cultures: ways,
    customs,
    styles,
    alignment,
    gods,
    tenets,
    religions: rulesetFile.religions,
    resources,
    buildings,
    knowledge,
    manners,
    specialEvents,
  } as unknown as Ruleset;
  const streams = new RandomStreams("test");
  const weather = createWeather(map);
  const population = createPopulation(map);
  const market = createMarket(map);
  const towns = createTowns(map);
  const log = new EventLog("test");
  const skills = new Skills(map, ruleset, population);
  const living = new Living(map, peoples, population, skills);
  const famines = famineSystem(map, peoples, weather, population, log);
  const network = new Network("test", new Roads(map.routes), skills);
  const forests = forestSystem(map, living, towns, log);
  const economy = createEconomy(
    "test",
    map,
    ruleset,
    population,
    towns,
    network,
    skills,
    forests,
    log,
    streams.open("discoveries"),
  );
  const travel = new Travel(map);
  const persons = new Persons("test", ruleset, 360, log, streams.open("persons"));
  const realms = new Realms(map, persons, travel);
  const cultures = new Cultures("test", map, ruleset, population);
  const landing = { x: 0, y: 0, region: map.regions[0]!.id };
  const beginning = { id: "event-test", date: { year: 0, day: 0 }, place: landing };
  cultures.arrive(0, beginning);
  const religions = new Religions("test", map, ruleset, population, streams);
  religions.arrive(0, beginning);
  const relations = new Relations("test", cultures, religions);
  const realmPart = realmSystem(
    "test",
    map,
    peoples,
    travel,
    population,
    cultures,
    towns,
    realms,
    relations,
    persons,
    log,
    streams.open("realms"),
  );
  const settlementPart = settlementSystem(
    "test",
    map,
    peoples,
    travel,
    market,
    population,
    cultures,
    religions,
    famines,
    economy,
    towns,
    realms,
    persons,
    log,
    streams.open("founders"),
  );
  const nudges = nudgeSystem({ ...ruleset, nudges: [] }, realms, relations);
  const rulerPart = rulerSystem(realms, relations, persons, log, streams.open("rulers"));
  const builder = buildingSystem(
    map,
    ruleset,
    towns,
    skills,
    forests,
    network,
    log,
    streams.open("buildings"),
  );
  const special = specialEventSystem(
    map,
    ruleset,
    weather,
    famines,
    towns,
    realms,
    relations,
    religions,
    persons,
    rulerPart,
    { found: ancientSites },
    builder,
    log,
    streams.open("special-events"),
  );
  const systems = [
    special.land,
    populationSystem(map, peoples, weather, living, market, population),
    settlementPart,
    realmPart,
    rulerPart,
    unitySystem(realms, persons, famines),
    unrestSystem(
      realms,
      relations,
      cultures,
      persons,
      famines,
      realmPart,
      nudges,
      log,
      streams.open("unrest"),
    ),
    diplomacySystem(map, realms, relations, persons, log, streams.open("diplomacy")),
    builder,
    forests,
    cultureSystem(map, cultures, population, towns, realms, log, streams),
    religionSystem(
      map,
      ruleset,
      religions,
      cultures,
      population,
      towns,
      realms,
      relations,
      persons,
      famines,
      { godsNear: () => new Map() },
      log,
      streams,
    ),
    famines,
    warSystem(
      "test",
      map,
      ruleset,
      population,
      skills,
      economy.found,
      famines,
      realms,
      relations,
      cultures,
      persons,
      realmPart,
      rulerPart,
      settlementPart,
      nudges,
      log,
      streams.open("wars"),
    ),
    special.happening,
  ];
  const place = { x: 0, y: 0, region: "region-test" };
  const date = { year: 0, day: 0 };
  let teach: System | undefined;
  let year = 0;
  const run = (years: number) => {
    // This waits for the first people, as they are the ones who know things.
    teach ??= knowledgeSystem(
      map,
      ruleset,
      skills,
      population,
      towns,
      economy.found,
      famines,
      knows.length > 0 ? [log.add({ type: "arrival", date, place, significance: 1 })] : [],
      log,
      streams.open("knowledge"),
    );
    for (const end = year + years; year < end; year++) {
      for (let number = 0; number < 4; number++) {
        for (const system of systems) system.run({ year, number, day: number * 90 });
        teach.run({ year, number, day: number * 90 });
      }
    }
  };
  return {
    map,
    skills,
    living,
    weather,
    population,
    cultures,
    religions,
    towns,
    realms,
    founder: realmPart,
    relations,
    persons,
    network,
    economy,
    forests,
    log,
    run,
  };
}
