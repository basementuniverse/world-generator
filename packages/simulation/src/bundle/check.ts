import type { Static, TSchema } from "typebox";
import { Value } from "typebox/value";

/** Lists how a value differs from a schema, in words. An empty list means that it matches. */
export function findMismatches(schema: TSchema, value: unknown): string[] {
  if (Value.Check(schema, value)) return [];
  const found = new Set<string>();
  for (const error of Value.Errors(schema, value)) {
    // Each unknown property is reported by itself as "boolean", then all of them again together.
    if (error.keyword === "additionalProperties") continue;
    const where = error.instancePath.slice(1).replaceAll("/", ".");
    const message =
      error.keyword === "boolean"
        ? "is not a known property"
        : error.keyword === "enum"
          ? `must be one of ${error.params.allowedValues.join(", ")}`
          : error.message;
    found.add(where ? `${where} ${message}` : message);
  }
  // Never let a value that failed the check look as if it passed.
  if (found.size === 0) found.add("does not match its schema");
  return [...found];
}

export function assertMatches<S extends TSchema>(
  schema: S,
  value: unknown,
  name: string,
): asserts value is Static<S> {
  const mismatches = findMismatches(schema, value);
  if (mismatches.length > 0) throw new Error(`${name} cannot be used: ${mismatches.join("; ")}`);
}
