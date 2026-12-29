import type { HistoryEvent } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import type { Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Figure, Persons } from "./persons.ts";
import type { Realm, Realms } from "./realms.ts";
import { type Contact, courtOf, type Relations } from "./relations.ts";
import type { System } from "./system.ts";
import type { Town } from "./towns.ts";

/** Quarrels over a border. The chance is for each year, for a long border and ambitious rulers. */
const DISPUTE = { chance: 0.035, length: 25, strength: 0.3 };
/** What two realms must think of each other to form an alliance, and to keep it. */
const ALLIANCE = { begins: 0.17, lasts: -0.05, chance: 0.15, most: 3, threat: 0.22 };
/** Opinion at which two families marry, and the chance each year. */
const MARRIAGE = { opinion: 0, chance: 0.12 };
/** How much stronger a realm must be to demand tribute, and below what it is refused later. */
const TRIBUTE = {
  stronger: 2.5,
  lasts: 1.6,
  chance: 0.08,
  resented: 0.2,
  refused: 0.35,
  again: 15,
};
/** How much stronger a realm must be for another to join it by choice, and what that one must think. */
const UNION = { stronger: 4, opinion: 0.25, chance: 0.06 };
/**
 * How united and strong a realm must be to make those who pay tribute part of it, and the chance each
 * year. After enough years of tribute, few remember that it was ever different.
 */
const ABSORBS = { unity: 0.55, stronger: 2.5, chance: 0.2, years: 40, later: 0.05 };

/** Lets realms quarrel, marry, form alliances, demand tribute and unite. */
export function diplomacySystem(
  map: HistoryMap,
  realms: Realms,
  relations: Relations,
  persons: Persons,
  log: EventLog,
  random: Random,
): System {
  const rulersOf = (...both: Realm[]) => both.map(({ ruler }) => ({ id: ruler.id, role: "ruler" }));
  const realmsOf = (...both: Realm[]) => both.map(({ id }) => ({ id, role: "realm" }));
  const peoplesOf = (...both: Realm[]) => [...new Set(both.map(({ record }) => record.people))];

  /** The settlement that brought two realms so close together: the one that came last to either. */
  const findNewest = ({ a, b, cell }: Contact): Town | undefined => {
    const efforts = realms.effortsFrom(cell);
    return [...a.towns, ...b.towns]
      .filter((town) => efforts[town.cell]! < 60)
      .sort((one, other) => ownedSince(other) - ownedSince(one))[0];
  };

  const dispute = (contact: Contact, season: Season) => {
    const { a, b, border, cell } = contact;
    const ambition = a.ruler.traits.ambition + b.ruler.traits.ambition;
    const length = Math.min(1.5, border / DISPUTE.length);
    if (!random.chance(DISPUTE.chance * length * ambition)) return;
    const newest = findNewest(contact);
    if (!newest) return;
    const event = log.add({
      type: "border-dispute",
      date: dateOf(season),
      place: {
        x: ((cell % map.columns) + 0.5) * map.cellSize,
        y: (Math.floor(cell / map.columns) + 0.5) * map.cellSize,
        region: map.regions[map.region[cell]!]!.id,
      },
      participants: [...realmsOf(a, b), ...rulersOf(a, b), { id: newest.id, role: "settlement" }],
      peoples: peoplesOf(a, b),
      causes: [newest.record.owners[newest.record.owners.length - 1]!.event],
      significance: 0.25,
    });
    for (const [holder, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const strength = DISPUTE.strength * (0.6 + 0.8 * holder.ruler.traits.ambition);
      relations.resent(holder, other, "border", strength, event);
    }
  };

  /** Someone in a ruler's family who could marry into another one. */
  const findMatch = ({ ruler }: Realm, season: Season, sex?: string) =>
    [
      ruler,
      ...ruler.children,
      ...ruler.parents.slice(0, 1).flatMap(({ children }) => children),
    ].find(
      (person) =>
        persons.isFree(person, dateOf(season)) &&
        (sex === undefined || person.record.sex !== sex) &&
        !realms.living.some((realm) => realm.ruler === person && realm.ruler !== ruler),
    );

  const marry = ({ a, b }: Contact, season: Season) => {
    if (a.people !== b.people || relations.areMarried(a, b)) return;
    const { year } = season;
    const opinion = Math.min(relations.opinion(a, b, year), relations.opinion(b, a, year));
    if (opinion < MARRIAGE.opinion || !random.chance(MARRIAGE.chance)) return;
    const one = findMatch(a, season);
    const other = one && findMatch(b, season, one.record.sex);
    if (!other || one.record.family === other.record.family) return;
    // A ruler stays at home. Otherwise the younger one moves.
    const isFirst = one === a.ruler || (other !== b.ruler && !isYounger(one, other));
    const [host, guest] = isFirst ? [one, other] : [other, one];
    persons.marry(host, guest, dateOf(season), { realms: isFirst ? [a, b] : [b, a] });
  };

  const ally = ({ a, b }: Contact, season: Season) => {
    const { year } = season;
    const treaty = relations.treatyOf("alliance", a, b);
    const [first, second] = [relations.opinion(a, b, year), relations.opinion(b, a, year)];
    const lowest = Math.min(first, second);
    if (treaty) {
      if (lowest >= ALLIANCE.lasts || !random.chance(0.3)) return;
      const [holder, other] = first < second ? [a, b] : [b, a];
      const [worst] = strongest(relations, holder, other, year);
      const event = log.add({
        type: "alliance-end",
        date: dateOf(season),
        place: courtOf(holder),
        participants: [...realmsOf(holder, other), ...rulersOf(holder, other)],
        peoples: peoplesOf(holder, other),
        causes: [treaty.record.event, ...(worst ? [worst.event.id] : [])],
        outcome: { years: year - treaty.record.from.year },
        significance: 0.3,
      });
      relations.cancel(treaty, event);
      return;
    }
    if (relations.treatyOf("tribute", a, b)) return;
    if ([a, b].some((realm) => relations.alliesOf(realm).length >= ALLIANCE.most)) return;
    // A neighbour that both fear or resent brings them together.
    const threat = realms.living.find(
      (other) =>
        other !== a &&
        other !== b &&
        [a, b].every(
          (realm) =>
            relations.contactOf(realm, other) &&
            (other.strength > realm.strength * 1.5 ||
              relations.resentment(realm, other, year) > 0.2),
        ),
    );
    if (
      lowest + (threat ? ALLIANCE.threat : 0) < ALLIANCE.begins ||
      !random.chance(ALLIANCE.chance)
    )
      return;
    const wrongs = threat
      ? [a, b].flatMap((realm) => strongest(relations, realm, threat, year).slice(0, 1))
      : [];
    const event = log.add({
      type: "alliance",
      date: dateOf(season),
      place: courtOf(a),
      participants: [
        ...realmsOf(a, b),
        ...rulersOf(a, b),
        ...(threat ? [{ id: threat.id, role: "threat" }] : []),
      ],
      peoples: peoplesOf(a, b),
      causes: [...wrongs.map(({ event }) => event.id), ...weddings(a, b)],
      outcome: {
        reason: threat ? "common-threat" : relations.areMarried(a, b) ? "family" : "trade",
      },
      significance: 0.35,
    });
    relations.agree("alliance", a, b, event);
  };

  const demandTribute = ({ a, b }: Contact, season: Season) => {
    const { year } = season;
    const treaty = relations.treatyOf("tribute", a, b);
    if (treaty) {
      const [payer, receiver] = treaty.between;
      const isStrong = payer.strength * TRIBUTE.lasts > receiver.strength;
      if (!random.chance((isStrong ? 0.2 : 0.01) * payer.ruler.traits.boldness)) return;
      const event = log.add({
        type: "tribute-end",
        date: dateOf(season),
        place: courtOf(payer),
        participants: [...realmsOf(payer, receiver), ...rulersOf(payer, receiver)],
        peoples: peoplesOf(payer, receiver),
        causes: [treaty.record.event],
        outcome: { years: year - treaty.record.from.year },
        significance: 0.35,
      });
      relations.cancel(treaty, event);
      relations.resent(receiver, payer, "refused-tribute", TRIBUTE.refused, event);
      return;
    }
    const [strong, weak] = a.strength > b.strength ? [a, b] : [b, a];
    if (strong.strength < weak.strength * TRIBUTE.stronger) return;
    if (relations.overlordOf(weak) || relations.overlordOf(strong)) return;
    if (relations.treatyOf("alliance", a, b)) return;
    // After a refusal, asking again soon would only look weak.
    const isRefused = relations
      .grievancesOf(strong, weak)
      .some(
        ({ record, event }) =>
          record.reason === "refused-tribute" && year - event.date.year < TRIBUTE.again,
      );
    if (isRefused) return;
    const { ambition } = strong.ruler.traits;
    const dislike = Math.max(0, 0.3 - relations.opinion(strong, weak, year));
    if (!random.chance(TRIBUTE.chance * ambition * 2 * dislike)) return;
    const { boldness } = weak.ruler.traits;
    // Friends make it easier to say no.
    const courage = boldness + relations.alliesOf(weak).length * 0.25;
    const accepts = random.float() > courage * 0.75;
    const event = log.add({
      type: accepts ? "tribute" : "tribute-refused",
      date: dateOf(season),
      place: courtOf(weak),
      participants: [...realmsOf(weak, strong), ...rulersOf(weak, strong)],
      peoples: peoplesOf(weak, strong),
      causes: strongest(relations, strong, weak, year)
        .slice(0, 1)
        .map(({ event }) => event.id),
      significance: 0.35,
    });
    if (accepts) {
      relations.agree("tribute", weak, strong, event);
      relations.resent(weak, strong, "tribute", TRIBUTE.resented, event);
    } else {
      relations.resent(strong, weak, "refused-tribute", TRIBUTE.refused, event);
    }
  };

  /** Lets a small realm join a large one that it trusts, which also protects it. */
  const unite = ({ a, b }: Contact, season: Season) => {
    const { year } = season;
    const [strong, weak] = a.strength > b.strength ? [a, b] : [b, a];
    // Those who do not die do not give up their realm either.
    if (weak.ruler.record.undying) return;
    const tribute = relations.treatyOf("tribute", a, b);
    if (
      tribute?.between[1] === strong &&
      strong.strength >= weak.strength * ABSORBS.stronger &&
      random.chance(
        strong.unity >= ABSORBS.unity
          ? ABSORBS.chance * strong.unity * strong.unity
          : year - tribute.record.from.year >= ABSORBS.years
            ? ABSORBS.later
            : 0,
      )
    ) {
      const causes = [tribute.record.event];
      uniteRealms(log, realms, relations, weak, strong, season, causes, "submission");
      return;
    }
    if (strong.strength < weak.strength * UNION.stronger || a.people !== b.people) return;
    const treaty = relations.treatyOf("alliance", a, b);
    if (!treaty || relations.opinion(weak, strong, year) < UNION.opinion) return;
    if (!random.chance(UNION.chance * 2 * (1 - weak.ruler.traits.ambition))) return;
    uniteRealms(log, realms, relations, weak, strong, season, [treaty.record.event], "agreement");
  };

  return {
    name: "diplomacy",
    run: (season) => {
      relations.fade(season.year);
      // Rulers meet in winter.
      if (season.number !== 3) return;
      relations.findContacts(map, realms);
      for (const contact of relations.contacts) {
        if (relations.areAtWar(contact.a, contact.b)) continue;
        for (const meet of [dispute, marry, ally, demandTribute, unite]) {
          // One of them may be gone after any of these.
          if (contact.a.record.ended || contact.b.record.ended) break;
          meet(contact, season);
        }
      }
    },
  };
}

/** The grievances of a realm against another, with the strongest first. */
export function strongest(relations: Relations, holder: Realm, against: Realm, year: number) {
  return relations
    .grievancesOf(holder, against)
    .sort((one, other) => relations.feltIn(other, year) - relations.feltIn(one, year));
}

/** The events of living marriages between two ruling families. */
function weddings(a: Realm, b: Realm): string[] {
  const { family } = b.ruler.record;
  return [a.ruler, ...a.ruler.parents, ...a.ruler.children].flatMap((person) => {
    const i = person.spouses.length - 1;
    const spouse = person.spouses[i];
    const isTie = spouse && !person.death && !spouse.death && spouse.record.family === family;
    return (isTie && person.record.spouses[i]!.event) || [];
  });
}

/** Joins one realm to another, which keeps its name and ruler. */
export function uniteRealms(
  log: EventLog,
  realms: Realms,
  relations: Relations,
  from: Realm,
  into: Realm,
  season: Season,
  causes: string[],
  reason: "inheritance" | "agreement" | "submission",
): HistoryEvent {
  const date = dateOf(season);
  const event = log.add({
    type: "union",
    date,
    place: courtOf(from),
    participants: [
      { id: from.id, role: "realm" },
      { id: into.id, role: "successor" },
      { id: into.ruler.id, role: "ruler" },
      ...from.towns.map(({ id }) => ({ id, role: "settlement" })),
    ],
    peoples: [...new Set([from.record.people, into.record.people])],
    causes,
    outcome: { reason, settlements: from.towns.length },
    significance: 0.65,
  });
  for (const town of from.towns) realms.give(town, into, event);
  relations.close(from, into, event);
  realms.end(from, event);
  return event;
}

function ownedSince({ record: { owners } }: Town): number {
  return owners[owners.length - 1]!.from.year;
}

function isYounger({ record: { born: a } }: Figure, { record: { born: b } }: Figure): boolean {
  return a.year > b.year || (a.year === b.year && a.day > b.day);
}
