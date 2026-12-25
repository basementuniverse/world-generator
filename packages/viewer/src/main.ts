import { type Manifest, presets } from "@world-generator/schemas";
import {
  type Bundle,
  decodeGrid,
  generateWorld,
  resolveSettings,
  validateBundle,
} from "@world-generator/simulation";
import ruleset from "../../../rulesets/general-fantasy.json";
import { drawHeight } from "./map.ts";

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = element<HTMLFormElement>("generate");
const seed = element<HTMLInputElement>("seed");
const folder = element<HTMLInputElement>("folder");
const canvas = element<HTMLCanvasElement>("map");
const status = element("status");
const problemList = element("problems");
const facts = element("facts");

// Only the newest request may change the page, as opening a large folder can take a while.
let latest = 0;

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void show("Generating…", generate);
});

folder.addEventListener("change", () => {
  const files = [...(folder.files ?? [])];
  // Cleared so that choosing the same folder again, after a change to it, is noticed.
  folder.value = "";
  if (files.length > 0) void show("Opening…", () => readFolder(files));
});

void show("Generating…", generate);

function generate(): { bundle: Bundle; source: string } {
  const settings = resolveSettings({ seed: seed.value, size: presets.small });
  return { bundle: generateWorld(settings, ruleset), source: "Generated in this browser" };
}

async function readFolder(files: File[]): Promise<{ bundle: Bundle; source: string }> {
  const bundle: Bundle = new Map();
  for (const file of files) {
    // The path starts with the name of the chosen folder.
    const path = file.webkitRelativePath.split("/").slice(1).join("/");
    bundle.set(path, new Uint8Array(await file.arrayBuffer()));
  }
  const name = files[0]!.webkitRelativePath.split("/")[0]!;
  return { bundle, source: `Opened from the folder ${name}` };
}

async function show(
  message: string,
  load: () => { bundle: Bundle; source: string } | Promise<{ bundle: Bundle; source: string }>,
): Promise<void> {
  const request = ++latest;
  status.textContent = message;
  // Lets the browser show the message before the work begins.
  await new Promise((resolve) => setTimeout(resolve, 30));
  if (request !== latest) return;
  try {
    const { bundle, source } = await load();
    if (request !== latest) return;
    const { manifest, problems } = validateBundle(bundle);
    showProblems(problems.map(({ path, message }) => `${path} ${message}`));
    showFacts(manifest);
    const drawn = manifest !== undefined && drawMap(manifest, bundle);
    canvas.hidden = !drawn;
    status.textContent = problems.length === 0 ? source : `${source}, with problems`;
  } catch (error) {
    if (request !== latest) return;
    canvas.hidden = true;
    showFacts(undefined);
    showProblems([error instanceof Error ? error.message : String(error)]);
    status.textContent = "This world cannot be shown";
  }
}

function drawMap(manifest: Manifest, bundle: Bundle): boolean {
  const grid = manifest.grids.find(({ layer }) => layer === "height");
  const bytes = grid && bundle.get(grid.path);
  if (!grid || !bytes) return false;
  drawHeight(canvas, grid, decodeGrid(grid, bytes));
  return true;
}

function showProblems(problems: string[]): void {
  problemList.hidden = problems.length === 0;
  problemList.replaceChildren(
    ...problems.map((problem) => {
      const item = document.createElement("li");
      item.textContent = problem;
      return item;
    }),
  );
}

function showFacts(manifest: Manifest | undefined): void {
  facts.replaceChildren();
  if (!manifest) return;
  const { settings } = manifest;
  const km = (cells: number) => ((cells * settings.cellSize) / 1000).toLocaleString("en-GB");
  const rows: [string, string][] = [
    ["World", manifest.worldId],
    ["Seed", settings.seed],
    ["Size", `${km(settings.size.columns)} × ${km(settings.size.rows)} km`],
    ["Sea", `${Math.round(settings.seaShare * 100)}%`],
    ["Year", `${settings.calendar.daysPerYear} days`],
    ["Generator", manifest.generatorVersion],
    ["Files", manifest.files.map((file) => file.path).join(", ")],
  ];
  for (const [name, value] of rows) {
    const term = document.createElement("dt");
    term.textContent = name;
    const detail = document.createElement("dd");
    detail.textContent = value;
    facts.append(term, detail);
  }
}
