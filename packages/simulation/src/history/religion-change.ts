import type { HistoryDate, HistoryEvent, Ruleset } from "@world-generator/schemas";
import type { RandomStreams } from "../basics/random.ts";
import type { AncientSites } from "./ancient-sites.ts";
import { createAdoption } from "./adoption.ts";
import type { Season } from "./calendar.ts";
import type { Cultures } from "./cultures.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import { blowAt } from "./blows.ts";
import type { Troubles } from "./famine.ts";
import { type Group, mostIn } from "./followers.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Persons } from "./persons.ts";
import type { Population } from "./population.ts";
import type { Realm, Realms } from "./realms.ts";
import type { Relations } from "./relations.ts";
import type { Religion, Religions } from "./religions.ts";
import type { System } from "./system.ts";
import { mainPeople, sizeOf, type Town, type Towns } from "./towns.ts";

/** What makes people take up the religion of others. The names are explained in `Pulls`. */
const ADOPTION = {
  strangers: 0.4,
  near: 0.35,
  town: 2,
  ruler: 0.8,
  inTown: { own: 3, ruler: 2 },
  trade: 0.4,
  stronger: 1.15,
  chance: 0.05,
  townChance: 0.06,
};
/** How much more a new religion attracts people, and the years until it is like the others. */
const ZEAL = { extra: 1.8, years: 120 };
/** Years between two looks at who hears a prophet, and who goes their own way. */
const LOOK = 10;
/** When someone founds a religion. */
const PROPHET = {
  /** Fewest people in a settlement that would listen. */
  people: 200,
  /** Chance each time in each settlement, shared by all religions that there are. */
  chance: 0.004,
  /** How much likelier it is after a famine, conquest or persecution, and for how many years. */
  famine: 3,
  oppressed: 2.5,
  years: 15,
  /** How much likelier it is near an ancient site of a god, and that it is for that one. */
  ancient: { chance: 3, god: 6 },
};
/** When a part of a religion goes its own way. */
const SCHISM = {
  people: 2500,
  share: 0.04,
  /** Years for those who are ruled by others and have another culture. Either alone counts for half. */
  years: 160,
  forgets: 0.6,
  chance: 0.25,
  /** How strongly realms on both sides resent each other. */
  resented: 0.2,
};
/** When rulers do not bear another religion. */
const PERSECUTION = {
  chance: 0.05,
  /** Years before it happens again in the same settlement. */
  apart: 30,
  /** Chance that everyone gives in. */
  works: 0.45,
  resented: 0.25,
};

/** Lets religions spread, be founded, split, be persecuted and come to an end. */
export function religionSystem(
  map: HistoryMap,
  { gods }: Pick<Ruleset, "gods">,
  religions: Religions,
  cultures: Cultures,
  population: Population,
  towns: Towns,
  realms: Realms,
  relations: Relations,
  persons: Persons,
  troubles: Troubles,
  ancientSites: Pick<AncientSites, "godsNear">,
  log: EventLog,
  streams: RandomStreams,
): System {
  const random = streams.open("history/religions");
  const adoption = createAdoption(
    map,
    religions,
    population,
    towns,
    realms,
    {
      ...ADOPTION,
      appeal: ({ record: { began, beginning } }, year) => {
        // The oldest ones came with their people.
        if (log.find(beginning)?.type === "arrival") return 1;
        return 1 + ZEAL.extra * Math.max(0, 1 - (year - began.year) / ZEAL.years);
      },
      willing: ({ tolerance }, place) => {
        const culture =
          "town" in place ? place.town.culture : cultures.at(place.people, place.cell);
        const { tradition, openness } = culture.record.values;
        return (1.5 - tradition) * (0.5 + openness) * (0.6 + 0.8 * tolerance);
      },
    },
    random,
  );

  const spotOf = ({ id, record: { x, y, region } }: Town) => ({ x, y, region, settlement: id });

  /** Gives a settlement and the land that sells its food there another religion. */
  const convertAll = (town: Town, to: Religion, event: HistoryEvent) => {
    const from = town.religion;
    towns.market.forEach((market, cell) => {
      if (market !== town) return;
      population.people.forEach((values, p) => {
        if (values[cell]! > 0 && religions.at(p, cell) === from) religions.set(p, cell, to);
      });
    });
    religions.give(town, to, event);
  };

  const convertTowns = (date: HistoryDate) =>
    adoption.inTowns(date.year, (town, religion) => {
      const { realm, record } = town;
      const isRuled = realm !== undefined && realm.capital.religion === religion;
      const size = sizeOf(town);
      const isCapital = realm?.capital === town;
      const event = log.add({
        type: "conversion",
        date,
        place: spotOf(town),
        participants: [
          { id: town.id, role: "settlement" },
          { id: religion.id, role: "religion" },
          { id: town.religion.id, role: "former-religion" },
          ...(isRuled || isCapital ? [{ id: realm.id, role: "realm" }] : []),
        ],
        peoples: [town.culture.record.people],
        causes: [isRuled ? record.owners.at(-1)!.event : religion.record.beginning],
        outcome: {
          reason: isRuled ? "rulers" : isCapital ? "court" : "neighbours",
          people: Math.round(size),
        },
        significance: (isCapital ? 0.4 : 0.15) + size / 5000,
      });
      religions.give(town, religion, event);
    });

  /** What made people in a settlement ready to listen to a prophet. */
  const findTrouble = (town: Town, year: number) => {
    // A disease or a disaster makes people ask the same questions as a famine.
    const famine = troubles.famineAt(town.cell, year) ?? blowAt(town, year);
    const joined = log.find(town.record.owners.at(-1)!.event)!;
    const wrongs = [town.persecution, joined.type === "conquest" ? joined : undefined];
    const wrong = wrongs.find((event) => event && year - event.date.year <= PROPHET.years);
    return {
      strength:
        (famine ? PROPHET.famine : 1) *
        (wrong ? PROPHET.oppressed : 1) *
        (ancientSites.godsNear(town).size > 0 ? PROPHET.ancient.chance : 1),
      causes: [wrong, famine].flatMap((event) => event?.id ?? []),
    };
  };

  /** Lets someone in a settlement begin a religion for another god. */
  const prophesy = (town: Town, causes: string[], date: HistoryDate) => {
    const own = religions.godOf(town.religion);
    const { values } = town.culture.record;
    const others = gods.filter(({ id }) => id !== own);
    const near = ancientSites.godsNear(town);
    if (others.length === 0) return;
    const god = random.pickWeighted(others, ({ id, suits }) => {
      const fit = suits.reduce((sum, value) => sum + values[value], 0) / Math.max(1, suits.length);
      const isKnown = religions.powers.some(({ kind, religion }) => kind === id && religion);
      const isNear = near.has(id);
      return (
        (0.1 + fit * fit) * (isKnown && !isNear ? 0.4 : 1) * (isNear ? PROPHET.ancient.god : 1)
      );
    });
    const id = religions.createId({ settlement: town.id, date });
    const religion = religions.found(
      id,
      town.culture.record.people,
      god.id,
      streams.open(`history/${id}`),
    );
    const founder = persons.introduce(
      { people: mainPeople(town), home: town, date, why: `founds ${id}`, known: ["boldness"] },
      random,
    );
    const event = log.add({
      type: "prophecy",
      date,
      place: spotOf(town),
      participants: [
        { id: town.id, role: "settlement" },
        { id: religion.id, role: "religion" },
        { id: founder.id, role: "founder" },
        { id: town.religion.id, role: "former-religion" },
      ],
      peoples: [religion.record.people],
      causes: [...causes, ...(near.has(god.id) ? [near.get(god.id)!.id] : [])],
      outcome: { people: Math.round(sizeOf(town)) },
      significance: 0.6,
    });
    const { region } = town.record;
    Object.assign(religion.record, {
      founder: founder.id,
      began: date,
      beginning: event.id,
      region,
      holy: town.id,
    });
    convertAll(town, religion, event);
  };

  const hearProphets = (date: HistoryDate) => {
    for (const town of [...towns.living]) {
      if (sizeOf(town) < PROPHET.people) continue;
      const { strength, causes } = findTrouble(town, date.year);
      if (!random.chance((PROPHET.chance * strength) / religions.living.length)) continue;
      prophesy(town, causes, date);
      // Two at once would drown each other out.
      return;
    }
  };

  /** Lets those who live under other rulers and in another culture go their own way. */
  const split = (religion: Religion, date: HistoryDate) => {
    const groups = religions.findGroups(towns, realms);
    const own = groups.get(religion);
    if (!own) return;
    let everyone = 0;
    for (const others of groups.values()) {
      for (const { people } of others.values()) everyone += people;
    }
    const heart = mostIn(new Map([...own].map(([region, { people }]) => [region, people])));
    if (heart === undefined) return;
    const ruler = mostIn(own.get(heart)!.realms);
    const waysOf = ({ cells }: Group) => cultures.among(cells.map(({ cell }) => cell));
    const ways = waysOf(own.get(heart)!);
    let ready: number | undefined;
    for (const region of [...religion.apart.keys()]) {
      if (!own.has(region)) religion.apart.delete(region);
    }
    for (const [region, group] of own) {
      const before = religion.apart.get(region) ?? 0;
      const isOther = region !== heart && mostIn(group.realms) !== ruler;
      const isStrange = region !== heart && waysOf(group) !== ways;
      const now =
        isOther || isStrange
          ? before + LOOK * ((isOther ? 0.5 : 0) + (isStrange ? 0.5 : 0))
          : before * SCHISM.forgets;
      religion.apart.set(region, now);
      if (now >= SCHISM.years && now > (religion.apart.get(ready ?? -1) ?? 0)) ready = region;
    }
    if (ready === undefined || !random.chance(SCHISM.chance)) return;
    const realm = mostIn(own.get(ready)!.realms);
    const leaving = [...own].filter(
      ([region, group]) =>
        religion.apart.get(region)! >= SCHISM.years * 0.4 && mostIn(group.realms) === realm,
    );
    const parts = leaving.map(([, group]) => group);
    const count = parts.reduce((sum, { people }) => sum + people, 0);
    if (count < Math.max(SCHISM.people, everyone * SCHISM.share)) return;
    const members = parts.flatMap((group) => group.towns);
    const seat = members.sort((a, b) => sizeOf(b) - sizeOf(a))[0];
    // Without a settlement, there is nobody whom the others would listen to.
    if (!seat) return;
    for (const [region] of leaving) religion.apart.delete(region);
    part(religion, parts, seat, realm, Math.round(count), date);
  };

  const part = (
    from: Religion,
    parts: readonly Group[],
    seat: Town,
    realm: Realm | undefined,
    count: number,
    date: HistoryDate,
  ) => {
    const id = religions.createId({ parent: from.id, date, settlement: seat.id });
    const religion = religions.part(id, from, streams.open(`history/${id}`));
    const founder = persons.introduce(
      { people: mainPeople(seat), home: seat, date, why: `founds ${id}`, known: ["boldness"] },
      random,
    );
    const members = parts.flatMap(({ towns }) => towns);
    const event = log.add({
      type: "schism",
      date,
      place: spotOf(seat),
      participants: [
        { id: religion.id, role: "religion" },
        { id: from.id, role: "parent" },
        { id: founder.id, role: "founder" },
        ...(realm ? [{ id: realm.id, role: "realm" }] : []),
        ...members.map((town) => ({ id: town.id, role: "settlement" })),
      ],
      peoples: [from.record.people],
      causes: [realm ? realm.founding.id : from.record.beginning],
      outcome: { reason: realm ? "other-ruler" : "no-ruler", people: count },
      significance: 0.65,
    });
    Object.assign(religion.record, {
      founder: founder.id,
      began: date,
      beginning: event.id,
      region: seat.record.region,
      holy: seat.id,
    });
    religions.turn(parts, [from], religion);
    for (const town of members) religions.give(town, religion, event);
    if (!realm || realm.capital.religion !== religion) return;
    for (const other of relations.neighboursOf(realm)) {
      if (other.record.ended || other.capital.religion !== from) continue;
      relations.resent(realm, other, "schism", SCHISM.resented, event);
      relations.resent(other, realm, "schism", SCHISM.resented, event);
    }
  };

  /** Lets rulers go after settlements that believe something else. */
  const persecute = (realm: Realm, date: HistoryDate) => {
    const { religion } = realm.capital;
    const { openness } = realm.capital.culture.record.values;
    const patience = religion.tolerance * 0.6 + openness * 0.2 + realm.ruler.traits.honour * 0.2;
    for (const town of realm.towns) {
      const victims = town.religion;
      if (victims === religion) continue;
      const last = town.persecution?.date.year ?? -Infinity;
      if (date.year - last < PERSECUTION.apart) continue;
      const { alignment } = victims.record;
      const dislike = 1 - religions.agreement(religion.record.alignment, alignment) * 0.6;
      const chance = PERSECUTION.chance * (1 - patience) * (1 - patience) * dislike;
      if (!random.chance(chance)) continue;
      const works = random.chance(PERSECUTION.works);
      const event = log.add({
        type: "persecution",
        date,
        place: spotOf(town),
        participants: [
          { id: town.id, role: "settlement" },
          { id: realm.id, role: "realm" },
          { id: realm.ruler.id, role: "ruler" },
          { id: religion.id, role: "religion" },
          { id: victims.id, role: "former-religion" },
        ],
        peoples: [town.culture.record.people],
        causes: [town.record.owners.at(-1)!.event],
        outcome: { result: works ? "converted" : "resisted", people: Math.round(sizeOf(town)) },
        significance: 0.35 + sizeOf(town) / 5000,
      });
      town.persecution = event;
      if (works) convertAll(town, religion, event);
      for (const other of relations.neighboursOf(realm)) {
        if (other.record.ended || other.capital.religion !== victims) continue;
        relations.resent(other, realm, "persecution", PERSECUTION.resented, event);
      }
      // One at a time.
      return;
    }
  };

  const endForgotten = (date: HistoryDate) => {
    const counts = religions.countAll(towns);
    for (const religion of religions.living) {
      if (counts.has(religion)) continue;
      const { x, y, id } = map.regions.find(({ id }) => id === religion.record.region)!;
      const event = log.add({
        type: "religion-end",
        date,
        place: { x, y, region: id },
        participants: [{ id: religion.id, role: "religion" }],
        peoples: [religion.record.people],
        outcome: { years: date.year - religion.record.began.year },
        significance: 0.4,
      });
      religions.end(religion, event);
    }
  };

  return {
    name: "religions",
    run: (season: Season) => {
      // In winter, when people have time to think.
      if (season.number !== 3) return;
      const date = dateOf(season);
      religions.tidy();
      adoption.onLand(season.year);
      convertTowns(date);
      for (const realm of realms.living) persecute(realm, date);
      if (season.year % LOOK === LOOK - 1) {
        for (const religion of [...religions.living]) split(religion, date);
        hearProphets(date);
      }
      endForgotten(date);
    },
  };
}
