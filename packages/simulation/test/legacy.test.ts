import type { Artifact, HistoryEvent, Person, Site, SiteKind } from "@world-generator/schemas";
import { beforeAll, expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import {
  type Bundle,
  decodeGrid,
  formatNdjson,
  generateWorld,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import { checkRequirements } from "../src/bundle/requirements.ts";

const YEAR = 285;
const settings = resolveSettings({
  seed: "7",
  size: { columns: 80, rows: 80 },
  terrainSpacing: 2500,
  years: 300,
});
const SITES = "records/sites.ndjson";
const linesOf = <T>(from: Bundle, path: string) => [...readLines(from.get(path)!)] as T[];
let bundle: Bundle;
let earlier: Bundle;
let events: Map<string, HistoryEvent>;
let people: Map<string, Person>;
let sites: Site[];
beforeAll(() => {
  bundle = generateWorld(settings, rulesetFile);
  earlier = generateWorld(settings, rulesetFile, { year: YEAR });
  const byId = <T extends { id: string }>(items: T[]) =>
    new Map(items.map((item) => [item.id, item]));
  events = byId(linesOf<HistoryEvent>(bundle, "history/events.ndjson"));
  people = byId(linesOf<Person>(bundle, "records/people.ndjson"));
  sites = linesOf(bundle, SITES);
});

test("tombs stand on dry land, near where someone was buried", () => {
  expect(sites.length).toBeGreaterThan(3);
  const { grids } = validateBundle(bundle).manifest!;
  const info = grids.find(({ layer }) => layer === "height")!;
  const height = decodeGrid(info, bundle.get(info.path)!);
  const spots = new Set<string>();
  for (const { x, y, person, built, building } of sites) {
    const sample = Math.floor(y / info.spacing) * info.columns + Math.floor(x / info.spacing);
    expect(height[sample]).toBeGreaterThan(0);
    const burial = events.get(people.get(person)!.burial!.event)!;
    expect(events.get(building)!.causes).toEqual([burial.id]);
    expect(burial.date).toEqual(built);
    expect(Math.hypot(burial.place.x - x, burial.place.y - y)).toBeLessThan(20_000);
    spots.add(`${x} ${y}`);
  }
  expect(spots.size).toBe(sites.length);
  // A game can bring places closer together, so tombs are never next to each other.
  sites.forEach(({ x, y }, i) => {
    for (const other of sites.slice(i + 1)) {
      expect(Math.hypot(other.x - x, other.y - y)).toBeGreaterThanOrEqual(2000);
    }
  });
});

test("tombs hold their dead, and every artifact that was buried with them", () => {
  const artifacts = linesOf<Artifact>(bundle, "records/artifacts.ndjson");
  const buried = artifacts.filter(({ whereabouts }) => whereabouts.state === "buried");
  expect(buried.length).toBeGreaterThan(0);
  for (const { id, whereabouts } of buried) {
    const site = sites.find((site) => site.id === whereabouts.place!.site)!;
    expect(site.person).toBe(whereabouts.person);
    const [grave, ...others] = site.features.filter(({ holds }) => holds.length > 0);
    expect(others).toEqual([]);
    expect(grave!.holds).toContain(id);
  }
});

test("every feature of a tomb can be reached, and works in a way that its kind allows", () => {
  const kinds = new Map(
    (rulesetFile.sites as SiteKind[]).map(({ id, features }) => [id, features]),
  );
  let closed = 0;
  for (const { kind, features } of sites) {
    const options = new Map(kinds.get(kind)!.map((feature) => [feature.id, feature]));
    const ids = new Map(features.map((feature) => [feature.id, feature]));
    let last: Site["features"][number] | undefined;
    for (const feature of features) {
      const option = options.get(feature.kind)!;
      expect(feature).toMatchObject({ place: option.place, size: option.size });
      expect(feature.from).toBe(last?.id);
      expect(feature.count).toBeGreaterThanOrEqual(option.count?.least ?? 1);
      expect(feature.count).toBeLessThanOrEqual(option.count?.most ?? 1);
      const before = options.get(ids.get(feature.from ?? "")?.kind ?? "");
      const ways = (feature.place === "way" ? before?.hides : undefined) ?? option.closed;
      expect(feature.closed !== undefined).toBe(ways !== undefined);
      if (feature.closed) {
        closed++;
        expect(ways!.map((way) => way.with)).toContain(feature.closed.with);
      }
      expect(feature.trap !== undefined).toBe(option.trap !== undefined);
      if (feature.place === "way") last = feature;
    }
  }
  expect(closed).toBeGreaterThan(0);
});

test("those who haunt their tombs died by violence, and fight as they did in life", () => {
  const haunted = sites.filter(({ haunting }) => haunting);
  expect(haunted.length).toBeGreaterThan(0);
  const [kind] = rulesetFile.hauntings;
  const weaknesses = new Map(
    rulesetFile.manners.map(({ id, ...more }) => [id, "weakness" in more && more.weakness]),
  );
  for (const { person, built, haunting } of haunted) {
    const { death, manner } = people.get(person)!;
    expect(kind!.deaths).toContain(events.get(death!)!.outcome["reason"]);
    const { weakness, since, event } = haunting!;
    expect(events.get(event)!.causes).toContain(death);
    expect(since.year).toBeGreaterThan(built.year);
    expect(weakness.fact).toMatchObject({ about: person, value: manner.fighting });
    expect(weakness.kind).toBe(weaknesses.get(manner.fighting!));
  }
  const years = haunted.map(({ haunting }) => haunting!.since.year).sort((a, b) => a - b);
  years.slice(1).forEach((year, i) => expect(year - years[i]!).toBeGreaterThanOrEqual(kind!.apart));
});

test("an earlier year has the same tombs, but nothing that came later", () => {
  expect(validateBundle(earlier).problems).toEqual([]);
  const expected = sites
    .filter(({ built }) => built.year < YEAR)
    .map(({ haunting, ...site }) =>
      haunting && haunting.since.year < YEAR ? { ...site, haunting } : site,
    );
  expect(expected.length).toBeGreaterThan(0);
  expect(linesOf(earlier, SITES)).toEqual(expected);
});

test("sites that disagree with the rest are reported", () => {
  const problemsWith = (change: (site: Site) => void) => {
    const changed = structuredClone(sites);
    change(changed.find(({ haunting }) => haunting)!);
    const files = new Map(bundle).set(SITES, new TextEncoder().encode(formatNdjson(changed)));
    return checkRequirements(files, validateBundle(bundle).manifest!)
      .map(({ message }) => message)
      .join("\n");
  };
  expect(problemsWith(() => {})).toBe("");
  expect(problemsWith((site) => (site.x += 1))).toContain("is not buried there");
  expect(problemsWith((site) => site.built.year++)).toContain("its building");
  expect(problemsWith((site) => site.haunting!.since.year++)).toContain("its haunting");
  expect(problemsWith((site) => (site.haunting!.weakness.fact.value = "sings"))).toContain(
    "another way of fighting",
  );
  expect(problemsWith((site) => (site.haunting!.wields = "artifact-x"))).toContain("does not hold");
  expect(problemsWith((site) => delete site.features[1]!.from)).toContain("has no way to");
  expect(problemsWith((site) => (site.features = []))).toContain("no place for its dead");
  expect(problemsWith((site) => site.features[0]!.holds.push("artifact-x"))).toContain(
    "which is not in",
  );
});
