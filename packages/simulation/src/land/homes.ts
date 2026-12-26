import type { Ruleset, Settings } from "@world-generator/schemas";
import type { LandMap } from "./climate.ts";
import type { Ground, Surface } from "./surface.ts";

/** History cells with at least this value, from 0 to 100, are good land for a people. */
export const GOOD_LAND = 50;

/** Finds how well each people could live in each history cell, from 0 to 100. */
export function findHomes(
  settings: Settings,
  { peoples, biomes }: Ruleset,
  { info, isSea }: Ground,
  { biome, soil }: Surface,
  isMountain: Uint8Array,
): LandMap[] {
  const { columns, rows } = settings.size;
  const side = settings.cellSize / settings.terrainSpacing;
  const cellOf = (i: number) =>
    Math.floor(Math.floor(i / info.columns) / side) * columns +
    Math.floor((i % info.columns) / side);
  // A people that lives in mountains can use the whole of a cell that reaches them.
  const hasMountain = new Uint8Array(columns * rows);
  for (let i = 0; i < isMountain.length; i++) if (isMountain[i]) hasMountain[cellOf(i)] = 1;

  return peoples.map(({ id, home }) => {
    const weights = biomes.map(({ id: name }) =>
      Object.hasOwn(home.biomes, name) ? home.biomes[name]! : 0,
    );
    const total = new Float64Array(columns * rows);
    for (let i = 0; i < isSea.length; i++) {
      if (isSea[i]) continue;
      const growth = 1 - home.soil * (1 - soil.values[i]! / 100);
      total[cellOf(i)]! += weights[biome.values[i]!]! * growth;
    }
    const values = Uint8Array.from(total, (sum, cell) => {
      const mountains = hasMountain[cell] ? 1 : 1 - home.mountains;
      return Math.round((100 * sum * mountains) / (side * side));
    });
    return {
      info: {
        path: `land/homes/${id}.bin`,
        layer: `home-${id}`,
        meaning: `How well this people could live in the history cell, from 0 to 100. From ${GOOD_LAND}, it is good land for them.`,
        numberType: "uint8",
        columns,
        rows,
        spacing: settings.cellSize,
        origin: { x: settings.cellSize / 2, y: settings.cellSize / 2 },
      },
      values,
    };
  });
}

/** Counts the history cells that are good land. */
export function countGood(home: ArrayLike<number>): number {
  let count = 0;
  for (let cell = 0; cell < home.length; cell++) if (home[cell]! >= GOOD_LAND) count++;
  return count;
}

/** Says which peoples have too little good land in a world. */
export class NotEnoughLandError extends Error {}

/** Stops with an explanation if a people has too little good land to begin on. */
export function assertEnoughLand({ peoples }: Ruleset, homes: readonly LandMap[]): void {
  const problems = peoples.flatMap(({ id, home }, n) => {
    const found = countGood(homes[n]!.values);
    if (found >= home.least) return [];
    return [`${found} good history cells for the people "${id}", which needs ${home.least}`];
  });
  if (problems.length === 0) return;
  throw new NotEnoughLandError(
    `This world has only ${problems.join(", and ")}. Try another seed, a larger world or less sea.`,
  );
}
