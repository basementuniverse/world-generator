import type { Building, Deposit, People, Resource, Ruleset } from "@world-generator/schemas";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import { RandomStreams } from "../src/basics/random.ts";
import { buildingSystem } from "../src/history/building.ts";
import { EventLog } from "../src/history/event-log.ts";
import { famineSystem } from "../src/history/famine.ts";
import { Network } from "../src/history/network.ts";
import {
  createMarket,
  createPopulation,
  Living,
  populationSystem,
} from "../src/history/population.ts";
import { Roads } from "../src/history/roads.ts";
import { settlementSystem } from "../src/history/settlements.ts";
import { createTowns } from "../src/history/towns.ts";
import { createEconomy } from "../src/history/trade.ts";
import { Travel } from "../src/history/travel.ts";
import { createWeather } from "../src/history/weather.ts";
import { type CellKind, drawMap } from "./draw-map.ts";

export interface SmallSetting {
  resources?: Resource[];
  buildings?: Building[];
  deposits?: Deposit[];
}

/** Runs farming, trade, settlements, buildings and famines on a hand-made map, without migration. */
export function runSmall(
  lines: readonly string[],
  kinds: Readonly<Record<string, CellKind>>,
  { resources = [], buildings = [], deposits = [] }: SmallSetting = {},
) {
  const map = drawMap(lines, kinds, deposits);
  const peoples = [rulesetFile.peoples[0] as unknown as People];
  const ruleset = { peoples, resources, buildings } as unknown as Ruleset;
  const streams = new RandomStreams("test");
  const weather = createWeather(map);
  const population = createPopulation(map);
  const market = createMarket(map);
  const towns = createTowns(map);
  const log = new EventLog("test");
  const living = new Living(map, peoples, population);
  const famines = famineSystem(map, peoples, weather, population, log);
  const network = new Network("test", new Roads(map.routes));
  const economy = createEconomy(
    map,
    ruleset,
    population,
    towns,
    network,
    log,
    streams.open("discoveries"),
  );
  const systems = [
    populationSystem(map, peoples, weather, living, market, population),
    settlementSystem(
      "test",
      map,
      peoples,
      new Travel(map),
      market,
      population,
      famines,
      economy,
      towns,
      log,
    ),
    buildingSystem(map, ruleset, towns, network, log, streams.open("buildings")),
    famines,
  ];
  let year = 0;
  const run = (years: number) => {
    for (const end = year + years; year < end; year++) {
      for (let number = 0; number < 4; number++) {
        for (const system of systems) system.run({ year, number, day: number * 90 });
      }
    }
  };
  return { map, weather, population, towns, network, economy, log, run };
}
