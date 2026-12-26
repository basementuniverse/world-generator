import type { Random } from "../basics/random.ts";
import { Field } from "../land/field.ts";
import type { HistoryMap } from "./history-map.ts";
import type { System } from "./system.ts";

/** How far apart places are before their weather has little in common, on full-sized land, in metres. */
const REACH = 220_000;
/** How much of last year's long-term weather remains. Good and bad spells last for about 20 years. */
const MEMORY = 0.95;
/** Shares of a harvest that are due to the long-term weather and to this year's. */
const VARIATION = { spell: 0.6, year: 1 };
/** How strongly the weather moves harvests where there is no risk, and how much more at full risk. */
const EFFECT = { least: 0.1, risk: 0.22 };

export interface Weather {
  /** This year's harvest in each cell, where 1 is usual. */
  harvest: Float64Array;
}

export function createWeather({ land }: HistoryMap): Weather {
  return { harvest: new Float64Array(land.length).fill(1) };
}

/** Decides how good each year's harvest will be. Bad years spread over wide areas, and come in spells. */
export function weatherSystem(map: HistoryMap, weather: Weather, random: Random): System {
  const spacing = (REACH * map.size) / map.cellSize;
  const columns = Math.ceil(map.columns / spacing) + 2;
  const rows = Math.ceil(map.rows / spacing) + 2;
  const spells = Array.from({ length: columns * rows }, () => bell(random));
  const change = Math.sqrt(1 - MEMORY * MEMORY);
  const field = new Field(columns, rows);

  return {
    name: "weather",
    run: ({ number }) => {
      if (number !== 0) return;
      for (let i = 0; i < spells.length; i++) {
        spells[i] = spells[i]! * MEMORY + bell(random) * change;
        field.values[i] = spells[i]! * VARIATION.spell + bell(random) * VARIATION.year;
      }
      for (let cell = 0; cell < map.land.length; cell++) {
        const x = ((cell % map.columns) + 0.5) / spacing;
        const y = (Math.floor(cell / map.columns) + 0.5) / spacing;
        const effect = EFFECT.least + map.risk[cell]! * EFFECT.risk;
        weather.harvest[cell] = Math.max(0.1, Math.min(1.8, 1 + field.at(x, y) * effect));
      }
    },
  };
}

/** A random number around 0 that is usually between -1 and 1, and rarely beyond 2. */
function bell(random: Random): number {
  return (random.float() + random.float() + random.float() - 1.5) * 2;
}
