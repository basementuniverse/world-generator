import type { Random } from "../basics/random.ts";
import type { HistoryEvent } from "@world-generator/schemas";
import type { Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Figure, Persons } from "./persons.ts";
import type { Realm, Realms } from "./realms.ts";
import type { System } from "./system.ts";

/** Lets rulers and their families live and die, and finds who rules next. */
export function rulerSystem(
  realms: Realms,
  persons: Persons,
  log: EventLog,
  random: Random,
): System {
  const succeed = (realm: Realm, season: Season, death: HistoryEvent) => {
    const date = dateOf(season);
    const last = realm.ruler;
    const isFree = (person: Figure) =>
      !person.death && !realms.living.some(({ ruler }) => ruler === person);
    const { capital, record, people } = realm;
    let heir: Figure | undefined;
    if (record.succession === "eldest") heir = findHeir(last, isFree);
    else {
      const able = findRelatives(last).filter(
        (person) => isFree(person) && persons.isAdult(person, date),
      );
      // Of close relatives, who come first, any of a few may be chosen.
      heir = able.length > 0 ? random.pick(able.slice(0, 4)) : findHeir(last, isFree);
    }
    const isRelated = heir !== undefined;
    heir ??= persons.introduce(people, capital, date, `follows ${last.id}`);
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
      outcome: {
        by: isRelated ? record.succession : "new-family",
        age: persons.ageOf(heir, date),
      },
      significance: isRelated ? 0.3 : 0.45,
    });
    realms.crown(realm, heir, event);
  };

  return {
    name: "rulers",
    run: (season) => {
      persons.age(season, (person, death) => {
        const realm = realms.living.find(({ ruler }) => ruler === person);
        if (realm) succeed(realm, season, death);
      });
      for (const { ruler } of realms.living) {
        // Grandchildren matter too, because a child may die before the ruler does.
        for (const parent of [ruler, ...ruler.children]) {
          if (!parent.death) persons.mayBear(parent, season);
        }
      }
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
  for (let from: Figure | undefined = person; from; from = from.parents[0]) {
    const heir = search(from);
    if (heir) return heir;
  }
  return undefined;
}

/** Everyone who descends from the same people, with the closest first. */
export function findRelatives(person: Figure): Figure[] {
  const found = [person];
  for (let i = 0; i < found.length; i++) {
    const { children, parents } = found[i]!;
    for (const next of [...[...children].sort(byAge), ...parents]) {
      if (!found.includes(next)) found.push(next);
    }
  }
  return found.slice(1);
}

function byAge({ record: { born: a } }: Figure, { record: { born: b } }: Figure): number {
  return a.year - b.year || a.day - b.day;
}
