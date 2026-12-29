import type {
  Artifact,
  Culture,
  GridInfo,
  HistoryEvent,
  Road,
  TradeLeg,
  Grievance,
  Person,
  Power,
  Realm,
  Religion,
  Treaty,
  War,
  Ruleset,
  Settings,
  Settlement,
} from "@world-generator/schemas";
import type { RandomStreams } from "../basics/random.ts";
import type { GridValues } from "../bundle/grid.ts";
import { SEASONS, seasonsOf } from "./calendar.ts";
import { artifactSystem } from "./artifacts.ts";
import { settleHomelands } from "./arrival.ts";
import { cultureSystem } from "./culture-change.ts";
import { renamingSystem } from "./renaming.ts";
import { Cultures } from "./cultures.ts";
import { EventLog } from "./event-log.ts";
import { famineSystem } from "./famine.ts";
import type { HistoryMap } from "./history-map.ts";
import { migrationSystem } from "./migration.ts";
import { createMarket, createPopulation, Living, populationSystem } from "./population.ts";
import { buildingSystem } from "./building.ts";
import { knowledgeSystem, Skills } from "./knowledge.ts";
import { Network } from "./network.ts";
import { Persons } from "./persons.ts";
import { finishRealms, Realms, realmSystem, saveRealmSizes } from "./realms.ts";
import { rulerSystem } from "./rulers.ts";
import { Religions } from "./religions.ts";
import { religionSystem } from "./religion-change.ts";
import { Relations } from "./relations.ts";
import { diplomacySystem } from "./diplomacy.ts";
import { unrestSystem } from "./unrest.ts";
import { Roads } from "./roads.ts";
import { settlementSystem } from "./settlements.ts";
import { createTowns, finishRecords, saveSizes } from "./towns.ts";
import { createEconomy } from "./trade.ts";
import { Snapshots } from "./snapshots.ts";
import type { System } from "./system.ts";
import { Travel } from "./travel.ts";
import { warSystem } from "./war.ts";
import { createWeather, weatherSystem } from "./weather.ts";

export interface History {
  snapshots: { info: GridInfo; values: GridValues }[];
  events: HistoryEvent[];
  settlements: Settlement[];
  cultures: Culture[];
  religions: Religion[];
  powers: Power[];
  realms: Realm[];
  persons: Person[];
  treaties: Treaty[];
  grievances: Grievance[];
  wars: War[];
  artifacts: Artifact[];
  routes: TradeLeg[];
  roads: Road[];
}

/** Called at the start of each year, to show how far the simulation has come. */
export type OnYear = (year: number, years: number) => void;

/**
 * Simulates the history of the land, one season at a time. It gives the history as it stood at the
 * start of `shownYear`, and at the end.
 */
export function simulate(
  settings: Settings,
  ruleset: Ruleset,
  map: HistoryMap,
  streams: RandomStreams,
  { shownYear = settings.years, onYear }: { shownYear?: number; onYear?: OnYear | undefined } = {},
): { shown: History; whole: History } {
  const { peoples } = ruleset;
  const weather = createWeather(map);
  const population = createPopulation(map);
  const skills = new Skills(map, ruleset, population);
  const living = new Living(map, peoples, population, skills);
  const travel = new Travel(map);
  const market = createMarket(map);
  const towns = createTowns(map);
  const log = new EventLog(settings.seed);
  const homelands = settleHomelands(
    map,
    peoples,
    living,
    travel,
    population,
    streams.open("history/homelands"),
  );
  const cultures = new Cultures(settings.seed, map, ruleset, population);
  const religions = new Religions(settings.seed, map, ruleset, population, streams);
  const arrivals = peoples.map(({ id }, p) => {
    const { x, y } = map.sites[homelands[p]!]!;
    const region = map.regions[map.region[homelands[p]!]!]!.id;
    const people = population.people[p]!.reduce((sum, count) => sum + count, 0);
    const event = log.add({
      type: "arrival",
      date: { year: 0, day: 0 },
      place: { x, y, region },
      participants: [
        { id: cultures.startOf(p).id, role: "culture" },
        { id: religions.startOf(p).id, role: "religion" },
      ],
      peoples: [id],
      outcome: { people: Math.round(people) },
      significance: 1,
    });
    cultures.arrive(p, event);
    religions.arrive(p, event);
    return event;
  });

  const famines = famineSystem(map, peoples, weather, population, log);
  const network = new Network(settings.seed, new Roads(map.routes), skills);
  const economy = createEconomy(
    map,
    ruleset,
    population,
    towns,
    network,
    skills,
    log,
    streams.open("history/discoveries"),
  );

  const persons = new Persons(
    settings.seed,
    ruleset,
    settings.calendar.daysPerYear,
    log,
    streams.open("history/persons"),
  );
  const realms = new Realms(map, persons, travel);
  const relations = new Relations(settings.seed, cultures, religions);
  const realmPart = realmSystem(
    settings.seed,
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
    streams.open("history/realms"),
  );
  const settlementPart = settlementSystem(
    settings.seed,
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
    streams.open("history/founders"),
  );
  const rulerPart = rulerSystem(realms, relations, persons, log, streams.open("history/rulers"));
  const artifacts = artifactSystem(
    settings.seed,
    map,
    ruleset,
    towns,
    skills,
    economy.found,
    realms,
    persons,
    log,
    streams.open("history/artifacts"),
  );
  // In the order that they run in each season.
  const systems: System[] = [
    weatherSystem(map, weather, streams.open("history/weather")),
    populationSystem(map, peoples, weather, living, market, population),
    settlementPart,
    realmPart,
    rulerPart,
    unrestSystem(
      realms,
      relations,
      cultures,
      persons,
      famines,
      realmPart,
      log,
      streams.open("history/unrest"),
    ),
    diplomacySystem(map, realms, relations, persons, log, streams.open("history/diplomacy")),
    buildingSystem(map, ruleset, towns, skills, network, log, streams.open("history/buildings")),
    migrationSystem(
      map,
      peoples,
      living,
      travel,
      population,
      skills,
      streams.open("history/migration"),
      (people, from, to, count) => {
        cultures.move(people, from, to, count);
        religions.move(people, from, to, count);
        famines.moved(from, to, count);
        skills.bring(from, to, count);
      },
    ),
    knowledgeSystem(
      map,
      ruleset,
      skills,
      population,
      towns,
      economy.found,
      famines,
      arrivals,
      log,
      streams.open("history/knowledge"),
    ),
    cultureSystem(map, cultures, population, towns, realms, log, streams),
    renamingSystem(cultures, towns, log, streams.open("history/renaming")),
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
      log,
      streams,
    ),
    famines,
    warSystem(
      settings.seed,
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
      log,
      streams.open("history/wars"),
    ),
    // This comes last, because it looks at everything else that happened in the season.
    artifacts,
  ];
  const snapshots = new Snapshots({ ...settings, years: shownYear }, [
    ...peoples.map(({ id }, p) => ({
      layer: `population-${id}`,
      meaning: "The number of this people in the history cell.",
      numberType: "uint32" as const,
      read: (cell: number) => population.people[p]![cell]!,
    })),
    ...peoples.map(({ id }, p) => ({
      layer: `culture-${id}`,
      meaning:
        "The culture of this people in the history cell, as a line in `records/cultures.ndjson`, counted from 1. It is 0 where none of them live.",
      numberType: "uint16" as const,
      read: (cell: number) => cultures.lineAt(p, cell),
    })),
    ...peoples.map(({ id }, p) => ({
      layer: `religion-${id}`,
      meaning:
        "The religion of this people in the history cell, as a line in `records/religions.ndjson`, counted from 1. It is 0 where none of them live.",
      numberType: "uint16" as const,
      read: (cell: number) => religions.lineAt(p, cell),
    })),
    ...ruleset.knowledge.map(({ id }, k) => ({
      layer: `knowledge-${id}`,
      meaning: "Share of the people in the history cell who know this.",
      unit: "%",
      numberType: "uint8" as const,
      read: (cell: number) => skills.levels[k]![cell]! * 100,
    })),
    {
      layer: "control",
      meaning:
        "The realm that holds the history cell, as a line in `records/realms.ndjson`, counted from 1. It is 0 where there is none.",
      numberType: "uint16",
      read: (cell) => realms.all.indexOf(realms.holder[cell]!) + 1,
    },
    {
      layer: "hunger",
      meaning: "Share of the food needed in the year before that people did not have.",
      unit: "%",
      numberType: "uint8",
      read: (cell) => population.hungerThisYear[cell]! * 100,
    },
    {
      layer: "harvest",
      meaning: "The harvest of the year before, as a percentage of the usual one.",
      unit: "%",
      numberType: "uint8",
      read: (cell) => (map.land[cell]! > 0 ? weather.harvest[cell]! * 100 : 0),
    },
  ]);

  const save = (year: number) => {
    saveSizes(towns, year);
    cultures.saveSizes(towns, year);
    religions.saveSizes(towns, year);
    religions.saveAlignments(realms.living, year);
    saveRealmSizes(realms, map, population, year);
    network.save(year);
  };
  const finish = (year: number): History => ({
    snapshots: snapshots.maps(),
    events: log.inOrder(),
    settlements: finishRecords(towns, peoples, network.roads),
    cultures: cultures.all.map(({ record }) => record),
    religions: religions.all.map(({ record }) => record),
    powers: [...religions.powers],
    realms: finishRealms(realms),
    persons: persons.all.map(({ record }) => record),
    ...relations.finish(year),
    artifacts: [...artifacts.records],
    routes: network.records(),
    roads: network.roads.records(settings.seed, settings.snapshotYears),
  });
  let shown: History | undefined;
  for (const season of seasonsOf(settings)) {
    if (season.number === 0) {
      if (season.year < shownYear && snapshots.take(season.year)) save(season.year);
      onYear?.(season.year, settings.years);
    }
    for (const system of systems) system.run(season);
    if (season.number === SEASONS - 1 && season.year === shownYear - 1) {
      if (snapshots.take(shownYear)) save(shownYear);
      shown = finish(shownYear);
      // The records go on changing, so an earlier year needs a copy of them.
      if (shownYear < settings.years) shown = copyRecords(shown);
    }
  }
  if (!shown) throw new Error(`There is no year ${shownYear} in this history`);
  return { shown, whole: shownYear < settings.years ? finish(settings.years) : shown };
}

function copyRecords({ snapshots, ...records }: History): History {
  return { snapshots, ...(JSON.parse(JSON.stringify(records)) as Omit<History, "snapshots">) };
}
