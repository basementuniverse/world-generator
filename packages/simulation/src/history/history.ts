import type {
  Artifact,
  Culture,
  AncientSite,
  GridInfo,
  HistoryDate,
  Magic,
  Mine,
  Tale,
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
import { noPast, type Past } from "../deep-history/deep-history.ts";
import type { GridValues } from "../bundle/grid.ts";
import { SEASONS, seasonsOf } from "./calendar.ts";
import { artifactSystem } from "./artifacts.ts";
import { ancientSiteSystem } from "./ancient-sites.ts";
import { createSettler } from "./arrival.ts";
import { Blows } from "./blows.ts";
import { disasterSystem } from "./disasters.ts";
import { diseaseSystem } from "./disease.ts";
import { forestSystem } from "./forests.ts";
import { cultureSystem } from "./culture-change.ts";
import { renamingSystem } from "./renaming.ts";
import { Cultures } from "./cultures.ts";
import { dateOf, EventLog, type NewEvent } from "./event-log.ts";
import { famineSystem } from "./famine.ts";
import type { HistoryMap } from "./history-map.ts";
import { migrationSystem } from "./migration.ts";
import { createMarket, createPopulation, Living, populationSystem } from "./population.ts";
import { buildingSystem } from "./building.ts";
import { knowledgeSystem, Skills } from "./knowledge.ts";
import { nudgeSystem } from "./nudges.ts";
import { Network } from "./network.ts";
import { Persons } from "./persons.ts";
import { finishRealms, Realms, realmSystem, saveRealmSizes } from "./realms.ts";
import { rulerSystem } from "./rulers.ts";
import { Religions } from "./religions.ts";
import { religionSystem } from "./religion-change.ts";
import { Relations } from "./relations.ts";
import { diplomacySystem } from "./diplomacy.ts";
import { unitySystem } from "./unity.ts";
import { unrestSystem } from "./unrest.ts";
import { type LostRoad, Roads } from "./roads.ts";
import { settlementSystem } from "./settlements.ts";
import { createTowns, finishRecords, saveSizes } from "./towns.ts";
import { createEconomy } from "./trade.ts";
import { Snapshots } from "./snapshots.ts";
import { specialEventSystem } from "./special-events.ts";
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
  ancientSites: AncientSite[];
  magic: Magic[];
  tales: Tale[];
  realms: Realm[];
  persons: Person[];
  treaties: Treaty[];
  grievances: Grievance[];
  wars: War[];
  artifacts: Artifact[];
  mines: Mine[];
  routes: TradeLeg[];
  roads: Road[];
  /** What nobody used any more, in the order that it was lost. */
  lostRoads: LostRoad[];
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
  {
    shownYear = settings.years,
    onYear,
    createPast = () => noPast,
  }: {
    shownYear?: number;
    onYear?: OnYear | undefined;
    /** Writes down what happened before the simulation, if anything is known about it. */
    createPast?: (log: EventLog, findPower: (god: string) => Power) => Past;
  } = {},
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
  const settle = createSettler(map, peoples, living, travel, population);
  const cultures = new Cultures(settings.seed, map, ruleset, population);
  const religions = new Religions(settings.seed, map, ruleset, population, streams);
  const past = createPast(log, (god) => religions.findPower(god));
  const tales = [...past.tales];
  /** Records that a people came, once it has a homeland. */
  const welcome = (p: number, homeland: number, date: HistoryDate): HistoryEvent => {
    const { id } = peoples[p]!;
    const { x, y } = map.sites[homeland]!;
    const region = map.regions[map.region[homeland]!]!.id;
    const people = population.people[p]!.reduce((sum, count) => sum + count, 0);
    const arrival: NewEvent = {
      type: "arrival",
      date,
      place: { x, y, region },
      participants: [
        { id: cultures.startOf(p).id, role: "culture" },
        { id: religions.startOf(p).id, role: "religion" },
      ],
      peoples: [id],
      outcome: { people: Math.round(people) },
      significance: 1,
    };
    const event = date.year < 0 ? log.recall(arrival) : log.add(arrival);
    cultures.arrive(p, event);
    religions.arrive(p, event);
    const tale = past.tellOf(id, event);
    if (tale) tales.push(tale);
    return event;
  };
  const comingOf = (p: number) => past.arrivals.get(peoples[p]!.id);
  const homelandRandom = streams.open("history/homelands");
  // Everyone finds a homeland before anyone is counted. Those who come later do not have one yet.
  const homelands = peoples.map((_, p) => {
    const { year = 0, rate } = comingOf(p) ?? {};
    return year > 0 ? undefined : settle(p, homelandRandom, { rate });
  });
  const arrivals = homelands.map((homeland, p) =>
    homeland === undefined
      ? undefined
      : welcome(p, homeland, { year: comingOf(p)?.year ?? 0, day: 0 }),
  );

  const famines = famineSystem(map, peoples, weather, population, log);
  const network = new Network(settings.seed, new Roads(map.routes), skills);
  const forests = forestSystem(map, living, towns, log);
  const economy = createEconomy(
    settings.seed,
    map,
    ruleset,
    population,
    towns,
    network,
    skills,
    forests,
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
  const nudges = nudgeSystem(ruleset, realms, relations);
  const rulerPart = rulerSystem(realms, relations, persons, log, streams.open("history/rulers"));
  const blows = new Blows(population, persons, realms, rulerPart);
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
  const knowledge = knowledgeSystem(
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
  );
  const ancientSites = ancientSiteSystem(
    map,
    past.sites,
    religions.powers,
    population,
    towns,
    cultures,
    log,
    streams.open("history/ancient-sites"),
  );
  const buildings = buildingSystem(
    map,
    ruleset,
    towns,
    skills,
    forests,
    network,
    log,
    streams.open("history/buildings"),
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
    ancientSites,
    buildings,
    log,
    streams.open("history/special-events"),
  );
  const arrivalSystem: System = {
    name: "arrivals",
    run: (season) => {
      if (season.number !== 0) return;
      peoples.forEach(({ id }, p) => {
        const { year = 0, rate } = comingOf(p) ?? {};
        if (year <= 0 || year !== season.year) return;
        // Most of the good land may be taken, so they live closer to others.
        const random = streams.open(`history/homelands/${id}`);
        const homeland = settle(p, random, { rate, fullness: 1 });
        knowledge.arrive(p, welcome(p, homeland, dateOf(season)));
      });
    },
  };
  // In the order that they run in each season.
  const systems: System[] = [
    arrivalSystem,
    weatherSystem(map, weather, streams.open("history/weather")),
    special.land,
    disasterSystem(
      map,
      ruleset,
      weather,
      forests,
      population,
      towns,
      famines,
      blows,
      log,
      streams.open("history/disasters"),
    ),
    populationSystem(map, peoples, weather, living, market, population),
    settlementPart,
    realmPart,
    rulerPart,
    nudges,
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
      streams.open("history/unrest"),
    ),
    diplomacySystem(map, realms, relations, persons, log, streams.open("history/diplomacy")),
    buildings,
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
    diseaseSystem(ruleset, towns, famines, blows, log, streams.open("history/diseases")),
    forests,
    knowledge,
    ancientSites,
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
      ancientSites,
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
      nudges,
      log,
      streams.open("history/wars"),
    ),
    special.happening,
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
      layer: "forest",
      meaning: "Share of the history cell that is under trees.",
      unit: "%",
      numberType: "uint8",
      read: (cell) => map.forest[cell]! * forests.left[cell]! * 100,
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
    ancientSites: past.sites.map(({ record }) => record),
    magic: past.magic,
    tales,
    realms: finishRealms(realms),
    persons: persons.all.map(({ record }) => record),
    ...relations.finish(year),
    artifacts: [...artifacts.records],
    mines: economy.mines.records(),
    routes: network.records(),
    roads: network.roads.records(settings.seed, settings.snapshotYears),
    lostRoads: network.roads.lost,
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
