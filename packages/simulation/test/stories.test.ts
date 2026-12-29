import type { HistoryEvent, Settlement, Site, SiteBrief, Story } from "@world-generator/schemas";
import { beforeAll, expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import {
  type Bundle,
  generateWorld,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import { checkStories } from "../src/bundle/requirements.ts";

const YEAR = 230;
const settings = resolveSettings({
  seed: "6",
  size: { columns: 80, rows: 80 },
  terrainSpacing: 2500,
  years: 300,
});
const kinds = new Map(rulesetFile.stories.map((kind) => [kind.id, kind]));
const linesOf = <T>(from: Bundle, path: string) => [...readLines(from.get(path)!)] as T[];
let bundle: Bundle;
let stories: Story[];
let sites: Site[];
let settlements: Settlement[];
let events: HistoryEvent[];
beforeAll(() => {
  bundle = generateWorld(settings, rulesetFile);
  stories = linesOf(bundle, "legacy/stories.ndjson");
  sites = linesOf(bundle, "records/sites.ndjson");
  settlements = linesOf(bundle, "records/settlements.ndjson");
  events = linesOf(bundle, "history/events.ndjson");
});

test("small things happen for a reason that the history gave them", () => {
  expect(validateBundle(bundle).problems).toEqual([]);
  expect(new Set(stories.map(({ kind }) => kind)).size).toBeGreaterThan(4);
  const byId = new Map(events.map((event) => [event.id, event]));
  for (const { kind, beginning, began, features, groups } of stories) {
    const rule = kinds.get(kind)!;
    const { scope, type, causes, outcome } = byId.get(beginning)!;
    expect([scope, type]).toEqual(["local", rule.begins]);
    const cause = byId.get(causes[0]!)!;
    expect(rule.after).toContain(cause.type);
    const later = began.year - cause.date.year;
    expect(later).toBeGreaterThanOrEqual(rule.later.least);
    expect(later).toBeLessThanOrEqual(rule.later.most);
    const what = rule.what.find(({ id }) => id === outcome["what"])!;
    if ("after" in what) expect(what.after).toContain(cause.type);
    expect(features.map(({ role }) => role)).toEqual(rule.features.map(({ id }) => id));
    expect(groups).toHaveLength("groups" in rule ? rule.groups!.length : 0);
    for (const { wanted } of groups) {
      expect(wanted?.for).toBe(rule.begins === "crime" ? beginning : undefined);
    }
  }
});

test("no settlement or mine has the same story twice, and one kind is never told too often", () => {
  const places = stories.flatMap(({ kind, settlement, site }) => [
    `${kind} ${settlement}`,
    ...(site === undefined ? [] : [`${kind} ${site}`]),
  ]);
  expect(new Set(places).size).toBe(places.length);
  for (const [kind, { apart }] of kinds) {
    const years = stories.filter((own) => own.kind === kind).map(({ began }) => began.year);
    years.slice(1).forEach((year, i) => expect(year - years[i]!).toBeGreaterThanOrEqual(apart));
  }
});

test("those who hide in a mine have a hidden part of it, and are in its brief until they leave", () => {
  const hidden = stories.filter(({ site }) => site !== undefined);
  expect(hidden.length).toBeGreaterThan(0);
  const briefs = new Map(
    linesOf<SiteBrief>(bundle, "briefs/sites.ndjson").map((brief) => [brief.subject, brief]),
  );
  for (const { id, site, ended, features, groups } of hidden) {
    const { must, may } = briefs.get(site!)!;
    const [feature] = features;
    expect(feature!.hidden).toBe(true);
    const own = must.features.find((other) => other.id === feature!.id)!;
    expect(own.closed!.opens).toBe("search");
    const hiding = must.occupants.filter(({ story }) => story === id);
    expect(hiding).toHaveLength(ended ? 0 : 1);
    if (ended) continue;
    expect(hiding[0]!.wanted).toEqual(groups[0]!.wanted);
    expect(may.placement).toContainEqual({ kind: groups[0]!.kind, near: feature!.id });
  }
});

test("an earlier year has the same stories, but nothing that came later", () => {
  const earlier = generateWorld(settings, rulesetFile, { year: YEAR });
  const expected = stories
    .filter(({ began }) => began.year < YEAR)
    .map(({ ended, ...story }) => ({
      ...story,
      ...(ended && ended.year < YEAR && { ended }),
    }));
  expect(expected.length).toBeGreaterThan(5);
  expect(linesOf(earlier, "legacy/stories.ndjson")).toEqual(expected);
});

test("stories that do not agree with the rest of the bundle are found", () => {
  const problemsWith = (change: (story: Story) => void, of = (_: Story) => true) => {
    const changed = structuredClone(stories);
    change(changed.find(of)!);
    return checkStories(events, settlements, sites, changed)
      .map(({ message }) => message)
      .join("\n");
  };
  expect(checkStories(events, settlements, sites, stories)).toEqual([]);
  expect(problemsWith((story) => (story.beginning = events[0]!.id))).toContain("its beginning");
  expect(problemsWith((story) => (story.ended = story.began))).toContain("before it began");
  expect(problemsWith((story) => (story.settlement = "nowhere"))).toContain("is in nowhere");
  const inMine = ({ site }: Story) => site !== undefined;
  expect(problemsWith((story) => (story.features[0]!.id = "x"), inMine)).toContain(
    "belongs to no story",
  );
  const isRivalry = ({ relation }: Story) => relation !== undefined;
  expect(problemsWith((story) => (story.relation!.between[0] = "x"), isRivalry)).toContain(
    "has no x",
  );
});
