import type {
  GridInfo,
  HistoryEvent,
  Road,
  TradeLeg,
  Ruleset,
  Settings,
  Settlement,
} from "@world-generator/schemas";
import type { RandomStreams } from "../basics/random.ts";
import type { GridValues } from "../bundle/grid.ts";
import { SEASONS, seasonsOf } from "./calendar.ts";
import { settleHomelands } from "./arrival.ts";
import { EventLog } from "./event-log.ts";
import { famineSystem } from "./famine.ts";
import type { HistoryMap } from "./history-map.ts";
import { migrationSystem } from "./migration.ts";
import { createMarket, createPopulation, Living, populationSystem } from "./population.ts";
import { buildingSystem } from "./building.ts";
import { Network } from "./network.ts";
import { Roads } from "./roads.ts";
import { settlementSystem } from "./settlements.ts";
import { createTowns, finishRecords, saveSizes } from "./towns.ts";
import { createEconomy } from "./trade.ts";
import { Snapshots } from "./snapshots.ts";
import type { System } from "./system.ts";
import { Travel } from "./travel.ts";
import { createWeather, weatherSystem } from "./weather.ts";

export interface History {
  snapshots: { info: GridInfo; values: GridValues }[];
  events: HistoryEvent[];
  settlements: Settlement[];
  routes: TradeLeg[];
  roads: Road[];
}

/** Called at the start of each year, to show how far the simulation has come. */
export type OnYear = (year: number, years: number) => void;

/** Simulates the history of the land, one season at a time. */
export function simulate(
  settings: Settings,
  ruleset: Ruleset,
  map: HistoryMap,
  streams: RandomStreams,
  onYear?: OnYear,
): History {
  const { peoples } = ruleset;
  const weather = createWeather(map);
  const population = createPopulation(map);
  const living = new Living(map, peoples, population);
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
  peoples.forEach(({ id }, p) => {
    const { x, y } = map.sites[homelands[p]!]!;
    const region = map.regions[map.region[homelands[p]!]!]!.id;
    const people = population.people[p]!.reduce((sum, count) => sum + count, 0);
    log.add({
      type: "arrival",
      date: { year: 0, day: 0 },
      place: { x, y, region },
      peoples: [id],
      outcome: { people: Math.round(people) },
      significance: 1,
    });
  });

  const famines = famineSystem(map, peoples, weather, population, log);
  const network = new Network(settings.seed, new Roads(map.routes));
  const economy = createEconomy(
    map,
    ruleset,
    population,
    towns,
    network,
    log,
    streams.open("history/discoveries"),
  );
  // In the order that they run in each season.
  const systems: System[] = [
    weatherSystem(map, weather, streams.open("history/weather")),
    populationSystem(map, peoples, weather, living, market, population),
    settlementSystem(
      settings.seed,
      map,
      peoples,
      travel,
      market,
      population,
      famines,
      economy,
      towns,
      log,
    ),
    buildingSystem(map, ruleset, towns, network, log, streams.open("history/buildings")),
    migrationSystem(
      map,
      peoples,
      living,
      travel,
      population,
      streams.open("history/migration"),
      famines.moved,
    ),
    famines,
  ];
  const snapshots = new Snapshots(settings, [
    ...peoples.map(({ id }, p) => ({
      layer: `population-${id}`,
      meaning: "The number of this people in the history cell.",
      numberType: "uint32" as const,
      read: (cell: number) => population.people[p]![cell]!,
    })),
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
    network.save(year);
  };
  for (const season of seasonsOf(settings)) {
    if (season.number === 0) {
      if (snapshots.take(season.year)) save(season.year);
      onYear?.(season.year, settings.years);
    }
    for (const system of systems) system.run(season);
    if (season.number === SEASONS - 1 && season.year === settings.years - 1) {
      if (snapshots.take(settings.years)) save(settings.years);
    }
  }
  return {
    snapshots: snapshots.maps(),
    events: log.events,
    settlements: finishRecords(towns, peoples, network.roads),
    routes: network.records(),
    roads: network.roads.records(settings.seed, settings.snapshotYears),
  };
}
