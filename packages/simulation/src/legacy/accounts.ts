import type {
  Account,
  HistoryDate,
  HistoryEvent,
  Organisation,
  Ruleset,
  War,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import { createFact, createFightingFact } from "./facts.ts";
import { createLocalEvent } from "./local-event.ts";
import { isActive } from "./organisations.ts";

/** Years after a war in which somebody writes about it. */
const WRITTEN = { least: 1, most: 8 };
/** How much sooner the winners write about a war than others do. */
const WINNERS = 3;
/** Most copies of a book. */
const COPIES = 2;

/** Lets the organisations of realms that were in a war write a book about it, once it is over. */
export function writeAccounts(
  seed: string,
  years: number,
  { organisations: kinds }: Ruleset,
  { events, wars, persons, settlements }: History,
  organisations: readonly Organisation[],
  streams: RandomStreams,
): { accounts: Account[]; events: HistoryEvent[] } {
  const writers = new Set(kinds.filter(({ writes }) => writes).map(({ id }) => id));
  const towns = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  const people = new Map(persons.map((person) => [person.id, person]));
  const result: { accounts: Account[]; events: HistoryEvent[] } = { accounts: [], events: [] };
  const eventsOf = groupByWar(events);

  /** The realm that an organisation belonged to on a date. */
  const realmOf = ({ seat }: Organisation, date: HistoryDate) =>
    towns.get(seat)!.owners.findLast(({ from }) => !isBefore(date, from))?.realm;

  /** What a book about a war has to say, from everything that happened in it. */
  const findFacts = ({ id, reason, winner, ending }: War, own: readonly HistoryEvent[]) => {
    const facts = [
      createFact(seed, { about: id, kind: "reason", value: reason, events: [own[0]!.id] }),
      createFact(seed, {
        about: id,
        kind: "winner",
        value: winner!,
        events: [ending!],
      }),
    ];
    const fighters = new Set<string>();
    for (const { type, participants, outcome, id: event } of own) {
      for (const { id: person, role } of participants) {
        if (/-commander$|^hero$/.test(role)) fighters.add(person);
        if (type === "heroic-deed" && role === "hero") {
          const deed = { about: person, kind: "deed", value: String(outcome["deed"]) };
          facts.push(createFact(seed, { ...deed, events: [event] }));
        }
      }
    }
    for (const person of fighters) {
      const { fighting } = people.get(person)!.manner;
      if (fighting !== undefined) facts.push(createFightingFact(seed, person, fighting, own));
    }
    // Someone can do the same thing twice.
    return [...new Map(facts.map((fact) => [fact.id, fact])).values()];
  };

  for (const war of wars) {
    const { id: about, ended, ending, winner, attackers, defenders } = war;
    if (!ended || !winner) continue;
    const id = createId("account", seed, { about });
    const random = streams.open(`legacy/${id}`);
    const date = {
      year: ended.year + random.integer(WRITTEN.least, WRITTEN.most),
      day: ended.day,
    };
    const luck = random.float();
    if (date.year >= years) continue;
    const members = new Map(
      [
        ...attackers.map((member) => ({ ...member, side: "attackers" })),
        ...defenders.map((member) => ({ ...member, side: "defenders" })),
      ].map(({ realm, side }) => [realm, side]),
    );
    const active = organisations.filter((own) => writers.has(own.kind) && isActive(own, date));
    const able = active.flatMap((own) => {
      const realm = realmOf(own, date);
      const side = members.get(realm ?? "");
      return side === undefined
        ? []
        : [{ own, realm: realm!, weight: side === winner ? WINNERS : 1 }];
    });
    if (able.length === 0) continue;
    const total = able.reduce((sum, { weight }) => sum + weight, 0);
    let left = luck * total;
    const { own: author, realm } =
      able.find(({ weight }) => (left -= weight) < 0) ?? able[able.length - 1]!;
    const place = towns.get(author.seat)!;
    // The nearest others get a copy, whoever rules them.
    const distance = ({ seat }: Organisation) => {
      const { x, y } = towns.get(seat)!;
      return (x - place.x) * (x - place.x) + (y - place.y) * (y - place.y);
    };
    const holders = [...active].sort((a, b) => distance(a) - distance(b)).slice(0, COPIES);
    const own = eventsOf.get(about)!;
    const event = createLocalEvent(seed, {
      type: "writing",
      date,
      place: { x: place.x, y: place.y, region: place.region, settlement: place.id },
      participants: [
        { id, role: "account" },
        { id: author.id, role: "author" },
        { id: about, role: "subject" },
        ...holders
          .filter((other) => other !== author)
          .map((other) => ({ id: other.id, role: "library" })),
      ],
      peoples: [author.people],
      causes: [ending!],
      significance: 0.05,
    });
    result.events.push(event);
    result.accounts.push({
      id,
      kind: "book",
      about,
      written: date,
      writing: event.id,
      author: author.id,
      people: author.people,
      viewpoint: realm,
      events: [...new Set([...own.map(({ id }) => id), ending!])],
      facts: findFacts(war, own),
      copies: holders.map(({ id: organisation, seat, ended: lost }) => ({
        organisation,
        settlement: seat,
        ...(lost && { lost }),
      })),
    });
  }
  return result;
}

/** The events of each war, in order, with those that only happened because of its battles. */
function groupByWar(events: readonly HistoryEvent[]): Map<string, HistoryEvent[]> {
  const result = new Map<string, HistoryEvent[]>();
  const wars = new Map<string, string>();
  for (const event of events) {
    const { id, type, participants, causes } = event;
    const war =
      participants.find(({ role }) => role === "war")?.id ??
      (type === "heroic-deed" || type === "conquest" || type === "plunder"
        ? wars.get(causes[0]!)
        : undefined);
    if (war === undefined) continue;
    wars.set(id, war);
    const own = result.get(war);
    if (own) own.push(event);
    else result.set(war, [event]);
  }
  return result;
}
