import type {
  Artifact,
  EventType,
  HistoryDate,
  HistoryEvent,
  Person,
  Ruleset,
  Settlement,
  Site,
  SiteKind,
  SitePurpose,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random, RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import type { Land } from "../land/land.ts";
import { type Spot, Surroundings, type Wish } from "./ground.ts";
import { moveIn } from "./lairs.ts";
import { createLocalEvent } from "./local-event.ts";
import { faithAt, findOccasions, type Occasion, waysAt } from "./occasions.ts";

/** How far each is from what it belongs to, in metres, and on which ground, unless a kind says so. */
const WISHES = {
  tomb: { least: 700, most: 5000, stands: "high" },
  battlefield: { least: 0, most: 4000, stands: "level" },
  siege: { least: 700, most: 3000, stands: "level" },
  monument: { least: 700, most: 4000, stands: "high" },
  shrine: { least: 700, most: 6000, stands: "high" },
  lair: { least: 8000, most: 25_000, stands: "low" },
} as const satisfies Record<string, Wish>;
/** People in a settlement from which its buildings were of medium size, and large. */
const SIZES = { medium: 300, large: 1500 };
/** Farthest that people carry stone for a tomb, in metres. */
const CARRIED = 60_000;

/** The type of the event in which each comes about, if the history has none for it. */
const BUILDING: Partial<Record<SitePurpose, EventType>> = {
  monument: "monument-building",
  shrine: "shrine-building",
  mine: "mine-opening",
  "old-road": "road-loss",
};

/**
 * Finds the places other than settlements that a history left behind: a tomb for every hero who died
 * and for everyone who was buried with an artifact, and whatever else the ruleset has kinds for. They
 * come about one after the other, so an earlier year has the same ones.
 */
export function buildSites(
  seed: string,
  years: number,
  ruleset: Ruleset,
  land: Land,
  history: History,
  streams: RandomStreams,
): { sites: Site[]; events: HistoryEvent[] } {
  const { resources, sites: kinds, dwellers } = ruleset;
  const { events, persons, artifacts, settlements, cultures } = history;
  const surroundings = new Surroundings(land);
  const people = new Map(persons.map((person) => [person.id, person]));
  const relics = new Map(artifacts.map((artifact) => [artifact.id, artifact]));
  const towns = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  const ways = new Map(cultures.map((culture) => [culture.id, culture]));
  const lostAt = groupLost(artifacts);
  const heroes = new Set<string>();
  const result: { sites: Site[]; events: HistoryEvent[] } = { sites: [], events: [] };

  const usedFor = (use: string) =>
    new Set(resources.filter(({ uses }) => uses.includes(use)).map(({ id }) => id));
  const findStuff = (
    { material }: SiteKind,
    town: Settlement | undefined,
    when: { date: HistoryDate; place: { x: number; y: number } },
  ) => (material === undefined ? undefined : findMaterial(land, usedFor(material), town, when));

  const buildTomb = (person: Person, burial: HistoryEvent, grave: readonly Artifact[]) => {
    const { date, outcome, place } = burial;
    const where = outcome["where"] === "battlefield" ? "battlefield" : "home";
    const { graves, style } = ways.get(person.culture)!;
    const kind = kinds.find(({ id }) => id === graves[where])!;
    const id = createId("site", seed, { burial: burial.id });
    const random = streams.open(`legacy/${id}`);
    const wish = { ...WISHES.tomb, ...(kind.stands && { stands: kind.stands }) };
    const spot = surroundings.findSpot(place, wish, random);
    // There is nowhere left to build it.
    if (!spot) return;
    const town = towns.get(place.settlement ?? "");
    const material = findStuff(kind, town, burial);
    const event = createLocalEvent(seed, {
      type: "tomb-building",
      date,
      place: { x: spot.x, y: spot.y, region: spot.region, site: id },
      participants: [
        { id, role: "site" },
        { id: person.id, role: "person" },
        ...grave.map((artifact) => ({ id: artifact.id, role: "artifact" })),
        ...(town ? [{ id: town.id, role: "settlement" }] : []),
      ],
      peoples: [person.people],
      causes: [burial.id],
      outcome: { built: kind.id, style, ...(material && { material: material.resource }) },
      significance: 0.1,
    });
    result.events.push(event);
    result.sites.push({
      id,
      kind: kind.id,
      purpose: "tomb",
      ...spot,
      ground: surroundings.describe(spot, town ?? place, streams.open(`legacy/${id}/ground`)),
      ...(town && { settlement: town.id }),
      built: date,
      building: event.id,
      people: person.people,
      culture: person.culture,
      religion: person.religion,
      style,
      person: person.id,
      ...(material && { material }),
      features: planFeatures(
        kind.features,
        (feature) => createId("feature", seed, { site: id, feature }),
        { grave: [person.id, ...grave.map((artifact) => artifact.id)], lost: [] },
        random,
        streams.open(`legacy/${id}/plan`),
      ),
    });
  };

  /** The last year in which each kind came about, and the settlements that already have one. */
  const last = new Map<string, number>();
  const taken = new Set<string>();

  const buildOther = (occasion: Occasion) => {
    const { purpose, from, because, size, date, place, town, of, ended } = occasion;
    // What was lost in a battle has to be somewhere, however small the battle was.
    const lost = purpose === "battlefield" ? (lostAt.get(keyOf(date, place)) ?? []) : [];
    const isNeeded = lost.length > 0;
    const kind = kinds.find(
      ({ purpose: own, when: { because: reasons, least = 0 } = {} }) =>
        own === purpose && (reasons?.includes(because) ?? true) && (size >= least || isNeeded),
    );
    if (!kind) return;
    const id = createId("site", seed, { purpose, from });
    const random = streams.open(`legacy/${id}`);
    const isChosen = random.chance(kind.chance ?? 1);
    if (!isNeeded) {
      const before = last.get(kind.id) ?? -Infinity;
      if (!isChosen || date.year - before < (kind.apart ?? 0)) return;
      if (!occasion.isFixed && taken.has(`${kind.id} ${town.id}`)) return;
    }
    const spot = findPlace(occasion, kind, random);
    if (!spot) return;
    last.set(kind.id, date.year);
    taken.add(`${kind.id} ${town.id}`);

    const { id: culture, people: folk, style: usual } = ways.get(waysAt(town, date))!;
    // Nobody builds a battlefield or a den.
    const isBuilt = purpose !== "battlefield" && purpose !== "lair";
    const buildings = town.buildings.filter(({ built }) => !isBefore(date, built));
    const style = purpose === "ruin" ? (buildings.at(-1)?.style ?? usual) : usual;
    const material = findStuff(kind, town, { date, place: spot });
    const ground = streams.open(`legacy/${id}/ground`);
    const site: Site = {
      id,
      kind: kind.id,
      purpose,
      ...(of !== undefined && { of }),
      ...spot,
      ground: surroundings.describe(spot, town, ground),
      settlement: town.id,
      built: date,
      building: "",
      ...(ended && { ended }),
      people: folk,
      culture,
      ...(isBuilt && { religion: occasion.religion ?? faithAt(town, date), style }),
      ...(material && { material }),
      features: [
        ...(kind.ruined
          ? buildings.map(({ kind: feature }) => ({
              id: createId("feature", seed, { site: id, building: feature }),
              kind: feature,
              holds: [],
              place: "open" as const,
              size: sizeFor(town.peak.population),
              count: 1,
            }))
          : []),
        ...planFeatures(
          kind.features,
          (feature) => createId("feature", seed, { site: id, feature }),
          { grave: [], lost },
          random,
          streams.open(`legacy/${id}/plan`),
        ),
      ],
    };
    let event = occasion.event;
    if (purpose === "lair") {
      const able = dwellers.filter((own) => own.in.includes(kind.id));
      const dweller = random.pickWeighted(able, ({ chance }) => chance);
      event = moveIn(seed, site, dweller, date, occasion.causes, random);
      result.events.push(event);
    } else if (!event) {
      event = createLocalEvent(seed, {
        type: BUILDING[purpose]!,
        date,
        place: { x: spot.x, y: spot.y, region: spot.region, site: id },
        participants: [
          { id, role: "site" },
          { id: town.id, role: "settlement" },
          ...(of !== undefined && of !== town.id && purpose !== "mine"
            ? [{ id: of, role: "subject" }]
            : []),
        ],
        peoples: [folk],
        causes: occasion.causes,
        outcome: { built: kind.id, reason: because },
        significance: 0.1,
      });
      result.events.push(event);
    }
    site.building = event.id;
    result.sites.push(site);
  };

  const findPlace = (
    { purpose, because, place, isFixed }: Occasion,
    { stands }: SiteKind,
    random: Random,
  ): Spot | undefined => {
    if (isFixed) {
      if (!surroundings.isDry(place)) return undefined;
      surroundings.take(place);
      return surroundings.spotAt(place);
    }
    const wish = WISHES[because === "siege" ? "siege" : (purpose as keyof typeof WISHES)];
    return surroundings.findSpot(place, { ...wish, ...(stands && { stands }) }, random);
  };

  const others = findOccasions(years, ruleset, history, streams);
  let next = 0;
  for (const event of events) {
    const { type, date, participants } = event;
    for (; next < others.length && isBefore(others[next]!.date, date); next++) {
      buildOther(others[next]!);
    }
    if (type === "heroic-deed") {
      heroes.add(participants.find(({ role }) => role === "hero")!.id);
    }
    if (type !== "burial") continue;
    const person = people.get(participants.find(({ role }) => role === "person")!.id)!;
    const grave = participants
      .filter(({ role }) => role === "artifact")
      .map(({ id }) => relics.get(id)!);
    if (heroes.has(person.id) || grave.length > 0) buildTomb(person, event, grave);
  }
  for (; next < others.length; next++) buildOther(others[next]!);
  return result;
}

/** The artifacts that were lost, by when and where. */
function groupLost(artifacts: readonly Artifact[]): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const { id, whereabouts } of artifacts) {
    const { state, since, place } = whereabouts;
    if (state !== "lost" || !place) continue;
    const key = keyOf(since, place);
    result.set(key, [...(result.get(key) ?? []), id]);
  }
  return result;
}

function keyOf({ year, day }: HistoryDate, { x, y }: { x: number; y: number }): string {
  return [year, day, x, y].join();
}

function sizeFor(people: number): Site["features"][number]["size"] {
  if (people < SIZES.medium) return "small";
  return people < SIZES.large ? "medium" : "large";
}

/**
 * Chooses the features of a site, and says how they belong together and how those that do something
 * work. `luck` decides which are there.
 */
function planFeatures(
  kinds: SiteKind["features"],
  idOf: (feature: string) => string,
  { grave, lost }: { grave: readonly string[]; lost: readonly string[] },
  luck: Random,
  random: Random,
): Site["features"] {
  const choose = <T extends { weight: number; strength: { least: number; most: number } }>(
    options: readonly T[],
  ) => {
    const { weight: _, strength, ...found } = random.pickWeighted(options, ({ weight }) => weight);
    const { least, most } = strength;
    return { ...found, strength: Math.round(random.range(least, most) * 100) / 100 };
  };
  /** The last feature on the way to the innermost one so far. */
  let last: SiteKind["features"][number] | undefined;
  const chosen = kinds.filter(({ chance }) => luck.chance(chance));
  return chosen.map((kind) => {
    const { id, holdsGrave, holdsLost, place, size, count, trap } = kind;
    const from = place === "open" ? undefined : last;
    const closed = (place === "way" ? from?.hides : undefined) ?? kind.closed;
    if (place === "way") last = kind;
    return {
      id: idOf(id),
      kind: id,
      holds: holdsGrave ? [...grave] : holdsLost ? [...lost] : [],
      place,
      ...(from && { from: idOf(from.id) }),
      size,
      count: count ? random.integer(count.least, count.most) : 1,
      ...(closed && { closed: choose(closed) }),
      ...(trap && { trap: choose(trap) }),
    };
  });
}

/**
 * What a site is built of: what the settlement last built with, if that is good enough, or else the
 * best that can be found not too far away. If there is nothing, it is whatever the settlement uses.
 */
function findMaterial(
  { covers }: Land,
  usable: ReadonlySet<string>,
  town: Settlement | undefined,
  { date, place }: { date: HistoryDate; place: { x: number; y: number } },
): Site["material"] | undefined {
  const known = (town?.buildings ?? []).filter(({ built }) => !isBefore(date, built));
  const last = known.findLast(({ material }) => usable.has(material));
  if (last) return { resource: last.material, ...(last.from !== undefined && { from: last.from }) };
  let resource: string | undefined;
  let most = 0;
  for (const { info, values } of covers) {
    const id = info.layer.slice("resource-".length);
    if (!usable.has(id)) continue;
    const { columns, rows, spacing } = info;
    const reach = Math.ceil(CARRIED / spacing);
    const column = Math.floor(place.x / spacing);
    const row = Math.floor(place.y / spacing);
    for (let r = Math.max(0, row - reach); r <= Math.min(rows - 1, row + reach); r++) {
      for (let c = Math.max(0, column - reach); c <= Math.min(columns - 1, column + reach); c++) {
        const across = (c - column) * spacing;
        const down = (r - row) * spacing;
        const near = 1 - Math.sqrt(across * across + down * down) / CARRIED;
        const value = near * values[r * columns + c]!;
        if (value <= most) continue;
        most = value;
        resource = id;
      }
    }
  }
  if (resource !== undefined) return { resource };
  const usual = known[known.length - 1];
  return (
    usual && { resource: usual.material, ...(usual.from !== undefined && { from: usual.from }) }
  );
}
