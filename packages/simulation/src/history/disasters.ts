import type { Disaster, HistoryEvent, Ruleset } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import type { Blows } from "./blows.ts";
import { SEASONS, type Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Troubles } from "./famine.ts";
import type { Forests } from "./forests.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Population } from "./population.ts";
import type { System } from "./system.ts";
import { sizeOf, type Towns } from "./towns.ts";
import type { Weather } from "./weather.ts";

/** Fewest people who must live where a disaster strikes for anybody to remember it. */
const LEAST_PEOPLE = 300;
/** The land that the ruleset counts disasters for, in square km. */
const AREA = 100_000;
const NAMES = ["spring", "summer", "autumn", "winter"];

/** Lets disasters strike the kinds of land that the ruleset says. */
export function disasterSystem(
  map: HistoryMap,
  { disasters, peoples }: Ruleset,
  weather: Weather,
  forests: Forests,
  population: Population,
  towns: Towns,
  troubles: Troubles,
  blows: Blows,
  log: EventLog,
  random: Random,
): System {
  const km = map.cellSize / 1000;
  const kinds = disasters.map((disaster) => {
    const cells = map.dangers.get(disaster.id) ?? [];
    return { disaster, cells, chance: (cells.length * km * km) / AREA / disaster.each };
  });

  /** The cells that are near enough, and how hard each is hit, from 0 to 1. */
  const around = (middle: number, reach: number) => {
    const { columns, rows, land } = map;
    const [column, row] = [middle % columns, Math.floor(middle / columns)];
    const steps = Math.floor(reach / km);
    const found: { cell: number; force: number }[] = [];
    for (let r = Math.max(0, row - steps); r <= Math.min(rows - 1, row + steps); r++) {
      for (let c = Math.max(0, column - steps); c <= Math.min(columns - 1, column + steps); c++) {
        const distance = Math.sqrt((r - row) * (r - row) + (c - column) * (c - column)) * km;
        const cell = r * columns + c;
        if (distance > reach || land[cell] === 0) continue;
        found.push({ cell, force: 1 - distance / (reach + km) });
      }
    }
    return found;
  };

  const strike = (disaster: Disaster, middle: number, season: Season) => {
    const { effects } = disaster;
    // No two are ever the same.
    const strength = random.range(0.4, 1.4);
    const cells = around(middle, disaster.reach);
    const forceAt = new Map(cells.map(({ cell, force }) => [cell, Math.min(1, force * strength)]));
    const hit = towns.living.filter(({ cell }) => forceAt.has(cell));
    const counts = peoples.map(({ id }, p) => {
      let count = hit.reduce((sum, { people }) => sum + people[p]!, 0);
      for (const { cell } of cells) count += population.people[p]![cell]!;
      return { id, count };
    });
    const people = counts.reduce((sum, { count }) => sum + count, 0);
    const cleared = disaster.afterClearing ? forests.clearedAt(middle) : undefined;
    for (const [cell, force] of forceAt) {
      forests.burn(cell, effects.trees * force);
      weather.harvest[cell]! *= 1 - effects.harvest * force;
    }
    if (people < LEAST_PEOPLE) return;

    const { x, y } = map.sites[middle]!;
    const region = map.regions[map.region[middle]!]!.id;
    const [largest] = [...hit].sort((a, b) => sizeOf(b) - sizeOf(a));
    const isInTown = largest?.cell === middle;
    const event: HistoryEvent = log.add({
      type: "disaster",
      date: dateOf(season),
      place: { x, y, region, ...(isInTown && { settlement: largest.id }) },
      participants: hit.map(({ id }) => ({ id, role: "settlement" })),
      peoples: counts
        .filter(({ count }) => count >= 1)
        .sort((a, b) => b.count - a.count)
        .map(({ id }) => id),
      causes: cleared ? [cleared.id] : [],
      outcome: { kind: disaster.id },
      significance: 0.15 + (people * effects.deaths * strength) / 1500,
    });
    let deaths = 0;
    for (const [cell, force] of forceAt) {
      deaths += blows.strikeLand(cell, effects.deaths * force);
      if (effects.harvest > 0) troubles.spoiled(cell, event);
    }
    let damaged = 0;
    for (const town of hit) {
      const force = forceAt.get(town.cell)!;
      deaths += blows.strikeTown(town, effects.deaths * force, event, season, "disaster");
      for (const building of town.record.buildings) {
        if (!random.chance(effects.damage * force)) continue;
        (building.damaged ??= []).push({ date: event.date, event: event.id });
        damaged++;
      }
    }
    event.outcome["deaths"] = Math.round(deaths);
    if (damaged > 0) event.outcome["damaged"] = damaged;
  };

  return {
    name: "disasters",
    run: (season) => {
      // Only one in the same place, or nobody could tell them apart.
      const struck = new Set<number>();
      for (const { disaster, cells, chance } of kinds) {
        const { season: name, afterClearing = 0 } = disaster;
        // With a season of its own, all of a year's chances are in it.
        const isRare = name === undefined;
        const most = 1 + afterClearing;
        if (!random.chance(Math.min(1, (chance * most) / (isRare ? SEASONS : 1)))) continue;
        const cell = random.pick(cells);
        const now = map.isSouth[cell] ? (season.number + 2) % SEASONS : season.number;
        if (!isRare && NAMES[now] !== name) continue;
        if (!random.chance((1 + afterClearing * (1 - forests.left[cell]!)) / most)) continue;
        if (struck.has(cell)) continue;
        struck.add(cell);
        strike(disaster, cell, season);
      }
    },
  };
}
