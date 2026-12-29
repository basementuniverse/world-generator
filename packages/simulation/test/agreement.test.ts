import type {
  AccountBrief,
  ArtifactBrief,
  Brief,
  CommunityBrief,
  Manifest,
  PersonBrief,
  SettlementBrief,
  SiteBrief,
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
import { checkRequirements } from "../src/bundle/requirements.ts";

const settings = resolveSettings({
  seed: "7",
  size: { columns: 80, rows: 80 },
  terrainSpacing: 2500,
  years: 300,
});
const SITES = "briefs/sites.ndjson";
const ACCOUNTS = "briefs/accounts.ndjson";
const ARTIFACTS = "briefs/artifacts.ndjson";
const PEOPLE = "briefs/people.ndjson";
const SETTLEMENTS = "briefs/settlements.ndjson";
const COMMUNITIES = "briefs/communities.ndjson";
let bundle: Bundle;
let manifest: Manifest;
beforeAll(() => {
  bundle = generateWorld(settings, rulesetFile);
  manifest = validateBundle(bundle).manifest!;
});

/** What is wrong when the first brief that fits says something else. */
function change<T extends Brief>(
  path: string,
  fits: (brief: T) => unknown,
  edit: (brief: T) => void,
) {
  const lines = [...readLines(bundle.get(path)!)] as T[];
  const brief = lines.find((own) => fits(own));
  if (!brief) throw new Error(`No brief in ${path} fits`);
  edit(brief);
  const changed = new Map(bundle).set(path, new TextEncoder().encode(formatNdjson(lines)));
  return checkRequirements(changed, manifest)
    .map(({ message }) => message)
    .join("\n");
}

test("no brief in a world contradicts another", () => {
  expect(validateBundle(bundle).problems).toEqual([]);
});

test("a tomb and the one who is buried in it say the same", () => {
  const isTomb = ({ must }: SiteBrief) => must.purpose === "tomb" && must.cause !== undefined;
  const later = change<SiteBrief>(SITES, isTomb, ({ must }) => {
    must.died = { year: 1, day: 0 };
  });
  expect(later).toMatch(/contradicts brief-\S+ about the death of person-/);
  const other = change<SiteBrief>(SITES, isTomb, ({ must }) => {
    must.cause = "boredom";
  });
  expect(other).toMatch(/contradicts brief-\S+ about the cause of death of person-/);
  const moved = change<PersonBrief>(
    PEOPLE,
    ({ must }) => must.burial?.site,
    ({ must }) => {
      must.burial!.x += 1;
    },
  );
  expect(moved).toMatch(/contradicts brief-\S+ about the position of site-/);
});

test("an artifact is in one place, and everybody agrees who made and owned it", () => {
  const isHeld = ({ must }: ArtifactBrief) => must.whereabouts.place?.site;
  const gone = change<ArtifactBrief>(ARTIFACTS, isHeld, ({ must }) => {
    delete must.whereabouts.place;
  });
  expect(gone).toMatch(/contradicts brief-\S+ about the place of artifact-/);
  expect(gone).toMatch(/does not agree with the brief of artifact-\S+ about what is in it/);
  const made = change<PersonBrief>(
    PEOPLE,
    ({ must }) => must.made.length,
    ({ must }) => must.made.pop(),
  );
  expect(made).toMatch(/does not agree with the brief of person-\S+ about who made it/);
  const owned = change<PersonBrief>(
    PEOPLE,
    ({ must }) => must.owned.length,
    ({ must }) => must.owned.pop(),
  );
  expect(owned).toMatch(/does not agree with the brief of person-\S+ about who owned it/);
});

test("what is written or told somewhere is in the brief of that place", () => {
  const bare = change<SiteBrief>(
    SITES,
    ({ must }) => must.shows.length,
    ({ must }) => must.shows.pop(),
  );
  expect(bare).toMatch(/does not agree with the brief of site-\S+ about what is written there/);
  const silent = change<CommunityBrief>(
    COMMUNITIES,
    ({ must }) => must.told.length,
    ({ must }) => must.told.pop(),
  );
  expect(silent).toMatch(/does not agree with the brief of settlement-\S+ about what people tell/);
});

test("a settlement has its sites, and a realm has one capital and one ruler", () => {
  const alone = change<SettlementBrief>(
    SETTLEMENTS,
    ({ must }) => must.sites.length,
    ({ must }) => must.sites.pop(),
  );
  expect(alone).toMatch(/does not agree with .* about which settlement it belongs to/);
  const second = change<SettlementBrief>(
    SETTLEMENTS,
    ({ must }) => must.realm !== undefined && !must.capital,
    ({ must }) => {
      must.capital = true;
    },
  );
  expect(second).toMatch(/contradicts brief-\S+ about the capital of realm-/);
  const usurper = change<PersonBrief>(
    PEOPLE,
    ({ must }) => must.offices.some(({ office, to }) => office === "ruler" && to),
    ({ must }) => must.offices.forEach((office) => delete office.to),
  );
  expect(usurper).toMatch(/contradicts brief-\S+ about the ruler of realm-/);
});

test("what a brief says agrees with the events", () => {
  const hasFacts = ({ must }: AccountBrief) => must.facts.length;
  const wrong = change<AccountBrief>(ACCOUNTS, hasFacts, ({ must }) => {
    must.facts[0]!.value = "nothing-like-it";
  });
  expect(wrong).toMatch(/is wrong about the \S+ of /);
  const both = change<AccountBrief>(ACCOUNTS, hasFacts, ({ must }) => {
    const { id: _id, events: _events, ...claim } = must.facts[0]!;
    must.claims.push({ ...claim, value: "nothing-like-it" });
  });
  expect(both).toMatch(/says two things about the \S+ of /);
  const early = change<SettlementBrief>(
    SETTLEMENTS,
    ({ must }) => must.features.length,
    ({ must }) => {
      must.features[0]!.founded = { year: 0, day: 0 };
    },
  );
  expect(early).toMatch(/has another date than event-/);
});
