import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Ruleset } from "@world-generator/schemas";
import { expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import settingsFile from "../../../tests/samples/settings.json" with { type: "json" };
import {
  assertUsableDeepHistory,
  assertUsableRuleset,
  generateWorld,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";

// Readers copy what is in the guides, so it has to work.

const root = fileURLToPath(new URL("../../../", import.meta.url));
const guides = join(root, "docs/guides");
const readGuide = (name: string) =>
  readFileSync(join(guides, name), "utf8").replaceAll("\r\n", "\n");
const blocksOf = (name: string, language: string) =>
  [...readGuide(name).matchAll(/^```(\w+)\n(.*?)^```$/gms)]
    .filter((block) => block[1] === language)
    .map((block) => block[2]!);

/** Adds what each example holds to a file: entries go to the end of their list. */
function addExamples(file: object, name: string): unknown {
  const result: Record<string, unknown> = { ...file };
  for (const block of blocksOf(name, "json")) {
    for (const [key, value] of Object.entries(JSON.parse(block))) {
      const known = result[key];
      result[key] = Array.isArray(known) && Array.isArray(value) ? [...known, ...value] : value;
    }
  }
  return result;
}

const settings = resolveSettings({ ...settingsFile, years: 60 });

test("the people in the guide to rulesets can be added, and lives in the world", () => {
  const ruleset = addExamples(rulesetFile, "ruleset.md");
  assertUsableRuleset(ruleset);
  const people = ruleset.peoples.at(-1)!.id;
  expect(ruleset.peoples).toHaveLength(rulesetFile.peoples.length + 1);
  const bundle = generateWorld(settings, ruleset);
  expect(validateBundle(bundle).problems).toEqual([]);
  const settlements = [...readLines(bundle.get("records/settlements.ndjson")!)] as {
    peoples: Record<string, number>;
  }[];
  expect(settlements.some(({ peoples }) => peoples[people]! > 0)).toBe(true);
});

test("the lists that the guide says can be empty can be", () => {
  const [, lists] = /These lists can be empty: (.*?)\. /.exec(readGuide("ruleset.md"))!;
  const names = [...lists!.matchAll(/`(\w+)`/g)].map((match) => match[1]!);
  expect(names).toHaveLength(8);
  const ruleset = { ...rulesetFile, ...Object.fromEntries(names.map((name) => [name, []])) };
  assertUsableRuleset(ruleset);
  expect(validateBundle(generateWorld(settings, ruleset)).problems).toEqual([]);
});

test("the deep history in its guide fits a world", () => {
  const ruleset = rulesetFile as unknown as Ruleset;
  const deepHistory = addExamples({}, "deep-history.md");
  assertUsableDeepHistory(deepHistory, ruleset);
  expect(deepHistory.sites.length).toBeGreaterThan(0);
  const bundle = generateWorld(settings, ruleset, { deepHistory });
  expect(validateBundle(bundle).problems).toEqual([]);
});

test("the program in the guide to bundles prints what the guide says", () => {
  const folder = mkdtempSync(join(tmpdir(), "guide-"));
  try {
    const program = join(folder, "read.mjs");
    writeFileSync(program, blocksOf("bundle.md", "js").join("\n"));
    const printed = execFileSync(process.execPath, [program], { cwd: root, encoding: "utf8" });
    expect(printed).toBe(blocksOf("bundle.md", "text")[0]);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test("links in the guides lead somewhere", () => {
  for (const name of readdirSync(guides)) {
    for (const [, link] of readGuide(name)
      .replace(/^```.*?^```$/gms, "")
      .matchAll(/\]\((?!https:)([^)]+)\)/g)) {
      const [path, heading] = link!.split("#");
      const file = resolve(dirname(join(guides, name)), path!);
      if (heading === undefined) {
        expect(existsSync(file), `${name}: ${link}`).toBe(true);
        continue;
      }
      const headings = [...readFileSync(file, "utf8").matchAll(/^#+ (.*)$/gm)].map((match) =>
        match[1]!
          .toLowerCase()
          .replace(/[^\w\s-]/g, "")
          .replaceAll(" ", "-"),
      );
      expect(headings, `${name}: ${link}`).toContain(heading);
    }
  }
});
