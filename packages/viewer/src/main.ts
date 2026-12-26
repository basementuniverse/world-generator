import {
  type Area,
  type Deposit,
  type Lake,
  type Manifest,
  type Place,
  type Preset,
  presets,
  type River,
  type Ruleset,
  type Settlement,
} from "@world-generator/schemas";
import { type Bundle, decodeGrid, readLines } from "@world-generator/simulation";
import { type Grid, gridsAt, layersOf, toWords, type World } from "./layers.ts";
import { type Overlay, WorldMap } from "./map.ts";
import { drawWater } from "./water.ts";
import type { Reply, Request } from "./worker.ts";

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = element<HTMLFormElement>("generate");
const seed = element<HTMLInputElement>("seed");
const size = element<HTMLSelectElement>("size");
const years = element<HTMLInputElement>("years");
const folder = element<HTMLInputElement>("folder");
const layerChoice = element<HTMLSelectElement>("layer");
const waterChoice = element<HTMLInputElement>("water");
const timeline = element("timeline");
const yearChoice = element<HTMLInputElement>("year");
const yearShown = element<HTMLOutputElement>("year-shown");
const legend = element("legend");
const mapArea = element("map-area");
const pointed = element("pointed");
const status = element("status");
const problemList = element("problems");
const facts = element("facts");

const map = new WorldMap(element<HTMLCanvasElement>("map"), element("scale"));
const nothing: World = {
  grids: new Map(),
  ruleset: undefined,
  deposits: [],
  areas: [],
  places: [],
  settlements: [],
  year: 0,
};
let world = nothing;
/** The years that this world has saved maps for, and which of them is shown. */
let savedYears: readonly number[] = [];
let water: Overlay | undefined;
let worker: Worker | undefined;
// Only the newest request may change the page.
let latest = 0;

form.addEventListener("submit", (event) => {
  event.preventDefault();
  generate();
});
element("random").addEventListener("click", () => {
  seed.value = String(Math.floor(Math.random() * 1_000_000));
  generate();
});
folder.addEventListener("change", () => {
  const files = [...(folder.files ?? [])];
  // Cleared so that choosing the same folder again, after a change to it, is noticed.
  folder.value = "";
  if (files.length > 0) void openFolder(files);
});
layerChoice.addEventListener("change", showLayer);
waterChoice.addEventListener("change", showWater);
yearChoice.addEventListener("input", showLayer);
element("zoom-in").addEventListener("click", () => map.zoomIn());
element("zoom-out").addEventListener("click", () => map.zoomOut());
element("fit").addEventListener("click", () => map.fit());
map.onPoint = showPoint;
window.addEventListener("hashchange", () => {
  readAddress();
  generate();
});

readAddress();
generate();

/** Takes the settings from an address such as `#seed=4&size=standard&years=300`. */
function readAddress(): void {
  const address = new URLSearchParams(location.hash.slice(1));
  seed.value = address.get("seed") || seed.value;
  const wanted = address.get("size");
  if (wanted !== null && Object.hasOwn(presets, wanted)) size.value = wanted;
  const wantedYears = Number(address.get("years"));
  if (Number.isInteger(wantedYears) && wantedYears >= 1) years.value = String(wantedYears);
}

function generate(): void {
  // Replacing the address, unlike setting it, does not cause a hashchange event.
  const address = new URLSearchParams({
    seed: seed.value,
    size: size.value,
    years: years.value,
  });
  history.replaceState(null, "", `#${address}`);
  const request = begin("Generating…");
  const settings = {
    seed: seed.value,
    size: presets[size.value as Preset],
    years: Number(years.value),
  };
  run(request, { settings }, "Generated in this browser");
}

async function openFolder(files: File[]): Promise<void> {
  const request = begin("Opening…");
  const name = files[0]!.webkitRelativePath.split("/")[0]!;
  const bundle: Bundle = new Map();
  try {
    for (const file of files) {
      // The path starts with the name of the chosen folder.
      const path = file.webkitRelativePath.split("/").slice(1).join("/");
      bundle.set(path, new Uint8Array(await file.arrayBuffer()));
    }
  } catch (error) {
    if (request === latest) showFailure(error instanceof Error ? error.message : String(error));
    return;
  }
  if (request === latest) run(request, { files: bundle }, `Opened from the folder ${name}`);
}

/** Stops any earlier work. The old map stays on the screen, but dimmed, until the new one is ready. */
function begin(message: string): number {
  worker?.terminate();
  worker = undefined;
  status.textContent = message;
  mapArea.setAttribute("aria-busy", "true");
  return ++latest;
}

function run(request: number, work: Request, source: string): void {
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.addEventListener("message", ({ data }: MessageEvent<Reply>) => {
    if (request !== latest) return;
    if ("progress" in data) {
      status.textContent = data.progress;
      return;
    }
    worker?.terminate();
    if ("error" in data) return showFailure(data.error);
    try {
      showWorld(data.bundle, data.manifest);
    } catch (error) {
      return showFailure(error instanceof Error ? error.message : String(error));
    }
    showProblems(data.problems.map(({ path, message }) => `${path} ${message}`));
    status.textContent = data.problems.length === 0 ? source : `${source}, with problems`;
  });
  worker.addEventListener("error", (event) => {
    if (request === latest) showFailure(event.message || "The generator could not be started");
  });
  worker.postMessage(work);
}

function showWorld(bundle: Bundle, manifest: Manifest | undefined): void {
  const found = new Map<string, Grid>();
  for (const info of manifest?.grids ?? []) {
    const bytes = bundle.get(info.path);
    if (bytes) found.set(info.layer, { info, values: decodeGrid(info, bytes) });
  }
  const lines = (path: string) => [...readLines(bundle.get(path) ?? new Uint8Array())];
  const rivers = lines("land/rivers.ndjson") as River[];
  const lakes = lines("land/lakes.ndjson") as Lake[];
  // A world from before there were biomes also has a ruleset, but with nothing in it to show.
  const ruleset = found.has("biome") ? bundle.get("ruleset.json") : undefined;
  world = {
    grids: found,
    ruleset: ruleset && (JSON.parse(new TextDecoder().decode(ruleset)) as Ruleset),
    deposits: lines("land/deposits.ndjson") as Deposit[],
    areas: lines("land/areas.ndjson") as Area[],
    places: lines("land/places.ndjson") as Place[],
    settlements: lines("records/settlements.ndjson") as Settlement[],
    year: 0,
  };
  savedYears = [...found.values()].find(({ info }) => info.years)?.info.years ?? [];
  yearChoice.max = String(Math.max(0, savedYears.length - 1));
  yearChoice.value = yearChoice.max;
  water = rivers.length + lakes.length > 0 ? drawWater(rivers, lakes) : undefined;
  showWater();
  showFacts(manifest);
  const chosen = layerChoice.value;
  const available = layersOf(world);
  const groups = new Map<string, HTMLOptGroupElement>();
  for (const { id, label, group } of available) {
    const options = groups.get(group) ?? document.createElement("optgroup");
    options.label = group;
    options.append(new Option(label, id));
    groups.set(group, options);
  }
  layerChoice.replaceChildren(...groups.values());
  if (available.some(({ id }) => id === chosen)) layerChoice.value = chosen;
  showLayer();
  mapArea.setAttribute("aria-busy", "false");
}

function showWater(): void {
  map.setOverlay(waterChoice.checked ? water : undefined);
}

function showLayer(): void {
  const layer = layersOf(world).find(({ id }) => id === layerChoice.value);
  mapArea.hidden = !layer;
  timeline.hidden = !layer?.changes;
  legend.replaceChildren();
  if (!layer) return map.clear();
  const year = savedYears[Number(yearChoice.value)] ?? 0;
  yearShown.textContent = String(year);
  const now = { ...world, grids: gridsAt(world.grids, year), year };
  map.show(layer.paint(now), world.grids.get("height")!.info);
  const items = typeof layer.legend === "function" ? layer.legend(now) : layer.legend;
  for (const { colour, label } of items) {
    const item = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = colour;
    item.append(swatch, label);
    legend.append(item);
  }
}

function showPoint(position: { x: number; y: number } | undefined): void {
  const { grids } = world;
  const height = grids.get("height");
  if (!position || !height) {
    pointed.textContent = "";
    return;
  }
  const { columns, spacing } = height.info;
  const i = Math.floor(position.y / spacing) * columns + Math.floor(position.x / spacing);
  const metres = height.values[i]!;
  const km = (value: number) => Math.round(value / 1000).toLocaleString("en-GB");
  const amount = Math.round(Math.abs(metres)).toLocaleString("en-GB");
  const details = [metres < 0 ? `sea, ${amount} m deep` : `land, ${amount} m high`];
  const biome = grids.get("biome");
  if (biome) details.push(toWords(biome.info.names![biome.values[i]!]!).toLowerCase());
  const temperature = grids.get("temperature")?.values[i];
  if (temperature !== undefined) details.push(`${Math.round(temperature / 10)} °C`);
  const rainfall = grids.get("rainfall")?.values[i];
  if (rainfall !== undefined) details.push(`${rainfall.toLocaleString("en-GB")} mm of rain`);
  pointed.textContent = `${km(position.x)} km east, ${km(position.y)} km south: ${details.join(", ")}`;
}

function showFailure(message: string): void {
  world = nothing;
  water = undefined;
  showWater();
  layerChoice.replaceChildren();
  showLayer();
  mapArea.setAttribute("aria-busy", "false");
  showFacts(undefined);
  showProblems([message]);
  status.textContent = "This world cannot be shown";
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
    ["Latitude", `${latitude(settings.latitude.north)} to ${latitude(settings.latitude.south)}`],
    ["Year", `${settings.calendar.daysPerYear} days`],
    ["History", `${settings.years} years`],
    ["Generator", manifest.generatorVersion],
    ["Files", String(manifest.files.length)],
  ];
  for (const [name, value] of rows) {
    const term = document.createElement("dt");
    term.textContent = name;
    const detail = document.createElement("dd");
    detail.textContent = value;
    facts.append(term, detail);
  }
}

function latitude(degrees: number): string {
  return `${Math.abs(degrees)}°${degrees > 0 ? " N" : degrees < 0 ? " S" : ""}`;
}
