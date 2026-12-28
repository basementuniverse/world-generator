import type { HistoryEvent, People } from "@world-generator/schemas";
import { dateOf, type EventLog } from "./event-log.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Population } from "./population.ts";
import type { System } from "./system.ts";
import type { Weather } from "./weather.ts";

/** Fewest people that a region needs for its troubles to be recorded. */
const LEAST_PEOPLE = 1500;
/** Harvests below this share of the usual are recorded as failed. */
const FAILED = 0.72;
/** Share of a region's people who must starve in a year for a famine to begin, and to go on. */
const FAMINE = { begins: 0.02, continues: 0.01 };
/** Years after a famine in which people who fled from it are still remembered as refugees. */
const REMEMBERED = 10;

/** The troubles that later events can have as a cause. */
export interface Troubles {
  /** The famine in a cell's region, if there is or was one within the last few years. */
  famineAt: (cell: number, year: number) => HistoryEvent | undefined;
  /** Notes that a disaster ruined a part of this year's harvest. */
  spoiled: (cell: number, disaster: HistoryEvent) => void;
  /** Notes that people moved, so that refugees are remembered where they arrive. */
  moved: (from: number, to: number, count: number) => void;
  /** People who fled from a famine to a cell within the last few years, and the famine. */
  refugeesAt: (cell: number, year: number) => { famine: HistoryEvent; count: number } | undefined;
}

/** Records failed harvests and famines, by region. */
export function famineSystem(
  { region, regions }: HistoryMap,
  peoples: readonly People[],
  weather: Weather,
  population: Population,
  log: EventLog,
): System & Troubles {
  /** The last failed harvest and famine in each region. */
  const failures = new Map<number, HistoryEvent>();
  const famines = new Map<number, { event: HistoryEvent; lastYear: number }>();
  /** The last disaster that ruined harvests in each region. */
  const disasters = new Map<number, HistoryEvent>();
  const refugees = new Map<number, { famine: HistoryEvent; count: number }>();
  const counts = regions.map(() => new Float64Array(peoples.length));
  const harvests = new Float64Array(regions.length);
  const deaths = new Float64Array(regions.length);

  const add = () => {
    for (const byPeople of counts) byPeople.fill(0);
    harvests.fill(0);
    deaths.fill(0);
    for (let cell = 0; cell < region.length; cell++) {
      const r = region[cell]!;
      if (r < 0) continue;
      let total = 0;
      for (let p = 0; p < peoples.length; p++) {
        const count = population.people[p]![cell]!;
        counts[r]![p]! += count;
        total += count;
      }
      harvests[r]! += weather.harvest[cell]! * total;
      deaths[r]! += population.starved[cell]!;
    }
  };
  /** The peoples in a region, with the most numerous first. */
  const peoplesIn = (r: number) =>
    peoples
      .map(({ id }, p) => ({ id, count: counts[r]![p]! }))
      .filter(({ count }) => count > 0)
      .sort((a, b) => b.count - a.count)
      .map(({ id }) => id);
  const placeOf = (r: number) => ({ x: regions[r]!.x, y: regions[r]!.y, region: regions[r]!.id });

  return {
    name: "famine",
    run: (season) => {
      const { year, number } = season;
      // Harvests are judged in autumn, and hunger at the end of winter.
      if (number !== 2 && number !== 3) return;
      add();
      for (let r = 0; r < regions.length; r++) {
        const total = counts[r]!.reduce((sum, count) => sum + count, 0);
        if (total < LEAST_PEOPLE) continue;
        if (number === 2) {
          const harvest = harvests[r]! / total;
          if (harvest >= FAILED) continue;
          const event = log.add({
            type: "failed-harvest",
            date: dateOf(season),
            place: placeOf(r),
            peoples: peoplesIn(r),
            causes: disasters.get(r)?.date.year === year ? [disasters.get(r)!.id] : [],
            outcome: { harvest: Math.round(harvest * 100) / 100 },
            significance: 0.1 + (FAILED - harvest) * 0.6,
          });
          failures.set(r, event);
          continue;
        }
        const share = deaths[r]! / (total + deaths[r]!);
        const famine = famines.get(r);
        if (famine?.lastYear === year - 1 && share >= FAMINE.continues) {
          famine.lastYear = year;
          const { outcome } = famine.event;
          outcome["deaths"] = (outcome["deaths"] as number) + Math.round(deaths[r]!);
          outcome["years"] = (outcome["years"] as number) + 1;
        } else if (share >= FAMINE.begins) {
          const failure = failures.get(r);
          const isRecent = failure !== undefined && failure.date.year >= year - 1;
          const disaster = disasters.get(r);
          const isRuined = disaster !== undefined && disaster.date.year >= year - 1;
          const event = log.add({
            type: "famine",
            date: dateOf(season),
            place: placeOf(r),
            peoples: peoplesIn(r),
            causes: isRecent ? [failure.id] : isRuined ? [disaster.id] : [],
            outcome: { deaths: Math.round(deaths[r]!), years: 1 },
            significance: 0.3 + share * 4,
          });
          famines.set(r, { event, lastYear: year });
        }
      }
    },
    famineAt: (cell, year) => {
      const famine = famines.get(region[cell]!);
      return famine && famine.lastYear >= year - REMEMBERED ? famine.event : undefined;
    },
    spoiled: (cell, disaster) => {
      disasters.set(region[cell]!, disaster);
    },
    moved: (from, to, count) => {
      if (population.hunger[from] === 0) return;
      const famine = famines.get(region[from]!)?.event;
      if (!famine) return;
      const known = refugees.get(to);
      if (known?.famine === famine) known.count += count;
      else refugees.set(to, { famine, count });
    },
    refugeesAt: (cell, year) => {
      const known = refugees.get(cell);
      return known && known.famine.date.year >= year - REMEMBERED ? known : undefined;
    },
  };
}
