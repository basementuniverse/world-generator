import type { HistoryEvent, Person } from "@world-generator/schemas";

/** Events below this can be left out, if nothing refers to them. */
const MINOR = 0.2;
/** All that the log says about someone who never did anything that mattered. */
const QUIET = new Set(["birth", "death", "burial"]);
const ID = /"([a-z]+(?:-[a-z]+)*-[0-9a-z]{11})"/g;

/**
 * H5: leaves out what nobody would miss: the dead who never did anything and had no family of their
 * own, such as the children of rulers who died young, and small events that led to nothing. Whatever
 * another record refers to stays.
 */
export function leaveOutMinor(
  events: readonly HistoryEvent[],
  persons: readonly Person[],
  others: readonly (readonly unknown[])[],
): { events: HistoryEvent[]; persons: Person[]; left: ReadonlySet<string> } {
  const needed = new Set<string>();
  const need = (record: unknown) => {
    for (const [, id] of JSON.stringify(record).matchAll(ID)) needed.add(id!);
  };
  for (const records of others) records.forEach(need);
  for (const { parents } of persons) for (const parent of parents) needed.add(parent);

  const byId = new Map(events.map((event) => [event.id, event]));
  const subjectOf = ({ type, participants }: HistoryEvent) =>
    QUIET.has(type) ? participants[0]?.id : undefined;
  for (const event of events) {
    const subject = subjectOf(event);
    if (subject === undefined || event.significance >= MINOR || needed.has(event.id)) {
      for (const { id } of event.participants) needed.add(id);
    } else for (const { id } of event.participants.slice(1)) needed.add(id);
    // A death can have led to something else, such as a new ruler.
    for (const cause of event.causes) {
      const before = subjectOf(byId.get(cause)!);
      if (before !== undefined && before !== subject) needed.add(before);
    }
  }
  const kept = persons.filter(
    ({ id, died, offices, spouses }) =>
      !died || offices.length > 0 || spouses.length > 0 || needed.has(id),
  );
  const left = new Set(persons.map(({ id }) => id));
  for (const person of kept) {
    left.delete(person.id);
    need(person);
  }
  // From the last to the first, because a cause always comes before what it led to.
  const remaining = [...events].reverse().filter((event) => {
    if (event.significance < MINOR && !needed.has(event.id)) return false;
    for (const cause of event.causes) needed.add(cause);
    return true;
  });
  return { events: remaining.reverse(), persons: kept, left };
}
