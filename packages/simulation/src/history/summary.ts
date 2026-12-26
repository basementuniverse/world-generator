import type { HistoryEvent, Manifest, Ruleset, Settlement } from "@world-generator/schemas";
import { readLines } from "../basics/json.ts";
import { decodeText } from "../basics/text.ts";
import { type Bundle, RULESET_PATH } from "../bundle/bundle.ts";
import { decodeGrid } from "../bundle/grid.ts";

export interface HistorySummary {
  years: number;
  /** How many of each people lived at the end, without those in settlements. */
  peoples: { id: string; people: number }[];
  /** Settlements that people lived in at the end, and those that were ruins by then. */
  settlements: { living: number; ruined: number; people: number; largest: number };
  /** How many events there are of each type. */
  events: Record<string, number>;
}

/** Describes the history in a valid bundle with a few numbers. */
export function summariseHistory(bundle: Bundle, manifest: Manifest): HistorySummary {
  const { peoples } = JSON.parse(decodeText(bundle.get(RULESET_PATH)!)) as Ruleset;
  const records = [...readLines(bundle.get("records/settlements.ndjson")!)] as Settlement[];
  const living = records.filter(({ abandoned }) => !abandoned);
  const sizes = living.map(({ populations }) => populations[populations.length - 1]!.population);
  const events: Record<string, number> = {};
  for (const { type } of readLines(
    bundle.get("history/events.ndjson")!,
  ) as Iterable<HistoryEvent>) {
    events[type] = (events[type] ?? 0) + 1;
  }
  return {
    years: manifest.settings.years,
    peoples: peoples.map(({ id }) => {
      const info = manifest.grids.find(({ layer }) => layer === `population-${id}`)!;
      const values = decodeGrid(info, bundle.get(info.path)!);
      let people = 0;
      for (let i = values.length - info.columns * info.rows; i < values.length; i++) {
        people += values[i]!;
      }
      return { id, people };
    }),
    settlements: {
      living: living.length,
      ruined: records.length - living.length,
      people: sizes.reduce((sum, size) => sum + size, 0),
      largest: Math.max(0, ...sizes),
    },
    events,
  };
}
