import type {
  AncientSite,
  HistoryEvent,
  Ruleset,
  SpecialEvent,
  Traits,
} from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import type { AncientSites } from "./ancient-sites.ts";
import type { Builder } from "./building.ts";
import type { Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Troubles } from "./famine.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Figure, Persons } from "./persons.ts";
import type { Realm, Realms } from "./realms.ts";
import type { Relations, Side, War } from "./relations.ts";
import type { Religions } from "./religions.ts";
import type { Successions } from "./rulers.ts";
import type { System } from "./system.ts";
import { sizeOf, type Town, type Towns } from "./towns.ts";
import type { Weather } from "./weather.ts";

/** Years for which people count the attacks on a settlement. */
const REMEMBERED = 100;
/** The settlement that belongs to an ancient site is not farther away than this, in km of easy travel. */
const NEAR = 120;
/** Said of a danger that does not exist, in km. */
const NOWHERE = 1e6;

type Measure = SpecialEvent["when"][number]["measure"];
type Lasts = NonNullable<SpecialEvent["effects"]["army"]>["lasts"];

/** Those whom a special event can happen to. */
interface Cast {
  /** The thing it is about, by which a later event finds it. */
  id: string;
  cell: number;
  place: HistoryEvent["place"];
  realm?: Realm;
  town?: Town | undefined;
  site?: AncientSite;
  war?: { war: War; own: Side; enemy: Side };
  /** What led to it, whatever happens. */
  causes: string[];
  god: string | undefined;
}

/** Something that scares the people who live near it. */
interface Danger {
  id: string;
  role: string;
  cells: number[];
  event: string;
}

export interface SpecialEvents {
  /** What they do to the land, which comes after the weather of a year. */
  land: System;
  /** Lets them happen. This comes after the battles of a summer. */
  happening: System;
}

/** Lets the special events in the ruleset happen where their conditions are met. */
export function specialEventSystem(
  map: HistoryMap,
  { specialEvents }: Ruleset,
  weather: Weather,
  troubles: Troubles,
  towns: Towns,
  realms: Realms,
  relations: Relations,
  religions: Religions,
  persons: Persons,
  successions: Successions,
  ancientSites: Pick<AncientSites, "found">,
  builder: Builder,
  log: EventLog,
  random: Random,
): SpecialEvents {
  const kinds = specialEvents.filter(({ off }) => !off);
  /** The last time that each kind happened, and the last time for each thing that it was about. */
  const last = new Map<string, { year: number; to: Map<string, HistoryEvent> }>();
  /** What still goes on. */
  let going: { event: HistoryEvent; isOver: (year: number) => boolean; end: () => void }[] = [];
  let blights: { event: HistoryEvent; cells: () => number[]; loses: number }[] = [];
  let woken: Danger[] = [];
  const sieges = new Map<string, HistoryEvent[]>();
  let seen = 0;

  const watch = () => {
    for (; seen < log.events.length; seen++) {
      const event = log.events[seen]!;
      if (event.type !== "siege") continue;
      const { id } = event.participants.find(({ role }) => role === "settlement")!;
      const known = sieges.get(id);
      if (known) known.push(event);
      else sieges.set(id, [event]);
    }
  };

  const placeOf = ({ id, record: { x, y, region } }: Town) => ({ x, y, region, settlement: id });

  const findCasts = (scene: SpecialEvent["scene"]): Cast[] => {
    const castOf = (realm: Realm): Cast => ({
      id: realm.id,
      cell: realm.capital.cell,
      place: placeOf(realm.capital),
      realm,
      town: realm.capital,
      causes: [realm.record.rulers.at(-1)!.event],
      god: realm.capital.religion.record.power,
    });
    if (scene === "realm") return realms.living.map(castOf);
    if (scene === "war") {
      return relations.wars.flatMap((war) => {
        const { attackers, defenders } = war;
        if (attackers.leader.record.ended || defenders.leader.record.ended) return [];
        return [
          { own: attackers, enemy: defenders },
          { own: defenders, enemy: attackers },
        ].map(({ own, enemy }) => ({
          ...castOf(own.leader),
          war: { war, own, enemy },
          causes: [war.last.id],
        }));
      });
    }
    if (scene === "settlement") {
      return towns.living.flatMap((town): Cast[] => {
        const { realm, id, cell, record, religion } = town;
        if (!realm) return [];
        const attack = sieges.get(id)?.at(-1);
        const causes = [attack?.id ?? record.founding];
        return [
          { id, cell, place: placeOf(town), realm, town, causes, god: religion.record.power },
        ];
      });
    }
    return ancientSites.found.map(({ record, cell, event }) => {
      const efforts = realms.effortsFrom(cell);
      const town = towns.living
        .filter((other) => efforts[other.cell]! <= NEAR)
        .sort((a, b) => efforts[a.cell]! - efforts[b.cell]!)[0];
      const { id, x, y, region } = record;
      return {
        id,
        cell,
        place: { x, y, region },
        site: record,
        town,
        causes: [event.id],
        god: record.power,
      };
    });
  };

  /** Those who fought well, and could still rule, with the most famous first. */
  const findHeroes = (realm: Realm, season: Season): Figure[] => {
    const isFit = (person: Figure) =>
      !person.death &&
      person !== realm.ruler &&
      persons.isAdult(person, dateOf(season)) &&
      !persons.isOld(person, dateOf(season)) &&
      person.record.offices.every(({ to, realm: id }) => to || id === realm.id);
    return realm.heroes.filter(isFit);
  };

  const findDanger = ({ cell, realm, site }: Cast): { danger?: Danger; distance: number } => {
    const efforts = realms.effortsFrom(cell);
    const undying = realms.living
      .filter(({ ruler }) => ruler.record.undying)
      .map(({ id, towns: own, ruler }) => ({
        id,
        role: "danger",
        cells: own.map((town) => town.cell),
        event: ruler.record.undying!.event,
      }));
    let distance = NOWHERE;
    let danger: Danger | undefined;
    for (const other of [...undying, ...woken]) {
      if (other.id === realm?.id || other.id === site?.id) continue;
      for (const own of other.cells) {
        if (efforts[own]! >= distance) continue;
        distance = efforts[own]!;
        danger = other;
      }
    }
    return { distance, ...(danger && { danger }) };
  };

  const measure = (what: Measure, cast: Cast, season: Season): number => {
    const { realm, town, site, war } = cast;
    const { year } = season;
    const strengthOf = ({ members }: Side) => members.reduce((sum, own) => sum + own.strength, 0);
    switch (what) {
      case "strength":
        return (strengthOf(war!.own) / Math.max(1, strengthOf(war!.enemy))) * 100;
      case "settlements-lost":
        return war!.enemy.taken;
      case "war-years":
        return year - war!.war.record.began.year;
      case "heroes":
        return findHeroes(realm!, season).length;
      case "devotion": {
        const sizes = realm!.towns.map((own) => [own, sizeOf(own)] as const);
        const { religion } = realm!.capital;
        const sum = (all: typeof sizes) => all.reduce((total, [, size]) => total + size, 0);
        const same = sum(sizes.filter(([own]) => own.religion === religion));
        return (same / Math.max(1, sum(sizes))) * 100;
      }
      case "unity":
        return realm!.unity * 100;
      case "settlements":
        return realm!.towns.length;
      case "undying": {
        const { undying } = realm!.ruler.record;
        return undying ? year - undying.from.year : 0;
      }
      case "danger":
        return findDanger(cast).distance;
      case "people":
        return sizeOf(town!);
      case "attacks":
        return (sieges.get(town!.id) ?? []).filter(({ date }) => date.year > year - REMEMBERED)
          .length;
      case "quiet-years":
        return year - (sieges.get(town!.id)?.at(-1)?.date ?? town!.record.founded).year;
      case "distance-from-capital":
        return realms.effortsFrom(realm!.capital.cell)[town!.cell]!;
      case "years-known":
        return year - site!.found!.year;
      case "people-near":
        return town ? sizeOf(town) : 0;
    }
  };

  const isPossible = ({ id, when, after, god, effects }: SpecialEvent, cast: Cast, now: Season) => {
    if (after) {
      const before = last.get(after.event)?.to.get(cast.id);
      if (!before || now.year - before.date.year < after.years) return false;
    }
    if (last.get(id)?.to.has(cast.id) && !cast.war) return false;
    if (god) {
      const power = religions.powers.find((other) => other.id === cast.god);
      if (!power) return false;
      for (const [axis, { least = -1, most = 1 }] of Object.entries(god.alignment)) {
        const place = power.alignment[axis] ?? 0;
        if (place < least || place > most) return false;
      }
    }
    if ((effects.builds ?? effects.purpose) !== undefined && !cast.town) return false;
    return when.every(({ measure: what, above = -Infinity, below = Infinity }) => {
      const value = measure(what, cast, now);
      return value > above && value < below;
    });
  };

  /** When something that a special event brought about comes to an end. */
  const endOf = (lasts: Lasts, { realm, war }: Cast, year: number) => {
    const ruler = realm?.ruler;
    return (now: number) => {
      if (realm?.record.ended) return true;
      if (lasts === "war") return !war || !relations.wars.includes(war.war);
      if (lasts === "reign") return !realm || realm.ruler !== ruler;
      return now > year + lasts;
    };
  };

  const happen = (kind: SpecialEvent, cast: Cast, season: Season): boolean => {
    const { effects } = kind;
    const { realm, town, site, war, god } = cast;
    const { year } = season;
    const build = effects.builds && builder.prepare(town!, effects.builds);
    if (effects.builds !== undefined && !build) return false;
    const [hero] = effects.undying ? findHeroes(realm!, season) : [];
    if (effects.undying && !hero) return false;
    const needsDanger = kind.when.some(({ measure: what }) => what === "danger");
    const { danger } = needsDanger ? findDanger(cast) : {};
    const before = kind.after && last.get(kind.after.event)!.to.get(cast.id)!;
    const people = realm?.record.people ?? town?.culture.record.people;
    const date = dateOf(season);
    const event = log.add({
      type: "special",
      date,
      place: cast.place,
      participants: [
        ...(site ? [{ id: site.id, role: "ancient-site" }] : []),
        ...(realm ? [{ id: realm.id, role: "realm" }] : []),
        ...(kind.scene === "settlement" || effects.builds || effects.purpose
          ? [{ id: town!.id, role: "settlement" }]
          : []),
        ...(hero ? [{ id: hero.id, role: "returned" }] : []),
        ...(kind.scene === "war" || kind.scene === "realm"
          ? [{ id: realm!.ruler.id, role: "ruler" }]
          : []),
        ...(war
          ? [
              { id: war.enemy.leader.id, role: "enemy" },
              { id: war.war.record.id, role: "war" },
            ]
          : []),
        ...(danger ? [{ id: danger.id, role: danger.role }] : []),
        ...(kind.god ? [{ id: god!, role: "power" }] : []),
      ],
      peoples: people === undefined ? [] : [people],
      causes: [...cast.causes, ...(before ? [before.id] : []), ...(danger ? [danger.event] : [])],
      outcome: { special: kind.id },
      significance: kind.significance,
    });
    const known = last.get(kind.id)?.to ?? new Map<string, HistoryEvent>();
    last.set(kind.id, { year, to: known.set(cast.id, event) });

    if (effects.unity !== undefined && realm) realm.unity = effects.unity;
    if (hero) {
      persons.returnToLife(hero, event, effects.undying as Partial<Traits>);
      successions.seize(realm!, hero, season, event);
    }
    // After the ruler may have changed, as some things last for a reign.
    if (effects.army && realm) {
      const aid = { times: effects.army.times, event };
      realm.aid = aid;
      const end = () => {
        if (realm.aid === aid) realm.aid = undefined;
      };
      going.push({ event, isOver: endOf(effects.army.lasts, cast, year), end });
    }
    if (effects.harvest) {
      const { loses, lasts, reach } = effects.harvest;
      const cells = reach === undefined ? () => landOf(realm) : () => landAround(cast.cell, reach);
      const blight = { event, cells, loses };
      blights.push(blight);
      const end = () => (blights = blights.filter((other) => other !== blight));
      going.push({ event, isOver: endOf(lasts, cast, year), end });
    }
    if (effects.wakes !== undefined) {
      const waking = { id: cast.id, role: "danger", cells: [cast.cell], event: event.id };
      woken.push(waking);
      const end = () => (woken = woken.filter((other) => other !== waking));
      going.push({ event, isOver: endOf(effects.wakes, cast, year), end });
    }
    if (effects.purpose !== undefined) {
      (town!.record.purposes ??= []).push({
        purpose: effects.purpose,
        from: date,
        event: event.id,
      });
    }
    if (build) build(season, [event.id]);
    if (effects.ends && realm) {
      const death = persons.die(realm.ruler, date, "undone", [event.id]);
      successions.succeed(realm, season, death);
    }
    return true;
  };

  const landOf = (realm: Realm | undefined): number[] =>
    realms.holder.flatMap((holder, cell) => (realm && holder === realm ? [cell] : []));

  const landAround = (middle: number, reach: number): number[] => {
    const { columns, land, cellSize } = map;
    const [column, row] = [middle % columns, Math.floor(middle / columns)];
    const found: number[] = [];
    for (let cell = 0; cell < land.length; cell++) {
      const [x, y] = [(cell % columns) - column, Math.floor(cell / columns) - row];
      const distance = (Math.sqrt(x * x + y * y) * cellSize) / 1000;
      if (land[cell]! > 0 && distance <= reach) found.push(cell);
    }
    return found;
  };

  /** Those who came back only live as long as they rule. */
  const letGo = (season: Season) => {
    for (const person of persons.living.filter(({ record }) => record.undying)) {
      if (realms.living.some(({ ruler }) => ruler === person)) continue;
      const { realm: id } = person.record.offices.findLast(({ office }) => office === "ruler")!;
      const { ending } = realms.all.find((realm) => realm.id === id)!.record;
      persons.die(person, dateOf(season), "undone", [ending ?? person.record.undying!.event]);
    }
  };

  return {
    land: {
      name: "special-land",
      run: ({ number, year }) => {
        if (number !== 0) return;
        const over = going.filter(({ isOver }) => isOver(year));
        for (const { end } of over) end();
        going = going.filter((own) => !over.includes(own));
        for (const { event, cells, loses } of blights) {
          for (const cell of cells()) {
            weather.harvest[cell]! *= 1 - loses;
            troubles.spoiled(cell, event);
          }
        }
      },
    },
    happening: {
      name: "special-events",
      run: (season) => {
        if (season.number !== 2) return;
        watch();
        letGo(season);
        for (const kind of kinds) {
          const before = last.get(kind.id);
          if (before && season.year - before.year < Math.max(1, kind.apart)) continue;
          const ready = findCasts(kind.scene).filter(
            (cast) => isPossible(kind, cast, season) && random.chance(kind.chance),
          );
          if (ready.length > 0) happen(kind, random.pick(ready), season);
        }
      },
    },
  };
}
