import type {
  HistoryDate,
  HistoryEvent,
  Organisation,
  OrganisationKind,
  Ruleset,
  Settlement,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import { createLocalEvent } from "./local-event.ts";

/** A time in which an organisation lasts: from when and why, and until when. */
interface Term {
  kind: OrganisationKind;
  settlement: Settlement;
  from: HistoryDate;
  cause: string;
  religion?: string;
  /** Whether it grew out of the one before it in the same place, as that one split. */
  isSplit: boolean;
  /** The term before it in the same place. */
  before?: Term;
  until?: { date: HistoryDate; event: string } | undefined;
}

/**
 * Founds an organisation of each kind wherever people built what it needs. One that serves a religion
 * closes when the settlement takes up another one, which then opens its own in the same building.
 */
export function foundOrganisations(
  seed: string,
  { organisations: kinds }: Ruleset,
  { events, settlements }: History,
): { organisations: Organisation[]; events: HistoryEvent[] } {
  const byId = new Map(events.map((event) => [event.id, event]));
  const terms = settlements.flatMap((settlement) =>
    kinds.flatMap((kind) => findTerms(kind, settlement, byId)),
  );
  // Those that begin on the same day keep the order of their settlements.
  terms.sort((a, b) => (isBefore(a.from, b.from) ? -1 : isBefore(b.from, a.from) ? 1 : 0));

  const result: Organisation[] = [];
  const added: HistoryEvent[] = [];
  const idOf = new Map<Term, string>();
  const places = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  const known = new Map<string, Organisation[]>();
  for (const term of terms) {
    const { kind, settlement, from, cause, religion, isSplit, before, until } = term;
    const { id: seat, x, y, region } = settlement;
    const id = createId("organisation", seed, {
      kind: kind.id,
      construction: cause,
      ...(religion !== undefined && { religion, seat }),
    });
    idOf.set(term, id);
    // Those who founded the settlement are the ones whose ways it keeps.
    const [people] = byId.get(settlement.founding)!.peoples;
    /** The nearest one that could have sent its first members. */
    const family = `${kind.id} ${religion ?? people}`;
    const distance = (other: Organisation) => {
      const town = places.get(other.seat)!;
      return (town.x - x) * (town.x - x) + (town.y - y) * (town.y - y);
    };
    let mother: Organisation | undefined;
    for (const other of known.get(family) ?? []) {
      if (!isActive(other, from)) continue;
      if (!mother || distance(other) < distance(mother)) mother = other;
    }
    const parted = isSplit && before ? idOf.get(before) : undefined;
    const event = createLocalEvent(seed, {
      type: "organisation-founding",
      date: from,
      place: { x, y, region, settlement: seat },
      participants: [
        { id, role: "organisation" },
        { id: seat, role: "settlement" },
        ...(religion !== undefined ? [{ id: religion, role: "religion" }] : []),
        ...(mother ? [{ id: mother.id, role: "mother" }] : []),
        ...(parted !== undefined ? [{ id: parted, role: "parent" }] : []),
      ],
      peoples: [people!],
      causes: [cause],
      outcome: { kind: kind.id },
      significance: 0.05,
    });
    added.push(event);
    const organisation: Organisation = {
      id,
      kind: kind.id,
      people: people!,
      purpose: kind.purpose,
      ...(religion !== undefined && { religion }),
      ...(mother && { mother: mother.id }),
      ...(parted !== undefined && { parted }),
      ranks: countRanks(kind, settlement, until?.date),
      seat,
      building: kind.building,
      ...(kind.library && { library: kind.library }),
      founded: from,
      founding: event.id,
      ...(until && { ended: until.date, ending: until.event }),
    };
    result.push(organisation);
    known.set(family, [...(known.get(family) ?? []), organisation]);
  }
  return { organisations: result, events: added };
}

/** Finds when an organisation of a kind was in a settlement, one after the other. */
function findTerms(
  kind: OrganisationKind,
  settlement: Settlement,
  events: ReadonlyMap<string, HistoryEvent>,
): Term[] {
  const { buildings, religions, abandoned, abandonment } = settlement;
  const house = buildings.find((own) => own.kind === kind.building);
  if (!house) return [];
  const { built, construction } = house;
  const end = abandoned && { date: abandoned, event: abandonment! };
  const first: Term = {
    kind,
    settlement,
    from: built,
    cause: construction,
    isSplit: false,
    until: end,
  };
  if (!kind.religious) return [first];
  first.religion = religions.findLast(({ from }) => !isBefore(built, from))!.religion;
  const terms = [first];
  for (const { religion, from, event } of religions) {
    if (!isBefore(built, from)) continue;
    const before = terms.at(-1)!;
    before.until = { date: from, event };
    const isSplit = events.get(event)!.type === "schism";
    terms.push({
      kind,
      settlement,
      from,
      cause: event,
      religion,
      isSplit,
      before,
      until: end,
    });
  }
  return terms;
}

/** How many held each rank at the end, or when it closed. */
function countRanks(
  { members, ranks }: OrganisationKind,
  { populations, peak }: Settlement,
  until: HistoryDate | undefined,
): Organisation["ranks"] {
  const saved = populations.findLast(
    ({ year, population }) => population > 0 && (!until || year <= until.year),
  );
  let left = Math.max(1, Math.round((saved?.population ?? peak.population) * members));
  const all = left;
  return ranks.map(({ id: rank, each }, i) => {
    const wanted = i === ranks.length - 1 ? left : each ? Math.ceil(all / each) : 1;
    const people = Math.min(left, wanted);
    left -= people;
    return { rank, people };
  });
}

export function isActive({ founded, ended }: Organisation, date: HistoryDate): boolean {
  return !isBefore(date, founded) && !(ended && !isBefore(date, ended));
}
