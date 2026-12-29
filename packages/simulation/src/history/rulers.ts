import type { Random } from "../basics/random.ts";
import type { HistoryEvent } from "@world-generator/schemas";
import type { Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Figure, Persons } from "./persons.ts";
import type { Realm, Realms } from "./realms.ts";
import type { Relations } from "./relations.ts";
import { uniteRealms } from "./diplomacy.ts";
import type { System } from "./system.ts";

/** Chance that someone who already rules one realm also gets another that they are next in line for. */
const UNION = 0.6;

/** Finds who rules after someone died. */
export interface Successions {
  succeed: (realm: Realm, season: Season, death: HistoryEvent) => void;
  /** Lets someone take the place of a ruler who still lives. */
  seize: (realm: Realm, person: Figure, season: Season, why: HistoryEvent) => void;
}

/** Lets rulers and their families live and die, and finds who rules next. */
export function rulerSystem(
  realms: Realms,
  relations: Relations,
  persons: Persons,
  log: EventLog,
  random: Random,
): System & Successions {
  const succeed = (realm: Realm, season: Season, death: HistoryEvent) => {
    const date = dateOf(season);
    const last = realm.ruler;
    const isFree = (person: Figure) =>
      !person.death && !realms.living.some(({ ruler }) => ruler === person);
    const { capital, record, people } = realm;
    let heir: Figure | undefined;
    /** Another realm whose ruler was next in line, but was passed over. */
    let rival: Realm | undefined;
    if (record.succession === "eldest") {
      const first = findHeir(last, ({ death }) => !death);
      const other = realms.living.find(({ ruler }) => ruler === first);
      if (other && random.chance(UNION)) {
        // The smaller of the two becomes part of the larger one.
        if (other.strength >= realm.strength) {
          uniteRealms(log, realms, relations, realm, other, season, [death.id], "inheritance");
          return;
        }
        const event = crown(realm, first!, season, death, "eldest");
        uniteRealms(log, realms, relations, other, realm, season, [event.id], "inheritance");
        return;
      }
      rival = other;
      heir = findHeir(last, isFree);
    } else {
      const able = findRelatives(last).filter(
        (person) => isFree(person) && persons.isAdult(person, date),
      );
      // Of close relatives, who come first, the best is usually chosen.
      heir =
        able.length > 0
          ? random.pickWeighted(able.slice(0, 5), ({ traits }) => {
              const merit = traits.stewardship + traits.honour + traits.warcraft + 0.1;
              return merit * merit * merit;
            })
          : findHeir(last, isFree);
    }
    const isRelated = heir !== undefined;
    heir ??= persons.introduce({
      people,
      home: capital,
      date,
      why: `follows ${last.id} in ${realm.id}`,
      hasFamily: true,
    });
    const event = crown(realm, heir, season, death, isRelated ? record.succession : "new-family");
    if (rival) relations.resent(rival, realm, "passed-over", 0.45, event);
  };

  const crown = (
    realm: Realm,
    heir: Figure,
    season: Season,
    death: HistoryEvent,
    by: string,
  ): HistoryEvent => {
    const date = dateOf(season);
    const last = realm.ruler;
    const { capital } = realm;
    const { x, y, region } = capital.record;
    const event = log.add({
      type: "succession",
      date,
      place: { x, y, region, settlement: capital.id },
      participants: [
        { id: realm.id, role: "realm" },
        { id: heir.id, role: "ruler" },
        { id: last.id, role: "predecessor" },
      ],
      peoples: [heir.record.people],
      causes: [death.id],
      outcome: { by, age: persons.ageOf(heir, date) },
      significance: by === "new-family" ? 0.45 : 0.3,
    });
    realms.crown(realm, heir, event);
    return event;
  };

  /** Finds the best leader for the army, in the ruler's family or outside it. */
  const appoint = (realm: Realm, season: Season) => {
    const date = dateOf(season);
    const { ruler, capital } = realm;
    const isFit = (person: Figure) =>
      !person.death &&
      persons.isAdult(person, date) &&
      !persons.isOld(person, date) &&
      !person.record.offices.some(({ to }) => !to);
    const relatives = findRelatives(ruler)
      .slice(0, 8)
      .filter(isFit)
      .sort((a, b) => b.traits.warcraft - a.traits.warcraft);
    const last = realm.general;
    const isFamily = relatives[0] !== undefined && relatives[0].traits.warcraft >= 0.62;
    // Someone who is already famous comes first.
    const hero = realm.heroes.find(isFit);
    const general =
      hero ??
      (isFamily ? relatives[0]! : undefined) ??
      persons.introduce({
        people: realm.people,
        home: capital,
        date,
        why: `leads the army of ${realm.id} from ${date.year}.${date.day}`,
        known: ["warcraft"],
      });
    const { x, y, region } = capital.record;
    const event = log.add({
      type: "appointment",
      date,
      place: { x, y, region, settlement: capital.id },
      participants: [
        { id: general.id, role: "general" },
        { id: realm.id, role: "realm" },
        { id: ruler.id, role: "ruler" },
      ],
      peoples: [general.record.people],
      causes: last?.death ? [last.death.id] : [],
      outcome: { by: hero ? "fame" : isFamily ? "family" : "merit" },
      significance: 0.1,
    });
    realms.entrust(realm, general, event);
  };

  return {
    name: "rulers",
    succeed,
    seize: (realm, person, season, why) => void crown(realm, person, season, why, "return"),
    run: (season) => {
      persons.age(season, (person, death) => {
        const realm = realms.living.find(({ ruler }) => ruler === person);
        if (realm) succeed(realm, season, death);
      });
      /** Each only once, as a child of one ruler can be another. */
      const parents = new Set<Figure>();
      for (const realm of realms.living) {
        const { ruler, general } = realm;
        // Smaller realms are led to war by their rulers.
        if (season.number === 0 && realm.towns.length >= 3) {
          const isFit = general && !general.death && !persons.isOld(general, dateOf(season));
          if (!isFit || general === ruler) appoint(realm, season);
        }
        // Grandchildren matter too, because a child may die before the ruler does.
        for (const parent of [ruler, ...ruler.children]) if (!parent.death) parents.add(parent);
      }
      for (const parent of parents) persons.liveOn(parent, season);
    },
  };
}

/** The first in line: the eldest child or their line, then the same for the ruler's parents, and so on. */
export function findHeir(person: Figure, isFree: (person: Figure) => boolean): Figure | undefined {
  const seen = new Set<Figure>([person]);
  const search = (from: Figure): Figure | undefined => {
    for (const child of [...from.children].sort(byAge)) {
      if (seen.has(child)) continue;
      seen.add(child);
      if (isFree(child)) return child;
      const heir = search(child);
      if (heir) return heir;
    }
    return undefined;
  };
  // Only the family that has ruled so far counts.
  for (let from: Figure | undefined = person; from; from = from.parents[0]) {
    const heir = search(from);
    if (heir) return heir;
  }
  return undefined;
}

/** Everyone in the same family, with the closest first. */
export function findRelatives(person: Figure): Figure[] {
  const found = [person];
  for (let i = 0; i < found.length; i++) {
    const { children, parents } = found[i]!;
    for (const next of [...[...children].sort(byAge), ...parents]) {
      if (next.record.family === person.record.family && !found.includes(next)) found.push(next);
    }
  }
  return found.slice(1);
}

function byAge({ record: { born: a } }: Figure, { record: { born: b } }: Figure): number {
  return a.year - b.year || a.day - b.day;
}
