import type { HistoryEvent, People, Settlement } from "@world-generator/schemas";
import type { Culture } from "./cultures.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Figure } from "./persons.ts";
import type { Realm } from "./realms.ts";
import type { Religion } from "./religions.ts";
import type { Roads } from "./roads.ts";

/**
 * When a settlement counts as a port, a crossroads or a mining town: the loads that change to or
 * from ships there, the loads that only pass through, and the share of its people who live from
 * mines. The first two are for each person, with a least amount for the smallest settlements.
 */
const CHARACTER = { port: 0.3, shipped: 60, crossroads: 0.5, through: 150, mining: 0.25 };

/** What trade does for a settlement in one year. */
export interface TownTrade {
  /** People who find work through trade and mines, and only through mines. */
  work: number;
  mining: number;
  /** Food bought and sold this year, in years for one person. */
  foodIn: number;
  foodOut: number;
  /** Share of the goods that people wanted which they got. */
  supplied: number;
  /** Loads that passed through, and those that were moved to or from ships. */
  loads: number;
  shipped: number;
  /** Where goods came from: loads by good, then by the settlement that supplied them. */
  bought: Map<string, Map<Town, number>>;
  sold: Map<string, Map<Town, number>>;
}

export function noTrade(): TownTrade {
  return {
    work: 0,
    mining: 0,
    foodIn: 0,
    foodOut: 0,
    supplied: 0,
    loads: 0,
    shipped: 0,
    bought: new Map(),
    sold: new Map(),
  };
}

/** A settlement while the history runs. */
export interface Town {
  id: string;
  cell: number;
  record: Settlement;
  /** Who rules it, unless it is independent. */
  realm: Realm | undefined;
  founder: Figure | undefined;
  /** Whose ways most people in it follow. */
  culture: Culture;
  /** What most people in it believe. */
  religion: Religion;
  /** The last time that its ruler went after those who believe something else. */
  persecution?: HistoryEvent;
  /** How many of each people live in it, in the order of the ruleset. */
  people: Float64Array;
  /** Food in store. A person eats 1 in a year. */
  food: number;
  /** People on the land who bring their food here. */
  served: number;
  /** People that it has work for. */
  work: number;
  /** Share of the food that was missing in the last season. */
  hunger: number;
  /** People who died of hunger or left because of it, and who left for lack of work. */
  losses: { hunger: number; work: number };
  /** The last disaster or disease that killed many of its people, and the share who died. */
  blow?: { event: HistoryEvent; share: number };
  /** When the last mine that its people worked ran out. */
  emptied?: HistoryEvent;
  trade: TownTrade;
}

export interface Towns {
  /** Settlements that people live in, in the order that they were founded. */
  living: Town[];
  /** Every settlement that there ever was, in the same order. */
  all: Town[];
  /** The settlement that each cell sells its food to, if there is one near enough. */
  market: (Town | undefined)[];
  /** How far each cell seems to be from that settlement. Larger ones seem nearer. */
  effort: Float64Array;
}

export function createTowns({ land }: HistoryMap): Towns {
  return {
    living: [],
    all: [],
    market: new Array<undefined>(land.length).fill(undefined),
    effort: new Float64Array(land.length).fill(Infinity),
  };
}

export function sizeOf({ people }: Town): number {
  let sum = 0;
  for (let p = 0; p < people.length; p++) sum += people[p]!;
  return sum;
}

/** The most numerous people in a settlement, as a position in the ruleset. */
export function mainPeople({ people }: Town): number {
  let main = 0;
  for (let p = 1; p < people.length; p++) if (people[p]! > people[main]!) main = p;
  return main;
}

/** Saves how many people live in each settlement at the start of a year. */
export function saveSizes({ living }: Towns, year: number): void {
  for (const town of living) {
    const { populations } = town.record;
    if (populations[populations.length - 1]!.year === year) continue;
    populations.push({ year, population: Math.round(sizeOf(town)) });
  }
}

/** What a settlement lives from, judged by the work that it has. */
function findCharacter(town: Town, roads: Roads): Settlement["character"] {
  const { trade, record } = town;
  const size = Math.max(1, sizeOf(town), record.abandoned ? record.peak.population : 0);
  const through = trade.loads - countLoads(trade.bought) - countLoads(trade.sold);
  const character: Settlement["character"] = [];
  if (trade.shipped >= Math.max(CHARACTER.shipped, size * CHARACTER.port)) character.push("port");
  if (
    through >= Math.max(CHARACTER.through, size * CHARACTER.crossroads) &&
    roads.meetingAt(roads.pointAt(record.x, record.y)) >= 3
  ) {
    character.push("crossroads");
  }
  if (trade.mining >= size * CHARACTER.mining) character.push("mining");
  return character;
}

function countLoads(goods: TownTrade["bought"]): number {
  let sum = 0;
  for (const partners of goods.values()) for (const loads of partners.values()) sum += loads;
  return sum;
}

/** The finished records of every settlement. */
export function finishRecords(
  { all }: Towns,
  peoples: readonly People[],
  roads: Roads,
): Settlement[] {
  return all.map((town) => {
    const { record, people, trade } = town;
    const list = (goods: TownTrade["bought"], direction: "bought" | "sold") =>
      [...goods].flatMap(([good, partners]) =>
        [...partners]
          .filter(([other]) => !other.record.abandoned)
          .map(([other, loads]) => ({ good, direction, with: other.id, loads: Math.round(loads) }))
          .filter(({ loads }) => loads > 0)
          .sort((a, b) => b.loads - a.loads),
      );
    return {
      ...record,
      character: findCharacter(town, roads),
      trade: record.abandoned ? [] : [...list(trade.bought, "bought"), ...list(trade.sold, "sold")],
      peoples: Object.fromEntries(
        peoples.map(({ id }, p) => [id, record.abandoned ? 0 : Math.round(people[p]!)]),
      ),
    };
  });
}
