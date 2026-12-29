import type {
  Account,
  Artifact,
  Claim,
  Fact,
  HistoryDate,
  HistoryEvent,
} from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import { createFact, FIGHTS } from "./facts.ts";

type Because = Account["omits"][number]["because"];

/** What an account says, gets wrong and leaves out. Everything is kept apart from what is true. */
export class Telling {
  readonly #facts = new Map<string, Fact>();
  readonly #errors: Account["errors"] = [];
  readonly #omits: Account["omits"] = [];

  say(fact: Fact): void {
    // Someone can do the same thing twice.
    this.#facts.set(fact.id, fact);
  }

  leaveOut(fact: Fact, because: Because): void {
    this.#omits.push({ fact, because });
  }

  /** Says something else instead. What happens to be true after all is no error. */
  getWrong(truth: Fact, change: Partial<Claim>, because: Because): void {
    const { about, kind, value, with: other } = truth;
    const says = { about, kind, value, ...(other !== undefined && { with: other }), ...change };
    const isSame = (Object.keys(says) as (keyof Claim)[]).every((key) => says[key] === truth[key]);
    if (isSame) this.say(truth);
    else this.#errors.push({ truth, says, because });
  }

  /** What it comes to. What it says anywhere is not left out or wrong elsewhere. */
  finish(): Pick<Account, "facts" | "errors" | "omits"> {
    return {
      facts: [...this.#facts.values()],
      errors: this.#errors.filter(({ truth }) => !this.#facts.has(truth.id)),
      omits: this.#omits.filter(({ fact }) => !this.#facts.has(fact.id)),
    };
  }
}

/** A number that grew while people told it. */
export function stretch(value: string, least: number, most: number, random: Random): string {
  const more = Number(value) * random.range(least, most);
  // Nobody who makes up a number says 3,417.
  const step = more >= 1000 ? 500 : more >= 100 ? 50 : more >= 20 ? 10 : 1;
  return String(Math.max(1, Math.round(more / step) * step));
}

/** The artifact that someone had on a date, if any. */
export function carriedBy(
  artifacts: readonly Artifact[],
  person: string,
  date: HistoryDate,
): Artifact | undefined {
  return artifacts.find(({ owners, whereabouts }) => {
    const owner = owners.findLast(({ from }) => !isBefore(date, from));
    const isGone = whereabouts.state !== "owned" && isBefore(whereabouts.since, date);
    return owner?.person === person && !isGone;
  });
}

/** Whether someone led the side that won a battle or siege. Nothing if they did not lead a side. */
export function hasWon(
  { participants, outcome }: HistoryEvent,
  person: string,
): boolean | undefined {
  const role = participants.find(
    ({ id, role }) => id === person && role.endsWith("-commander"),
  )?.role;
  if (role === undefined) return undefined;
  return outcome["winner"] === (role.startsWith("attacking") ? "attackers" : "defenders");
}

function sizeOf({ outcome }: HistoryEvent): number {
  return Number(outcome["attackers"]) + Number(outcome["defenders"]);
}

/** The largest battles that someone won and lost, out of some events. */
export function battlesOf(
  seed: string,
  events: readonly HistoryEvent[],
  person: string,
): { victory?: Fact; defeat?: Fact } {
  const own = events
    .filter(({ type }) => type === "battle" || type === "siege")
    .sort((a, b) => sizeOf(b) - sizeOf(a));
  const find = (value: "victory" | "defeat") => {
    const battle = own.find((event) => hasWon(event, person) === (value === "victory"));
    return (
      battle && {
        [value]: createFact(seed, {
          about: person,
          kind: "remembered",
          value,
          with: battle.id,
          events: [battle.id],
        }),
      }
    );
  };
  return { ...find("victory"), ...find("defeat") };
}

/** The artifact that someone fought with, and what people know it by. */
export function weaponOf(
  seed: string,
  events: readonly HistoryEvent[],
  artifacts: readonly Artifact[],
  person: string,
): { weapon?: Fact; mark?: Fact } {
  for (const { id, type, date, participants } of [...events].reverse()) {
    if (!FIGHTS.has(type) || !participants.some((other) => other.id === person)) continue;
    const artifact = carriedBy(artifacts, person, date);
    if (!artifact) continue;
    const { mark } = artifact;
    const shared = { events: [id] };
    return {
      weapon: createFact(seed, {
        about: person,
        kind: "remembered",
        value: "weapon",
        with: artifact.id,
        ...shared,
      }),
      ...(mark && {
        mark: createFact(seed, { about: artifact.id, kind: "mark", value: mark.kind, ...shared }),
      }),
    };
  }
  return {};
}
