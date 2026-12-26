import type {
  HistoryEvent,
  Manifest,
  Realm,
  Road,
  Ruleset,
  Settlement,
  TradeLeg,
  War,
} from "@world-generator/schemas";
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
  /** Realms that existed at the end, and those that had ended by then. */
  realms: { living: number; ended: number };
  /** Wars that there were, and the soldiers who died in them. */
  wars: { count: number; lost: number };
  /** How many settlements have each character at the end. */
  characters: Record<Settlement["character"][number], number>;
  /** Trade routes in use at the end, and the km of tracks and roads then. */
  trade: { routes: number; tracks: number; roads: number };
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
  const characters = { port: 0, crossroads: 0, mining: 0 };
  for (const { character } of living) for (const kind of character) characters[kind]++;
  const years = manifest.year ?? manifest.settings.years;
  const routes = [...readLines(bundle.get("records/routes.ndjson")!)] as TradeLeg[];
  const length = { track: 0, road: 0 };
  for (const road of readLines(bundle.get("records/roads.ndjson")!) as Iterable<Road>) {
    if (road.abandoned === undefined) length[road.quality] += measure(road.points) / 1000;
  }
  const realms = [...readLines(bundle.get("records/realms.ndjson")!)] as Realm[];
  const wars = [...readLines(bundle.get("records/wars.ndjson")!)] as War[];
  const ended = realms.filter((realm) => realm.ended).length;
  return {
    years,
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
    realms: { living: realms.length - ended, ended },
    wars: {
      count: wars.length,
      lost: wars.reduce((sum, { lost }) => sum + lost.attackers + lost.defenders, 0),
    },
    characters,
    trade: {
      routes: routes.filter(({ traffic }) => traffic[traffic.length - 1]!.year === years).length,
      tracks: Math.round(length.track),
      roads: Math.round(length.road),
    },
    events,
  };
}

/** The length of a line, in metres. */
function measure(points: Road["points"]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    sum += Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
  }
  return sum;
}
