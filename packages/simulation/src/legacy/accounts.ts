import type { Account, Fact, HistoryEvent, Person, War } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random, RandomStreams } from "../basics/random.ts";
import type { History } from "../history/history.ts";
import { createFact, createFightingFact } from "./facts.ts";
import type { Library } from "./library.ts";
import { isActive } from "./organisations.ts";
import { battlesOf, stretch, Telling, weaponOf } from "./telling.ts";

/** Years after a war in which somebody writes about it, and somebody on the other side. */
const WRITTEN = { least: 1, most: 8 };
const ANSWERED = { least: 3, most: 30 };
/** How often the other side writes a book too. */
const ANSWERS = 0.4;
/** How much sooner the winners write about a war than others do. */
const WINNERS = 3;
/** How often a book gets something wrong, or leaves it out. */
const BIAS = { winner: 0.3, reason: 0.3, deaths: 0.4, enemyDeed: 0.5, stolenDeed: 0.15 };
/** What each side says that a war was about, if it is not the truth. */
const EXCUSES = { attackers: "border", defenders: "riches" };

type Side = "attackers" | "defenders";

/**
 * Lets the organisations of realms that were in a war write a book about it, once it is over. Sometimes
 * the other side writes one too. Each says what its own side likes to hear.
 */
export function writeAccounts(
  seed: string,
  years: number,
  { events, wars, persons, artifacts }: History,
  library: Library,
  streams: RandomStreams,
): { accounts: Account[]; events: HistoryEvent[] } {
  const people = new Map(persons.map((person) => [person.id, person]));
  const result: { accounts: Account[]; events: HistoryEvent[] } = { accounts: [], events: [] };
  const byId = new Map(events.map((event) => [event.id, event]));
  const eventsOf = groupByWar(events);

  for (const war of wars) {
    const { id: about, ended, ending, winner, attackers, defenders } = war;
    if (!ended || !winner) continue;
    const members = new Map<string, Side>([
      ...attackers.map(({ realm }) => [realm, "attackers"] as const),
      ...defenders.map(({ realm }) => [realm, "defenders"] as const),
    ]);
    const own = eventsOf.get(about)!;

    /** Writes one book, on one of the sides if that is given, and returns its side. */
    const write = (
      key: Record<string, string>,
      when: { least: number; most: number },
      wanted?: Side,
    ): Side | undefined => {
      const id = createId("account", seed, key);
      const random = streams.open(`legacy/${id}`);
      const date = { year: ended.year + random.integer(when.least, when.most), day: ended.day };
      const luck = random.float();
      if (date.year >= years) return undefined;
      // Their order decides which of them it is, so it must not depend on a place.
      const able = library.writers.flatMap((own) => {
        if (!isActive(own, date)) return [];
        const side = members.get(library.realmOf(own, date) ?? "");
        if (side === undefined || (wanted && side !== wanted)) return [];
        return [{ own, side, weight: side === winner ? WINNERS : 1 }];
      });
      if (able.length === 0) return undefined;
      const total = able.reduce((sum, { weight }) => sum + weight, 0);
      let left = luck * total;
      const { own: author, side } =
        able.find(({ weight }) => (left -= weight) < 0) ?? able[able.length - 1]!;
      const { account, event } = library.publish(
        {
          id,
          kind: "book",
          about,
          written: date,
          events: [...new Set([...own.map(({ id }) => id), ending!])],
          ...tellWar(war, own, side, members, random),
        },
        author,
        [ending!],
      );
      result.events.push(event);
      result.accounts.push(account);
      return side;
    };

    const side = write({ about }, WRITTEN);
    if (side && streams.open(`legacy/${about}/answer`).chance(ANSWERS)) {
      const other = side === "attackers" ? "defenders" : "attackers";
      write({ about, side: other }, ANSWERED, other);
    }
  }
  return result;

  /** What a book about a war says, from everything that happened in it and whose side it is on. */
  function tellWar(
    { id, reason, winner, ending, lost }: War,
    own: readonly HistoryEvent[],
    side: Side,
    members: ReadonlyMap<string, Side>,
    random: Random,
  ) {
    const telling = new Telling();
    const start = createFact(seed, {
      about: id,
      kind: "reason",
      value: reason,
      events: [own[0]!.id],
    });
    if (random.chance(BIAS.reason)) telling.getWrong(start, { value: EXCUSES[side] }, "loyalty");
    else telling.say(start);
    const end = createFact(seed, { about: id, kind: "winner", value: winner!, events: [ending!] });
    const isBeaten = winner !== "nobody" && winner !== side;
    if (isBeaten && random.chance(BIAS.winner)) telling.getWrong(end, { value: "nobody" }, "pride");
    else telling.say(end);
    // A peace counts them. If a war ends because a realm does, nobody has.
    const counted = byId.get(ending!)!.outcome["deaths"];
    const dead = Number(counted ?? lost.attackers + lost.defenders);
    if (dead > 0) {
      const value = String(dead);
      const deaths = createFact(seed, { about: id, kind: "deaths", value, events: [ending!] });
      if (random.chance(BIAS.deaths)) {
        const said = isBeaten ? stretch(value, 0.2, 0.6, random) : stretch(value, 1.5, 4, random);
        telling.getWrong(deaths, { value: said }, "pride");
      } else telling.say(deaths);
    }

    /** Everyone who led or did something great, and the side that they were on. */
    const fighters = new Map<string, Side | undefined>();
    const deeds: { fact: Fact; person: string }[] = [];
    for (const { type, participants, outcome, id: event } of own) {
      const realmOf = (role: string) => participants.find((other) => other.role === role)?.id ?? "";
      for (const { id: person, role } of participants) {
        const realm = {
          hero: "realm",
          "attacking-commander": "attacker",
          "defending-commander": "defender",
        }[role];
        if (realm === undefined) continue;
        if (!fighters.has(person)) fighters.set(person, members.get(realmOf(realm)));
        if (type === "heroic-deed" && role === "hero") {
          const deed = { about: person, kind: "deed", value: String(outcome["deed"]) };
          deeds.push({ fact: createFact(seed, { ...deed, events: [event] }), person });
        }
      }
    }
    const known = new Set<string>();
    /** Somebody of their own, who could have done it. */
    const ours = [...fighters].filter(([, other]) => other === side).map(([person]) => person);
    for (const { fact, person } of deeds) {
      const luck = random.float();
      const enemy = fighters.get(person) !== side;
      if (enemy && luck < BIAS.enemyDeed) telling.leaveOut(fact, "loyalty");
      else if (enemy && luck < BIAS.enemyDeed + BIAS.stolenDeed && ours.length > 0) {
        telling.getWrong(fact, { about: random.pick(ours) }, "loyalty");
      } else {
        telling.say(fact);
        known.add(person);
      }
    }
    // What sets everyone else apart is a weapon that people know, or their largest battle.
    for (const person of fighters.keys()) {
      const { weapon, mark } = weaponOf(seed, own, artifacts, person);
      if (weapon) telling.say(weapon);
      if (mark) telling.say(mark);
      if (!weapon && !known.has(person)) {
        const { victory, defeat } = battlesOf(seed, own, person);
        const battle = victory ?? defeat;
        if (battle) telling.say(battle);
      }
      const { fighting } = (people.get(person) as Person).manner;
      if (fighting !== undefined) telling.say(createFightingFact(seed, person, fighting, own));
    }
    return telling.finish();
  }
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
