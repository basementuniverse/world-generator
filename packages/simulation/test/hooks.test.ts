import type {
  Account,
  CommunityBrief,
  Hook,
  HookBrief,
  Settlement,
  Story,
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
const HOOKS = "legacy/hooks.ndjson";
const linesOf = <T>(path: string) => [...readLines(bundle.get(path)!)] as T[];
let bundle: Bundle;
let hooks: Hook[];
beforeAll(() => {
  bundle = generateWorld(settings, rulesetFile);
  hooks = linesOf(HOOKS);
});

test("whatever a hook needs can be learnt somewhere that people can still reach", () => {
  expect(validateBundle(bundle).problems).toEqual([]);
  expect(new Set(hooks.map(({ kind }) => kind)).size).toBeGreaterThan(4);
  const accounts = new Map(linesOf<Account>("legacy/accounts.ndjson").map((own) => [own.id, own]));
  const people = new Map(
    linesOf<CommunityBrief>("briefs/communities.ndjson").map((own) => [own.subject, own.must]),
  );
  const towns = new Map(
    linesOf<Settlement>("records/settlements.ndjson").map((town) => [town.id, town]),
  );
  for (const { open, settlement, needs, clues } of hooks) {
    expect(towns.get(settlement)!.abandoned).toBeUndefined();
    for (const { id } of needs) {
      const own = clues.filter(({ fact }) => fact === id);
      expect(own.length).toBeGreaterThan(0);
      for (const { account, settlement: where } of own) {
        const facts = account ? accounts.get(account)!.facts : people.get(where!)!.knows;
        expect(facts.map((fact) => fact.id)).toContain(id);
      }
    }
    if (open) expect(clues.some(({ account }) => account === undefined)).toBe(true);
  }
});

test("everybody who hides from someone is in a hook, and a rumour gives them away", () => {
  const hidden = linesOf<Story>("legacy/stories.ndjson").filter(
    ({ ended, groups }) => !ended && groups.length > 0,
  );
  expect(hidden.length).toBeGreaterThan(0);
  const kinds = new Map(hooks.map(({ about, kind }) => [about, kind]));
  const rumours = linesOf<Account>("legacy/accounts.ndjson").filter(
    ({ kind }) => kind === "rumour",
  );
  const known = new Set(
    rumours.flatMap(({ facts }) =>
      facts.filter(({ kind }) => kind === "hiding").map((fact) => fact.with),
    ),
  );
  for (const { id, groups } of hidden) {
    // Somebody has to hear of it first.
    if (!known.has(groups[0]!.feature)) continue;
    expect(kinds.get(id)).toBe(groups[0]!.wanted ? "wanted" : "hidden-faith");
  }
  expect([...kinds.values()].some((kind) => kind === "wanted")).toBe(true);
});

test("the brief of a hook only tells what everybody knows", () => {
  const briefs = linesOf<HookBrief>("briefs/hooks.ndjson");
  const byId = new Map(hooks.map((hook) => [hook.id, hook]));
  expect(briefs.map(({ subject }) => subject)).toEqual(hooks.map(({ id }) => id));
  for (const { subject, must, may, hidden, secret } of briefs) {
    const { open, needs, clues } = byId.get(subject)!;
    expect(must.facts).toEqual(open ? needs : []);
    expect(secret).toEqual(open ? [] : needs);
    expect(hidden).toEqual({ needs, clues });
    if (open) continue;
    const answers = new Set(clues.map(({ account }) => account));
    for (const account of may.heard) expect(answers).not.toContain(account);
  }
});

test("hooks that nobody could solve are reported", () => {
  const { manifest } = validateBundle(bundle);
  const problemsWith = (change: (hook: Hook) => void, of = (_: Hook) => true) => {
    const changed = structuredClone(hooks);
    change(changed.find(of)!);
    const files = new Map(bundle).set(HOOKS, new TextEncoder().encode(formatNdjson(changed)));
    return checkRequirements(files, manifest!)
      .filter(({ path }) => path === HOOKS)
      .map(({ message }) => message)
      .join("\n");
  };
  expect(problemsWith(() => {})).toBe("");
  expect(problemsWith((hook) => (hook.clues = []))).toContain("has no clue to fact-");
  expect(problemsWith((hook) => (hook.settlement = "x"))).toContain("where nobody lives");
  expect(problemsWith((hook) => (hook.needs[0]!.value = "x"))).toContain("that is not true");
  const isOpen = ({ open }: Hook) => open;
  expect(problemsWith((hook) => (hook.clues[0]!.settlement = "x"), isOpen)).toContain(
    "that nobody can find",
  );
  expect(
    problemsWith(
      (hook) => (hook.clues[0]!.settlement = "x"),
      (own) => !isOpen(own),
    ),
  ).toContain("that nobody can find");
});
