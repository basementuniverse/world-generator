import type { People } from "@world-generator/schemas";
import { exp } from "../basics/math.ts";
import type { HistoryMap } from "./history-map.ts";
import { SEASONS } from "./calendar.ts";
import type { Skills } from "./knowledge.ts";
import type { System } from "./system.ts";
import type { Weather } from "./weather.ts";

/**
 * Food that people could gather if land were endless, as a multiple of what they eat. Each extra
 * person on the same land adds less than the one before.
 */
const EFFORT = 2;
/** Share of the year's food that each season brings, from spring to winter. */
const YIELD = [0.2, 0.25, 0.4, 0.15] as const;
/** Food that people can keep, in years, and the share of it that spoils each season. */
const STORE = { most: 0.5, spoils: 0.08 };
/** Share of people without any food at all who die each season. */
const STARVATION = 0.12;
/** Food for each person at which a people grows as fast as it can, where 1 is just enough. */
const PLENTY = 1.25;

/** Who lives in each history cell, and what they have to eat. */
export interface Population {
  /** The number of each people in each cell, in the order of the ruleset. Fractions are kept. */
  people: readonly Float64Array[];
  /** Food in store in each cell. A person eats 1 in a year. */
  food: Float64Array;
  /** Share of the food that people needed in the last season, but did not have. */
  hunger: Float64Array;
  /** The same for the year so far, or for the whole year before at the start of one. */
  hungerThisYear: Float64Array;
  /** People in each cell who starved in the year so far. */
  starved: Float64Array;
}

/** What people on the land sell to the settlements around them. */
export interface Market {
  /** Share of the food grown in each cell that is sold. */
  share: Float64Array;
  /** Food sold in each cell since the settlements last collected it. */
  sold: Float64Array;
}

export function createMarket({ land }: HistoryMap): Market {
  return { share: new Float64Array(land.length), sold: new Float64Array(land.length) };
}

export function createPopulation({ land, homes }: HistoryMap): Population {
  return {
    people: homes.map(() => new Float64Array(land.length)),
    food: new Float64Array(land.length),
    hunger: new Float64Array(land.length),
    hungerThisYear: new Float64Array(land.length),
    starved: new Float64Array(land.length),
  };
}

/** Finds how much the land offers, given who lives on it. */
export class Living {
  /** The same as `limit`, for people who know nothing that would help them. */
  readonly #limits: readonly Float64Array[];
  readonly #people: readonly Float64Array[];
  readonly #skills: Skills;

  constructor(map: HistoryMap, peoples: readonly People[], population: Population, skills: Skills) {
    const area = (map.cellSize * map.cellSize) / 1e6;
    this.#people = population.people;
    this.#skills = skills;
    this.#limits = peoples.map(({ density }, p) =>
      map.homes[p]!.map((home, cell) =>
        home > 0 ? home * area * density + map.wildFood[cell]! : 0,
      ),
    );
  }

  /** The people that a cell could feed. Newcomers from another cell bring what they know. */
  limit(people: number, cell: number, from = cell): number {
    const skill = Math.max(this.#skills.foodAt(cell), this.#skills.foodAt(from));
    return this.#limits[people]![cell]! * (1 + skill);
  }

  /** How full a cell is, where 1 is as many people as its land could ever feed. */
  fullness(cell: number): number {
    let sum = 0;
    for (let p = 0; p < this.#people.length; p++) {
      const count = this.#people[p]![cell]!;
      if (count > 0) sum += count / Math.max(1, this.limit(p, cell));
    }
    return sum;
  }

  /** Food for each person in a usual year, given how full their cell is. 1 is just enough. */
  foodAt(fullness: number): number {
    return fullness < 1e-6 ? EFFORT : (1 - exp(-EFFORT * fullness)) / fullness;
  }
}

/** Grows and eats food, and lets people increase when there is plenty and starve when there is not. */
export function populationSystem(
  map: HistoryMap,
  peoples: readonly People[],
  weather: Weather,
  living: Living,
  market: Market,
  population: Population,
): System {
  const { people, food, hunger, hungerThisYear, starved } = population;
  return {
    name: "population",
    run: ({ number }) => {
      if (number === 0) {
        hungerThisYear.fill(0);
        starved.fill(0);
      }
      for (let cell = 0; cell < map.land.length; cell++) {
        let total = 0;
        for (let p = 0; p < people.length; p++) total += people[p]![cell]!;
        if (total === 0) {
          food[cell] = hunger[cell] = 0;
          continue;
        }
        const usual = living.foodAt(living.fullness(cell));
        const season = map.isSouth[cell] ? (number + 2) % SEASONS : number;
        const grown = total * usual * YIELD[season]! * weather.harvest[cell]!;
        const need = total / SEASONS;
        // The hungry sell little.
        const share = market.share[cell]! * Math.max(0, 1 - hunger[cell]! * 3);
        market.sold[cell]! += grown * share;
        const available = food[cell]! * (1 - STORE.spoils) + grown * (1 - share);
        const missing = Math.max(0, 1 - available / need);
        food[cell] = Math.min(total * STORE.most, Math.max(0, available - need));
        hunger[cell] = missing;
        hungerThisYear[cell]! += missing / SEASONS;

        const comfort =
          missing > 0 ? 0 : Math.max(0, Math.min(1, (usual * (1 - share) - 1) / (PLENTY - 1)));
        for (let p = 0; p < people.length; p++) {
          const count = people[p]![cell]!;
          if (count === 0) continue;
          const change = (peoples[p]!.growth * comfort) / SEASONS - missing * STARVATION;
          starved[cell]! += count * missing * STARVATION;
          const left = count * (1 + change);
          people[p]![cell] = left < 1 ? 0 : left;
        }
      }
    },
  };
}
