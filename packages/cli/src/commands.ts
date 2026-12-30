import { mkdir, writeFile } from "node:fs/promises";
import { join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  type NamedThing,
  presets,
  type Ruleset,
  type SettingsFile,
} from "@world-generator/schemas";
import {
  assertUsableDeepHistory,
  assertUsableRuleset,
  GENERATOR_VERSION,
  generateLand,
  generateWorld,
  type HistorySummary,
  indexMaps,
  type LandSummary,
  findFormatVersion,
  migrateBundle,
  readLines,
  readMapSource,
  readSavedMap,
  RULESET_PATH,
  resolveSettings,
  summariseHistory,
  summariseLand,
  decodeText,
  validateBundle,
} from "@world-generator/simulation";
import { drawMap } from "./draw-map.ts";
import { readBundle, readJson, writeBundle } from "./files.ts";
import { describeSurvey, runSurvey } from "./survey.ts";

const DEFAULT_RULESET = fileURLToPath(
  new URL("../../../rulesets/general-fantasy.json", import.meta.url),
);

export const usage = `Usage:

  worldgen generate [options]    Create a world bundle
    --seed <text>                Any text (default: 1)
    --preset <name>              World size: ${Object.keys(presets).join(", ")} (default: standard)
    --years <number>             Years of history (default: 300)
    --at <year>                  Show the world as it stood at the start of this year
    --settings <file>            Settings file. The options above override it
    --ruleset <file>             Ruleset file (default: general-fantasy)
    --deep-history <file>        Facts from before year 0, such as deep-histories/general-fantasy.json
                                 (default: none)
    --out <folder>               Where to write the bundle (default: worlds/<seed>)
    --replace                    Replace a world that is already in the folder

  worldgen land [options]        Create only the land, and describe it. It takes the same options

  worldgen validate <folder>     Check a world bundle

  worldgen migrate <folder>      Bring a world of an older format to the present one, in a new folder
    --out <folder>               Where to write it (default: beside the world)

  worldgen map <folder> [options]  Draw a map of the world in a folder, as an SVG image
    --of <name>                  A continent, region or realm (default: the whole world)
    --all                        Draw every map
    --year <year>                Show an earlier time. Borders are those of the last saved year
    --out <folder>               Where to write the images (default: beside the world)

  worldgen survey [options]      Create many worlds, and compare their histories
    --worlds <number>            How many (default: 20)
    --from <number>              The first seed, which the next ones count up from (default: 1)
    --jobs <number>              Worlds to make at the same time (default: one for each processor)
    --preset, --years, --settings, --ruleset and --deep-history as above
                                 (default: a small world)
    --out <file>                 Also write every number to a JSON file

  worldgen help                  Show this text
`;

/** Runs one command and returns the exit code. */
export async function run(args: string[], print: (line: string) => void): Promise<number> {
  const [command, ...rest] = args;
  if (rest.includes("--help") || rest.includes("-h")) {
    print(usage);
    return 0;
  }
  switch (command) {
    case "generate":
      return generate(rest, print, false);
    case "land":
      return generate(rest, print, true);
    case "validate":
      return validate(rest, print);
    case "migrate":
      return migrate(rest, print);
    case "map":
      return map(rest, print);
    case "survey":
      return survey(rest, print);
    case "help":
    case "--help":
    case "-h":
      print(usage);
      return 0;
    default:
      print(command === undefined ? usage : `There is no command "${command}".\n\n${usage}`);
      return 2;
  }
}

async function generate(
  args: string[],
  print: (line: string) => void,
  landOnly: boolean,
): Promise<number> {
  const { values: options } = parseArgs({
    args,
    options: {
      seed: { type: "string" },
      preset: { type: "string" },
      years: { type: "string" },
      at: { type: "string" },
      settings: { type: "string" },
      ruleset: { type: "string" },
      "deep-history": { type: "string" },
      out: { type: "string" },
      replace: { type: "boolean", default: false },
    },
  });

  const { settings, ruleset, deepHistory } = await readInputs(options);
  const folder = options.out ?? join("worlds", folderName(settings.seed));
  const year = options.at === undefined ? undefined : Number(options.at);
  const bundle = landOnly
    ? generateLand(settings, ruleset)
    : generateWorld(settings, ruleset, { year, deepHistory });
  await writeBundle(folder, bundle, options.replace);
  const { manifest, problems } = validateBundle(bundle);
  if (!manifest || problems.length > 0) {
    throw new Error("The world has problems. Please report this.");
  }
  print(`Created ${manifest.worldId} in ${folder}`);
  const lines = landOnly
    ? describeLand(summariseLand(bundle, manifest))
    : describeHistory(summariseHistory(bundle, manifest));
  for (const line of lines) print(line);
  return 0;
}

/** Writes names and values in two columns. */
function writeTable(rows: readonly (readonly [name: string, value: number | string])[]): string[] {
  const width = Math.max(...rows.map(([name]) => name.length)) + 2;
  return rows.map(
    ([name, value]) =>
      `  ${name.replaceAll("-", " ").padEnd(width)}${value.toLocaleString("en-GB")}`,
  );
}

function describeHistory(history: HistorySummary): string[] {
  const { years, peoples, settlements, realms, wars, characters, trade, events } = history;
  return [
    "",
    `After ${years} years:`,
    ...writeTable([
      ...peoples.map(({ id, people }) => [`${id} on the land`, people] as const),
      ["people in settlements", settlements.people],
      ["settlements", settlements.living],
      ["largest settlement", settlements.largest],
      ["ruins", settlements.ruined],
      ["realms", realms.living],
      ["realms that ended", realms.ended],
      ["wars", wars.count],
      ["soldiers lost in wars", wars.lost],
      ["ports", characters.port],
      ["crossroads", characters.crossroads],
      ["mining settlements", characters.mining],
      ["trade routes", trade.routes],
      ["km of track", trade.tracks],
      ["km of road", trade.roads],
    ]),
    "",
    "Events:",
    ...writeTable(
      Object.keys(events)
        .sort()
        .map((type) => [type, events[type]!] as const),
    ),
  ];
}

function describeLand({ seaShare, highest, counts, peoples }: LandSummary): string[] {
  const kinds = Object.keys(counts).sort();
  const width = Math.max(...kinds.map((kind) => kind.length), "highest point".length) + 2;
  const row = (name: string, value: string) =>
    `  ${name.replaceAll("-", " ").padEnd(width)}${value}`;
  return [
    "",
    row("sea", `${Math.round(seaShare * 100)}%`),
    row("highest point", `${Math.round(highest)} m`),
    ...kinds.map((kind) => row(kind, String(counts[kind]))),
    "",
    "Good land, in history cells:",
    ...peoples.map(({ id, good, least }) =>
      row(id, `${good}${good < least ? `, which is too little: they need ${least}` : ""}`),
    ),
  ];
}

/** Settings and a ruleset from the options that every command that makes worlds has. */
async function readInputs(options: {
  seed?: string | undefined;
  preset?: string | undefined;
  years?: string | undefined;
  settings?: string | undefined;
  ruleset?: string | undefined;
  "deep-history"?: string | undefined;
}) {
  const file = options.settings === undefined ? {} : await readJson(options.settings);
  const chosen: SettingsFile = {};
  if (options.seed !== undefined) chosen.seed = options.seed;
  if (options.preset !== undefined) {
    if (!isPreset(options.preset)) {
      throw new Error(
        `"${options.preset}" is not a preset. Use ${Object.keys(presets).join(", ")}.`,
      );
    }
    chosen.size = presets[options.preset];
  }
  if (options.years !== undefined) chosen.years = Number(options.years);
  // Resolved by itself first, so that a file that is not an object is reported properly.
  const settings = resolveSettings({ ...resolveSettings(file), ...chosen });
  const ruleset = await readJson(options.ruleset ?? DEFAULT_RULESET);
  assertUsableRuleset(ruleset);
  const past = options["deep-history"];
  const deepHistory = past === undefined ? undefined : await readJson(past);
  if (deepHistory !== undefined) assertUsableDeepHistory(deepHistory, ruleset);
  return { settings, ruleset, deepHistory };
}

async function survey(args: string[], print: (line: string) => void): Promise<number> {
  const { values: options } = parseArgs({
    args,
    options: {
      worlds: { type: "string", default: "20" },
      from: { type: "string", default: "1" },
      jobs: { type: "string" },
      preset: { type: "string" },
      years: { type: "string" },
      settings: { type: "string" },
      ruleset: { type: "string" },
      "deep-history": { type: "string" },
      out: { type: "string" },
    },
  });
  const count = readCount("worlds", options.worlds);
  const from = readCount("from", options.from, 0);
  const jobs = options.jobs === undefined ? undefined : readCount("jobs", options.jobs);
  const preset = options.preset ?? (options.settings === undefined ? "small" : undefined);
  const { settings, ruleset, deepHistory } = await readInputs({ ...options, preset });
  const worlds = Array.from({ length: count }, (_, i) => ({ ...settings, seed: String(from + i) }));
  const results = await runSurvey(
    worlds,
    { ruleset, deepHistory },
    jobs,
    ({ seed, seconds }, done) => {
      print(`${done} of ${count}: seed ${seed}, ${seconds} seconds`);
    },
  );
  for (const line of describeSurvey(results)) print(line);
  if (options.out !== undefined) {
    const { seed: _, ...shared } = settings;
    const report = { generatorVersion: GENERATOR_VERSION, settings: shared, worlds: results };
    await writeFile(options.out, `${JSON.stringify(report, undefined, 2)}\n`);
    print(`\nEvery number is in ${options.out}`);
  }
  return results.some((result) => "error" in result) ? 1 : 0;
}

function readCount(name: string, text: string, least = 1): number {
  const count = Number(text);
  if (Number.isInteger(count) && count >= least) return count;
  throw new Error(`--${name} must be a whole number of at least ${least}, but it is "${text}".`);
}

async function validate(args: string[], print: (line: string) => void): Promise<number> {
  const { positionals } = parseArgs({ args, allowPositionals: true });
  const [folder] = positionals;
  if (folder === undefined || positionals.length > 1) {
    throw new Error("Give one folder to check, such as: worldgen validate worlds/1");
  }
  const { manifest, problems } = validateBundle(await readBundle(folder));
  for (const { path, message } of problems) print(`${path} ${message}`);
  if (problems.length > 0) {
    print(
      `${problems.length} ${problems.length === 1 ? "problem" : "problems"} found in ${folder}`,
    );
    return 1;
  }
  print(`${manifest?.worldId} in ${folder} is valid`);
  return 0;
}

async function migrate(args: string[], print: (line: string) => void): Promise<number> {
  const { positionals, values: options } = parseArgs({
    args,
    allowPositionals: true,
    options: { out: { type: "string" } },
  });
  const [folder] = positionals;
  if (folder === undefined || positionals.length > 1) {
    throw new Error("Give one folder with a world, such as: worldgen migrate worlds/1");
  }
  const old = await readBundle(folder);
  const bundle = migrateBundle(old);
  if (bundle === old) {
    print(`${folder} already has the present format`);
    return 0;
  }
  const { manifest, problems } = validateBundle(bundle);
  for (const { path, message } of problems) print(`${path} ${message}`);
  if (!manifest || problems.length > 0) {
    throw new Error(`${folder} could not be converted, and nothing was written.`);
  }
  const out = options.out ?? `${normalize(join(folder, "."))}-format-${manifest.formatVersion}`;
  await writeBundle(out, bundle, false);
  print(
    `Converted ${manifest.worldId} from format version ${findFormatVersion(old)} to ${manifest.formatVersion}, in ${out}`,
  );
  return 0;
}

async function map(args: string[], print: (line: string) => void): Promise<number> {
  const { positionals, values: options } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      of: { type: "string" },
      all: { type: "boolean", default: false },
      year: { type: "string" },
      out: { type: "string" },
    },
  });
  const [folder] = positionals;
  if (folder === undefined || positionals.length > 1) {
    throw new Error("Give one folder with a world, such as: worldgen map worlds/1");
  }
  const bundle = migrateBundle(await readBundle(folder));
  const { manifest, problems } = validateBundle(bundle);
  if (!manifest || problems.length > 0) {
    throw new Error(`${folder} does not hold a valid world. Use worldgen validate to see why.`);
  }
  if (!bundle.has("maps/index.ndjson"))
    throw new Error(`${folder} holds only land, or an old world.`);
  const last = manifest.year ?? manifest.settings.years;
  const year = options.year === undefined ? last : readCount("year", options.year, 0);
  if (year > last) throw new Error(`The history in ${folder} ends in year ${last}.`);

  const names = new Map(
    ([...readLines(bundle.get("names/names.ndjson")!)] as NamedThing[]).map(({ id, name }) => [
      id,
      name,
    ]),
  );
  const source = readMapSource(bundle, manifest.grids);
  const atlas = {
    source,
    height: readSavedMap(bundle, manifest.grids, "height"),
    biome: readSavedMap(bundle, manifest.grids, "biome"),
    ruleset: JSON.parse(decodeText(bundle.get(RULESET_PATH)!)) as Ruleset,
    names,
  };
  const maps = indexMaps(manifest.settings.seed, source, year);
  const nameOf = (of: string | undefined) => (of === undefined ? "world" : (names.get(of) ?? of));
  const wanted = options.of?.toLowerCase() ?? "world";
  const chosen = options.all ? maps : maps.filter(({ of }) => nameOf(of).toLowerCase() === wanted);
  if (chosen.length === 0) {
    const known = maps.map(({ of }) => nameOf(of)).join(", ");
    throw new Error(`There is no map of "${options.of}" in year ${year}. There are: ${known}`);
  }
  const out = options.out ?? `${normalize(join(folder, "."))}-maps`;
  await mkdir(out, { recursive: true });
  for (const entry of chosen) {
    const kind = entry.of === undefined ? "" : `${entry.kind}-`;
    const time = year === last ? "" : `-in-${year}`;
    const file = join(out, `${kind}${folderName(nameOf(entry.of))}${time}.svg`);
    await writeFile(file, drawMap(atlas, entry, year));
    print(`Drew ${file}`);
  }
  return 0;
}

function isPreset(name: string): name is keyof typeof presets {
  return Object.hasOwn(presets, name);
}

/** Turns a seed, which can be any text, into a name that every system accepts for a folder. */
function folderName(seed: string): string {
  const name = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return name || "world";
}
