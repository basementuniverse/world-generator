import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import packageJson from "../package.json" with { type: "json" };
import { GENERATOR_VERSION } from "../src/index.ts";

const allowedMath = new Set(
  "PI SQRT2 abs ceil floor fround imul max min round sign sqrt trunc".split(" "),
);

/** Finds code whose result can differ between two runs or two computers. */
function findUnsafe(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*/g, "");
  const names = [...code.matchAll(/(?<![\w.])Math\.(\w+)/g)].map((match) => match[1]!);
  const others =
    /(?<![\w.])(?:Date|Temporal|Intl|performance|crypto|process)\b|\*\*|localeCompare|toLocale\w+/g;
  return [
    ...names.filter((name) => !allowedMath.has(name)).map((name) => `Math.${name}`),
    ...(code.match(others) ?? []),
  ];
}

test("the simulation uses nothing that differs between computers", () => {
  const folder = new URL("../src/", import.meta.url);
  const files = readdirSync(folder, { recursive: true, encoding: "utf8" });
  const sources = files.filter((file) => file.endsWith(".ts"));
  expect(sources.length).toBeGreaterThan(5);
  for (const file of sources) {
    const source = readFileSync(new URL(file.replaceAll("\\", "/"), folder), "utf8");
    expect(findUnsafe(source), file).toEqual([]);
  }
});

test("the check notices unsafe code", () => {
  expect(findUnsafe("Math.sin(1) + math.sin(2) // Math.cos")).toEqual(["Math.sin"]);
  expect(findUnsafe("new Date(); a.localeCompare(b); 2 ** x")).toEqual([
    "Date",
    "localeCompare",
    "**",
  ]);
  expect(findUnsafe("Math.random()")).toEqual(["Math.random"]);
});

test("the generator version matches package.json", () => {
  expect(GENERATOR_VERSION).toBe(packageJson.version);
});
