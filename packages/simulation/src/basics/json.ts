import { decodeText } from "./text.ts";

/**
 * Writes JSON the same way every time: keys sorted by code unit, two-space indents, and a final line
 * break. Values that JSON would silently change, such as NaN, are errors.
 */
export function formatJson(value: unknown): string {
  return write(value, "\n", "$") + "\n";
}

/** The same rules as `formatJson`, on one line with no final line break. */
export function formatJsonLine(value: unknown): string {
  return write(value, "", "$");
}

/** One value per line, for files such as the event log. */
export function formatNdjson(values: Iterable<unknown>): string {
  let text = "";
  for (const value of values) text += formatJsonLine(value) + "\n";
  return text;
}

/** Reads a file with one value per line. Throws if a line is not valid JSON. */
export function* readLines(bytes: Uint8Array): Generator<unknown, void, undefined> {
  const text = decodeText(bytes);
  for (let start = 0; start < text.length;) {
    let end = text.indexOf("\n", start);
    if (end < 0) end = text.length;
    yield JSON.parse(text.slice(start, end));
    start = end + 1;
  }
}

/** Compares text by code unit, which does not depend on the computer's language. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// `lineBreak` holds the line break and indent of the parent, or nothing when writing on one line.
function write(value: unknown, lineBreak: string, path: string): string {
  switch (typeof value) {
    case "string":
    case "boolean":
      return JSON.stringify(value);
    case "number":
      if (!Number.isFinite(value)) throw new Error(`${path} is ${value}, which JSON cannot hold`);
      return JSON.stringify(value);
    case "object":
      break;
    default:
      throw new Error(`${path} is a ${typeof value}, which JSON cannot hold`);
  }
  if (value === null) return "null";

  const inner = lineBreak && lineBreak + "  ";
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const items = Array.from(value, (item, i) => inner + write(item, inner, `${path}[${i}]`));
    return "[" + items.join(",") + lineBreak + "]";
  }

  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error(`${path} is not a plain object`);
  }
  const colon = lineBreak ? ": " : ":";
  // A property set to undefined is treated as missing.
  const properties = Object.entries(value)
    .filter(([, property]) => property !== undefined)
    .sort(([a], [b]) => compareText(a, b))
    .map(
      ([key, item]) => inner + JSON.stringify(key) + colon + write(item, inner, `${path}.${key}`),
    );
  if (properties.length === 0) return "{}";
  return "{" + properties.join(",") + lineBreak + "}";
}
