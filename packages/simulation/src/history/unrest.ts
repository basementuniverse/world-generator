import type { HistoryEvent } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import type { Season } from "./calendar.ts";
import type { Cultures } from "./cultures.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Troubles } from "./famine.ts";
import type { Figure, Persons } from "./persons.ts";
import type { Realm, RealmFounder, Realms } from "./realms.ts";
import type { Relations } from "./relations.ts";
import { findRelatives } from "./rulers.ts";
import type { System } from "./system.ts";
import { mainPeople, sizeOf, type Town } from "./towns.ts";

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
  /** For each settlement beyond those that one ruler can keep an eye on. */
  size: 0.023,
  easy: 6,
  /** A new ruler, a new family, and the years for which that matters. */
  succession: 0.08,
  newFamily: 0.35,
  recent: 4,
  /** Conquered people never quite accept it, but less with time. */
  conquered: 0.5,
  accepted: 40,
};
/** Chance each year for every 1 of pressure above what people bear. */
const CHANCE = 0.22;
/** Years for which a new realm or a settlement that changed hands stays as it is. */
const SETTLED = 25;

/** Lets settlements that are badly ruled, far away or different break away from their realms. */
export function unrestSystem(
  realms: Realms,
  relations: Relations,
  cultures: Cultures,
  persons: Persons,
  troubles: Troubles,
  founder: RealmFounder,
  log: EventLog,
  random: Random,
): System {
  const events = new Map<string, HistoryEvent>();

  /** How much a settlement wants to rule itself, and the events that made it so. */
  const findPressure = (town: Town, realm: Realm, effort: number, season: Season) => {
    const { year } = season;
    const reasons: { strength: number; reason: string; cause?: string | undefined }[] = [];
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
    add(PRESSURE.size * (realm.towns.length - PRESSURE.easy), "size", joined.event);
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
    return { total: reasons.reduce((sum, { strength }) => sum + strength, freedom), reasons };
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
    reasons: ReturnType<typeof findPressure>["reasons"],
    season: Season,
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
    });
    if (isPeaceful) return;
    const event = next.founding;
    relations.resent(realm, next, "rebellion", 0.3 + 0.04 * Math.min(6, members.length), event);
    relations.resent(next, realm, "misrule", 0.3, event);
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
        const [worst] = angry;
        if (!worst || !random.chance((worst.total - PRESSURE.patience) * CHANCE)) continue;
        breakAway(worst.town, realm, worst.reasons, season);
      }
    },
  };
}
