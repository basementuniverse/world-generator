import type { Brief } from "@world-generator/schemas";
import { formatJsonLine } from "../basics/json.ts";
import type { Problem } from "./validate.ts";

/** The files with briefs, by kind. */
export const BRIEFS = {
  site: "briefs/sites.ndjson",
  account: "briefs/accounts.ndjson",
  artifact: "briefs/artifacts.ndjson",
  person: "briefs/people.ndjson",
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
): Problem[] {
  const problems: Problem[] = [];
  const known = new Set(ids);
  const kinds = new Set(ids.map(kindOf));
  for (const kind of Object.keys(BRIEFS) as (keyof typeof BRIEFS)[]) {
    const subjects = new Map(records[kind].map((record) => [record.id, record]));
    const path = BRIEFS[kind];
    for (const { id, subject, must, may, secret, sources } of briefs[kind] ?? []) {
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
        if (formatJsonLine(truth) !== formatJsonLine(value)) {
          report(`has another ${name} than ${subject}`);
        }
      }
      const facts = new Set(secret.map((fact) => fact.id));
      const told = new Set<string>();
      for (const text of findTexts([must, may, secret, sources])) {
        if (!/^[a-z0-9-]+$/.test(text)) report(`has text in it: ${text}`);
        told.add(text);
      }
      for (const text of findTexts([must, may])) if (facts.has(text)) report(`tells ${text}`);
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

/** What an id is of, or nothing if it is not one. */
function kindOf(id: string): string {
  return /^([a-z]+(?:-[a-z]+)*)-[0-9a-z]{11}$/.exec(id)?.[1] ?? "";
}

/** Every text inside a value. */
function* findTexts(value: unknown): Generator<string, void, undefined> {
  if (typeof value === "string") yield value;
  else if (typeof value === "object" && value !== null) {
    for (const inner of Object.values(value)) yield* findTexts(inner);
  }
}
