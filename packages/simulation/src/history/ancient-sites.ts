import type { AncientSite, HistoryEvent, Power } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import type { Past } from "../deep-history/deep-history.ts";
import type { Cultures } from "./cultures.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Population } from "./population.ts";
import type { System } from "./system.ts";
import { sizeOf, type Town, type Towns } from "./towns.ts";

/** When people come across an ancient site. */
const FINDING = {
  /** Chance each year, with this many people or more in the same cell and beside it. */
  chance: 0.04,
  people: 1500,
  /** Too few to look around. */
  least: 40,
};
/** How far people travel to an ancient site to pray, in cells. */
const HOLY = 4;

export interface AncientSites extends System {
  /** Those that people know of, in the order that they found them. */
  found: readonly { record: AncientSite; cell: number; event: HistoryEvent }[];
  /** The gods whose sites have been found near a settlement, and when that was. */
  godsNear(town: Town): ReadonlyMap<string, HistoryEvent>;
}

/** Lets people find what is left from before the history began. */
export function ancientSiteSystem(
  { columns, rows, land }: HistoryMap,
  sites: Past["sites"],
  powers: readonly Power[],
  population: Population,
  towns: Towns,
  cultures: Cultures,
  log: EventLog,
  random: Random,
): AncientSites {
  const found: { record: AncientSite; cell: number; event: HistoryEvent }[] = [];
  let hidden = [...sites];
  const distance = (a: number, b: number) =>
    Math.max(
      Math.abs((a % columns) - (b % columns)),
      Math.abs(Math.floor(a / columns) - Math.floor(b / columns)),
    );
  const around = (cell: number) => {
    const cells: number[] = [];
    const [column, row] = [cell % columns, Math.floor(cell / columns)];
    for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) {
      for (let c = Math.max(0, column - 1); c <= Math.min(columns - 1, column + 1); c++) {
        if (land[r * columns + c]! > 0) cells.push(r * columns + c);
      }
    }
    return cells;
  };

  return {
    name: "ancient-sites",
    found,
    run: (season) => {
      // In summer, when people travel.
      if (season.number !== 1) return;
      hidden = hidden.filter(({ record, cell }) => {
        const cells = around(cell);
        const near = towns.living.filter((town) => cells.includes(town.cell));
        let people = near.reduce((sum, town) => sum + sizeOf(town), 0);
        for (const values of population.people) for (const c of cells) people += values[c]!;
        if (people < FINDING.least) return true;
        if (!random.chance(FINDING.chance * Math.min(1, people / FINDING.people))) return true;
        const town = near.sort(
          (a, b) => distance(a.cell, cell) - distance(b.cell, cell) || sizeOf(b) - sizeOf(a),
        )[0];
        const culture = town?.culture ?? cultures.among(cells)!;
        const event = log.add({
          type: "ancient-site-found",
          date: dateOf(season),
          place: { x: record.x, y: record.y, region: record.region },
          participants: [
            { id: record.id, role: "ancient-site" },
            { id: culture.id, role: "culture" },
            ...(town ? [{ id: town.id, role: "settlement" }] : []),
          ],
          peoples: [culture.record.people],
          causes: [record.ruining ?? record.building, ...(town ? [town.record.founding] : [])],
          outcome: { found: record.kind },
          significance: 0.5,
        });
        record.found = event.date;
        record.finding = event.id;
        found.push({ record, cell, event });
        return false;
      });
    },
    godsNear: (town) => {
      const gods = new Map<string, HistoryEvent>();
      for (const { record, cell, event } of found) {
        if (record.power === undefined || distance(cell, town.cell) > HOLY) continue;
        const { kind } = powers.find(({ id }) => id === record.power)!;
        if (!gods.has(kind)) gods.set(kind, event);
      }
      return gods;
    },
  };
}
