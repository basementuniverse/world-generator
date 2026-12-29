import type {
  AncientSite,
  DeepHistory,
  HistoryDate,
  HistoryEvent,
  Magic,
  Power,
  Settings,
  Tale,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { RandomStreams } from "../basics/random.ts";
import type { EventLog } from "../history/event-log.ts";
import type { HistoryMap } from "../history/history-map.ts";
import type { Land } from "../land/land.ts";
import { NAMES } from "./check.ts";
import { createRater, type Rate } from "./spots.ts";

/** Ancient sites are at least this many cells apart, if there is room. */
const APART = 5;

/** Facts from before the simulation, once they have a place in this world. */
export interface Past {
  sites: { record: AncientSite; cell: number }[];
  /** For each people that the file mentions, when it came and which land it looked for. */
  arrivals: ReadonlyMap<string, { year: number; rate: Rate }>;
  magic: Magic[];
  /** Everything that is told, except for how peoples came, which is only known once they do. */
  tales: Tale[];
  tellOf: (people: string, arrival: HistoryEvent) => Tale | undefined;
}

/** A world without a deep history. */
export const noPast: Past = {
  sites: [],
  arrivals: new Map(),
  magic: [],
  tales: [],
  tellOf: () => undefined,
};

type Telling = Pick<DeepHistory["powers"][number], "truth" | "secret" | "myths">;

/** Finds a place in the world for everything in a deep history, and writes its events in the log. */
export function createPast(
  settings: Settings,
  { powers, events, sites, arrivals, magic }: DeepHistory,
  land: Land,
  map: HistoryMap,
  log: EventLog,
  /** Finds or makes the record of a god in the ruleset. */
  findPower: (god: string) => Power,
  streams: RandomStreams,
): Past {
  const { seed } = settings;
  const { columns } = settings.size;
  const rate = createRater(settings, land, map.sites);
  const dry = map.sites.flatMap((site, cell) => (site ? [cell] : []));
  const taken: number[] = [];
  const distance = (a: number, b: number) =>
    Math.max(
      Math.abs((a % columns) - (b % columns)),
      Math.abs(Math.floor(a / columns) - Math.floor(b / columns)),
    );
  /** Chooses one of the cells that fit best. */
  const place = (id: string, where: Rate, isApart: boolean): number => {
    const free = isApart
      ? dry.filter((cell) => taken.every((other) => distance(cell, other) >= APART))
      : dry;
    const usable = (free.length > 0 ? free : dry).map((cell) => ({ cell, value: where(cell) }));
    const best = usable.reduce((most, { value }) => Math.max(most, value), 0);
    const fitting = usable.filter(({ value }) => value === best);
    return streams.open(`deep-history/${id}`).pick(fitting).cell;
  };
  const spotOf = (cell: number) => {
    const { x, y } = map.sites[cell]!;
    return { x, y, region: map.regions[map.region[cell]!]!.id };
  };

  const powerOf = new Map(powers.map(({ god }) => [god, findPower(god)]));
  const powerFor = (god: string) => powerOf.get(god) ?? findPower(god);
  for (const { god, interests, relations } of powers) {
    Object.assign(powerFor(god), {
      interests,
      relations: relations.map(({ to, kind }) => ({ power: powerFor(to).id, kind })),
    });
  }

  const placed = sites.flatMap(({ id, count = { least: 1, most: 1 }, where }) => {
    const number =
      count.least === count.most
        ? count.least
        : streams.open(`deep-history/${id}/count`).integer(count.least, count.most);
    return Array.from({ length: number }, (_, i) => {
      const cell = place(`${id}/${i}`, rate(where), true);
      taken.push(cell);
      return {
        key: id,
        cell,
        id: createId("ancient-site", seed, { site: id, i }),
        isFirst: i === 0,
      };
    });
  });

  const siteById = new Map(sites.map((site) => [site.id, site]));
  const recorded = new Map<string, HistoryEvent>();
  const inOrder = [...events].sort((a, b) => a.year - b.year);
  for (const { id, year, where, gods = [], peoples = [], causes = [] } of inOrder) {
    const involved = placed.filter(({ key }) => {
      const { built, ruined } = siteById.get(key)!;
      return built === id || ruined === id;
    });
    const cell =
      where || !involved[0] ? place(`event/${id}`, rate(where), false) : involved[0].cell;
    const event = log.recall({
      type: "ancient",
      date: { year, day: 0 },
      place: spotOf(cell),
      participants: [
        ...gods.map((god) => ({ id: powerFor(god).id, role: "power" })),
        ...involved.map((site) => ({ id: site.id, role: "ancient-site" })),
      ],
      peoples,
      causes: causes.map((cause) => recorded.get(cause)!.id),
      outcome: { event: id },
      significance: 1,
    });
    recorded.set(id, event);
  }

  /** The first site of each kind, whose name stands for all of them. */
  const firstOf = new Map(
    placed.filter(({ isFirst }) => isFirst).map((site) => [site.key, site.id]),
  );
  const resolve = (text: string) =>
    text.replaceAll(NAMES, (_, name: string) => {
      const site = siteById.get(name);
      if (!site) return `{${powerFor(name).id}}`;
      const id = firstOf.get(name);
      // In this world, there is none of them.
      return id === undefined ? `the ${site.kind.replaceAll("-", " ")}` : `{${id}}`;
    });
  const tell = (
    about: string,
    kind: Tale["kind"],
    { truth, secret = false, myths = [] }: Telling,
    title?: string,
  ): Tale => ({
    id: createId("tale", seed, { about }),
    about,
    kind,
    ...(title !== undefined && { title }),
    truth: resolve(truth),
    secret,
    myths: myths.map(({ people, text }) => ({ people, text: resolve(text) })),
  });

  const tales: Tale[] = [
    ...powers.map((power) => tell(powerFor(power.god).id, "power", power)),
    ...inOrder.map((event) => tell(recorded.get(event.id)!.id, "event", event, event.title)),
  ];
  const records = placed.map(({ key, cell, id, isFirst }) => {
    const site = siteById.get(key)!;
    const { kind, built, ruined, god, features, objects = [] } = site;
    tales.push(tell(id, "site", site));
    const dateOf = (event: string): HistoryDate => recorded.get(event)!.date;
    const { height } = map.sites[cell]!;
    const record: AncientSite = {
      id,
      source: key,
      kind,
      ...spotOf(cell),
      height,
      built: dateOf(built),
      building: recorded.get(built)!.id,
      ...(ruined !== undefined && {
        ruined: dateOf(ruined),
        ruining: recorded.get(ruined)!.id,
      }),
      ...(god !== undefined && { power: powerFor(god).id }),
      features: [...features],
      objects: (isFirst ? objects : []).map((object) => {
        const own = createId("ancient-object", seed, { object: object.id });
        tales.push(tell(own, "object", object));
        const { kind, material } = object;
        return { id: own, kind, ...(material !== undefined && { material }) };
      }),
    };
    return { record, cell };
  });
  const sources = magic.map((source): Magic => {
    const { id: key, peoples = [], gods = [], sites = [], resources = [] } = source;
    const id = createId("magic", seed, { source: key });
    tales.push(tell(id, "magic", source));
    return {
      id,
      source: key,
      peoples: [...peoples],
      powers: gods.map((god) => powerFor(god).id),
      sites: placed.filter((site) => sites.includes(site.key)).map((site) => site.id),
      resources: [...resources],
    };
  });
  const origins = new Map(arrivals.map((arrival) => [arrival.people, arrival]));
  return {
    sites: records,
    arrivals: new Map(
      arrivals.map(({ people, year, where }) => [people, { year, rate: rate(where) }]),
    ),
    magic: sources,
    tales,
    tellOf: (people, arrival) => {
      const origin = origins.get(people);
      return origin && tell(arrival.id, "arrival", origin);
    },
  };
}
