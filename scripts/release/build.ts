// Puts together what a release holds, in dist/release: the command line with all that belongs to it,
// the schemas, and example worlds. The finished program makes those worlds, so this also tests it.
import { execFileSync } from "node:child_process";
import { access, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "vite";
import { GENERATOR_VERSION } from "../../packages/simulation/src/index.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const out = join(root, "dist/release");
const program = join(out, `world-generator-${GENERATOR_VERSION}`);

/** The code finds other files by where it is, and these are in another place in a release. */
const movedFiles: Record<string, string> = {
  '"../../../rulesets/general-fantasy.json"': '"../rulesets/general-fantasy.json"',
  '"./survey-worker.ts"': '"./survey-worker.mjs"',
};

const exampleWorlds = [
  { name: "small", seed: "6" },
  { name: "standard", seed: "2" },
];

// The draft on GitHub needs these, so it is better to miss them now.
await access(join(root, `docs/releases/${GENERATOR_VERSION}.md`));
await rm(out, { recursive: true, force: true });
await buildProgram();
await copyFiles();
await checkProgram();
await makeSchemas();
for (const world of exampleWorlds) await makeExample(world);
console.log(`The release is in ${out}`);

async function buildProgram(): Promise<void> {
  const left = new Set(Object.keys(movedFiles));
  const moveFiles: Plugin = {
    name: "move-files",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("/packages/cli/src/")) return undefined;
      let moved = code;
      for (const [from, to] of Object.entries(movedFiles)) {
        // Only where a file is looked up, not where one is imported.
        const lookup = `new URL(${from}, import.meta.url)`;
        if (!moved.includes(lookup)) continue;
        moved = moved.replace(lookup, `new URL(${to}, import.meta.url)`);
        left.delete(from);
      }
      return moved === code ? undefined : { code: moved, map: null };
    },
  };
  await build({
    root,
    configFile: false,
    logLevel: "warn",
    plugins: [moveFiles],
    ssr: { noExternal: true },
    build: {
      ssr: true,
      target: "node22",
      minify: false,
      outDir: join(program, "lib"),
      rolldownOptions: {
        input: {
          worldgen: join(root, "packages/cli/src/main.ts"),
          "survey-worker": join(root, "packages/cli/src/survey-worker.ts"),
        },
        output: { entryFileNames: "[name].mjs", chunkFileNames: "[name].mjs" },
      },
    },
  });
  if (left.size > 0) throw new Error(`Nothing looks up ${[...left].join(" or ")} any more.`);
}

async function copyFiles(): Promise<void> {
  const copied = [
    ".vscode",
    "LICENSE",
    "deep-histories",
    "docs",
    "examples",
    "rulesets",
    "schemas",
    "tests/samples/format-1",
    "tests/samples/settings.json",
  ];
  for (const path of copied) {
    await cp(join(root, path), join(program, path), {
      recursive: true,
      filter: (source) => !source.endsWith(".test.ts"),
    });
  }
  const readme = await readFile(new URL("README.md", import.meta.url), "utf8");
  await writeFile(join(program, "README.md"), readme.replace("VERSION", GENERATOR_VERSION));
  const licence = await readFile(join(root, "node_modules/typebox/license"), "utf8");
  await writeFile(
    join(program, "THIRD-PARTY.txt"),
    `The files in lib contain TypeBox (https://github.com/sinclairzx81/typebox):\n\n${licence}`,
  );
  const { engines, license } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  // The guides use these commands, so they work here in the same way.
  const scripts = {
    worldgen: "node lib/worldgen.mjs",
    viewer: `node -e "console.log('Open https://basementuniverse.github.io/world-generator/')"`,
  };
  const about = {
    name: "world-generator",
    version: GENERATOR_VERSION,
    private: true,
    license,
    type: "module",
    engines,
    scripts,
  };
  await writeFile(join(program, "package.json"), `${JSON.stringify(about, undefined, 2)}\n`);
}

/** Runs the finished program on its own, and compares a world with the stored result. */
async function checkProgram(): Promise<void> {
  const world = join(out, "check");
  worldgen("generate", "--seed", "stored", "--preset", "small", "--out", world);
  const made = await readFile(join(world, "manifest.json"), "utf8");
  const stored = await readFile(join(root, "tests/stored/small-world.manifest.json"), "utf8");
  if (made !== stored) throw new Error("The finished program makes a different world.");
  worldgen("survey", "--worlds", "1", "--years", "20");
  await rm(world, { recursive: true });
}

async function makeSchemas(): Promise<void> {
  const folder = join(out, `world-generator-${GENERATOR_VERSION}-schemas`);
  await cp(join(root, "schemas"), folder, { recursive: true });
  await cp(join(root, "LICENSE"), join(folder, "LICENSE"));
}

/** Makes a world, with its maps and a page of notes for a tabletop campaign. */
async function makeExample({ name, seed }: (typeof exampleWorlds)[number]): Promise<void> {
  const folder = join(out, `world-generator-${GENERATOR_VERSION}-example-${name}`);
  const world = join(folder, "world");
  await mkdir(folder, { recursive: true });
  const options = ["--seed", seed, "--preset", name];
  const past = ["--deep-history", "deep-histories/general-fantasy.json"];
  worldgen("generate", ...options, ...past, "--out", world);
  worldgen("validate", world);
  worldgen("map", world, "--all", "--out", join(folder, "maps"));
  const page = join(folder, "tabletop-notes.html");
  runNode(join(program, "examples/tabletop/notes.mjs"), world, "--out", page);
  const command = ["npm run worldgen -- generate", ...options, ...past].join(" ");
  await writeFile(
    join(folder, "README.md"),
    `# Example world: ${name}

Made by version ${GENERATOR_VERSION} of the [world generator](https://github.com/basementuniverse/world-generator), with:

\`\`\`sh
${command}
\`\`\`

- \`world\` is the world bundle. Open this folder in the [viewer](https://basementuniverse.github.io/world-generator/), or read it with a program of your own: [how to read a world bundle](https://github.com/basementuniverse/world-generator/blob/v${GENERATOR_VERSION}/docs/guides/bundle.md).
- \`maps\` has a map of the world, and of every continent, region and realm.
- \`tabletop-notes.html\` is a page about one settlement, written from the bundle by an example program.
`,
  );
  console.log(`Made ${basename(folder)}`);
}

function worldgen(...args: string[]): void {
  runNode(join(program, "lib/worldgen.mjs"), ...args);
}

function runNode(...args: string[]): void {
  execFileSync(process.execPath, args, { cwd: program, stdio: ["ignore", "ignore", "inherit"] });
}
