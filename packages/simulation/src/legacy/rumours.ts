import type {
  Account,
  Artifact,
  Fact,
  HistoryDate,
  HistoryEvent,
  Point,
  Ruleset,
  Settlement,
  Site,
  Story,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random, RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import { createFact } from "./facts.ts";
import { distanceBetween } from "./ground.ts";
import { createHidingFact } from "./hooks.ts";
import { waysAt } from "./occasions.ts";
import { battlesOf, stretch, Telling } from "./telling.ts";

/** Farthest that people hear about something, in metres, and in how many settlements they tell it. */
const HEARD = { rumour: 60_000, legend: 400_000 };
const TOLD = { rumour: 3, legend: 8 };
/** Years until people talk about something. */
const LATER = { least: 0, most: 2 };
/** How often those who tell something get it wrong, or leave out what they do not know. */
const WRONG = {
  rumour: { count: 0.5, kind: 0.2, unsure: 0.2, place: 0.35 },
  legend: { count: 0.75, kind: 0.15, unsure: 0, place: 0.15 },
};
/** Why people left a place, according to those who do not know. */
const ENDS = ["destroyed", "hunger"];

type Kind = keyof typeof HEARD;

/**
 * Lets people tell each other about what has happened nearby: who moved into an empty place, which of
 * the dead walk, where something precious was lost, and who hides in a cellar. Everybody has heard of a legend. The farther a
 * story goes, the more of it is wrong.
 */
export function spreadRumours(
  seed: string,
  years: number,
  { dwellers }: Ruleset,
  { cultures, settlements }: History,
  artifacts: readonly Artifact[],
  sites: readonly Site[],
  stories: readonly Story[],
  events: ReadonlyMap<string, HistoryEvent>,
  streams: RandomStreams,
): Account[] {
  const ways = new Map(cultures.map((culture) => [culture.id, culture]));
  const relics = new Map(artifacts.map((artifact) => [artifact.id, artifact]));
  const result: Account[] = [];

  /** Those who can hear of something, with the nearest first. */
  const findTellers = (kind: Kind, place: Point, date: HistoryDate): Settlement[] =>
    settlements
      .filter(
        (town) =>
          !isBefore(date, town.founded) &&
          !(town.abandoned && !isBefore(date, town.abandoned)) &&
          distanceBetween(town, place) < HEARD[kind],
      )
      .sort((a, b) => distanceBetween(a, place) - distanceBetween(b, place))
      .slice(0, TOLD[kind]);

  /** The place of each event in the history. */
  const rank = new Map([...events.keys()].map((id, i) => [id, i]));

  const tell = (
    kind: Kind,
    about: string,
    site: Point,
    since: HistoryDate,
    until: HistoryDate | undefined,
    talk: (telling: Telling, random: Random) => void,
    key = about,
  ) => {
    const id = createId("account", seed, { [kind]: key, since });
    const random = streams.open(`legacy/${id}`);
    const later = kind === "rumour" ? random.integer(LATER.least, LATER.most) : 0;
    const written = { year: since.year + later, day: since.day };
    if (written.year >= years || (until && !isBefore(written, until))) return;
    const tellers = findTellers(kind, site, written);
    if (tellers.length === 0) return;
    const telling = new Telling();
    talk(telling, random);
    const { facts, errors, omits } = telling.finish();
    const told = [...facts, ...errors.map(({ truth }) => truth)];
    if (told.length === 0) return;
    const known = new Set(told.flatMap((fact) => fact.events));
    for (const { fact } of omits) for (const event of fact.events) known.add(event);
    result.push({
      id,
      kind,
      about,
      written,
      people: ways.get(waysAt(tellers[0]!, written))!.people,
      events: [...known].filter((id) => rank.has(id)).sort((a, b) => rank.get(a)! - rank.get(b)!),
      facts,
      errors,
      omits,
      copies: tellers.map(({ id: settlement, abandoned }) => {
        const lost =
          abandoned && until
            ? isBefore(abandoned, until)
              ? abandoned
              : until
            : (abandoned ?? until);
        return { settlement, ...(lost && { lost }) };
      }),
    });
  };

  /** Says a number, or a larger one. */
  const count = (kind: Kind, telling: Telling, fact: Fact, random: Random) => {
    const luck = random.float();
    if (luck < WRONG[kind].count) {
      const most = kind === "legend" ? 5 : 3;
      telling.getWrong(fact, { value: stretch(fact.value, 1.5, most, random) }, "hearsay");
    } else if (luck < WRONG[kind].count + WRONG[kind].unsure) telling.leaveOut(fact, "hearsay");
    else telling.say(fact);
  };

  const tellOfLair = (kind: Kind, { id, kind: place, lair }: Site) => {
    const { kind: who, count: many, event } = lair!;
    const shared = { about: id, events: [event] };
    return (telling: Telling, random: Random) => {
      const truth = createFact(seed, { ...shared, kind: "dwellers", value: who });
      const others = dwellers.filter((own) => own.id !== who && own.in.includes(place));
      if (others.length > 0 && random.chance(WRONG[kind].kind)) {
        telling.getWrong(truth, { value: random.pick(others).id }, "fear");
      } else telling.say(truth);
      if (many === 1) return;
      count(
        kind,
        telling,
        createFact(seed, { ...shared, kind: "count", value: String(many) }),
        random,
      );
    };
  };

  /** Nobody who tells it knows how to beat one of the dead. */
  const tellOfHaunting = ({ id, haunting }: Site) => {
    const { kind, person, event, wields, weakness } = haunting!;
    return (telling: Telling) => {
      const shared = { about: id, events: [event] };
      telling.say(createFact(seed, { ...shared, kind: "haunted", value: kind, with: person }));
      if (wields !== undefined) sayPlace(telling, wields, id, event);
      telling.leaveOut({ ...weakness.fact }, "hearsay");
    };
  };

  /** Where an artifact is, and what people would know it by. */
  const sayPlace = (telling: Telling, artifact: string, site: string, event: string) => {
    const { whereabouts, mark } = relics.get(artifact)!;
    const shared = { about: artifact, events: [event] };
    const { state } = whereabouts;
    const place = createFact(seed, { ...shared, kind: "place", value: state, with: site });
    if (mark) telling.say(createFact(seed, { ...shared, kind: "mark", value: mark.kind }));
    telling.say(place);
    return place;
  };

  const spots = new Map<string, Point>([...sites, ...settlements].map((own) => [own.id, own]));
  for (const story of stories) {
    const { settlement, site, began, ended, features, groups } = story;
    const about = site ?? settlement;
    for (const { feature } of groups) {
      // Nobody has to look for those who are in plain sight.
      if (!features.find((own) => own.id === feature)!.hidden) continue;
      const fact = createHidingFact(seed, story, feature);
      tell(
        "rumour",
        about,
        spots.get(about)!,
        began,
        ended,
        (telling) => telling.say(fact),
        feature,
      );
    }
  }
  const fields = sites.filter(({ purpose }) => purpose === "battlefield");
  for (const site of sites) {
    const { haunting, lair, features, purpose, legend, id } = site;
    if (haunting) tell("rumour", id, site, haunting.since, undefined, tellOfHaunting(site));
    if (lair) tell("rumour", id, site, lair.since, lair.until, tellOfLair("rumour", site));
    if (purpose === "battlefield") {
      for (const lost of features.flatMap(({ holds }) => holds)) {
        const { since, event } = relics.get(lost)!.whereabouts;
        tell("rumour", lost, site, since, undefined, (telling, random) => {
          const { mark } = relics.get(lost)!;
          const shared = { about: lost, events: [event] };
          if (mark) telling.say(createFact(seed, { ...shared, kind: "mark", value: mark.kind }));
          const place = createFact(seed, { ...shared, kind: "place", value: "lost", with: id });
          const others = fields.filter((other) => other !== site && isBefore(other.built, since));
          if (others.length > 0 && random.chance(WRONG.rumour.place)) {
            telling.getWrong(place, { with: random.pick(others).id }, "hearsay");
          } else telling.say(place);
        });
      }
    }
    if (!legend) continue;
    const { since, event } = legend;
    if (haunting?.event === event) {
      tell("legend", id, site, since, undefined, tellOfHaunting(site));
      continue;
    }
    if (lair?.event === event) {
      tell("legend", id, site, since, lair.until, tellOfLair("legend", site));
      continue;
    }
    tell("legend", id, site, since, site.ended, (telling, random) => {
      const { type, outcome, causes, participants } = events.get(event)!;
      if (purpose === "ruin") {
        const shared = { about: site.of!, events: [event] };
        const end = createFact(seed, { ...shared, kind: "fall", value: String(outcome["reason"]) });
        if (random.chance(WRONG.legend.kind)) {
          telling.getWrong(end, { value: random.pick(ENDS) }, "hearsay");
        } else telling.say(end);
        const peak = String(outcome["peak"]);
        count(
          "legend",
          telling,
          createFact(seed, { ...shared, kind: "people", value: peak }),
          random,
        );
      } else if (purpose === "battlefield") {
        for (const { id: leader } of participants) {
          const { victory } = battlesOf(seed, [events.get(event)!], leader);
          if (victory) telling.say(victory);
        }
        const dead = Number(outcome["attackers-lost"]) + Number(outcome["defenders-lost"]);
        const value = String(dead);
        const fact = { about: id, kind: "deaths", value, events: [event] };
        if (dead > 0) count("legend", telling, createFact(seed, fact), random);
        for (const lost of features.flatMap(({ holds }) => holds)) {
          sayPlace(telling, lost, id, relics.get(lost)!.whereabouts.event);
        }
      } else if (type === "shrine-building") {
        const cause = events.get(causes[0]!)!;
        const value = String(cause.outcome["special"] ?? cause.type);
        const act = { about: site.of!, kind: "act", value, events: [cause.id] };
        telling.say(createFact(seed, act));
      }
    });
  }
  // Those that were told first come first, whichever site they are about.
  return result.sort((a, b) =>
    isBefore(a.written, b.written) ? -1 : isBefore(b.written, a.written) ? 1 : 0,
  );
}
