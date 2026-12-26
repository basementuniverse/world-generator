import type { Settings } from "@world-generator/schemas";

export const SEASONS = 4;

/** One step of the simulation. */
export interface Season {
  year: number;
  /** 0 to 3, from spring to winter in the north. */
  number: number;
  /** The first day of the season. Day 0 is the spring equinox. */
  day: number;
}

/** Every season of the history, in order. */
export function* seasonsOf({ years, calendar }: Settings): Generator<Season, void, undefined> {
  for (let year = 0; year < years; year++) {
    for (let number = 0; number < SEASONS; number++) {
      yield { year, number, day: (number * calendar.daysPerYear) / SEASONS };
    }
  }
}
