import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";

const main = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const stored = new URL("../../../tests/stored/small-world.manifest.json", import.meta.url);

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "worldgen-"));
});
afterEach(() => rm(folder, { recursive: true }));

/** Runs the real command in its own process, as a person would. */
function worldgen(...args: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [main, ...args], { cwd: folder }, (error, stdout, stderr) => {
      resolve({ code: error ? Number(error.code) : 0, output: stdout + stderr });
    });
  });
}

// This is the check that worlds are the same on every system. The manifest has a hash of every file.
test("the command makes exactly the stored world (if intended, run `npm run stored`)", async () => {
  const world = join(folder, "world");
  const made = await worldgen("generate", "--seed", "stored", "--preset", "small", "--out", world);
  expect(made.code, made.output).toBe(0);
  expect(await readFile(join(world, "manifest.json"))).toEqual(await readFile(stored));

  const checked = await worldgen("validate", world);
  expect(checked).toEqual({ code: 0, output: expect.stringContaining("is valid") });
});

test("the land can be made by itself, with a description", async () => {
  const settings = join(folder, "settings.json");
  await writeFile(
    settings,
    JSON.stringify({ size: { columns: 64, rows: 64 }, terrainSpacing: 5000 }),
  );
  const { code, output } = await worldgen("land", "--settings", settings, "--out", "made");
  expect(code, output).toBe(0);
  expect(output).toMatch(/sea +60%/);
  expect(output).toMatch(/humans +\d+/);
  expect((await worldgen("validate", "made")).code).toBe(0);
});

test("a world can be made as it stood in an earlier year", async () => {
  const settings = join(folder, "settings.json");
  await writeFile(
    settings,
    JSON.stringify({ size: { columns: 64, rows: 64 }, terrainSpacing: 5000, years: 30 }),
  );
  const make = (year: string) =>
    worldgen("generate", "--settings", settings, "--out", "made", "--at", year);
  const { code, output } = await make("17");
  expect(code, output).toBe(0);
  expect(output).toContain("After 17 years");
  expect((await worldgen("validate", "made")).code).toBe(0);
  expect((await make("31")).output).toContain("from 1 to 30");
});

test("a world can have a deep history", async () => {
  const settings = join(folder, "settings.json");
  await writeFile(
    settings,
    JSON.stringify({ size: { columns: 64, rows: 64 }, terrainSpacing: 5000, years: 5 }),
  );
  const make = (file: string) =>
    worldgen("generate", "--settings", settings, "--out", "made", "--deep-history", file);
  const example = new URL("../../../deep-histories/general-fantasy.json", import.meta.url);
  const { code, output } = await make(fileURLToPath(example));
  expect(code, output).toBe(0);
  expect(output).toMatch(/ancient +4/);
  expect((await worldgen("validate", "made")).code).toBe(0);
  expect((await make(settings)).output).toContain("The deep history");
});

test("a survey compares several worlds", async () => {
  const settings = join(folder, "settings.json");
  await writeFile(
    settings,
    JSON.stringify({ size: { columns: 64, rows: 64 }, terrainSpacing: 5000, years: 60 }),
  );
  const survey = (...more: string[]) => worldgen("survey", "--settings", settings, ...more);
  const { code, output } = await survey("--worlds", "3", "--from", "4", "--out", "survey.json");
  expect(code, output).toBe(0);
  expect(output).toMatch(/realms at the end( +\d+){5}/);
  expect(output).toMatch(/building of material from far away.* \d+%/);
  const { worlds } = JSON.parse(await readFile(join(folder, "survey.json"), "utf8"));
  // They are in the order of their seeds, whichever was ready first.
  expect(worlds.map(({ seed }: { seed: string }) => seed)).toEqual(["4", "5", "6"]);
  expect((await survey("--worlds", "none")).output).toContain("--worlds must be");
});

test("a world is replaced only when asked, and never together with other files", async () => {
  const settings = join(folder, "settings.json");
  await writeFile(
    settings,
    JSON.stringify({ size: { columns: 8, rows: 8 }, cellSize: 1000, terrainSpacing: 500 }),
  );
  const world = join(folder, "world");
  const generate = (seed: string, ...more: string[]) =>
    worldgen("land", "--settings", settings, "--seed", seed, "--out", world, ...more);

  // This island is too small for every people, so only its land can be made.
  const stopped = await worldgen("generate", "--settings", settings, "--seed", "a");
  expect(stopped.code).toBe(2);
  expect(stopped.output).toContain("Try another seed");
  expect(await readdir(folder)).toEqual(["settings.json"]);

  expect((await generate("a")).code).toBe(0);
  const first = await readFile(join(world, "manifest.json"), "utf8");

  expect((await generate("b")).output).toContain("--replace");
  expect(await readFile(join(world, "manifest.json"), "utf8")).toBe(first);

  expect((await generate("b", "--replace")).code).toBe(0);
  expect(await readFile(join(world, "manifest.json"), "utf8")).not.toBe(first);

  await writeFile(join(world, "notes.txt"), "mine");
  const refused = await generate("a", "--replace");
  expect(refused.code).toBe(2);
  expect(refused.output).toContain("notes.txt");
  expect((await readdir(world)).sort()).toEqual([
    "land",
    "manifest.json",
    "notes.txt",
    "ruleset.json",
  ]);

  const checked = await worldgen("validate", world);
  expect(checked.code).toBe(1);
  expect(checked.output).toContain("notes.txt is not listed");
});

test("a world of an older format can be converted, and is left as it was", async () => {
  const old = fileURLToPath(new URL("../../../tests/samples/format-0", import.meta.url));
  const refused = await worldgen("validate", old);
  expect(refused.code).toBe(1);
  expect(refused.output).toContain("Convert it with worldgen migrate");

  const converted = await worldgen("migrate", old, "--out", "new");
  expect(converted.code, converted.output).toBe(0);
  expect(converted.output).toContain("from format version 0 to 1, in new");
  expect((await worldgen("validate", "new")).code).toBe(0);
  expect((await worldgen("migrate", "new")).output).toContain("already has the present format");
  expect((await worldgen("migrate", old, "--out", "new")).output).toContain("is not empty");
});

test("maps of a world are drawn as images", async () => {
  const world = join(folder, "world");
  const made = await worldgen("generate", "--preset", "small", "--years", "60", "--out", world);
  expect(made.code).toBe(0);
  const drawn = await worldgen("map", world);
  expect(drawn.code).toBe(0);
  const image = await readFile(join(folder, "world-maps", "world.svg"), "utf8");
  expect(image).toMatch(/^<svg .*<\/svg>\n$/s);
  expect(image).toContain("The world, year 60");
  expect(image).toContain("data:image/png;base64,iVBORw0KGgo");

  const out = join(folder, "all");
  expect((await worldgen("map", world, "--all", "--year", "40", "--out", out)).code).toBe(0);
  const files = await readdir(out);
  expect(files).toContain("world-in-40.svg");
  expect(files.some((file) => file.startsWith("region-"))).toBe(true);
  expect((await worldgen("map", world, "--of", "Nowhere")).output).toContain("There are: world");
  expect((await worldgen("map", world, "--year", "61")).output).toContain("ends in year 60");
  // The world itself is left as it was.
  expect((await worldgen("validate", world)).code).toBe(0);
});

test("mistakes are explained", async () => {
  expect((await worldgen("generate", "--preset", "tiny")).output).toContain(
    "small, standard, large",
  );
  expect((await worldgen("generate", "--sed", "1")).output).toContain("--sed");
  expect((await worldgen("generate", "--settings", "none.json")).code).toBe(2);
  expect((await worldgen("validate", "nowhere")).code).toBe(2);
  expect((await worldgen("explode")).output).toContain('no command "explode"');
  expect((await worldgen("help")).code).toBe(0);
  expect(await worldgen("map", "--help")).toEqual(await worldgen("help"));
  expect(await readdir(folder)).toEqual([]);
});
