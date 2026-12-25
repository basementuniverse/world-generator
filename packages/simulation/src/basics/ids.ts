import { formatJsonLine } from "./json.ts";
import { sha256Words } from "./sha256.ts";

const CODE_LENGTH = 11;
/** 36 to the power of CODE_LENGTH. */
const CODE_SPACE = 131_621_703_842_267_136n;

/**
 * Makes an id such as `settlement-7c2k9x4mq1t`. The code depends only on `kind` and `identity`, so
 * `identity` must say what the thing is, such as the world id and the event that founded it. It must
 * never include a position in a list.
 */
export function createId(kind: string, ...identity: unknown[]): string {
  if (!/^[a-z]+(-[a-z]+)*$/.test(kind)) throw new Error(`"${kind}" cannot start an id`);
  if (identity.length === 0) throw new Error(`An id for a ${kind} needs something to identify it`);
  const words = sha256Words(formatJsonLine([kind, ...identity]));
  const number = ((BigInt(words[0]!) << 32n) | BigInt(words[1]!)) % CODE_SPACE;
  return `${kind}-${number.toString(36).padStart(CODE_LENGTH, "0")}`;
}
