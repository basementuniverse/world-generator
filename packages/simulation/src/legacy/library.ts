import type {
  Account,
  HistoryDate,
  HistoryEvent,
  Organisation,
  Ruleset,
} from "@world-generator/schemas";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import { createLocalEvent } from "./local-event.ts";
import { isActive } from "./organisations.ts";

/** Most copies of a book. */
const COPIES = 2;

/** What a book is, apart from who has it and the event in which it was written. */
type Draft = Pick<Account, "id" | "kind" | "about" | "written" | "events" | "facts"> &
  Partial<Pick<Account, "errors" | "omits">>;

/** Those who write books, and keep them. */
export interface Library {
  readonly writers: readonly Organisation[];
  /** Everyone who could write on a date, with the nearest to a place first. */
  findWriters(date: HistoryDate, place: { x: number; y: number }): Organisation[];
  /** The realm that an organisation belonged to on a date. */
  realmOf(organisation: Organisation, date: HistoryDate): string | undefined;
  /** Lets an organisation write a book, and give copies of it to the nearest others. */
  publish(
    draft: Draft,
    author: Organisation,
    causes: readonly string[],
  ): { account: Account; event: HistoryEvent };
}

export function createLibrary(
  seed: string,
  { organisations: kinds }: Ruleset,
  { settlements }: History,
  organisations: readonly Organisation[],
): Library {
  const writing = new Set(kinds.filter(({ writes }) => writes).map(({ id }) => id));
  const writers = organisations.filter(({ kind }) => writing.has(kind));
  const towns = new Map(settlements.map((settlement) => [settlement.id, settlement]));

  const findWriters: Library["findWriters"] = (date, { x, y }) => {
    const distance = ({ seat }: Organisation) => {
      const town = towns.get(seat)!;
      return (town.x - x) * (town.x - x) + (town.y - y) * (town.y - y);
    };
    return writers.filter((own) => isActive(own, date)).sort((a, b) => distance(a) - distance(b));
  };
  const realmOf: Library["realmOf"] = ({ seat }, date) =>
    towns.get(seat)!.owners.findLast(({ from }) => !isBefore(date, from))?.realm;

  return {
    writers,
    findWriters,
    realmOf,
    publish: (draft, author, causes) => {
      const { id, about, written: date } = draft;
      const place = towns.get(author.seat)!;
      // The nearest others get a copy, whoever rules them.
      const holders = findWriters(date, place).slice(0, COPIES);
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
        causes: [...causes],
        significance: 0.05,
      });
      const viewpoint = realmOf(author, date);
      const account: Account = {
        id,
        kind: draft.kind,
        about,
        written: date,
        writing: event.id,
        author: author.id,
        people: author.people,
        ...(viewpoint !== undefined && { viewpoint }),
        events: draft.events,
        facts: draft.facts,
        errors: draft.errors ?? [],
        omits: draft.omits ?? [],
        copies: holders.map(({ id: organisation, seat, ended: lost }) => ({
          organisation,
          settlement: seat,
          ...(lost && { lost }),
        })),
      };
      return { account, event };
    },
  };
}
