import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import type { Settings } from "@world-generator/schemas";
import {
  findSpread,
  type Measure,
  measures,
  type Situation,
  situations,
} from "@world-generator/simulation";
import type { SurveyResult, SurveyTask } from "./survey-worker.ts";

/** Makes a world for each of these settings, several at a time, and gives the results in the same order. */
export async function runSurvey(
  worlds: readonly Settings[],
  shared: Omit<SurveyTask, "settings">,
  jobs = availableParallelism(),
  onResult: (result: SurveyResult, done: number) => void = () => {},
): Promise<SurveyResult[]> {
  const results = new Array<SurveyResult>(worlds.length);
  let next = 0;
  let done = 0;
  const work = () =>
    new Promise<void>((resolve, reject) => {
      const worker = new Worker(new URL("./survey-worker.ts", import.meta.url));
      let current = 0;
      const give = () => {
        current = next++;
        if (current < worlds.length) {
          const task: SurveyTask = { settings: worlds[current]!, ...shared };
          worker.postMessage(task);
        } else {
          void worker.terminate();
          resolve();
        }
      };
      worker.on("message", (result: SurveyResult) => {
        results[current] = result;
        onResult(result, ++done);
        give();
      });
      worker.on("error", reject);
      give();
    });
  await Promise.all(Array.from({ length: Math.min(jobs, worlds.length) }, work));
  return results;
}

/** Describes how the worlds of a survey differ, for people to read. */
export function describeSurvey(results: readonly SurveyResult[]): string[] {
  const usable = results.flatMap((result) => ("measures" in result ? [result] : []));
  const lines = [""];
  for (const result of results) {
    if ("error" in result) lines.push(`Seed ${result.seed} has a problem: ${result.error}`);
    if ("unusable" in result) lines.push(`Seed ${result.seed} was left out: ${result.unusable}`);
  }
  if (usable.length === 0) return [...lines, "There is nothing to compare."];
  const write = (value: number) =>
    value.toLocaleString("en-GB", { maximumFractionDigits: Math.abs(value) < 10 ? 1 : 0 });
  const row = (label: string, values: readonly number[]) => {
    const { lowest, low, middle, high, highest } = findSpread(values);
    return [label, ...[lowest, low, middle, high, highest].map(write)];
  };
  const spread = (Object.keys(measures) as Measure[]).map((name) =>
    row(
      measures[name],
      usable.map((world) => world.measures.values[name]),
    ),
  );
  lines.push(
    `${usable.length} worlds. A tenth of them are below "low", and a tenth above "high".`,
    "",
    ...align([
      ["", "lowest", "low", "middle", "high", "highest"],
      ...spread,
      row(
        "seconds to make",
        usable.map(({ seconds }) => seconds),
      ),
    ]),
    "",
    "Worlds with:",
    ...align(
      (Object.keys(situations) as Situation[]).map((name) => {
        const count = usable.filter((world) => world.measures.situations[name]).length;
        return [situations[name], `${Math.round((count / usable.length) * 100)}%`];
      }),
    ),
  );
  const reasons: Record<string, number> = {};
  for (const { measures } of usable) {
    for (const [reason, count] of Object.entries(measures.reasons)) {
      reasons[reason] = (reasons[reason] ?? 0) + count;
    }
  }
  const all = Object.values(reasons).reduce((sum, count) => sum + count, 0);
  if (all > 0) {
    const sorted = Object.entries(reasons).sort(([, a], [, b]) => b - a);
    lines.push(
      "",
      "Reasons for war:",
      ...align(
        sorted.map(([reason, count]) => [
          reason.replaceAll("-", " "),
          `${write((count / all) * 100)}%`,
        ]),
      ),
    );
  }
  return lines;
}

/** Writes a table, with everything but the first column on the right. */
function align(rows: readonly (readonly string[])[]): string[] {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((row) => row[i]!.length)));
  return rows.map((row) =>
    row
      .map((text, i) => (i === 0 ? `  ${text.padEnd(widths[0]!)}` : text.padStart(widths[i]! + 2)))
      .join("")
      .trimEnd(),
  );
}
