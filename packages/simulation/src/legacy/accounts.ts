import type { Account, HistoryEvent, War } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { RandomStreams } from "../basics/random.ts";
import type { History } from "../history/history.ts";
import { createFact, createFightingFact } from "./facts.ts";
import type { Library } from "./library.ts";
import { isActive } from "./organisations.ts";

/** Years after a war in which somebody writes about it. */
const WRITTEN = { least: 1, most: 8 };
/** How much sooner the winners write about a war than others do. */
const WINNERS = 3;
/** Lets the organisations of realms that were in a war write a book about it, once it is over. */
export function writeAccounts(
  seed: string,
  years: number,
  { events, wars, persons }: History,
  library: Library,
  streams: RandomStreams,
): { accounts: Account[]; events: HistoryEvent[] } {
  const people = new Map(persons.map((person) => [person.id, person]));
  const result: { accounts: Account[]; events: HistoryEvent[] } = { accounts: [], events: [] };
  const eventsOf = groupByWar(events);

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
    // Their order decides which of them it is, so it must not depend on a place.
    const able = library.writers.flatMap((own) => {
      if (!isActive(own, date)) return [];
      const side = members.get(library.realmOf(own, date) ?? "");
      return side === undefined ? [] : [{ own, weight: side === winner ? WINNERS : 1 }];
    });
    if (able.length === 0) continue;
    const total = able.reduce((sum, { weight }) => sum + weight, 0);
    let left = luck * total;
    const { own: author } =
      able.find(({ weight }) => (left -= weight) < 0) ?? able[able.length - 1]!;
    const own = eventsOf.get(about)!;
    const { account, event } = library.publish(
      {
        id,
        kind: "book",
        about,
        written: date,
        events: [...new Set([...own.map(({ id }) => id), ending!])],
        facts: findFacts(war, own),
      },
      author,
      [ending!],
    );
    result.events.push(event);
    result.accounts.push(account);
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
