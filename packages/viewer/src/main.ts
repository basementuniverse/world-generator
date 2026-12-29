import {
  type AncientSite,
  type Area,
  type Account,
  type Artifact,
  type Brief,
  type Deposit,
  type Grievance,
  type HistoryEvent,
  type Hook,
  type Lake,
  type Language,
  type Magic,
  type Manifest,
  type Mine,
  type NamedThing,
  type Person,
  type Place,
  type Preset,
  presets,
  type River,
  type Culture,
  type Power,
  type Realm,
  type Religion,
  type Road,
  type Era,
  type Ruleset,
  type Settlement,
  type Organisation,
  type Site,
  type Story,
  type Tale,
  type TradeLeg,
  type Treaty,
  type War,
} from "@world-generator/schemas";
import { type Bundle, decodeGrid, readLines } from "@world-generator/simulation";
import {
  colourOf,
  describeEra,
  filterEvents,
  findSite,
  findTown,
  type History,
  capitalIn,
  isRealm,
  hasLair,
  isLegend,
  isRuin,
  isThere,
  populationIn,
  readHistory,
} from "./history.ts";
import {
  findFollowed,
  type Grid,
  gridsAt,
  type Layer,
  layersOf,
  toWords,
  type World,
} from "./layers.ts";
import { type Overlay, WorldMap } from "./map.ts";
import {
  type Actions,
  createAccountPage,
  createAncientSitePage,
  createPowerPage,
  createArtifactPage,
  createBriefView,
  createHooks,
  createOrganisationPage,
  createEventItem,
  createEventPage,
  createPersonPage,
  createCulturePage,
  createReligionPage,
  createRealmPage,
  createSettlementPage,
  createSitePage,
  createWarPage,
} from "./page.ts";
import { drawRoads, drawRoutes, ROAD, ROUTE } from "./roads.ts";
import { ANCIENT, drawSites, HAUNTED, LAIR, LEGEND, PURPOSES, UNKNOWN } from "./sites.ts";
import { drawTowns, RUIN, TOWN } from "./towns.ts";
import { drawWater } from "./water.ts";
import type { Reply, Request } from "./worker.ts";

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = element<HTMLFormElement>("generate");
const seed = element<HTMLInputElement>("seed");
const size = element<HTMLSelectElement>("size");
const years = element<HTMLInputElement>("years");
const deepHistory = element<HTMLSelectElement>("deep-history");
const folder = element<HTMLInputElement>("folder");
const layerChoice = element<HTMLSelectElement>("layer");
const waterChoice = element<HTMLInputElement>("water");
const roadsChoice = element<HTMLInputElement>("roads");
const routesChoice = element<HTMLInputElement>("routes");
const townsChoice = element<HTMLInputElement>("towns");
const sitesChoice = element<HTMLInputElement>("sites");
const play = element<HTMLButtonElement>("play");
const speed = element<HTMLSelectElement>("speed");
const eventType = element<HTMLSelectElement>("event-type");
const eventRegion = element<HTMLSelectElement>("event-region");
const eventWeight = element<HTMLSelectElement>("event-weight");
const eventCount = element("event-count");
const eventList = element("events");
const page = element("panel-page");
const timeline = element("timeline");
const yearChoice = element<HTMLInputElement>("year");
const yearShown = element<HTMLOutputElement>("year-shown");
const eraBand = element("eras");
const eraShown = element("era-shown");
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
  realms: [],
  cultures: [],
  religions: [],
};
let world = nothing;
const noHistory = readHistory(0, [], [], [], []);
let past: History = noHistory;
/** The year that is shown. It has a fraction while the history plays. */
let year = 0;
/** Years between the saved years. */
let period = 1;
let isPlaying = false;
/** The settlement, realm, person or other thing whose page is open. */
let chosen: string | undefined;
/** The longest list of events to show at once. */
const MOST_EVENTS = 200;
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
waterChoice.addEventListener("change", showOverlay);
for (const choice of [roadsChoice, routesChoice, townsChoice, sitesChoice]) {
  choice.addEventListener("change", () => {
    showOverlay();
    showLegend();
  });
}
yearChoice.addEventListener("input", () => {
  stopPlaying();
  showYear(Number(yearChoice.value));
});
play.addEventListener("click", () => (isPlaying ? stopPlaying() : startPlaying()));
for (const choice of [eventType, eventRegion, eventWeight]) {
  choice.addEventListener("change", showEvents);
}
const tabs = ["map", "events", "page"] as const;
type Tab = (typeof tabs)[number];
tabs.forEach((tab, i) => {
  const button = element(`tab-${tab}`);
  button.addEventListener("click", () => openTab(tab));
  button.addEventListener("keydown", ({ key }) => {
    const step = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    const next = tabs[(i + step + tabs.length) % tabs.length]!;
    openTab(next);
    element(`tab-${next}`).focus();
  });
});
element("zoom-in").addEventListener("click", () => map.zoomIn());
element("zoom-out").addEventListener("click", () => map.zoomOut());
element("fit").addEventListener("click", () => map.fit());
map.onPoint = showPoint;
map.onChoose = (position, metresPerPixel) => {
  const site = sitesChoice.checked && findSite(past, year, position, metresPerPixel);
  if (site) return actions.open(site.id);
  if (!townsChoice.checked) return;
  const town = findTown(past, year, position, metresPerPixel);
  if (town) return actions.open(town.id);
  for (const kind of ["culture", "religion"] as const) {
    if (layerChoice.value !== `${kind}s`) continue;
    const grids = gridsAt(world.grids, year);
    const peoples = world.ruleset!.peoples.map(({ id }) => id);
    const { columns, spacing } = grids.get(`${kind}-${peoples[0]!}`)!.info;
    const cell = Math.floor(position.y / spacing) * columns + Math.floor(position.x / spacing);
    const followed = past[`${kind}s`][(findFollowed(grids, kind, peoples)[cell] ?? 0) - 1];
    if (followed) actions.open(followed.id);
    return;
  }
  const control = layerChoice.value === "realms" && gridsAt(world.grids, year).get("control");
  if (!control) return;
  const { columns, spacing } = control.info;
  const cell = Math.floor(position.y / spacing) * columns + Math.floor(position.x / spacing);
  const realm = past.realms[(control.values[cell] ?? 0) - 1];
  if (realm) actions.open(realm.id);
};
const actions: Actions = {
  open: (id) => {
    chosen = id;
    const placeless = [
      past.personById,
      past.warById,
      past.artifactById,
      past.organisationById,
      past.accountById,
      past.cultureById,
      past.religionById,
      past.powerById,
    ];
    if (placeless.some((records) => records.has(id))) {
      openTab("page");
      showOverlay();
      return;
    }
    const ancient = past.ancientSiteById.get(id);
    if (ancient) {
      map.reveal(ancient.x, ancient.y);
      openTab("page");
      showOverlay();
      return;
    }
    const site = past.siteById.get(id);
    if (site) {
      if (site.built.year > year) {
        stopPlaying();
        showYear(site.built.year);
      }
      map.reveal(site.x, site.y);
      openTab("page");
      showOverlay();
      return;
    }
    const realm = past.realmById.get(id);
    // Something from another time is shown as it was when it began, or was largest.
    if (realm && !isRealm(realm, year)) {
      stopPlaying();
      showYear(realm.founded.year);
    }
    const settlement = past.settlementById.get(realm ? capitalIn(realm, year)! : id)!;
    if (!realm && populationIn(settlement, year) === 0 && !isRuin(settlement, year)) {
      stopPlaying();
      showYear(settlement.peak.year);
    }
    map.reveal(settlement.x, settlement.y);
    openTab("page");
    showOverlay();
  },
  openEvent: ({ id, date, place }) => {
    stopPlaying();
    // What happened before the history is shown in its first year.
    showYear(Math.max(0, date.year));
    chosen = id;
    map.reveal(place.x, place.y);
    openTab("page");
    showOverlay();
  },
};
window.addEventListener("hashchange", () => {
  readAddress();
  generate();
});

openTab("map");
readAddress();
generate();

/** Takes the settings from an address such as `#seed=4&size=standard&years=300`. */
function readAddress(): void {
  const address = new URLSearchParams(location.hash.slice(1));
  seed.value = address.get("seed") || seed.value;
  const wanted = address.get("size");
  if (wanted !== null && Object.hasOwn(presets, wanted)) size.value = wanted;
  const wantedPast = address.get("deep-history") ?? "";
  if ([...deepHistory.options].some(({ value }) => value === wantedPast)) {
    deepHistory.value = wantedPast;
  }
  const wantedYears = Number(address.get("years"));
  if (Number.isInteger(wantedYears) && wantedYears >= 1) years.value = String(wantedYears);
}

function generate(): void {
  // Replacing the address, unlike setting it, does not cause a hashchange event.
  const address = new URLSearchParams({
    seed: seed.value,
    size: size.value,
    years: years.value,
    ...(deepHistory.value && { "deep-history": deepHistory.value }),
  });
  history.replaceState(null, "", `#${address}`);
  const request = begin("Generating…");
  const settings = {
    seed: seed.value,
    size: presets[size.value as Preset],
    years: Number(years.value),
  };
  run(request, { settings, deepHistory: deepHistory.value }, "Generated in this browser");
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
  stopPlaying();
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
    realms: [],
    cultures: [],
    religions: [],
  };
  const events = lines("history/events.ndjson") as HistoryEvent[];
  const settlements = lines("records/settlements.ndjson") as Settlement[];
  const hasHistory = [...found.values()].some(({ info }) => info.years);
  const length = hasHistory ? (manifest?.year ?? manifest?.settings.years ?? 0) : 0;
  const names = lines("names/names.ndjson") as NamedThing[];
  const roads = lines("records/roads.ndjson") as Road[];
  const routes = lines("records/routes.ndjson") as TradeLeg[];
  const realms = lines("records/realms.ndjson") as Realm[];
  const cultures = lines("records/cultures.ndjson") as Culture[];
  const religions = lines("records/religions.ndjson") as Religion[];
  const persons = lines("records/people.ndjson") as Person[];
  past = readHistory(
    length,
    events,
    settlements,
    world.places,
    names,
    roads,
    routes,
    realms,
    persons,
    lines("records/treaties.ndjson") as Treaty[],
    lines("legacy/grievances.ndjson") as Grievance[],
    lines("records/wars.ndjson") as War[],
    lines("records/artifacts.ndjson") as Artifact[],
    lines("records/sites.ndjson") as Site[],
    lines("records/organisations.ndjson") as Organisation[],
    lines("legacy/accounts.ndjson") as Account[],
    [
      "sites",
      "accounts",
      "artifacts",
      "people",
      "settlements",
      "communities",
      "hooks",
      "ancient-sites",
    ].flatMap((kind) => lines(`briefs/${kind}.ndjson`) as Brief[]),
    cultures,
    lines("languages/languages.ndjson") as Language[],
    religions,
    lines("records/powers.ndjson") as Power[],
    lines("records/ancient-sites.ndjson") as AncientSite[],
    lines("records/magic.ndjson") as Magic[],
    lines("legacy/tales.ndjson") as Tale[],
    lines("records/mines.ndjson") as Mine[],
    lines("legacy/eras.ndjson") as Era[],
    lines("legacy/stories.ndjson") as Story[],
    lines("legacy/hooks.ndjson") as Hook[],
  );
  world.realms = realms.map(({ id }) => past.names.get(id) ?? "Unnamed");
  world.cultures = cultures.map(({ id }) => past.names.get(id) ?? "Unnamed");
  world.religions = religions.map(({ id }) => past.names.get(id) ?? "Unnamed");
  period = manifest?.settings.snapshotYears ?? 1;
  chosen = undefined;
  year = length;
  yearChoice.max = String(length);
  timeline.hidden = !hasHistory;
  showEras();
  showChoices();
  water = rivers.length + lakes.length > 0 ? drawWater(rivers, lakes) : undefined;
  showFacts(manifest);
  const shown = layerChoice.value;
  const available = layersOf(world);
  const groups = new Map<string, HTMLOptGroupElement>();
  for (const { id, label, group } of available) {
    const options = groups.get(group) ?? document.createElement("optgroup");
    options.label = group;
    options.append(new Option(label, id));
    groups.set(group, options);
  }
  layerChoice.replaceChildren(...groups.values());
  if (available.some(({ id }) => id === shown)) layerChoice.value = shown;
  showLayer();
  showYear(year);
  mapArea.setAttribute("aria-busy", "false");
}

/** Draws the rivers and settlements on top of the map. */
function showOverlay(): void {
  const parts = [
    ...(waterChoice.checked && water ? [water] : []),
    ...(roadsChoice.checked ? [drawRoads(past, year)] : []),
    ...(routesChoice.checked ? [drawRoutes(past, year, period)] : []),
    ...(townsChoice.checked ? [drawTowns(past, year, chosen)] : []),
    ...(sitesChoice.checked ? [drawSites(past, year, chosen)] : []),
  ];
  map.setOverlay((...drawing) => {
    for (const part of parts) part(...drawing);
  });
}

function currentLayer(): Layer | undefined {
  return layersOf(world).find(({ id }) => id === layerChoice.value);
}

/** The world with its maps as they were in the year that is shown. */
function worldNow(): World {
  return { ...world, grids: gridsAt(world.grids, year) };
}

/** Shows another year on everything that depends on it. */
function showYear(next: number): void {
  year = next;
  const whole = Math.floor(year);
  const isNew = yearShown.textContent !== `Year ${whole}`;
  yearChoice.value = String(whole);
  yearShown.textContent = `Year ${whole}`;
  const era = past.eras.findLast(({ from }) => from <= whole);
  eraShown.textContent = era ? `${describeEra(era, past)}, ${era.from} to ${era.to}` : "";
  if (currentLayer()?.changes) showLayer();
  showOverlay();
  // The lists only change with whole years.
  if (!isNew) return;
  showLegend();
  showOpenPanel();
}

/** Draws the eras above the timeline. Each of them leads to the year in which it began. */
function showEras(): void {
  eraBand.hidden = past.eras.length === 0;
  eraShown.hidden = eraBand.hidden;
  eraBand.replaceChildren(
    ...past.eras.map((era) => {
      const part = document.createElement("button");
      part.type = "button";
      part.style.flexGrow = String(era.to - era.from);
      part.style.background = colourOf(era);
      part.title = `${describeEra(era, past)}, ${era.from} to ${era.to}`;
      part.setAttribute("aria-label", part.title);
      part.addEventListener("click", () => {
        stopPlaying();
        showYear(era.from);
      });
      return part;
    }),
  );
}

function startPlaying(): void {
  isPlaying = true;
  play.textContent = "Pause";
  if (year >= past.years) showYear(0);
  let last = performance.now();
  const step = (now: number) => {
    if (!isPlaying) return;
    // A page that was hidden for a while continues from where it was.
    const seconds = Math.min(0.25, Math.max(0, now - last) / 1000);
    last = now;
    showYear(Math.min(past.years, year + seconds * Number(speed.value)));
    if (year >= past.years) stopPlaying();
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function stopPlaying(): void {
  isPlaying = false;
  play.textContent = "Play";
}

function openTab(tab: Tab): void {
  for (const other of tabs) {
    const button = element(`tab-${other}`);
    button.setAttribute("aria-selected", String(other === tab));
    button.tabIndex = other === tab ? 0 : -1;
    element(`panel-${other}`).hidden = other !== tab;
  }
  showOpenPanel();
}

function showOpenPanel(): void {
  if (!element("panel-events").hidden) showEvents();
  if (!page.hidden) showPage();
}

/** Fills the lists that events can be filtered by. */
function showChoices(): void {
  const types = [...new Set(past.events.map(({ type }) => type))].sort();
  eventType.replaceChildren(
    new Option("All", ""),
    ...types.map((type) => new Option(toWords(type), type)),
  );
  const regions = [...new Set(past.events.flatMap(({ place }) => place.region ?? []))];
  eventRegion.replaceChildren(
    new Option("Everywhere", ""),
    ...regions.map((id) => new Option(describeArea(id), id)),
  );
}

/** The name of an area. In a world without names, it says where the middle is. */
function describeArea(id: string): string {
  const name = past.names.get(id);
  if (name !== undefined) return name;
  const { x, y } = world.areas.find((area) => area.id === id)!.centre;
  return `Region around ${Math.round(x / 1000)} km east, ${Math.round(y / 1000)} km south`;
}

function showEvents(): void {
  const found = filterEvents(past.events, {
    type: eventType.value,
    region: eventRegion.value,
    significance: Number(eventWeight.value),
    until: year,
  });
  eventCount.textContent =
    found.length > MOST_EVENTS
      ? `The latest ${MOST_EVENTS} of ${found.length} events until year ${Math.floor(year)}`
      : `${found.length} events until year ${Math.floor(year)}`;
  eventList.replaceChildren(
    ...found.slice(0, MOST_EVENTS).map((event) => createEventItem(event, past, actions)),
  );
}

function showPage(): void {
  showRecord();
  if (chosen) page.append(...createHooks(chosen, past, year, actions));
  for (const brief of past.briefsOf.get(chosen ?? "") ?? []) page.append(createBriefView(brief));
}

/** Shows whatever was chosen, without its brief. */
function showRecord(): void {
  const event = past.eventById.get(chosen ?? "");
  if (event) {
    page.replaceChildren(...createEventPage(event, world.ruleset, past, actions));
    return;
  }
  const person = past.personById.get(chosen ?? "");
  if (person) {
    page.replaceChildren(...createPersonPage(person, past, year, actions));
    return;
  }
  const war = past.warById.get(chosen ?? "");
  if (war) {
    page.replaceChildren(...createWarPage(war, past, actions));
    return;
  }
  const artifact = past.artifactById.get(chosen ?? "");
  if (artifact) {
    page.replaceChildren(...createArtifactPage(artifact, past, year, actions));
    return;
  }
  const organisation = past.organisationById.get(chosen ?? "");
  if (organisation) {
    page.replaceChildren(...createOrganisationPage(organisation, past, year, actions));
    return;
  }
  const account = past.accountById.get(chosen ?? "");
  if (account) {
    page.replaceChildren(...createAccountPage(account, past, year, actions));
    return;
  }
  const site = past.siteById.get(chosen ?? "");
  if (site) {
    page.replaceChildren(...createSitePage(site, past, year, actions));
    return;
  }
  const ancient = past.ancientSiteById.get(chosen ?? "");
  if (ancient) {
    page.replaceChildren(...createAncientSitePage(ancient, world.ruleset!, past, year, actions));
    return;
  }
  const power = past.powerById.get(chosen ?? "");
  if (power) {
    page.replaceChildren(...createPowerPage(power, world.ruleset!, past, year, actions));
    return;
  }
  const culture = past.cultureById.get(chosen ?? "");
  if (culture) {
    page.replaceChildren(...createCulturePage(culture, world.ruleset!, past, year, actions));
    return;
  }
  const religion = past.religionById.get(chosen ?? "");
  if (religion) {
    page.replaceChildren(...createReligionPage(religion, world.ruleset!, past, year, actions));
    return;
  }
  const realm = past.realmById.get(chosen ?? "");
  if (realm) {
    page.replaceChildren(...createRealmPage(realm, world.ruleset!, past, year, actions));
    return;
  }
  const settlement = past.settlementById.get(chosen ?? "");
  if (settlement) {
    page.replaceChildren(...createSettlementPage(settlement, past, year, actions));
    return;
  }
  const help = document.createElement("p");
  help.className = "note";
  help.textContent =
    past.settlements.length > 0
      ? "Choose a settlement or ruin on the map to read about it. Realms and people have pages too, which its page links to."
      : "This world has no settlements.";
  page.replaceChildren(help);
}

function showLayer(): void {
  const layer = currentLayer();
  mapArea.hidden = !layer;
  if (!layer) map.clear();
  else map.show(layer.paint(worldNow()), world.grids.get("height")!.info);
  showLegend();
}

function showLegend(): void {
  const layer = currentLayer();
  const items = typeof layer?.legend === "function" ? layer.legend(worldNow()) : layer?.legend;
  const rows = [...(items ?? [])];
  if (townsChoice.checked && past.settlements.length > 0) {
    const living = past.settlements.filter((town) => populationIn(town, year) > 0).length;
    const ruins = past.settlements.filter((town) => isRuin(town, year)).length;
    rows.push({ colour: TOWN, label: `Settlements: ${living}` });
    rows.push({ colour: RUIN, label: `Ruins: ${ruins}` });
  }
  if (sitesChoice.checked && past.sites.length > 0) {
    const sites = past.sites.filter((site) => isThere(site, year));
    const haunted = sites.filter(({ haunting }) => haunting && haunting.since.year <= year).length;
    for (const [purpose, { colour, label }] of Object.entries(PURPOSES)) {
      const own = sites.filter((site) => site.purpose === purpose).length;
      const count = purpose === "tomb" ? own - haunted : own;
      if (count > 0) rows.push({ colour, label: `${label}: ${count}` });
    }
    if (haunted > 0) rows.push({ colour: HAUNTED, label: `Haunted tombs: ${haunted}` });
    const occupied = sites.filter((site) => site.purpose !== "lair" && hasLair(site, year)).length;
    if (occupied > 0) {
      rows.push({ colour: LAIR, label: `Dot: something moved in: ${occupied}` });
    }
    const legends = sites.filter((site) => isLegend(site, year)).length;
    if (legends > 0) {
      rows.push({ colour: LEGEND, label: `Ring: everybody has heard of it: ${legends}` });
    }
  }
  if (sitesChoice.checked && past.ancientSites.length > 0) {
    const known = past.ancientSites.filter(({ found }) => found && found.year <= year).length;
    rows.push({ colour: ANCIENT, label: `Ancient sites that were found: ${known}` });
    rows.push({
      colour: UNKNOWN,
      label: `Ancient sites that nobody knows of: ${past.ancientSites.length - known}`,
    });
  }
  if (roadsChoice.checked && past.roads.length > 0) {
    rows.push({ colour: ROAD, label: "Roads, and thinner tracks" });
  }
  if (routesChoice.checked && past.routes.length > 0) {
    rows.push({ colour: ROUTE, label: "Trade, wider where there is more" });
  }
  legend.replaceChildren(
    ...rows.map(({ colour, label }) => {
      const item = document.createElement("li");
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.background = colour;
      item.append(swatch, label);
      return item;
    }),
  );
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
  const region = grids.get("region")?.values[i] ?? 0;
  const mass = grids.get("landmass")?.values[i] ?? 0;
  const name = past.names.get(world.areas[(region || mass) - 1]?.id ?? "");
  if (name !== undefined) details.unshift(name);
  pointed.textContent = `${km(position.x)} km east, ${km(position.y)} km south: ${details.join(", ")}`;
}

function showFailure(message: string): void {
  world = nothing;
  past = noHistory;
  chosen = undefined;
  year = 0;
  timeline.hidden = true;
  showEras();
  water = undefined;
  showOverlay();
  layerChoice.replaceChildren();
  showLayer();
  showChoices();
  showOpenPanel();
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
