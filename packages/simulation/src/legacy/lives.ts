import type { Account, HistoryDate, HistoryEvent, Site } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import { createFact, FIGHTS } from "./facts.ts";
import { battlesOf, weaponOf } from "./telling.ts";
import type { Library } from "./library.ts";

/**
 * Lets somebody write down the life of each of the dead who haunts their tomb, if no book that is left
 * tells how they fought. It happens again if all of those books are lost, so there is always a way to
 * find out, as long as anyone writes at all.
 */
export function writeLives(
  seed: string,
  years: number,
  { events, artifacts }: History,
  library: Library,
  sites: readonly Site[],
  books: readonly Account[],
): { accounts: Account[]; events: HistoryEvent[] } {
  const result: { accounts: Account[]; events: HistoryEvent[] } = { accounts: [], events: [] };
  for (const { x, y, haunting } of sites) {
    if (!haunting) continue;
    const { person, since, event: beginning, weakness } = haunting;
    const known = books.filter(({ facts }) => facts.some(({ id }) => id === weakness.fact.id));
    const own = events.filter(
      ({ type, participants, scope }) =>
        scope === "world" &&
        (FIGHTS.has(type) || type === "death") &&
        participants.some(({ id }) => id === person),
    );
    const deeds = own.flatMap(({ id, type, participants, outcome }) =>
      type === "heroic-deed" &&
      participants.some((other) => other.id === person && other.role === "hero")
        ? [
            createFact(seed, {
              about: person,
              kind: "deed",
              value: String(outcome["deed"]),
              events: [id],
            }),
          ]
        : [],
    );
    const { victory, defeat } = battlesOf(seed, own, person);
    const { weapon, mark } = weaponOf(seed, own, artifacts, person);
    const others = [victory ?? defeat, weapon, mark].filter((fact) => fact !== undefined);
    let causes = [beginning];
    let date: HistoryDate | undefined = since;
    while (date && date.year < years) {
      const now: HistoryDate = date;
      const left = known
        .filter(({ written }) => !isBefore(now, written))
        .flatMap(({ copies }) => copies)
        .filter(({ lost }) => !lost || isBefore(now, lost));
      if (left.length > 0) {
        // Nobody misses these books until the last of them is gone.
        if (left.some(({ lost }) => !lost)) break;
        const last = left.reduce((a, b) => (isBefore(a.lost!, b.lost!) ? b : a));
        date = last.lost;
        causes = [beginning, library.writers.find(({ id }) => id === last.organisation)!.ending!];
        continue;
      }
      const [author] = library.findWriters(now, { x, y });
      if (!author) {
        // Somebody writes it as soon as there is somebody who can.
        date = library.writers
          .map(({ founded }) => founded)
          .filter((founded) => isBefore(now, founded))
          .reduce<HistoryDate | undefined>((a, b) => (a && isBefore(a, b) ? a : b), undefined);
        continue;
      }
      const { account, event } = library.publish(
        {
          id: createId("account", seed, { about: person, date: now }),
          kind: "life",
          about: person,
          written: now,
          events: own.map(({ id }) => id),
          // Someone can do the same thing twice.
          facts: [
            ...new Map(
              [weakness.fact, ...deeds, ...others].map((fact) => [fact.id, fact]),
            ).values(),
          ],
        },
        author,
        causes,
      );
      result.accounts.push(account);
      result.events.push(event);
      known.push(account);
    }
  }
  return result;
}
