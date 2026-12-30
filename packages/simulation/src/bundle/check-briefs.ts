import type {
  Brief,
  CommunityBrief,
  NamedThing,
  Settlement,
  SettlementBrief,
  Story,
} from "@world-generator/schemas";
import { formatJsonLine } from "../basics/json.ts";
import { findTexts } from "../legacy/briefs.ts";
import type { Problem } from "./validate.ts";

/** The files with briefs, by kind. */
export const BRIEFS = {
  site: "briefs/sites.ndjson",
  account: "briefs/accounts.ndjson",
  artifact: "briefs/artifacts.ndjson",
  person: "briefs/people.ndjson",
  settlement: "briefs/settlements.ndjson",
  community: "briefs/communities.ndjson",
  hook: "briefs/hooks.ndjson",
  "ancient-site": "briefs/ancient-sites.ndjson",
};

/**
 * Checks what every brief has to be:
 *
 * - G1: it lists the events that it came from.
 * - G2: it agrees with the record that it describes, and does not tell its own secrets.
 * - G5: everything that it refers to is in the bundle.
 * - B5: it holds no prose, only names from the ruleset, ids and numbers.
 */
export function checkBriefs(
  briefs: Record<string, readonly Brief[]>,
  records: Record<keyof typeof BRIEFS, readonly { id: string }[]>,
  ids: readonly string[],
  names: readonly NamedThing[],
): Problem[] {
  const problems: Problem[] = [];
  const known = new Set(ids);
  const nameOf = new Map(names.map(({ id, name }) => [id, name]));
  const kinds = new Set(ids.map(kindOf));
  for (const kind of Object.keys(BRIEFS) as (keyof typeof BRIEFS)[]) {
    const subjects = new Map(records[kind].map((record) => [record.id, record]));
    const path = BRIEFS[kind];
    for (const { id, subject, must, may, hidden, secret, sources, names: own } of briefs[kind] ??
      []) {
      const report = (message: string) => problems.push({ path, message: `${id} ${message}` });
      const record = subjects.get(subject);
      if (!record) {
        report(`describes ${subject}, which does not exist or has another brief`);
        continue;
      }
      subjects.delete(subject);
      for (const [name, value] of Object.entries(must)) {
        if (!Object.hasOwn(record, name)) continue;
        const truth = (record as unknown as Record<string, unknown>)[name];
        // What is left out of `manner` because it is secret is checked with the rest of the secret.
        if (name === "manner" && secret.length > 0) continue;
        if (formatJsonLine(truth) !== formatJsonLine(value)) {
          report(`has another ${name} than ${subject}`);
        }
      }
      const facts = new Set(secret.map((fact) => fact.id));
      const told = new Set<string>();
      for (const text of findTexts([must, may, hidden, secret, sources])) {
        if (!/^[a-z0-9-]+$/.test(text)) report(`has text in it: ${text}`);
        told.add(text);
      }
      for (const text of findTexts([must, may])) if (facts.has(text)) report(`tells ${text}`);
      // The value itself would give it away too.
      // An account can say the same about somebody else.
      const values = new Set(kind === "account" ? [] : secret.map(({ value }) => value));
      for (const text of findTexts([must, may])) if (values.has(text)) report(`tells ${text}`);
      for (const [other, name] of Object.entries(own)) {
        if (nameOf.get(other) !== name) report(`has another name for ${other}`);
      }
      for (const text of told) {
        if (nameOf.has(text) && !Object.hasOwn(own, text)) report(`does not name ${text}`);
      }
      for (const text of told) {
        if (kinds.has(kindOf(text)) && !known.has(text)) {
          report(`refers to ${text}, which does not exist`);
        }
      }
    }
    // Most people did nothing that anybody remembers.
    if (kind === "person") continue;
    for (const subject of subjects.keys()) {
      problems.push({ path, message: `has no brief for ${subject}` });
    }
  }
  return problems;
}

/** G2: what the briefs of a settlement and its people say has to fit together, and nothing is left out. */
export function checkTowns(
  settlements: readonly SettlementBrief[],
  communities: readonly CommunityBrief[],
  records: readonly Settlement[],
  stories: readonly Story[],
): Problem[] {
  const problems: Problem[] = [];
  const towns = new Map(records.map((record) => [record.id, record]));
  const people = new Map(communities.map((brief) => [brief.subject, brief]));
  const sum = (counts: readonly number[]) => counts.reduce((total, count) => total + count, 0);
  for (const { id, subject, must } of settlements) {
    const report = (message: string) =>
      problems.push({ path: BRIEFS.settlement, message: `${id} ${message}` });
    const { features, districts, relations, population } = must;
    const town = towns.get(subject);
    const community = people.get(subject);
    // Both are reported elsewhere.
    if (!town || !community) continue;
    const own = stories.filter(
      ({ settlement, site }) => settlement === subject && site === undefined,
    );
    const known = new Map(features.map((feature) => [feature.id, feature]));
    for (const { construction, kind } of town.buildings) {
      if (!features.some((feature) => feature.event === construction && feature.kind === kind)) {
        report(`has no ${kind}`);
      }
    }
    for (const story of own) {
      for (const feature of story.features) {
        if (known.get(feature.id)?.story !== story.id) report(`leaves out ${feature.id}`);
      }
    }
    for (const other of relations.flatMap(({ between }) => between)) {
      if (!known.has(other)) report(`has no ${other}`);
    }
    for (const { road, to } of must.roads) {
      if (to && !people.has(to.settlement)) report(`has ${road} to a place where nobody lives`);
    }
    if (population !== sum(Object.values(must.peoples))) report("has another number of people");
    if (sum(districts.map(({ room }) => room)) < population) report("has too few homes");
    const { families, occupations } = community.must;
    const shared = ["population", "households", "wealth", "culture", "religion"] as const;
    const isSame =
      shared.every((name) => community.must[name] === must[name]) &&
      sum(families.map(({ count }) => count)) === population;
    if (!isSame) report("does not agree with the brief of its people");
    const workers = sum(families.map(({ ages }) => ages.grown + ages.old));
    if (sum(occupations.map(({ count }) => count)) !== workers) {
      report("has another number of people at work");
    }
  }
  return problems;
}

/** What an id is of, or nothing if it is not one. */
function kindOf(id: string): string {
  return /^([a-z]+(?:-[a-z]+)*)-[0-9a-z]{11}$/.exec(id)?.[1] ?? "";
}
