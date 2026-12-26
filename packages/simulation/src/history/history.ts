import type { GridInfo, Settings } from "@world-generator/schemas";
import type { RandomStreams } from "../basics/random.ts";
import type { GridValues } from "../bundle/grid.ts";
import { SEASONS, seasonsOf } from "./calendar.ts";
import type { HistoryMap } from "./history-map.ts";
import { Snapshots } from "./snapshots.ts";
import type { System } from "./system.ts";
import { createWeather, weatherSystem } from "./weather.ts";

export interface History {
  snapshots: { info: GridInfo; values: GridValues }[];
}

/** Called at the start of each year, to show how far the simulation has come. */
export type OnYear = (year: number, years: number) => void;

/** Simulates the history of the land, one season at a time. */
export function simulate(
  settings: Settings,
  map: HistoryMap,
  streams: RandomStreams,
  onYear?: OnYear,
): History {
  const weather = createWeather(map);

  // In the order that they run in each season.
  const systems: System[] = [weatherSystem(map, weather, streams.open("history/weather"))];
  const snapshots = new Snapshots(settings, [
    {
      layer: "harvest",
      meaning: "The harvest of the year before, as a percentage of the usual one.",
      unit: "%",
      numberType: "uint8",
      read: (cell) => (map.land[cell]! > 0 ? weather.harvest[cell]! * 100 : 0),
    },
  ]);

  for (const season of seasonsOf(settings)) {
    if (season.number === 0) {
      snapshots.take(season.year);
      onYear?.(season.year, settings.years);
    }
    for (const system of systems) system.run(season);
    if (season.number === SEASONS - 1 && season.year === settings.years - 1) {
      snapshots.take(settings.years);
    }
  }
  return { snapshots: snapshots.maps() };
}
