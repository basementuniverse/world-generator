import type { Era, HistoryEvent } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { History } from "../history/history.ts";

/**
 * What makes a time stand out. Changes are for ten years. In a large world the troubles of one place
 * are lost among all the others, so a time is also compared with the rest of its own history: `rare`
 * is the share of all years that can stand out in each way.
 */
const SIGNS = {
  /** The people who live, compared with ten years before. */
  dying: 0.99,
  growing: 1.05,
  /**
   * Share of all people in realms who live in the largest one, when there are at least so many
   * realms. Less is enough for one that is so much larger than the next.
   */
  power: { share: 0.24, realms: 4, less: 0.1, larger: 1.5 },
  /** Below this many realms, most of the world is still empty. */
  settling: 4,
  /** Wars for each realm, compared with the whole history. */
  strife: 1.1,
  peace: 0.85,
  rare: { dying: 0.12, strife: 0.2, peace: 0.15 },
};
/** An era lasts at least this long. Anything shorter belongs to what is around it. */
const LEAST = 30;
/** Years before and after that count when a saved year is judged. */
const AROUND = 15;
/** The most important events that are listed for each era, and those that never are. */
const EVENTS = { most: 5, least: 0.4, left: new Set(["birth", "founding", "ancient", "arrival"]) };

type Kind = Era["kind"];
interface Stretch {
  kind: Kind;
  realm?: string;
  from: number;
  to: number;
}

/**
 * Finds the times that stand out in a history. They are how someone would divide it who looks back at
 * the end, so the last ones can look different when more years have passed.
 */
export function findEras(seed: string, years: number, history: History): Era[] {
  const { snapshots, settlements, realms, wars, events } = history;
  const maps = snapshots.filter(({ info }) => info.layer.startsWith("population-"));
  const saved = maps[0]?.info.years ?? [];
  const cells = maps[0] ? maps[0].info.columns * maps[0].info.rows : 0;
  const people = saved.map((year, i) => {
    let sum = 0;
    for (const { values } of maps) {
      for (let cell = i * cells; cell < (i + 1) * cells; cell++) sum += values[cell]!;
    }
    for (const { populations } of settlements) {
      sum += populations.find((own) => own.year === year)?.population ?? 0;
    }
    return sum;
  });
  /** The realms that lived in each saved year, with the largest first. */
  const living = saved.map((year) =>
    realms
      .flatMap(({ id, sizes }) => {
        const size = sizes.find((own) => own.year === year);
        return size ? [{ id, people: size.people }] : [];
      })
      .sort((a, b) => b.people - a.people),
  );

  /** Wars for each realm around every saved year. */
  const fought = saved.map((year, i) => {
    const begun = wars.filter(({ began }) => Math.abs(began.year - year) <= AROUND).length;
    const span = Math.min(years, year + AROUND) - Math.max(0, year - AROUND);
    return begun / Math.max(1, living[i]!.length) / Math.max(1, span);
  });
  const isSettled = (i: number) => living[i]!.length >= SIGNS.settling;
  const crowded = fought.filter((_, i) => isSettled(i));
  const usual = crowded.reduce((sum, own) => sum + own, 0) / Math.max(1, crowded.length) || 1;

  /** The people around every saved year, compared with ten years before. */
  const growth = saved.map((year) => {
    const near = saved.flatMap((other, j) => (Math.abs(other - year) <= AROUND ? [j] : []));
    const [first, last] = [near[0]!, near[near.length - 1]!];
    const span = Math.max(1, saved[last]! - saved[first]!);
    // Without powers of our own, this is close enough for small changes.
    return 1 + ((people[last]! / Math.max(1, people[first]!) - 1) * 10) / span;
  });
  /** The value that only this share of the settled years is below. */
  const limit = (values: readonly number[], share: number) => {
    const sorted = values.filter((_, i) => isSettled(i)).sort((a, b) => a - b);
    return sorted[Math.floor(share * (sorted.length - 1))] ?? 0;
  };
  const dying = Math.min(SIGNS.dying, limit(growth, SIGNS.rare.dying));
  const strife = Math.max(SIGNS.strife * usual, limit(fought, 1 - SIGNS.rare.strife));
  const peace = Math.min(SIGNS.peace * usual, limit(fought, SIGNS.rare.peace));

  /** What stands out most around a saved year. */
  const judge = (i: number): Omit<Stretch, "from" | "to"> => {
    const own = living[i]!;
    const all = own.reduce((sum, realm) => sum + realm.people, 0);
    const { power } = SIGNS;
    const [largest = 0, next = 0] = own.map((realm) => realm.people / Math.max(1, all));
    if (!isSettled(i)) return { kind: "settling" };
    if (growth[i]! <= dying) return { kind: "dying" };
    if (
      own.length >= power.realms &&
      (largest >= power.share || (largest >= power.less && largest >= next * power.larger))
    ) {
      return { kind: "great-power", realm: own[0]!.id };
    }
    if (fought[i]! >= strife) return { kind: "strife" };
    if (fought[i]! <= peace) return { kind: "peace" };
    return { kind: growth[i]! > SIGNS.growing ? "growth" : "balance" };
  };

  let stretches: Stretch[] = [];
  const add = (next: Stretch) => {
    const before = stretches[stretches.length - 1];
    if (before && before.kind === next.kind && before.realm === next.realm) before.to = next.to;
    else stretches.push({ ...next });
  };
  saved.slice(0, -1).forEach((year, i) => add({ ...judge(i), from: year, to: saved[i + 1]! }));
  // The shortest ones go first, to the longer one of those around them.
  for (;;) {
    const lengths = stretches.map(({ from, to }) => to - from);
    const shortest = lengths.indexOf(Math.min(...lengths));
    if (stretches.length < 2 || lengths[shortest]! >= LEAST) break;
    const [before, after] = [lengths[shortest - 1] ?? 0, lengths[shortest + 1] ?? 0];
    const into = stretches[before >= after ? shortest - 1 : shortest + 1]!;
    const { from, to } = stretches[shortest]!;
    into.from = Math.min(into.from, from);
    into.to = Math.max(into.to, to);
    const left = stretches.filter((_, i) => i !== shortest);
    stretches = [];
    left.forEach(add);
  }

  const countAt = (year: number) => saved.indexOf(year);
  return stretches.map(({ kind, realm, from, to }) => {
    const isIn = ({ year }: { year: number }) => year >= from && (year < to || to === years);
    const known = events
      .filter(({ date, type, significance }) => {
        return isIn(date) && significance >= EVENTS.least && !EVENTS.left.has(type);
      })
      .sort((a, b) => b.significance - a.significance)
      .slice(0, EVENTS.most);
    return {
      id: createId("era", seed, { kind, from }),
      kind,
      from,
      to,
      ...(realm !== undefined && { realm }),
      people: { from: people[countAt(from)]!, to: people[countAt(to)]! },
      realms: { from: living[countAt(from)]!.length, to: living[countAt(to)]!.length },
      wars: wars.filter(({ began }) => isIn(began)).length,
      events: inOrder(known).map(({ id }) => id),
    };
  });
}

function inOrder(events: readonly HistoryEvent[]): HistoryEvent[] {
  return [...events].sort((a, b) => a.date.year - b.date.year || a.date.day - b.date.day);
}
