import type {
  HistoryDate,
  HistoryEvent,
  NamedThing,
  Place,
  Road,
  Settlement,
  TradeLeg,
} from "@world-generator/schemas";

/** Everything in a bundle that says what happened, arranged so that it is quick to look up. */
export interface History {
  /** The last year of the history, or 0 if there is none. */
  years: number;
  events: readonly HistoryEvent[];
  eventById: ReadonlyMap<string, HistoryEvent>;
  settlements: readonly Settlement[];
  settlementById: ReadonlyMap<string, Settlement>;
  /** The events that each settlement took part in. */
  eventsOf: ReadonlyMap<string, readonly HistoryEvent[]>;
  roads: readonly Road[];
  routes: readonly TradeLeg[];
  placeById: ReadonlyMap<string, Place>;
  /** The names of settlements, areas, rivers and lakes. Older worlds have none. */
  names: ReadonlyMap<string, string>;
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
): History {
  const eventsOf = new Map<string, HistoryEvent[]>();
  for (const event of events) {
    for (const id of new Set(event.participants.map(({ id }) => id))) {
      const known = eventsOf.get(id);
      if (known) known.push(event);
      else eventsOf.set(id, [event]);
    }
  }
  const byId = <T extends { id: string }>(items: readonly T[]) =>
    new Map(items.map((item) => [item.id, item]));
  return {
    years,
    events,
    eventById: byId(events),
    settlements,
    settlementById: byId(settlements),
    eventsOf,
    roads,
    routes,
    placeById: byId(places),
    names: new Map(names.map(({ id, name }) => [id, name])),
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
export function describeEvent(event: HistoryEvent, names: History["names"]): string {
  const { type, peoples, outcome, place, participants } = event;
  const who = peoples.map((id) => id.replaceAll("-", " "));
  const by = who.length > 0 ? ` by ${who[0]}` : "";
  const nameOf = (id: string | undefined, unnamed: string) => names.get(id ?? "") ?? unnamed;
  const settlement = nameOf(place.settlement, "a settlement");
  const region = names.get(place.region ?? "");
  const where = region === undefined ? "" : ` in ${region}`;
  switch (type) {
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
      return `End of ${settlement}${outcome["reason"] === "hunger" ? " by hunger" : ""}`;
    default:
      return toSentence(type);
  }
}

const reasons: Record<string, string> = {
  "no-work": "too little work",
  hunger: "too little food",
  "no-use": "nobody had a use for it",
  "too-few-people": "too few people were left",
};

/** What came of an event, as a list of short facts. */
export function describeOutcome({ type, outcome }: HistoryEvent): string {
  if (type === "discovery") return "";
  if (type === "construction") return `mainly ${toWords(outcome["material"])}`;
  return Object.entries(outcome)
    .map(([name, value]) => {
      const amount = typeof value === "number" ? value.toLocaleString("en-GB") : value;
      if (type === "failed-harvest" && name === "harvest") {
        return `${Math.round(Number(value) * 100)}% of the usual harvest`;
      }
      if (name === "years") return `lasted ${amount} ${value === 1 ? "year" : "years"}`;
      if (name === "peak") return `once had ${amount} people`;
      if (name === "reason") return reasons[String(value)] ?? toWords(value);
      return `${amount} ${name.replaceAll("-", " ")}`;
    })
    .join(", ");
}

export function describeDate({ year, day }: HistoryDate): string {
  return `Year ${year}, day ${day}`;
}

function toWords(name: unknown): string {
  return String(name).replaceAll("-", " ");
}

function toSentence(name: string): string {
  const words = toWords(name);
  return words.charAt(0).toUpperCase() + words.slice(1);
}
