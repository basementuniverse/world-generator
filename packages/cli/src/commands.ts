import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { presets, Ruleset, type SettingsFile } from "@world-generator/schemas";
import {
  assertMatches,
  createWorldId,
  GENERATOR_VERSION,
  generateWorld,
  resolveSettings,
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
    --settings <file>            Settings file. --seed and --preset override it
    --ruleset <file>             Ruleset file (default: general-fantasy)
    --out <folder>               Where to write the bundle (default: worlds/<seed>)
    --replace                    Replace a world that is already in the folder

  worldgen validate <folder>     Check a world bundle

  worldgen help                  Show this text
`;

/** Runs one command and returns the exit code. */
export async function run(args: string[], print: (line: string) => void): Promise<number> {
  const [command, ...rest] = args;
  switch (command) {
    case "generate":
      return generate(rest, print);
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

async function generate(args: string[], print: (line: string) => void): Promise<number> {
  const { values: options } = parseArgs({
    args,
    options: {
      seed: { type: "string" },
      preset: { type: "string" },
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
  // Resolved by itself first, so that a file that is not an object is reported properly.
  const settings = resolveSettings({ ...resolveSettings(file), ...chosen });
  const ruleset = await readJson(options.ruleset ?? DEFAULT_RULESET);
  assertMatches(Ruleset, ruleset, "The ruleset");

  const folder = options.out ?? join("worlds", folderName(settings.seed));
  const bundle = generateWorld(settings, ruleset);
  await writeBundle(folder, bundle, options.replace);
  print(`Created ${createWorldId(settings, ruleset, GENERATOR_VERSION)} in ${folder}`);
  return 0;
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
