import type { Season } from "./calendar.ts";

/**
 * One part of the simulation, such as weather or food. Each keeps to its own subject, and is given
 * only the map, the state that it reads or changes, and its own random numbers. A test can therefore
 * run one by itself on a small map.
 */
export interface System {
  readonly name: string;
  run(season: Season): void;
}
