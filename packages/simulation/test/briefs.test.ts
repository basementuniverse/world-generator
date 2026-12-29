import type {
  AccountBrief,
  AncientSite,
  AncientSiteBrief,
  ArtifactBrief,
  CommunityBrief,
  HistoryEvent,
  PersonBrief,
  Settlement,
  SettlementBrief,
  Site,
  SiteBrief,
  Story,
  Tale,
} from "@world-generator/schemas";
import { beforeAll, expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import {
  type Bundle,
  formatNdjson,
  generateWorld,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import deepHistoryFile from "../../../deep-histories/general-fantasy.json" with { type: "json" };
import { checkRequirements } from "../src/bundle/requirements.ts";

const YEARS = 300;
const settings = resolveSettings({
  seed: "7",
  size: { columns: 80, rows: 80 },
  terrainSpacing: 2500,
  years: YEARS,
});
const linesOf = <T>(path: string) => [...readLines(bundle.get(path)!)] as T[];
let bundle: Bundle;
let sites: SiteBrief[];
let accounts: AccountBrief[];
let artifacts: ArtifactBrief[];
let people: PersonBrief[];
beforeAll(() => {
  bundle = generateWorld(settings, rulesetFile);
  sites = linesOf("briefs/sites.ndjson");
  accounts = linesOf("briefs/accounts.ndjson");
  artifacts = linesOf("briefs/artifacts.ndjson");
  people = linesOf("briefs/people.ndjson");
});

test("every site, account and artifact has a brief, and so does everyone in them", () => {
  const subjects = (briefs: { subject: string }[]) => briefs.map(({ subject }) => subject);
  const idsIn = (path: string) => linesOf<{ id: string }>(path).map(({ id }) => id);
  expect(subjects(sites)).toEqual(idsIn("records/sites.ndjson"));
  expect(subjects(accounts)).toEqual(idsIn("legacy/accounts.ndjson"));
  expect(subjects(artifacts)).toEqual(idsIn("records/artifacts.ndjson"));
  const known = new Set(subjects(people));
  for (const { must } of sites) {
    if (must.purpose === "tomb") expect(known).toContain(must.person);
    else expect(must.person).toBeUndefined();
  }
  for (const { must } of artifacts) {
    for (const person of [must.maker, ...must.owners.map((owner) => owner.person)]) {
      expect(known).toContain(person);
    }
  }
  for (const { must } of accounts) {
    for (const { about, kind } of must.facts)
      if (kind === "fighting") expect(known).toContain(about);
  }
});

test("a haunted tomb says what is in it and how to beat it, but keeps the clue secret", () => {
  const records = new Map(linesOf<Site>("records/sites.ndjson").map((site) => [site.id, site]));
  const haunted = sites.filter(({ hidden }) => hidden.occupants.length > 0);
  expect(haunted.length).toBeGreaterThan(0);
  for (const { subject, must, may, hidden, secret } of haunted) {
    const { weakness, since } = records.get(subject)!.haunting!;
    const [ghost] = must.occupants;
    expect(ghost!.since).toEqual(since);
    const [told] = hidden.occupants;
    expect(told).toMatchObject({
      person: ghost!.person,
      weakness: { kind: weakness.kind },
      fighting: weakness.fact.value,
    });
    const {
      id: _,
      description,
      ...rule
    } = rulesetFile.weaknesses.find(({ id }) => id === weakness.kind)!;
    expect(told!.weakness).toEqual({ kind: weakness.kind, ...rule });
    // Prose stays in the ruleset.
    expect(JSON.stringify(told)).not.toContain(description);
    const armed = artifacts.filter(
      ({ must: { whereabouts } }) => whereabouts.person === ghost!.person,
    );
    expect(ghost!.wields !== undefined).toBe(armed.length > 0);
    if (ghost!.wields) expect(armed.map((brief) => brief.subject)).toContain(ghost!.wields);
    // Their own brief keeps the same secret.
    const own = people.find((brief) => brief.subject === ghost!.person)!;
    expect(own.secret).toEqual(secret);
    expect(own.must.manner).not.toHaveProperty("fighting");
    expect(own.hidden.fighting).toBe(weakness.fact.value);
    expect(must.condition).toBe("avoided");
    expect(secret).toEqual([weakness.fact]);
    const [spot] = may.placement;
    const feature = must.features.find(({ id }) => id === spot!.near)!;
    expect(feature.holds).toContain(ghost!.person);
  }
  for (const { must, secret } of sites) {
    expect(must.age).toBe(YEARS - must.built.year);
    if (must.occupants.length === 0) expect(secret).toEqual([]);
  }
});

test("the brief of a site has everything that its record says about the place", () => {
  const records = new Map(linesOf<Site>("records/sites.ndjson").map((site) => [site.id, site]));
  const purposes = new Set<string>();
  for (const { subject, must, may } of sites) {
    const { purpose, of, ground, lair, legend, haunting } = records.get(subject)!;
    purposes.add(purpose);
    expect(must).toMatchObject({ purpose, ground });
    expect(must.of).toBe(of);
    expect(must.legend).toEqual(legend);
    if (haunting) continue;
    const living = lair && !lair.until ? [lair] : [];
    expect(
      must.occupants.filter(({ story }) => !story).map(({ kind, count }) => ({ kind, count })),
    ).toEqual(living.map(({ kind, count }) => ({ kind, count })));
    if (living.length === 0) continue;
    expect(must.condition).toBe("occupied");
    expect(may.placement.map(({ kind }) => kind)).toContain(lair!.kind);
  }
  expect(purposes.size).toBeGreaterThan(4);
});

test("a haunted tomb lists every copy of the books that give its secret away", () => {
  const books = new Map(accounts.map((brief) => [brief.subject, brief.must]));
  const clues = sites.flatMap(({ hidden, secret }) =>
    hidden.occupants.flatMap((occupant) => occupant.clues.map((clue) => ({ clue, secret }))),
  );
  expect(clues.length).toBeGreaterThan(0);
  for (const { clue, secret } of clues) {
    const { facts, copies } = books.get(clue.account)!;
    expect(facts.map(({ id }) => id)).toContain(secret[0]!.id);
    expect(copies).toContainEqual({ organisation: clue.organisation, settlement: clue.settlement });
  }
});

test("a brief has the name of everything that it refers to", () => {
  const names = new Map(
    linesOf<{ id: string; name: string }>("names/names.ndjson").map(({ id, name }) => [id, name]),
  );
  for (const { subject, must, names: own } of [...sites, ...artifacts, ...accounts, ...people]) {
    expect(own[subject]).toBe(names.get(subject));
    for (const [id, name] of Object.entries(own)) expect(name).toBe(names.get(id));
    if ("maker" in must) expect(own[must.maker]).toBe(names.get(must.maker));
  }
});

test("the fights of an artifact are those of whoever owned it at the time", () => {
  const events = new Map(
    linesOf<HistoryEvent>("history/events.ndjson").map((event) => [event.id, event]),
  );
  expect(artifacts.some(({ must }) => must.fights.length > 0)).toBe(true);
  for (const { must } of artifacts) {
    for (const id of must.fights) {
      const { date, participants } = events.get(id)!;
      const holders = must.owners.filter(({ from }) => from.year <= date.year);
      const fighters = participants.map((participant) => participant.id);
      expect(holders.some(({ person }) => fighters.includes(person))).toBe(true);
    }
  }
});

test("every settlement where people live has a brief for its buildings and one for its people", () => {
  const towns = new Map(
    linesOf<Settlement>("records/settlements.ndjson")
      .filter(({ abandoned }) => !abandoned)
      .map((town) => [town.id, town]),
  );
  const settlements = linesOf<SettlementBrief>("briefs/settlements.ndjson");
  const communities = linesOf<CommunityBrief>("briefs/communities.ndjson");
  const stories = linesOf<Story>("legacy/stories.ndjson");
  expect(settlements.map(({ subject }) => subject)).toEqual([...towns.keys()]);
  expect(communities.map(({ subject }) => subject)).toEqual([...towns.keys()]);
  const ids = [...settlements, ...communities].map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  let relations = 0;
  settlements.forEach(({ subject, must, may, hidden }, i) => {
    const town = towns.get(subject)!;
    const { must: people } = communities[i]!;
    const own = stories.filter(({ settlement, site }) => settlement === subject && !site);
    expect(must.features).toHaveLength(
      town.buildings.length + own.flatMap(({ features }) => features).length,
    );
    const going = own.filter(({ ended }) => !ended);
    expect(must.relations).toHaveLength(going.filter(({ relation }) => relation).length);
    relations += must.relations.length;
    // Everybody who hides does so in a hidden place, and only the game knows.
    for (const { feature } of hidden.groups) {
      expect(must.features.find(({ id }) => id === feature)!.hidden).toBe(true);
    }
    expect(may.placement.map(({ feature }) => feature)).toEqual(must.features.map(({ id }) => id));
    expect(people.wealth).toBe(must.wealth);
    const innkeepers = people.occupations.find(({ occupation }) => occupation === "innkeeper");
    const taverns = must.features.filter(({ kind }) => kind === "tavern").length;
    expect(innkeepers?.count ?? 0).toBeGreaterThanOrEqual(taverns);
    const { length } = must.districts;
    expect(must.districts.map(({ since }) => since)).toEqual(
      must.districts.map(({ since }) => since).sort((a, b) => a - b),
    );
    expect(length).toBeGreaterThan(0);
  });
  expect(relations).toBeGreaterThan(0);
  const wealth = settlements.map(({ must }) => must.wealth);
  expect(Math.max(...wealth) - Math.min(...wealth)).toBeGreaterThan(0.5);
});

test("a place older than the history has a brief that says which truths nobody knows", () => {
  const world = generateWorld(resolveSettings({ ...settings, years: 40 }), rulesetFile, {
    deepHistory: deepHistoryFile,
  });
  expect(validateBundle(world).problems).toEqual([]);
  const read = <T>(path: string) => [...readLines(world.get(path)!)] as T[];
  const briefs = read<AncientSiteBrief>("briefs/ancient-sites.ndjson");
  const secret = new Map(read<Tale>("legacy/tales.ndjson").map((tale) => [tale.id, tale.secret]));
  const known = read<AncientSite>("records/ancient-sites.ndjson");
  expect(briefs.map(({ subject }) => subject)).toEqual(known.map(({ id }) => id));
  expect(briefs.length).toBeGreaterThan(0);
  for (const { must, hidden } of briefs) {
    expect(hidden.tales).toEqual(must.tales.filter((tale) => secret.get(tale)));
  }
  expect(briefs.some(({ must }) => must.magic.length > 0)).toBe(true);
});

test("briefs that disagree with the rest are reported", () => {
  const { manifest } = validateBundle(bundle);
  const problemsWith = <T>(path: string, briefs: T[], change: (brief: T) => void) => {
    const changed = structuredClone(briefs);
    change(changed[0]!);
    const files = new Map(bundle).set(path, new TextEncoder().encode(formatNdjson(changed)));
    return checkRequirements(files, manifest!)
      .map(({ message }) => message)
      .join("\n");
  };
  const haunted = [...sites].sort((a, b) => b.secret.length - a.secret.length);
  const inSite = (change: (brief: SiteBrief) => void) =>
    problemsWith("briefs/sites.ndjson", haunted, change);
  expect(inSite(() => {})).toBe("");
  expect(inSite(({ must }) => must.height++)).toContain("has another height");
  expect(inSite((brief) => (brief.subject = "site-x"))).toContain("does not exist");
  expect(inSite((brief) => (brief.subject = "site-x"))).toContain("has no brief for");
  expect(inSite(({ must }) => (must.biome = "A dark wood."))).toContain("has text in it");
  expect(inSite(({ sources }) => sources.push("event-00000000000"))).toContain("refers to");
  expect(inSite(({ must, secret }) => (must.kind = secret[0]!.value))).toContain("tells ");
  expect(inSite(({ names, must }) => (names[must.person!] = "Nobody"))).toContain("another name");
  expect(inSite(({ names, must }) => delete names[must.person!])).toContain("does not name");
  expect(inSite(({ may, secret }) => (may.depicts[0] = secret[0]!.id))).toContain("tells fact-");
  const settlements = linesOf<SettlementBrief>("briefs/settlements.ndjson").sort(
    (a, b) => b.must.relations.length - a.must.relations.length,
  );
  const inTown = (change: (brief: SettlementBrief) => void) =>
    problemsWith("briefs/settlements.ndjson", settlements, change);
  expect(inTown(() => {})).toBe("");
  expect(inTown(({ must }) => must.population++)).toContain("another number of people");
  expect(inTown(({ must }) => (must.features = []))).toContain("has no ");
  expect(inTown(({ must }) => (must.features = []))).toContain("leaves out feature-");
  expect(inTown(({ must }) => (must.districts = []))).toContain("too few homes");
  expect(inTown(({ must }) => must.households++)).toContain("the brief of its people");
  const communities = linesOf<CommunityBrief>("briefs/communities.ndjson");
  expect(
    problemsWith("briefs/communities.ndjson", communities, ({ must }) => must.occupations.pop()),
  ).toContain("at work");
  const inBook = (change: (brief: AccountBrief) => void) =>
    problemsWith("briefs/accounts.ndjson", accounts, change);
  expect(inBook(({ must }) => must.facts.pop())).toContain("has another facts");
});
