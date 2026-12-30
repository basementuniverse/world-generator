import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";

const here = new URL("./", import.meta.url);
const sample = fileURLToPath(new URL("../../tests/samples/format-1", here));

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "notes-"));
});
afterEach(() => rm(folder, { recursive: true }));

function writeNotes(...args: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const program = fileURLToPath(new URL("notes.mjs", here));
    execFile(process.execPath, [program, ...args], { cwd: folder }, (error, stdout, stderr) => {
      resolve({ code: error ? Number(error.code) : 0, output: stdout + stderr });
    });
  });
}

async function readLines(path: string): Promise<any[]> {
  const text = await readFile(join(sample, path), "utf8");
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

/** The words that people read, without the drawing instructions. */
const toText = (page: string) => page.replace(/<style>.*?<\/style>/s, "").replace(/<[^>]*>/g, " ");

test("the example uses nothing from this project except a bundle", async () => {
  for (const file of (await readdir(here)).filter((name) => name.endsWith(".mjs"))) {
    const source = await readFile(new URL(file, here), "utf8");
    for (const [, from] of source.matchAll(/from "([^"]+)"/g)) {
      expect(from, file).toMatch(/^(node:[a-z]+|\.\/[a-z]+\.mjs)$/);
    }
  }
});

test("there are notes about every settlement, without gaps in the words", async () => {
  const names = new Map((await readLines("names/names.ndjson")).map(({ id, name }) => [id, name]));
  const towns = (await readLines("briefs/settlements.ndjson")).map(({ subject }) =>
    names.get(subject),
  );
  expect(towns.length).toBeGreaterThan(10);
  const written = await Promise.all(
    towns.map((town, i) => writeNotes(sample, "--settlement", town, "--out", `${i}.html`)),
  );
  for (const [i, { code, output }] of written.entries()) {
    expect(code, output).toBe(0);
    const text = toText(await readFile(join(folder, `${i}.html`), "utf8"));
    expect(text).toContain(towns[i]);
    expect(text).not.toMatch(/undefined|null|NaN|\[object|\{\}/);
    // An id that got into a sentence
    expect(text.replace(/World world-\w+/, "")).not.toMatch(/\b[a-z]+-[0-9a-z]{11}\b/);
  }
});

test("the page for players keeps the secrets", async () => {
  expect((await writeNotes(sample, "--out", "all.html")).code).toBe(0);
  expect((await writeNotes(sample, "--players", "--out", "players.html")).code).toBe(0);
  const all = await readFile(join(folder, "all.html"), "utf8");
  const players = await readFile(join(folder, "players.html"), "utf8");
  expect(all).toContain('class="secret"');
  expect(players).not.toContain('class="secret"');
  expect(toText(players)).not.toMatch(/In truth|Hidden:|Learn it from/);
});

test("mistakes are explained", async () => {
  expect((await writeNotes()).output).toContain("Give the folder of a world");
  expect((await writeNotes(sample, "--settlement", "Nowhere")).output).toContain("Nobody lives in");
  const old = fileURLToPath(new URL("../../tests/samples/format-0", here));
  expect((await writeNotes(old)).output).toContain("format version 1, but the world has 0");
});
