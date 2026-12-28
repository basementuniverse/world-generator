import type {
  Artifact,
  HistoryEvent,
  Person,
  Ruleset,
  Settlement,
  Site,
  SiteKind,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random, RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import type { Land } from "../land/land.ts";
import { createLocalEvent } from "./local-event.ts";

/** How far a tomb is from the settlement or battlefield that it belongs to, in metres. */
const AWAY = { least: 700, most: 5000 };
/** Fewest metres between two tombs, so that a game can bring them closer together. */
const APART = 2000;
/** Metres around a place that it is compared with, because a tomb should be seen from afar. */
const VIEW = 1500;
/** How much of that is chance, in metres of height. */
const TASTE = 40;

/** Farthest that people carry stone for a tomb, in metres. */
const CARRIED = 60_000;

/** Builds a tomb for every hero who died, and for everyone who was buried with an artifact. */
export function buildTombs(
  seed: string,
  { resources, sites: kinds }: Ruleset,
  land: Land,
  { events, persons, artifacts, settlements, cultures }: History,
  streams: RandomStreams,
): { sites: Site[]; events: HistoryEvent[] } {
  const people = new Map(persons.map((person) => [person.id, person]));
  const relics = new Map(artifacts.map((artifact) => [artifact.id, artifact]));
  const towns = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  const ways = new Map(cultures.map((culture) => [culture.id, culture]));
  const heroes = new Set<string>();
  const used: { x: number; y: number }[] = [];
  const result: { sites: Site[]; events: HistoryEvent[] } = { sites: [], events: [] };

  const usedFor = (use: string) =>
    new Set(resources.filter(({ uses }) => uses.includes(use)).map(({ id }) => id));

  const build = (person: Person, burial: HistoryEvent, grave: readonly Artifact[]) => {
    const { date, outcome, place } = burial;
    const where = outcome["where"] === "battlefield" ? "battlefield" : "home";
    const { graves, style } = ways.get(person.culture)!;
    const kind = kinds.find(({ id }) => id === graves[where])!;
    const id = createId("site", seed, { burial: burial.id });
    const random = streams.open(`legacy/${id}`);
    const spot = findSpot(land, place, used, random);
    // There is nowhere left to build it.
    if (!spot) return;
    used.push(spot);
    const position = spot;
    const town = towns.get(place.settlement ?? "");
    const material =
      kind.material === undefined
        ? undefined
        : findMaterial(land, usedFor(kind.material), town, burial);
    const participants = [
      { id, role: "site" },
      { id: person.id, role: "person" },
      ...grave.map((artifact) => ({ id: artifact.id, role: "artifact" })),
      ...(town ? [{ id: town.id, role: "settlement" }] : []),
    ];
    const event = createLocalEvent(seed, {
      type: "tomb-building",
      date,
      place: { x: position.x, y: position.y, region: position.region, site: id },
      participants,
      peoples: [person.people],
      causes: [burial.id],
      outcome: { built: kind.id, style, ...(material && { material: material.resource }) },
      significance: 0.1,
    });
    const features = planFeatures(
      kind.features.filter(({ chance }) => random.chance(chance)),
      (feature) => createId("feature", seed, { site: id, feature }),
      [person.id, ...grave.map((artifact) => artifact.id)],
      streams.open(`legacy/${id}/plan`),
    );
    result.events.push(event);
    result.sites.push({
      id,
      kind: kind.id,
      ...position,
      ...(town && { settlement: town.id }),
      built: date,
      building: event.id,
      people: person.people,
      culture: person.culture,
      religion: person.religion,
      style,
      person: person.id,
      ...(material && { material }),
      features,
    });
  };

  for (const event of events) {
    const { type, participants } = event;
    if (type === "heroic-deed") {
      heroes.add(participants.find(({ role }) => role === "hero")!.id);
    }
    if (type !== "burial") continue;
    const person = people.get(participants.find(({ role }) => role === "person")!.id)!;
    const grave = participants
      .filter(({ role }) => role === "artifact")
      .map(({ id }) => relics.get(id)!);
    if (heroes.has(person.id) || grave.length > 0) build(person, event, grave);
  }
  return result;
}

/** Says how the features of a tomb belong together, and how those that do something work. */
function planFeatures(
  kinds: SiteKind["features"],
  idOf: (feature: string) => string,
  grave: readonly string[],
  random: Random,
): Site["features"] {
  const choose = <T extends { weight: number; strength: { least: number; most: number } }>(
    options: readonly T[],
  ) => {
    const { weight: _, strength, ...chosen } = random.pickWeighted(options, ({ weight }) => weight);
    const { least, most } = strength;
    return { ...chosen, strength: Math.round(random.range(least, most) * 100) / 100 };
  };
  /** The last feature on the way to the grave so far. */
  let last: SiteKind["features"][number] | undefined;
  return kinds.map((kind) => {
    const { id, holdsGrave, place, size, count, trap } = kind;
    const from = last;
    const closed = (place === "way" ? from?.hides : undefined) ?? kind.closed;
    if (place === "way") last = kind;
    return {
      id: idOf(id),
      kind: id,
      holds: holdsGrave ? [...grave] : [],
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
 * What a tomb is built of: what the settlement last built with, if that is good enough, or else the
 * best that can be found not too far away. If there is nothing, it is whatever the settlement uses.
 */
function findMaterial(
  { covers }: Land,
  usable: ReadonlySet<string>,
  town: Settlement | undefined,
  { date, place }: HistoryEvent,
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

/** Finds a high place on dry land near another, where nothing else stands. */
function findSpot(
  { height, isLake, areaMaps, areas }: Land,
  { x, y }: { x: number; y: number },
  used: readonly { x: number; y: number }[],
  random: Random,
) {
  const { columns, rows, spacing } = height.info;
  const { values } = height;
  const isDry = (sample: number) =>
    values[sample]! > 0 && areaMaps.region.values[sample]! > 0 && isLake[sample] === 0;
  const isFree = (c: number, r: number) =>
    used.every((other) => {
      const across = (c + 0.5) * spacing - other.x;
      const down = (r + 0.5) * spacing - other.y;
      return across * across + down * down >= APART * APART;
    });
  const column = Math.floor(x / spacing);
  const row = Math.floor(y / spacing);
  const view = Math.max(1, Math.round(VIEW / spacing));
  /** Metres that a place rises above those around it. */
  const riseOf = (c: number, r: number) => {
    let sum = 0;
    let count = 0;
    for (let down = -view; down <= view; down += view) {
      for (let across = -view; across <= view; across += view) {
        const [other, line] = [c + across, r + down];
        if (other < 0 || line < 0 || other >= columns || line >= rows) continue;
        // The bottom of the sea cannot be seen, so a low shore does not count as high.
        sum += Math.max(0, values[line * columns + other]!);
        count++;
      }
    }
    return values[r * columns + c]! - sum / count;
  };
  // On an island or a narrow coast, it has to be farther away.
  for (let most = Math.max(AWAY.most, spacing * 1.5); most <= AWAY.most * 8; most *= 2) {
    const reach = Math.ceil(most / spacing);
    let best = -1;
    let highest = -Infinity;
    for (let r = Math.max(0, row - reach); r <= Math.min(rows - 1, row + reach); r++) {
      for (let c = Math.max(0, column - reach); c <= Math.min(columns - 1, column + reach); c++) {
        const across = (c + 0.5) * spacing - x;
        const down = (r + 0.5) * spacing - y;
        const distance = Math.sqrt(across * across + down * down);
        const sample = r * columns + c;
        if (distance < AWAY.least || distance > most) continue;
        if (!isDry(sample) || !isFree(c, r)) continue;
        const value = riseOf(c, r) + random.float() * TASTE;
        if (value <= highest) continue;
        highest = value;
        best = sample;
      }
    }
    if (best < 0) continue;
    return {
      x: ((best % columns) + 0.5) * spacing,
      y: (Math.floor(best / columns) + 0.5) * spacing,
      height: Math.round(values[best]! * 10) / 10,
      region: areas[areaMaps.region.values[best]! - 1]!.id,
    };
  }
  return undefined;
}
