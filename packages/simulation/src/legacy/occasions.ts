import type {
  HistoryDate,
  HistoryEvent,
  Mine,
  Point,
  Realm,
  Ruleset,
  Settlement,
  SitePurpose,
} from "@world-generator/schemas";
import type { RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import { distanceBetween } from "./ground.ts";

/** Years until people build something to remember an event. */
const LATER = {
  monument: { least: 1, most: 8 },
  shrine: { least: 0, most: 5 },
  lair: { least: 0, most: 3 },
};
/** Farthest that a settlement is near something, in metres. */
export const NEAR = 40_000;
/** Years after people left a place in which the road there was still lost because of it. */
const FORGOTTEN = 15;

/** Something that can leave a site behind. */
export interface Occasion {
  purpose: Exclude<SitePurpose, "tomb">;
  /** What the site's id is made from. */
  from: string;
  /** Why, and how large it was, as the ruleset compares them. */
  because: string;
  size: number;
  date: HistoryDate;
  place: Point;
  /** Whether it can only be at exactly this place. */
  isFixed: boolean;
  /** The settlement that it belongs to, or that is near. */
  town: Settlement;
  of?: string;
  /** The religion of those who build it, if it is not that of the settlement. */
  religion?: string;
  /** The event that made it a site, if there is one in the history. */
  event?: HistoryEvent;
  causes: string[];
  /** When it is gone again. */
  ended?: HistoryDate;
}

/** Finds everything in a history that could leave a site behind, apart from tombs, in order. */
export function findOccasions(
  years: number,
  { sites: kinds }: Ruleset,
  { events, settlements, realms, wars, religions, mines, lostRoads }: History,
  streams: RandomStreams,
): Occasion[] {
  const towns = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  const lands = new Map(realms.map((realm) => [realm.id, realm]));
  const conflicts = new Map(wars.map((war) => [war.id, war]));
  const godOf = new Map(religions.map(({ id, power }) => [id, power]));
  /** The settlement that stands on each ruin. */
  const later = new Map(settlements.map((settlement) => [settlement.previous, settlement]));
  const purposes = new Set(kinds.map(({ purpose }) => purpose));
  const result: Occasion[] = [];
  const add = (occasion: Occasion) => {
    if (purposes.has(occasion.purpose) && occasion.date.year < years) result.push(occasion);
  };

  /** The settlement where people live that is nearest to a place on a date. */
  const nearest = (place: Point, date: HistoryDate): Settlement | undefined => {
    let best: Settlement | undefined;
    let least = NEAR;
    for (const town of settlements) {
      if (!isLivedIn(town, date)) continue;
      const distance = distanceBetween(town, place);
      if (distance >= least) continue;
      least = distance;
      best = town;
    }
    return best;
  };
  const capitalOf = (realm: Realm | undefined, date: HistoryDate) => {
    if (!realm || (realm.ended && !isBefore(date, realm.ended))) return undefined;
    const capital = realm.capitals.findLast(({ from }) => !isBefore(date, from));
    const town = towns.get(capital?.settlement ?? "");
    return town && isLivedIn(town, date) ? town : undefined;
  };

  /** What people do in memory of an event: something that they build, a few years later. */
  const remember = (event: HistoryEvent, purpose: "monument" | "shrine" | "lair") => {
    const { id, type, date, place, participants, outcome } = event;
    const { least, most } = LATER[purpose];
    const year = date.year + streams.open(`legacy/${purpose}/${id}`).integer(least, most);
    const then = { year, day: date.day };
    const find = (role: string) => participants.find((other) => other.role === role)?.id;
    const shared = {
      purpose,
      from: id,
      because: type === "special" ? String(outcome["special"]) : type,
      size: Number(outcome["deaths"] ?? 0),
      date: then,
      isFixed: false,
      causes: [id],
    };
    if (purpose === "lair") {
      const town = nearest(place, then);
      if (town) add({ ...shared, place, town });
      return;
    }
    let town: Settlement | undefined;
    let of: string | undefined;
    if (type === "peace") {
      const { winner } = outcome;
      const war = conflicts.get(find("war")!)!;
      if (winner !== "attackers" && winner !== "defenders") return;
      town = capitalOf(lands.get(war[winner][0]!.realm), then);
      of = war.id;
    } else if (type === "heroic-deed") {
      town = capitalOf(lands.get(find("realm")!), then);
      of = find("hero");
    } else {
      town = participants
        .flatMap(({ id }) => towns.get(id) ?? [])
        .find((other) => isLivedIn(other, then));
      town ??= capitalOf(lands.get(find("realm") ?? ""), then) ?? nearest(place, then);
      of = town?.id;
    }
    if (!town) return;
    if (purpose === "shrine") {
      const religion = type === "prophecy" ? find("religion")! : faithAt(town, then);
      of = find("power") ?? godOf.get(religion)!;
      return add({ ...shared, place: town, town, religion, of });
    }
    add({ ...shared, place: town, town, ...(of !== undefined && { of }) });
  };

  for (const event of events) {
    const { id, type, date, place, participants, outcome } = event;
    if (type === "abandonment") {
      const town = towns.get(place.settlement!)!;
      const next = later.get(town.id);
      add({
        purpose: "ruin",
        from: id,
        because: String(outcome["reason"]),
        size: town.peak.population,
        date,
        place: town,
        isFixed: true,
        town,
        of: town.id,
        event,
        causes: event.causes,
        ...(next && { ended: next.founded }),
      });
    }
    if (type === "battle" || type === "siege") {
      const town = towns.get(place.settlement ?? "") ?? nearest(place, date);
      if (town) {
        add({
          purpose: "battlefield",
          from: id,
          because: type,
          size: Number(outcome["attackers"]) + Number(outcome["defenders"]),
          date,
          place,
          isFixed: false,
          town,
          of: participants.find(({ role }) => role === "war")!.id,
          event,
          causes: event.causes,
        });
      }
    }
    if (REMEMBERED.has(type)) {
      remember(event, "monument");
      remember(event, "shrine");
    }
    if (DISPLACING.has(type)) remember(event, "lair");
  }
  for (const mine of mines) addMine(mine);
  for (const { year, quality, length, until, x, y } of lostRoads) {
    const date = { year: year + 1, day: 0 };
    const town = nearest({ x, y }, date);
    if (!town) continue;
    const left = settlements.filter(
      ({ abandoned, ...other }) =>
        abandoned &&
        isBefore(abandoned, date) &&
        date.year - abandoned.year <= FORGOTTEN &&
        distanceBetween(other, { x, y }) < NEAR,
    );
    const end = until === undefined ? undefined : { year: until + 1, day: 0 };
    add({
      purpose: "old-road",
      from: `${year} ${x} ${y}`,
      because: quality,
      size: length / 1000,
      date,
      place: { x, y },
      isFixed: true,
      town,
      causes: left.map(({ abandonment }) => abandonment!),
      ...(end && end.year < years && { ended: end }),
    });
  }
  // Those on the same day stay in this order.
  return result.sort((a, b) => (isBefore(a.date, b.date) ? -1 : isBefore(b.date, a.date) ? 1 : 0));

  function addMine({ id, x, y, resource, discovery, opened, settlements: diggers }: Mine) {
    const found = events.find((event) => event.id === discovery)!;
    const start = { year: opened, day: 0 };
    add({
      purpose: "mine",
      from: id,
      because: resource,
      size: 0,
      date: isBefore(start, found.date) ? found.date : start,
      place: { x, y },
      isFixed: true,
      town: towns.get(diggers[0]!)!,
      of: id,
      causes: [discovery],
    });
  }
}

/** Events that people build monuments and shrines for, if the ruleset has some that fit. */
const REMEMBERED = new Set([
  "peace",
  "heroic-deed",
  "disaster",
  "epidemic",
  "famine",
  "prophecy",
  "special",
]);
/** Events that drive people, or beasts, into the wild. */
const DISPLACING = new Set([
  "battle",
  "plunder",
  "conquest",
  "famine",
  "peace",
  "forest-return",
  "persecution",
]);

function isLivedIn({ founded, abandoned }: Settlement, date: HistoryDate): boolean {
  return !isBefore(date, founded) && !(abandoned && !isBefore(date, abandoned));
}

/** What most people in a settlement believed on a date. */
export function faithAt({ religions }: Settlement, date: HistoryDate): string {
  return (religions.findLast(({ from }) => !isBefore(date, from)) ?? religions[0]!).religion;
}

/** Whose ways a settlement followed on a date. */
export function waysAt({ cultures }: Settlement, date: HistoryDate): string {
  return (cultures.findLast(({ from }) => !isBefore(date, from)) ?? cultures[0]!).culture;
}
