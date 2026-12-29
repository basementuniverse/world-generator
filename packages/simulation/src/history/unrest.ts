import type { HistoryEvent } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import type { Season } from "./calendar.ts";
import type { Cultures } from "./cultures.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Troubles } from "./famine.ts";
import type { Nudges } from "./nudges.ts";
import type { Figure, Persons } from "./persons.ts";
import type { Realm, RealmFounder, Realms } from "./realms.ts";
import type { Relations } from "./relations.ts";
import { findRelatives } from "./rulers.ts";
import type { System } from "./system.ts";
import { mainPeople, sizeOf, type Town } from "./towns.ts";
import { byUnity, lastingOf } from "./unity.ts";

/** What a settlement needs to break away from its realm. Efforts are in km of easy travel. */
const REBELS = { people: 130, served: 1000, effort: 90 };
/** What makes people want to rule themselves. All of it together must be above `patience`. */
const PRESSURE = {
  patience: 0.33,
  /** Distance from the capital, which counts fully at this effort beyond the least. */
  distance: 0.45,
  far: 300,
  /** For those who have nothing in common with the capital. */
  strangers: 0.3,
  /** For those who believe something else, and more so for some years if they suffered for it. */
  belief: 0.1,
  persecuted: 0.4,
  forgiven: 20,
  /** How much a love of freedom adds, or a lack of it takes away. */
  freedom: 0.2,
  poorRuler: 0.35,
  childRuler: 0.2,
  hunger: 0.2,
  /** For each settlement beyond those that a divided and a united realm can keep an eye on. */
  size: 0.025,
  easy: [4, 32],
  /** How many more a realm can keep an eye on once it has laws and officials, as a share. */
  lasting: 1.5,
  /** A new ruler, a new family, and the years for which that matters. */
  succession: 0.08,
  newFamily: 0.35,
  recent: 4,
  /** Conquered people never quite accept it, but less with time. */
  conquered: 0.5,
  accepted: 40,
  /** How much of it counts in a divided and a united realm. */
  shared: [1.15, 0.4],
} as const;
/** Chance each year for every 1 of pressure above what people bear. */
const CHANCE = 0.22;
/** Years for which a new realm or a settlement that changed hands stays as it is. */
const SETTLED = 25;
/**
 * A realm with at least this many settlements can fall apart at once if it is less united than this,
 * and more of its settlements than this want to leave. It leaves a realm for every few of them.
 */
const COLLAPSE = {
  settlements: 9,
  unity: 0.42,
  angry: 2,
  chance: 0.3,
  each: 4,
  most: 7,
  apart: 70,
};

/** What makes a settlement want to leave, and the events behind it, with the strongest first. */
type Reasons = { strength: number; reason: string; cause?: string | undefined }[];

/** Lets settlements that are badly ruled, far away or different break away from their realms. */
export function unrestSystem(
  realms: Realms,
  relations: Relations,
  cultures: Cultures,
  persons: Persons,
  troubles: Troubles,
  founder: RealmFounder,
  nudges: Nudges,
  log: EventLog,
  random: Random,
): System {
  const events = new Map<string, HistoryEvent>();

  /** How much a settlement wants to rule itself, and the events that made it so. */
  const findPressure = (town: Town, realm: Realm, effort: number, season: Season) => {
    const { year } = season;
    const reasons: Reasons = [];
    const add = (strength: number, reason: string, cause?: string) =>
      strength > 0 && reasons.push({ strength, reason, cause });
    const { record, ruler } = realm;
    const { owners } = town.record;
    const joined = owners[owners.length - 1]!;
    const crowned = record.rulers[record.rulers.length - 1]!;

    add(
      PRESSURE.distance * Math.min(1, (effort - REBELS.effort) / PRESSURE.far),
      "distance",
      joined.event,
    );
    const nearness = cultures.nearness(town.culture, realm.capital.culture);
    add(PRESSURE.strangers * (1 - nearness), "strangers", joined.event);
    if (town.religion !== realm.capital.religion) {
      add(PRESSURE.belief, "belief", town.record.religions.at(-1)!.event);
    }
    if (town.persecution) {
      const old = Math.max(0, 1 - (year - town.persecution.date.year) / PRESSURE.forgiven);
      add(PRESSURE.persecuted * old, "persecution", town.persecution.id);
    }
    if (!persons.isAdult(ruler, dateOf(season)))
      add(PRESSURE.childRuler, "child-ruler", crowned.event);
    add(PRESSURE.poorRuler * (0.6 - ruler.traits.stewardship), "poor-ruler", crowned.event);
    const famine = troubles.famineAt(town.cell, year);
    if (famine) add(PRESSURE.hunger, "hunger", famine.id);
    const easy = byUnity(realm, PRESSURE.easy) * (1 + PRESSURE.lasting * lastingOf(realm, year));
    add(PRESSURE.size * (realm.towns.length - easy), "size", joined.event);
    if (record.rulers.length > 1 && year - crowned.from.year <= PRESSURE.recent) {
      const isNew = ruler.record.family !== realm.formerFamily;
      add(
        isNew ? PRESSURE.newFamily : PRESSURE.succession,
        isNew ? "new-family" : "succession",
        crowned.event,
      );
    }
    if (events.get(joined.event)?.type === "conquest") {
      const old = Math.max(0, 1 - (year - joined.from.year) / PRESSURE.accepted);
      add(PRESSURE.conquered * old, "conquered", joined.event);
    }
    reasons.sort((a, b) => b.strength - a.strength);
    const freedom = PRESSURE.freedom * (town.culture.record.values.freedom - 0.5);
    const sum = reasons.reduce((all, { strength }) => all + strength, freedom);
    return { total: sum * byUnity(realm, PRESSURE.shared), reasons };
  };

  /** Someone who would lead a settlement away from its realm. */
  const findLeader = (town: Town, realm: Realm, season: Season): Figure | undefined => {
    const isFit = (person: Figure | undefined): person is Figure =>
      person !== undefined &&
      !person.death &&
      person !== realm.ruler &&
      person.people === mainPeople(town) &&
      persons.isAdult(person, dateOf(season)) &&
      !realms.living.some(({ ruler }) => ruler === person);
    if (isFit(town.founder)) return town.founder;
    const bold = ({ traits }: Figure) => traits.ambition + traits.boldness - traits.honour;
    const others = [realm.general, ...findRelatives(realm.ruler).slice(0, 8)]
      .filter(isFit)
      .filter((person) => bold(person) > 0.8)
      .sort((a, b) => bold(b) - bold(a));
    return random.chance(0.6) ? others[0] : undefined;
  };

  const breakAway = (
    town: Town,
    realm: Realm,
    reasons: Reasons,
    season: Season,
    pushedBy: string[],
  ) => {
    const near = realms.effortsFrom(town.cell);
    const far = realms.effortsFrom(realm.capital.cell);
    // Those that are much closer to it than to the capital go with it.
    const members = realm.towns.filter(
      (other) =>
        other === town || (other !== realm.capital && near[other.cell]! < far[other.cell]! * 0.6),
    );
    // A cautious ruler may let them go, above all if they asked for it with good reason.
    const { honour, boldness, ambition } = realm.ruler.traits;
    const isPeaceful = random.chance(
      Math.max(0.05, 0.35 + (honour - boldness - ambition + 0.5) * 0.7),
    );
    const next = founder.found(town, members, season, {
      parent: realm,
      leader: findLeader(town, realm, season),
      causes: [...new Set(reasons.slice(0, 2).flatMap(({ cause }) => cause ?? []))],
      outcome: { how: isPeaceful ? "agreement" : "rebellion", reason: reasons[0]!.reason },
      nudges: pushedBy,
    });
    if (isPeaceful) return;
    const event = next.founding;
    relations.resent(realm, next, "rebellion", 0.3 + 0.04 * Math.min(6, members.length), event);
    relations.resent(next, realm, "misrule", 0.3, event);
  };

  /** Lets a large realm fall apart, into one for each of the places that people look to. */
  const collapse = (
    realm: Realm,
    angry: readonly { town: Town; reasons: Reasons }[],
    season: Season,
  ) => {
    const { towns, capital, ruler } = realm;
    const seats: typeof angry = [...angry]
      .sort((a, b) => sizeOf(b.town) - sizeOf(a.town))
      .reduce<{ town: Town; reasons: Reasons }[]>((found, next) => {
        const efforts = realms.effortsFrom(next.town.cell);
        const isFree = [capital, ...found.map(({ town }) => town)].every(
          ({ cell }) => efforts[cell]! >= COLLAPSE.apart,
        );
        const most = Math.min(COLLAPSE.most, Math.floor(towns.length / COLLAPSE.each));
        return isFree && found.length < most ? [...found, next] : found;
      }, []);
    if (seats.length < 2) return false;
    const { x, y, region } = capital.record;
    const causes = seats.flatMap(({ reasons }) =>
      reasons.slice(0, 1).flatMap((r) => r.cause ?? []),
    );
    const event = log.add({
      type: "collapse",
      date: dateOf(season),
      place: { x, y, region, settlement: capital.id },
      participants: [
        { id: realm.id, role: "realm" },
        { id: ruler.id, role: "ruler" },
      ],
      peoples: [realm.record.people],
      causes: [...new Set(causes)].slice(0, 3),
      outcome: {
        reason: seats[0]!.reasons[0]!.reason,
        parts: seats.length + 1,
        settlements: towns.length,
        years: season.year - realm.record.founded.year,
      },
      significance: 0.9,
    });
    // Everyone goes with the place that is nearest to them.
    const heads = [capital, ...seats.map(({ town }) => town)];
    const parts = new Map<Town, Town[]>(heads.map((head) => [head, [head]]));
    for (const town of towns) {
      if (heads.includes(town)) continue;
      const effort = (head: Town) => realms.effortsFrom(head.cell)[town.cell]!;
      parts.get([...heads].sort((a, b) => effort(a) - effort(b))[0]!)!.push(town);
    }
    for (const { town, reasons } of seats) {
      founder.found(town, parts.get(town)!, season, {
        parent: realm,
        leader: findLeader(town, realm, season),
        causes: [event.id],
        outcome: { how: "collapse", reason: reasons[0]!.reason },
      });
    }
    return true;
  };

  return {
    name: "unrest",
    run: (season) => {
      if (season.number !== 1) return;
      for (const event of log.events.slice(events.size)) events.set(event.id, event);
      for (const realm of [...realms.living]) {
        if (season.year - realm.record.founded.year < SETTLED) continue;
        const efforts = realms.effortsFrom(realm.capital.cell);
        const angry = realm.towns
          .filter(
            (town) =>
              town !== realm.capital &&
              sizeOf(town) >= REBELS.people &&
              town.served >= REBELS.served &&
              efforts[town.cell]! >= REBELS.effort &&
              season.year - town.record.owners.at(-1)!.from.year >= SETTLED,
          )
          .map((town) => ({ town, ...findPressure(town, realm, efforts[town.cell]!, season) }))
          .sort((a, b) => b.total - a.total);
        const leaving = angry.filter(({ total }) => total > PRESSURE.patience);
        if (
          realm.towns.length >= COLLAPSE.settlements &&
          realm.unity < COLLAPSE.unity &&
          leaving.length > COLLAPSE.angry &&
          random.chance(COLLAPSE.chance * (1 - realm.unity / COLLAPSE.unity)) &&
          collapse(realm, leaving, season)
        )
          continue;
        const [worst] = angry;
        if (!worst) continue;
        const chance = (worst.total - PRESSURE.patience) * CHANCE;
        const luck = nudges.chance(random, chance, "unrest", realm);
        if (luck) breakAway(worst.town, realm, worst.reasons, season, luck.nudges);
      }
    },
  };
}
