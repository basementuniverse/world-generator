import { DeepHistory, type Ruleset, type Where } from "@world-generator/schemas";
import { assertMatches } from "../bundle/check.ts";

/** Checks a deep history, including that it fits the ruleset. */
export function assertUsableDeepHistory(
  value: unknown,
  ruleset: Ruleset,
): asserts value is DeepHistory {
  assertMatches(DeepHistory, value, "The deep history");
  const { powers, events, sites, arrivals, magic } = value;
  const problems: string[] = [];
  const idsOf = (list: readonly { id: string }[]) => new Set(list.map(({ id }) => id));
  const known = {
    god: idsOf(ruleset.gods),
    people: idsOf(ruleset.peoples),
    biome: idsOf(ruleset.biomes),
    rock: idsOf(ruleset.rocks),
    resource: idsOf(ruleset.resources),
    event: idsOf(events),
    site: idsOf(sites),
  };
  const need = (user: string, kind: keyof typeof known, ids: readonly (string | undefined)[]) => {
    for (const id of ids) {
      if (id !== undefined && !known[kind].has(id)) {
        problems.push(`"${user}" needs a ${kind} "${id}"`);
      }
    }
  };
  const checkOnce = (name: string, ids: readonly string[]) => {
    const twice = ids.find((id, i) => ids.indexOf(id) !== i);
    if (twice !== undefined) problems.push(`${name} has "${twice}" twice`);
  };
  const checkWhere = (user: string, { biomes = [], rocks = [] }: Where = {}) => {
    need(user, "biome", biomes);
    need(user, "rock", rocks);
  };

  const objects = sites.flatMap(({ objects = [] }) => objects);
  checkOnce(
    "powers",
    powers.map(({ god }) => god),
  );
  checkOnce(
    "arrivals",
    arrivals.map(({ people }) => people),
  );
  // They share one list of names, so that a name in a text is never unclear.
  checkOnce(
    "the deep history",
    [...ruleset.gods, ...events, ...sites, ...objects, ...magic].map(({ id }) => id),
  );

  const tellings = [
    ...powers.map((own) => ({ id: own.god, ...own })),
    ...arrivals.map((own) => ({ id: own.people, ...own })),
    ...events,
    ...sites,
    ...objects,
    ...magic,
  ];
  for (const { id, truth, myths = [] } of tellings) {
    need(
      id,
      "people",
      myths.map(({ people }) => people),
    );
    for (const text of [truth, ...myths.map(({ text }) => text)]) {
      for (const [, name] of text.matchAll(NAMES)) {
        if (!known.god.has(name!) && !known.site.has(name!)) {
          problems.push(`"${id}" mentions {${name}}, which is neither a god nor a site`);
        }
      }
    }
  }
  for (const { god, relations } of powers) {
    need(god, "god", [god, ...relations.map(({ to }) => to)]);
  }
  const yearOf = new Map(events.map(({ id, year }) => [id, year]));
  const years = events.map(({ year }) => year);
  const shared = years.find((year, i) => years.indexOf(year) !== i);
  if (shared !== undefined) {
    problems.push(`two events are in the year ${shared}, so nobody can say which came first`);
  }
  for (const { id, year, where, gods = [], peoples = [], causes = [] } of events) {
    checkWhere(id, where);
    need(id, "god", gods);
    need(id, "people", peoples);
    need(id, "event", causes);
    if (causes.some((cause) => yearOf.get(cause)! >= year)) {
      problems.push(`"${id}" does not come after its causes`);
    }
  }
  for (const { id, where, god, count, built, ruined } of sites) {
    checkWhere(id, where);
    need(id, "god", [god]);
    need(id, "event", [built, ruined]);
    if (count && count.least > count.most) problems.push(`"${id}" has more at least than at most`);
    if (ruined !== undefined && yearOf.get(ruined)! <= yearOf.get(built)!) {
      problems.push(`"${id}" fell before it was made`);
    }
  }
  if (
    ruleset.peoples.every(({ id }) => arrivals.some((own) => own.people === id && own.year > 0))
  ) {
    problems.push("nobody lives in the land in year 0");
  }
  for (const { people, where } of arrivals) {
    checkWhere(people, where);
    need(people, "people", [people]);
  }
  for (const { id, peoples = [], gods = [], sites = [], resources = [] } of magic) {
    need(id, "people", peoples);
    need(id, "god", gods);
    need(id, "site", sites);
    need(id, "resource", resources);
  }
  if (problems.length > 0) {
    throw new Error(`The deep history cannot be used: ${problems.join("; ")}`);
  }
}

/** Names in a text, which stand in braces. */
export const NAMES = /\{([^{}]*)\}/g;
