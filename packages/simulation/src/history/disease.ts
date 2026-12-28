import type { Disease, HistoryEvent, Ruleset } from "@world-generator/schemas";
import { exp } from "../basics/math.ts";
import type { Random } from "../basics/random.ts";
import { blowAt, type Blows } from "./blows.ts";
import { SEASONS, type Season } from "./calendar.ts";
import { dateOf, type EventLog, isBefore } from "./event-log.ts";
import type { Troubles } from "./famine.ts";
import type { System } from "./system.ts";
import { sizeOf, type Town, type Towns } from "./towns.ts";

/** The people that the ruleset counts outbreaks for. */
const PEOPLE = 100_000;
/** Fewest people in a settlement where a disease can begin. */
const CROWD = 300;
/** How much likelier it begins where everybody is hungry, and where ships come and go. */
const BEGINS = { hunger: 4, port: 1 };
/** How much worse it is for the hungry, and how much less so for those who live apart on the land. */
const WORSE = { hunger: 0.8, land: 0.35 };
/** Most of a settlement that can die at once. */
const MOST = 0.6;
/** Years after a famine or a disaster in which a disease counts as a result of it. */
const FOLLOWS = 2;

interface Epidemic {
  disease: Disease;
  event: HistoryEvent;
  /** Settlements where it is now. */
  front: Town[];
  reached: Set<Town>;
  deaths: number;
}

/** Lets diseases begin where many people live together, and travel with trade. */
export function diseaseSystem(
  { diseases }: Ruleset,
  towns: Towns,
  troubles: Troubles,
  blows: Blows,
  log: EventLog,
  random: Random,
): System {
  /** For each disease, the year in which each settlement last had it. */
  const last = new Map(diseases.map(({ id }) => [id, new Map<Town, number>()]));
  let epidemics: Epidemic[] = [];

  /** The land around each settlement. */
  const findLand = () => {
    const cells = new Map<Town, number[]>();
    towns.market.forEach((town, cell) => {
      if (!town) return;
      const own = cells.get(town);
      if (own) own.push(cell);
      else cells.set(town, [cell]);
    });
    return cells;
  };

  /** Lets people in a settlement and around it fall ill. */
  const infect = (epidemic: Epidemic, town: Town, land: readonly number[], season: Season) => {
    const { disease, event, reached } = epidemic;
    reached.add(town);
    const before = last.get(disease.id)!.get(town);
    // Those who lived through it before do not fall ill again.
    const open =
      before === undefined
        ? 1
        : Math.min(1, (season.year - before) / Math.max(1, disease.remembered));
    last.get(disease.id)!.set(town, season.year);
    const share = Math.min(
      MOST,
      disease.deaths * random.range(0.3, 1.7) * open * (1 + WORSE.hunger * town.hunger),
    );
    for (const cell of land) epidemic.deaths += blows.strikeLand(cell, share * WORSE.land);
    epidemic.deaths += blows.strikeTown(town, share, event, season, "disease");
    event.outcome["deaths"] = Math.round(epidemic.deaths);
    event.outcome["settlements"] = reached.size;
    event.significance = Math.round(Math.min(1, 0.2 + epidemic.deaths / 8000) * 100) / 100;
  };

  const begin = (disease: Disease, season: Season, cells: ReadonlyMap<Town, number[]>) => {
    const crowds = towns.living.filter((town) => sizeOf(town) >= CROWD);
    if (crowds.length === 0) return;
    const town = random.pickWeighted(crowds, (town) => {
      const size = sizeOf(town);
      const ships = Math.min(1, town.trade.shipped / size);
      return size * (1 + BEGINS.hunger * town.hunger) * (1 + BEGINS.port * ships);
    });
    const { x, y, region } = town.record;
    const { year } = season;
    // The same one does not begin twice in one year, and no two begin together in one place.
    if (last.get(disease.id)!.get(town) === year) return;
    const date = dateOf(season);
    const begun = epidemics.filter(({ event }) => event.place.settlement === town.id);
    if (begun.some(({ event }) => !isBefore(event.date, date))) return;
    const causes = [troubles.famineAt(town.cell, year), blowAt(town, year)].flatMap((event) =>
      event && event.date.year >= year - FOLLOWS ? [event.id] : [],
    );
    const event = log.add({
      type: "epidemic",
      date,
      place: { x, y, region, settlement: town.id },
      participants: [{ id: town.id, role: "settlement" }],
      peoples: [town.culture.record.people],
      causes,
      outcome: { kind: disease.id, deaths: 0, settlements: 1 },
      significance: 0.2,
    });
    const epidemic: Epidemic = { disease, event, front: [town], reached: new Set(), deaths: 0 };
    infect(epidemic, town, cells.get(town) ?? [], season);
    epidemics.push(epidemic);
  };

  /** Carries a disease to those who trade with a settlement where it is. */
  const spread = (epidemic: Epidemic, season: Season, cells: ReadonlyMap<Town, number[]>) => {
    const { disease, event, front, reached } = epidemic;
    const next: Town[] = [];
    for (const town of front) {
      const loads = new Map<Town, number>();
      for (const goods of [town.trade.bought, town.trade.sold]) {
        for (const partners of goods.values()) {
          for (const [other, count] of partners) loads.set(other, (loads.get(other) ?? 0) + count);
        }
      }
      for (const [other, count] of loads) {
        if (reached.has(other) || other.record.abandoned) continue;
        // Its record says that it was there from the start.
        if (!isBefore(other.record.founded, event.date)) continue;
        if (!random.chance(1 - exp((-disease.spread * count) / 100))) continue;
        event.participants.push({ id: other.id, role: "settlement" });
        const { people } = other.culture.record;
        if (!event.peoples.includes(people)) event.peoples.push(people);
        infect(epidemic, other, cells.get(other) ?? [], season);
        next.push(other);
      }
    }
    epidemic.front = next;
  };

  return {
    name: "diseases",
    run: (season) => {
      let cells: Map<Town, number[]> | undefined;
      for (const epidemic of epidemics) spread(epidemic, season, (cells ??= findLand()));
      epidemics = epidemics.filter(({ front }) => front.length > 0);
      const people = towns.living.reduce((sum, town) => sum + sizeOf(town), 0);
      for (const disease of diseases) {
        if (!random.chance(Math.min(1, people / PEOPLE / disease.each / SEASONS))) continue;
        begin(disease, season, (cells ??= findLand()));
      }
    },
  };
}
