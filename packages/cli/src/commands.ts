import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { presets, type SettingsFile } from "@world-generator/schemas";
import {
  assertUsableRuleset,
  generateLand,
  generateWorld,
  type HistorySummary,
  type LandSummary,
  resolveSettings,
  summariseHistory,
  summariseLand,
  validateBundle,
} from "@world-generator/simulation";
import { readBundle, readJson, writeBundle } from "./files.ts";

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
    --out <folder>               Where to write the bundle (default: worlds/<seed>)
    --replace                    Replace a world that is already in the folder

  worldgen land [options]        Create only the land, and describe it. It takes the same options

  worldgen validate <folder>     Check a world bundle

  worldgen help                  Show this text
`;

/** Runs one command and returns the exit code. */
export async function run(args: string[], print: (line: string) => void): Promise<number> {
  const [command, ...rest] = args;
  switch (command) {
    case "generate":
      return generate(rest, print, false);
    case "land":
      return generate(rest, print, true);
    case "validate":
      return validate(rest, print);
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
      out: { type: "string" },
      replace: { type: "boolean", default: false },
    },
  });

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

  const folder = options.out ?? join("worlds", folderName(settings.seed));
  const year = options.at === undefined ? undefined : Number(options.at);
  const bundle = landOnly
    ? generateLand(settings, ruleset)
    : generateWorld(settings, ruleset, { year });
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
