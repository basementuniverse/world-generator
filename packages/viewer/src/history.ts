import type {
  Alignment,
  AncientSite,
  Account,
  Artifact,
  Brief,
  Culture,
  Grievance,
  HistoryDate,
  Era,
  HistoryEvent,
  Hook,
  Language,
  Magic,
  Mine,
  NamedThing,
  Organisation,
  Person,
  Place,
  Power,
  Realm,
  Religion,
  Road,
  Ruleset,
  Settlement,
  Site,
  Story,
  Tale,
  TradeLeg,
  Treaty,
  War,
} from "@world-generator/schemas";
import { NAMES_IN_TEXT } from "@world-generator/simulation";

/** Everything in a bundle that says what happened, arranged so that it is quick to look up. */
export interface History {
  /** The last year of the history, or 0 if there is none. */
  years: number;
  events: readonly HistoryEvent[];
  eventById: ReadonlyMap<string, HistoryEvent>;
  settlements: readonly Settlement[];
  settlementById: ReadonlyMap<string, Settlement>;
  /** In the order of their numbers on the map of who holds the land. */
  realms: readonly Realm[];
  realmById: ReadonlyMap<string, Realm>;
  /** In the order of their numbers on the maps of cultures. */
  cultures: readonly Culture[];
  cultureById: ReadonlyMap<string, Culture>;
  /** In the order of their numbers on the maps of religions. Older worlds have none. */
  religions: readonly Religion[];
  religionById: ReadonlyMap<string, Religion>;
  powerById: ReadonlyMap<string, Power>;
  /** What is older than the history. Most worlds have none of these. */
  ancientSites: readonly AncientSite[];
  ancientSiteById: ReadonlyMap<string, AncientSite>;
  magic: readonly Magic[];
  mines: readonly Mine[];
  eras: readonly Era[];
  stories: readonly Story[];
  hooks: readonly Hook[];
  /** The truth about something, and what people say, by what it is about. */
  taleOf: ReadonlyMap<string, Tale>;
  personById: ReadonlyMap<string, Person>;
  /** The events that each event led to. */
  effectsOf: ReadonlyMap<string, readonly HistoryEvent[]>;
  /** The events that each record took part in. */
  eventsOf: ReadonlyMap<string, readonly HistoryEvent[]>;
  treaties: readonly Treaty[];
  grievances: readonly Grievance[];
  wars: readonly War[];
  warById: ReadonlyMap<string, War>;
  artifacts: readonly Artifact[];
  artifactById: ReadonlyMap<string, Artifact>;
  sites: readonly Site[];
  siteById: ReadonlyMap<string, Site>;
  organisations: readonly Organisation[];
  organisationById: ReadonlyMap<string, Organisation>;
  accounts: readonly Account[];
  accountById: ReadonlyMap<string, Account>;
  /** The briefs for content about each thing. A settlement has one for itself and one for its people. */
  briefsOf: ReadonlyMap<string, readonly Brief[]>;
  roads: readonly Road[];
  routes: readonly TradeLeg[];
  placeById: ReadonlyMap<string, Place>;
  /** The names of everything with a record, and of areas, rivers and lakes. Older worlds have none. */
  names: ReadonlyMap<string, string>;
  /** The same names, with what these things were called before. */
  namedById: ReadonlyMap<string, NamedThing>;
  /** What each culture speaks. Older worlds have none. */
  languageOf: ReadonlyMap<string, Language>;
  languageById: ReadonlyMap<string, Language>;
}

/** Finds what something is called. */
type Names = Pick<ReadonlyMap<string, string>, "get">;

/** What something was called at the end of a day. */
function nameAt(
  { namedById }: Pick<History, "namedById">,
  id: string,
  { year, day }: HistoryDate,
): string | undefined {
  const named = namedById.get(id);
  const then = named?.earlier?.find(
    ({ until }) => until.year > year || (until.year === year && until.day > day),
  );
  return (then ?? named)?.name;
}

/** What something was called at the end of a year. */
export function nameIn(history: Pick<History, "namedById">, id: string, year: number) {
  return nameAt(history, id, { year: Math.floor(year) + 1, day: -1 });
}

/** An event in words, with the names that everything had at the time. */
export function describeThen(event: HistoryEvent, history: History): string {
  const names = { get: (id: string) => nameAt(history, id, event.date) };
  if (event.type === "renaming") {
    const named = history.namedById.get(event.place.settlement ?? "");
    const before = named?.earlier?.find((own) => own.event === event.id)?.name;
    if (before !== undefined) return `${before} is renamed ${names.get(named!.id)}`;
  }
  if (event.type === "ancient") {
    return history.taleOf.get(event.id)?.title ?? describeEvent(event, names);
  }
  return describeEvent(event, names);
}

/** What to call something from a deep history, even if nobody in the world has a name for it. */
export function nameAncient(id: string, history: History, ruleset: Ruleset): string {
  const name = history.names.get(id);
  if (name !== undefined) return name;
  const power = history.powerById.get(id);
  if (power) return ruleset.gods.find((god) => god.id === power.kind)!.title;
  return `the ${toWords(history.ancientSiteById.get(id)!.kind)}`;
}

/** The text of a tale, with names in the places that are kept for them. */
export function fillTale(text: string, history: History, ruleset: Ruleset): string {
  return text.replaceAll(NAMES_IN_TEXT, (_, id: string, at: number) => {
    const name = nameAncient(id, history, ruleset);
    return at === 0 || /[.!?]\s+$/.test(text.slice(0, at)) ? capitalise(name) : name;
  });
}

export function readHistory(
  years: number,
  events: readonly HistoryEvent[],
  settlements: readonly Settlement[],
  places: readonly Place[],
  names: readonly NamedThing[],
  // Worlds from before there was trade have neither.
  roads: readonly Road[] = [],
  routes: readonly TradeLeg[] = [],
  // And worlds from before there were realms have none of these.
  realms: readonly Realm[] = [],
  persons: readonly Person[] = [],
  treaties: readonly Treaty[] = [],
  grievances: readonly Grievance[] = [],
  wars: readonly War[] = [],
  artifacts: readonly Artifact[] = [],
  sites: readonly Site[] = [],
  organisations: readonly Organisation[] = [],
  accounts: readonly Account[] = [],
  briefs: readonly Brief[] = [],
  cultures: readonly Culture[] = [],
  languages: readonly Language[] = [],
  religions: readonly Religion[] = [],
  powers: readonly Power[] = [],
  ancientSites: readonly AncientSite[] = [],
  magic: readonly Magic[] = [],
  tales: readonly Tale[] = [],
  mines: readonly Mine[] = [],
  eras: readonly Era[] = [],
  stories: readonly Story[] = [],
  hooks: readonly Hook[] = [],
): History {
  const eventsOf = new Map<string, HistoryEvent[]>();
  for (const event of events) {
    for (const id of new Set(event.participants.map(({ id }) => id))) {
      const known = eventsOf.get(id);
      if (known) known.push(event);
      else eventsOf.set(id, [event]);
    }
  }
  const effectsOf = new Map<string, HistoryEvent[]>();
  for (const event of events) {
    for (const cause of event.causes) {
      const known = effectsOf.get(cause);
      if (known) known.push(event);
      else effectsOf.set(cause, [event]);
    }
  }
  const briefsOf = new Map<string, Brief[]>();
  for (const brief of briefs) {
    briefsOf.set(brief.subject, [...(briefsOf.get(brief.subject) ?? []), brief]);
  }
  const byId = <T extends { id: string }>(items: readonly T[]) =>
    new Map(items.map((item) => [item.id, item]));
  return {
    years,
    events,
    eventById: byId(events),
    settlements,
    settlementById: byId(settlements),
    realms,
    realmById: byId(realms),
    cultures,
    cultureById: byId(cultures),
    religions,
    religionById: byId(religions),
    powerById: byId(powers),
    ancientSites,
    ancientSiteById: byId(ancientSites),
    magic,
    mines,
    eras,
    stories,
    hooks,
    taleOf: new Map(tales.map((tale) => [tale.about, tale])),
    personById: byId(persons),
    eventsOf,
    effectsOf,
    treaties,
    grievances,
    wars,
    warById: byId(wars),
    artifacts,
    artifactById: byId(artifacts),
    sites,
    siteById: byId(sites),
    organisations,
    organisationById: byId(organisations),
    accounts,
    accountById: byId(accounts),
    briefsOf,
    roads,
    routes,
    placeById: byId(places),
    names: new Map(names.map(({ id, name }) => [id, name])),
    namedById: byId(names),
    languageOf: new Map(languages.map((language) => [language.culture, language])),
    languageById: byId(languages),
  };
}

/** People in a settlement in one year. Between saved years, it is estimated. It is 0 for a ruin. */
export function populationIn({ populations, abandoned }: Settlement, year: number): number {
  if (year < populations[0]!.year || (abandoned && abandoned.year <= year)) return 0;
  const next = populations.findIndex((saved) => saved.year > year);
  if (next < 0) return populations.at(-1)!.population;
  const from = populations[next - 1]!;
  const to = populations[next]!;
  const share = (year - from.year) / (to.year - from.year);
  return Math.max(1, Math.round(from.population + (to.population - from.population) * share));
}

export function isRuin({ abandoned }: Settlement, year: number): boolean {
  return abandoned !== undefined && abandoned.year <= year;
}

/** The last of a list of changes that had happened by a year. */
function latest<T extends { from: HistoryDate }>(changes: readonly T[], year: number) {
  return changes.findLast(({ from }) => from.year <= year);
}

/** The realm that a settlement belonged to in one year. */
export function ownerIn(
  { owners = [], abandoned }: Partial<Settlement>,
  year: number,
): string | undefined {
  return abandoned && abandoned.year <= year ? undefined : latest(owners, year)?.realm;
}

/** The culture that a settlement had in one year. */
export function cultureIn(
  { cultures = [] }: Partial<Settlement>,
  year: number,
): string | undefined {
  return latest(cultures, year)?.culture;
}

/** What most people in a settlement believed in one year. */
export function religionIn(
  { religions = [] }: Partial<Settlement>,
  year: number,
): string | undefined {
  return latest(religions, year)?.religion;
}

/** Whether anybody follows a culture or a religion in a year. */
export function isFollowed({ began, ended }: Culture | Religion, year: number): boolean {
  return began.year <= year && !(ended && ended.year <= year);
}

export function isRealm({ founded, ended }: Realm, year: number): boolean {
  return founded.year <= year && !(ended && ended.year <= year);
}

/** Who ruled a realm in one year, and from where. */
export function rulerIn({ rulers }: Realm, year: number): string | undefined {
  return latest(rulers, year)?.person;
}

export function capitalIn({ capitals }: Realm, year: number): string | undefined {
  return latest(capitals, year)?.settlement;
}

/** Who led the army of a realm in one year. */
export function generalIn({ personById }: History, realm: string, year: number) {
  for (const person of personById.values()) {
    const isGeneral = (person.offices ?? []).some(
      ({ office, realm: other, from, to }) =>
        office === "general" &&
        other === realm &&
        from.year <= year &&
        (to === undefined || to.year > year),
    );
    if (isGeneral) return person.id;
  }
  return undefined;
}

/** The treaties that a realm had in one year. */
export function treatiesIn({ treaties }: History, realm: string, year: number): Treaty[] {
  return treaties.filter(
    ({ between, from, to }) =>
      between.includes(realm) && from.year <= year && !(to && to.year <= year),
  );
}

const traitWords: Record<keyof Person["traits"], readonly [low: string, high: string]> = {
  ambition: ["content", "ambitious"],
  boldness: ["cautious", "bold"],
  honour: ["treacherous", "honourable"],
  warcraft: ["no leader in war", "skilled in war"],
  stewardship: ["a poor steward", "an able steward"],
};

const valueWords: Record<keyof Culture["values"], readonly [low: string, high: string]> = {
  honour: ["little trust in promises", "honour"],
  glory: ["peace and quiet", "glory in battle"],
  wealth: ["a simple life", "work and wealth"],
  tradition: ["new ideas", "old traditions"],
  openness: ["keeping to themselves", "welcoming strangers"],
  freedom: ["obeying their rulers", "freedom"],
};

/** What a culture thinks is important, in words, with the strongest first. */
export function describeValues(values: Culture["values"]): string {
  const strength = (value: number) => Math.abs(value - 0.5);
  return (Object.keys(valueWords) as (keyof Culture["values"])[])
    .filter((name) => strength(values[name]) >= 0.1)
    .sort((a, b) => strength(values[b]) - strength(values[a]))
    .map((name) => valueWords[name][values[name] > 0.5 ? 1 : 0])
    .join(", ");
}

/** Where something is on the axes of a ruleset, such as "lawful good". */
export function describeAlignment(alignment: Alignment, axes: Ruleset["alignment"]): string {
  const words = axes.flatMap(({ id, low, high }) => {
    const place = alignment[id] ?? 0;
    return Math.abs(place) < 1 / 3 ? [] : [place < 0 ? low : high];
  });
  return words.length > 0 ? words.join(" ") : axes.map(({ middle }) => middle)[0]!;
}

/** What sets someone apart, in words. It is empty for someone who is usual in every way. */
export function describeTraits(traits: Person["traits"]): string {
  return (Object.keys(traitWords) as (keyof Person["traits"])[])
    .filter((trait) => Math.abs(traits[trait] - 0.5) >= 0.17)
    .sort((a, b) => Math.abs(traits[b] - 0.5) - Math.abs(traits[a] - 0.5))
    .map((trait) => {
      const strength = Math.abs(traits[trait] - 0.5) >= 0.33 ? "very " : "";
      const word = traitWords[trait][traits[trait] > 0.5 ? 1 : 0];
      // "Very" only fits before a simple word.
      return word.includes(" ") ? word : strength + word;
    })
    .join(", ");
}

/** Loads of all goods that a trade route carried in a year, taken from the next saved year. */
export function trafficIn({ traffic }: TradeLeg, year: number, period: number): number {
  const saved = traffic.find((saved) => saved.year >= year);
  if (!saved || saved.year - year >= period) return 0;
  return Object.values(saved.goods).reduce((sum, loads) => sum + loads, 0);
}

export function isInUse({ built, abandoned }: Road, year: number): boolean {
  return built <= year && (abandoned === undefined || abandoned > year);
}

/** The radius of a settlement on the screen, in pixels, when the whole world is shown. */
export function radiusOf(people: number): number {
  return people === 0 ? 2.5 : 2 + Math.sqrt(people) * 0.16;
}

/** The settlement or ruin at a place on the map, if one is near enough. */
export function findTown(
  { settlements }: History,
  year: number,
  { x, y }: { x: number; y: number },
  metresPerPixel: number,
): Settlement | undefined {
  let best: Settlement | undefined;
  let nearest = Infinity;
  for (const settlement of settlements) {
    const people = populationIn(settlement, year);
    if (people === 0 && !isRuin(settlement, year)) continue;
    const pixels = Math.hypot(settlement.x - x, settlement.y - y) / metresPerPixel;
    const beyond = pixels - radiusOf(people);
    // People are chosen before ruins when both are close.
    const felt = beyond + (people > 0 ? 0 : 2);
    if (beyond <= 10 && felt < nearest) {
      nearest = felt;
      best = settlement;
    }
  }
  return best;
}

/** Whether a site is there in a year. Some are built on or used again. */
export function isThere({ built, ended }: Site, year: number): boolean {
  return built.year <= year && !(ended && ended.year <= year);
}

/** Whether something has moved into a site by a year, and is still there. */
export function hasLair({ lair }: Site, year: number): boolean {
  return lair !== undefined && lair.since.year <= year && !(lair.until && lair.until.year <= year);
}

/** Whether everybody has heard of a site by a year. */
export function isLegend({ legend }: Site, year: number): boolean {
  return legend !== undefined && legend.since.year <= year;
}

/** The site at a place on the map, if one that was already there is near enough. */
export function findSite(
  { sites, ancientSites }: History,
  year: number,
  { x, y }: { x: number; y: number },
  metresPerPixel: number,
): Site | AncientSite | undefined {
  const distance = (site: Site | AncientSite) =>
    Math.hypot(site.x - x, site.y - y) / metresPerPixel;
  // The page of a ruin links to its site.
  const shown = sites.filter((site) => site.purpose !== "ruin" && isThere(site, year));
  return [...shown, ...ancientSites.filter(({ built }) => built.year <= year)]
    .filter((site) => distance(site) <= 8)
    .sort((a, b) => distance(a) - distance(b))[0];
}

/** Colours of events, on the map and in the list. */
export const eventColours: Record<string, string> = {
  arrival: "#7b56c4",
  founding: "#2e8b57",
  "failed-harvest": "#c98a1b",
  famine: "#b3262e",
  discovery: "#1f7f96",
  construction: "#8a5a34",
  invention: "#c2378e",
  adoption: "#d684b8",
  loss: "#4b4f78",
  abandonment: "#6d7276",
  "realm-founding": "#1d4fa3",
  joining: "#5f8fd6",
  split: "#c4572e",
  collapse: "#8f1d1d",
  union: "#4a7fd0",
  "border-dispute": "#d9772b",
  alliance: "#3a9a6a",
  "alliance-end": "#8b8f57",
  tribute: "#8a7a2a",
  "tribute-refused": "#b5533c",
  "tribute-end": "#9a8f60",
  war: "#8c1c1c",
  "war-joined": "#a8483f",
  "alliance-broken": "#7d3f5e",
  "turn-of-fortune": "#c98a1b",
  battle: "#c0392b",
  siege: "#a93226",
  "heroic-deed": "#d4a017",
  conquest: "#6e2c5f",
  plunder: "#8e4a1f",
  peace: "#4f9d8f",
  "capital-move": "#3d6b8f",
  "realm-end": "#2b2f36",
  succession: "#a07818",
  birth: "#86a83c",
  death: "#7a6a74",
  marriage: "#d0608a",
  appointment: "#6a7f3a",
  making: "#b8862b",
  inheritance: "#9c8a5a",
  capture: "#a35a2a",
  "artifact-loss": "#5c6470",
  burial: "#5a5148",
  "tomb-building": "#74685a",
  haunting: "#6a3fb5",
  "monument-building": "#8f8a78",
  "shrine-building": "#2f7f86",
  "mine-opening": "#6b5a52",
  "road-loss": "#a88a5c",
  lair: "#b3262e",
  "organisation-founding": "#2f7f86",
  writing: "#4a6b8a",
  "culture-split": "#a0522d",
  "culture-mixing": "#5a8f3c",
  "culture-change": "#b07aa1",
  "culture-end": "#54484a",
  prophecy: "#d98e04",
  schism: "#b5475d",
  conversion: "#7c6fb0",
  persecution: "#8c2f39",
  "religion-end": "#4d4a5c",
  renaming: "#c08a2e",
  disaster: "#d2521c",
  epidemic: "#7a8b1f",
  "mine-exhausted": "#6b5a52",
  "new-vein": "#a8752a",
  "forest-cleared": "#9a8a4a",
  "forest-return": "#3f7d4e",
  ancient: "#8a6d1f",
  "ancient-site-found": "#c8860d",
  special: "#7a1fa2",
};

export interface EventFilter {
  /** Any type if it is empty. */
  type: string;
  region: string;
  significance: number;
  /** Nothing after this year. */
  until: number;
}

/** The events that match, with the latest first. */
export function filterEvents(events: readonly HistoryEvent[], filter: EventFilter): HistoryEvent[] {
  const found: HistoryEvent[] = [];
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.date.year > filter.until) continue;
    if (filter.type !== "" && event.type !== filter.type) continue;
    if (filter.region !== "" && event.place.region !== filter.region) continue;
    if (event.significance >= filter.significance) found.push(event);
  }
  return found;
}

/** A short factual label, such as "Founding of Harrowford by humans". */
export function describeEvent(event: HistoryEvent, names: Names): string {
  const { type, peoples, outcome, place, participants } = event;
  const who = peoples.map((id) => id.replaceAll("-", " "));
  const by = who.length > 0 ? ` by ${who[0]}` : "";
  const nameOf = (id: string | undefined, unnamed: string) => names.get(id ?? "") ?? unnamed;
  const settlement = nameOf(place.settlement, "a settlement");
  const region = names.get(place.region ?? "");
  const where = region === undefined ? "" : ` in ${region}`;
  const nameIn = (role: string, unnamed: string) =>
    nameOf(participants.find((other) => other.role === role)?.id, unnamed);
  const realms = participants
    .filter(({ role }) => role === "realm")
    .map(({ id }) => `the ${nameOf(id, "realm")}`);
  const [first = "the realm", second = "another realm"] = realms;
  switch (type) {
    case "split":
      return `${toSubject(nameIn("realm", "realm"), "breaks", "break")} away from the ${nameIn("parent", "realm")}`;
    case "collapse":
      return `${toSubject(nameIn("realm", "realm"), "falls", "fall")} apart`;
    case "union":
      return `${toSubject(nameIn("realm", "realm"), "becomes", "become")} part of the ${nameIn("successor", "realm")}`;
    case "border-dispute":
      return `Border dispute between ${first} and ${second}`;
    case "alliance":
      return `Alliance between ${first} and ${second}`;
    case "alliance-end":
      return `End of the alliance between ${first} and ${second}`;
    case "tribute":
      return `${toSubject(first.slice(4), "begins", "begin")} to pay tribute to ${second}`;
    case "tribute-refused":
      return `${toSubject(first.slice(4), "refuses", "refuse")} to pay tribute to ${second}`;
    case "tribute-end":
      return `${toSubject(first.slice(4), "stops", "stop")} paying tribute to ${second}`;
    case "war":
      return `${toSubject(nameIn("attacker", "realm"), "goes", "go")} to war with the ${nameIn("defender", "realm")}`;
    case "war-joined":
      return `${toSubject(nameIn("realm", "realm"), "joins", "join")} the war of the ${nameIn("ally", "realm")}`;
    case "alliance-broken":
      return `${toSubject(nameIn("realm", "realm"), "does", "do")} not come to the help of the ${nameIn("ally", "realm")}`;
    case "turn-of-fortune":
      return describeTurn(
        String(outcome["how"]),
        `the ${nameIn("favoured", "realm")}`,
        `the ${nameIn("unlucky", "realm")}`,
      );
    case "battle":
      return `Battle${where}`;
    case "siege":
      return `Siege of ${settlement}`;
    case "heroic-deed":
      return `${nameIn("hero", "Someone")} becomes famous in battle`;
    case "conquest":
      return `${toSubject(nameIn("realm", "realm"), "takes", "take")} ${settlement} from the ${nameIn("former-realm", "realm")}`;
    case "plunder":
      return `${toSubject(nameIn("attacker", "realm"), "plunders", "plunder")} ${settlement}`;
    case "peace":
      return `End of the ${nameIn("war", "war")}`;
    case "realm-founding":
      return `${nameIn("founder", "Someone")} founds the ${nameIn("realm", "realm")}`;
    case "realm-end":
      return `End of the ${nameIn("realm", "realm")}`;
    case "joining":
      return `${settlement} joins the ${nameIn("realm", "realm")}`;
    case "capital-move":
      return `${settlement} becomes the capital of the ${nameIn("realm", "realm")}`;
    case "succession":
      return `${nameIn("ruler", "Someone")} comes to power in the ${nameIn("realm", "realm")}`;
    case "marriage": {
      const [one, other] = participants.filter(({ role }) => role === "spouse");
      return `${nameOf(one?.id, "Someone")} marries ${nameOf(other?.id, "someone")}`;
    }
    case "appointment":
      return `${nameIn("general", "Someone")} leads the army of the ${nameIn("realm", "realm")}`;
    case "making":
      return `${nameIn("maker", "Someone")} makes ${nameIn("artifact", "something")} for ${nameIn("owner", "someone")}`;
    case "inheritance":
      return `${nameIn("owner", "Someone")} inherits ${nameIn("artifact", "something")}`;
    case "capture":
      return `${nameIn("owner", "Someone")} takes ${nameIn("artifact", "something")} from ${nameIn("former-owner", "someone")}`;
    case "artifact-loss":
      return `${nameIn("artifact", "Something")} is lost`;
    case "burial": {
      const [artifact] = participants.filter(({ role }) => role === "artifact");
      const more = artifact ? ` with ${nameOf(artifact.id, "something")}` : "";
      return `Burial of ${nameIn("person", "someone")}${more}`;
    }
    case "tomb-building":
      return `${nameIn("site", "A tomb")} is built`;
    case "monument-building":
      return `${nameIn("site", "A monument")} is built`;
    case "shrine-building":
      return `${nameIn("site", "A shrine")} is built`;
    case "mine-opening":
      return `${nameIn("site", "A mine")} is opened`;
    case "road-loss":
      return `${nameIn("site", "A road")} is no longer used`;
    case "lair":
      return `${toSentence(outcome["kind"])} move into ${nameIn("site", "an empty place")}`;
    case "quarrel":
    case "crime":
    case "secret":
      return `${toSentence(outcome["story"])} in ${nameIn("settlement", "a settlement")}`;
    case "haunting":
      return `${nameIn("person", "Someone")} begins to haunt their tomb`;
    case "organisation-founding":
      return `Founding of ${nameIn("organisation", "an organisation")}`;
    case "writing":
      return `${nameIn("author", "Someone")} write ${nameIn("account", "a book")}`;
    case "culture-split":
      return `${nameIn("culture", "Some people")} part from ${nameIn("parent", "the others")}`;
    case "culture-mixing": {
      const [one, other] = participants.filter(({ role }) => role === "parent");
      return `${nameOf(one?.id, "One culture")} and ${nameOf(other?.id, "another")} become ${nameIn("culture", "one")}`;
    }
    case "culture-change":
      return `${settlement} takes up the ways of ${nameIn("culture", "others")}`;
    case "renaming":
      return `${settlement} gets a new name`;
    case "culture-end":
      return `Nobody follows the ways of ${nameIn("culture", "a culture")} any more`;
    case "prophecy":
      return `${nameIn("founder", "Someone")} founds the ${nameIn("religion", "religion")} in ${settlement}`;
    case "schism":
      return `The ${nameIn("religion", "religion")} parts from the ${nameIn("parent", "others")}`;
    case "conversion":
      return `${settlement} takes up the ${nameIn("religion", "religion")}`;
    case "persecution":
      return `${nameIn("ruler", "Someone")} persecutes the ${nameIn("former-religion", "religion")} in ${settlement}`;
    case "religion-end":
      return `Nobody follows the ${nameIn("religion", "religion")} any more`;
    case "disaster":
      return `${toSentence(String(outcome["kind"]))}${place.settlement ? ` in ${settlement}` : where}`;
    case "epidemic": {
      const name = toSentence(String(outcome["kind"]));
      return Number(outcome["settlements"]) > 1
        ? `${name} spreads from ${settlement}`
        : `${name} in ${settlement}`;
    }
    case "mine-exhausted":
      return `The ${toWords(outcome["empty"])} mine of ${nameIn("settlement", "a settlement")} is empty`;
    case "new-vein":
      return `People find more ${toWords(outcome["found"])} in an old mine${where}`;
    case "forest-cleared":
      return `Most of the forest${where} is gone`;
    case "forest-return":
      return `The forest${where} has grown back`;
    case "ancient":
      return "Something that nobody remembers";
    case "special": {
      const what = toSentence(toWords(outcome["special"]));
      const who = ["returned", "settlement", "ancient-site", "realm"].find((role) =>
        participants.some((other) => other.role === role && names.get(other.id) !== undefined),
      );
      return who === undefined ? what : `${what} (${nameIn(who, "")})`;
    }
    case "ancient-site-found":
      return `${nameIn("culture", "People")} find ${nameIn("ancient-site", "an ancient site")}`;
    case "birth":
      return `Birth of ${nameIn("child", "someone")}`;
    case "death":
      return `Death of ${nameIn("person", "someone")}`;
    case "arrival":
      return `Arrival of the first ${who[0]}${where}`;
    case "failed-harvest":
      return `Failed harvest${where}`;
    case "famine":
      return `Famine${where}`;
    case "founding": {
      const ruin = participants.find(({ role }) => role === "ruin");
      const on = ruin ? ` on the ruins of ${nameOf(ruin.id, "an older one")}` : "";
      return `Founding of ${settlement}${by}${on}`;
    }
    case "invention":
    case "adoption":
    case "loss": {
      const what = toSentence(participants.find(({ role }) => role === "knowledge")!.id);
      if (type === "loss") return `${what} forgotten${where}`;
      return `${what} ${type === "invention" ? "begins" : "becomes common"}${where}`;
    }
    case "discovery":
      return `Discovery of ${toWords(outcome["found"])}${where}`;
    case "construction":
      return `${toSentence(String(outcome["built"]))} built in ${settlement}`;
    case "abandonment":
      if (outcome["reason"] === "destroyed") {
        return `${settlement} is destroyed by the ${nameIn("destroyer", "enemy")}`;
      }
      return `End of ${settlement}${outcome["reason"] === "hunger" ? " by hunger" : ""}`;
    default:
      return toSentence(type);
  }
}

/** What let the weaker side win a battle. */
function describeTurn(how: string, favoured: string, unlucky: string): string {
  switch (how) {
    case "surprise":
      return `A surprise attack helps ${favoured}`;
    case "storm":
      return `A storm helps ${favoured}`;
    case "sickness":
      return `Sickness spreads in the army of ${unlucky}`;
    case "last-stand":
      return `A desperate last stand helps ${favoured}`;
    case "overconfidence":
      return `The army of ${unlucky} is too sure of itself`;
    case "quarrel":
      return `Allies of ${unlucky} quarrel before a battle`;
    default:
      return `Luck helps ${favoured}`;
  }
}

const reasons: Record<string, string> = {
  "no-work": "too little work",
  hunger: "too little food",
  "no-ore": "the mine was empty",
  disease: "a disease killed too many",
  disaster: "a disaster killed too many",
  "no-use": "nobody had a use for it",
  "too-few-people": "too few people were left",
  "old-age": "old age",
  deserted: "nobody was left",
  eldest: "next in line",
  chosen: "chosen by the family",
  "new-family": "the first of a new family",
  family: "one of the ruling family",
  merit: "chosen for skill",
  agreement: "by agreement",
  rebellion: "by rebellion",
  collapse: "as the realm fell apart",
  return: "came back from the dead",
  undone: "what kept them alive was undone",
  submission: "it had long paid tribute",
  distance: "too far from the capital",
  strangers: "ruled by people with other ways",
  "other-ruler": "they had long been ruled by others",
  "no-ruler": "they had long lived by themselves",
  "shared-land": "they had long lived together",
  rulers: "as their rulers do",
  neighbours: "as the people around them do",
  court: "as the court does",
  belief: "ruled by people with another religion",
  persecution: "persecuted for their religion",
  schism: "over what to believe",
  "child-ruler": "ruled by a child",
  "poor-ruler": "badly ruled",
  size: "the realm grew too large",
  succession: "a new ruler",
  inheritance: "both had the same heir",
  conquest: "to win back what was taken",
  border: "over a border",
  misrule: "for old wrongs",
  tribute: "to be free of tribute",
  "refused-tribute": "over tribute that was refused",
  "passed-over": "for a throne",
  invasion: "in revenge for an attack",
  betrayal: "in revenge for a betrayal",
  plunder: "in revenge for a plundered settlement",
  destruction: "in revenge for a destroyed settlement",
  riches: "for what lies in the ground",
  fame: "already famous",
  battle: "in battle",
  executed: "put to death by the enemy",
  conquered: "conquered",
  "first-in": "first into the settlement",
  "held-the-gate": "held the gate",
  "held-the-line": "held the line",
  "broke-the-line": "broke the enemy's line",
  "killed-the-commander": "killed the enemy's commander",
  "common-threat": "against a common threat",
  trade: "for trade",
};

const wrongs: Record<Grievance["reason"], string> = {
  border: "a border",
  rebellion: "a rebellion",
  misrule: "bad rule",
  tribute: "having to pay tribute",
  "refused-tribute": "tribute that was refused",
  invasion: "an attack",
  betrayal: "a betrayal",
  conquest: "land that was taken",
  plunder: "a plundered settlement",
  destruction: "a settlement that was destroyed",
  "passed-over": "an heir who was passed over",
  persecution: "the persecution of those with the same religion",
  schism: "what to believe",
};

/** What a grievance is about, in words. */
export function describeWrong({ reason }: Grievance): string {
  return wrongs[reason];
}

const eraColours: Record<Era["kind"], string> = {
  settling: "#c9b27a",
  growth: "#7fb069",
  "great-power": "#5b6fb5",
  strife: "#c4572e",
  peace: "#8fc1b5",
  dying: "#4b4f58",
  balance: "#b9b4a7",
};

/** The colour of an era on the timeline. */
export function colourOf({ kind }: Era): string {
  return eraColours[kind];
}

/** What an era is known for. */
export function describeEra({ kind, realm }: Era, { names }: Pick<History, "names">): string {
  const labels: Record<Era["kind"], string> = {
    settling: "People settle the land",
    growth: "A time of growth",
    "great-power": `${toSentence(toSubject(names.get(realm ?? "") ?? "a realm", "is", "are"))} the great power`,
    strife: "A time of wars",
    peace: "A time of peace",
    dying: "Hunger and disease",
    balance: "Many realms, and none above the others",
  };
  return labels[kind];
}

/** What came of an event, as a list of short facts. */
export function describeOutcome({ type, outcome }: HistoryEvent): string {
  // Its label says it all.
  if (["discovery", "turn-of-fortune", "ancient", "special", "lair", "road-loss"].includes(type))
    return "";
  if (["quarrel", "crime", "secret"].includes(type)) return toWords(outcome["what"]);
  if (type === "ancient-site-found") return `ancient ${toWords(outcome["found"])}`;
  if (type === "alliance" && outcome["reason"] === "family") return "between related families";
  const count = (name: string) => Number(outcome[name] ?? 0).toLocaleString("en-GB");
  if (type === "battle" || type === "siege") {
    const isWon = outcome["winner"] === "attackers";
    return `${isWon ? "the attackers win" : "the defenders win"}${outcome["odds"] === "against" ? " against the odds" : ""}, ${count("attackers")} against ${count("defenders")}, ${count("attackers-lost")} and ${count("defenders-lost")} die`;
  }
  if (type === "disaster" || type === "epidemic") {
    const parts = [outcome["deaths"] ? `${count("deaths")} died` : "nobody died"];
    if (outcome["damaged"]) parts.push(`${describeCount(outcome["damaged"], "building")} damaged`);
    if (type === "epidemic")
      parts.push(`in ${describeCount(outcome["settlements"], "settlement")}`);
    return parts.join(", ");
  }
  if (type === "death") {
    const how = String(outcome["reason"]);
    const age = `at the age of ${count("age")}`;
    return `${how === "disease" ? "of a disease" : how === "disaster" ? "in a disaster" : (reasons[how] ?? toWords(how))}, ${age}`;
  }
  if (type === "collapse") {
    const why = reasons[String(outcome["reason"])] ?? toWords(outcome["reason"]);
    return `into ${count("parts")} parts after ${describeYears(outcome["years"])}, ${why}`;
  }
  if (type === "mine-exhausted") return `after ${describeYears(outcome["years"])}`;
  if (type === "new-vein") return "";
  if (type === "forest-cleared" || type === "forest-return") {
    return `${count("left")}% of its trees stand`;
  }
  if (type === "peace") {
    const { winner, terms } = outcome;
    const result = winner === "nobody" ? "nobody won" : `won by the ${winner}`;
    return `${result} after ${describeYears(outcome["years"])}, ${count("deaths")} died${terms === "tribute" ? ", and the loser pays tribute" : ""}`;
  }
  if (type === "war" && outcome["reason"] === "hunger") return "driven by hunger";
  if (type === "war" && outcome["reason"] === "rebellion") return "to win back those who rebelled";
  if (type === "making")
    return `${toWords(outcome["made"])}, mainly ${toWords(outcome["material"])}`;
  if (["tomb-building", "monument-building", "shrine-building", "mine-opening"].includes(type)) {
    return toWords(outcome["built"]);
  }
  if (type === "haunting") {
    return toWords(outcome["kind"]);
  }
  if (type === "persecution") {
    const result = outcome["result"] === "converted" ? "give in" : "keep their religion";
    return `${count("people")} people ${result}`;
  }
  if (type === "organisation-founding") return toWords(outcome["kind"]);
  if (type === "burial") return outcome["where"] === "battlefield" ? "where they fell" : "at home";
  if (type === "inheritance") return outcome["by"] === "ruler" ? "there was no heir" : "";
  if (type === "construction") return `mainly ${toWords(outcome["material"])}`;
  return Object.entries(outcome)
    .map(([name, value]) => {
      const amount = typeof value === "number" ? value.toLocaleString("en-GB") : value;
      if (type === "failed-harvest" && name === "harvest") {
        return `${Math.round(Number(value) * 100)}% of the usual harvest`;
      }
      if (name === "age") return `at the age of ${amount}`;
      if (name === "deed") return reasons[String(value)] ?? toWords(value);
      if (name === "by" || name === "how") return reasons[String(value)] ?? toWords(value);
      if (name === "years") return `lasted ${describeYears(value)}`;
      if (name === "peak") return `once had ${amount} people`;
      if (name === "reason") return reasons[String(value)] ?? toWords(value);
      return `${amount} ${name.replaceAll("-", " ")}`;
    })
    .join(", ");
}

function describeCount(count: unknown, name: string): string {
  return `${Number(count).toLocaleString("en-GB")} ${name}${count === 1 ? "" : "s"}`;
}

function describeYears(years: unknown): string {
  return years === 1 ? "1 year" : `${years} years`;
}

/** What a war was about, in words. */
export function describeReason({ reason }: War): string {
  if (reason === "hunger") return "hunger at home";
  if (reason === "riches") return "what lies in the ground";
  return wrongs[reason];
}

export function describeDate({ year, day }: HistoryDate): string {
  if (year < 0) return `${(-year).toLocaleString("en-GB")} years before the history`;
  return `Year ${year}, day ${day}`;
}

function toWords(name: unknown): string {
  return String(name).replaceAll("-", " ");
}

export function toSentence(name: unknown): string {
  return capitalise(toWords(name));
}

/** A realm that does something. Some have names in the plural, such as Halls of Dolgdal. */
function toSubject(name: string, one: string, many: string): string {
  return `The ${name} ${/^\p{L}+s /u.test(name) ? many : one}`;
}

export function capitalise(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}
