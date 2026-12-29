import type {
  Account,
  HistoryDate,
  HistoryEvent,
  Person,
  Ruleset,
  Site,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random, RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import { createFact, FIGHTS } from "./facts.ts";
import { battlesOf, carriedBy, stretch, Telling, weaponOf } from "./telling.ts";

/** Most scenes on one mural. */
const SCENES = 3;
/** How often those who built something hide a defeat, turn it into a victory, or make up a number. */
const BIAS = { hidden: 0.6, turned: 0.25, deaths: 0.4 };
/** What nobody writes on a grave. */
const SHAME = new Set(["executed", "murder"]);

/**
 * Lets those who built tombs, monuments and shrines write and paint on them. It was there from the
 * beginning, so it knows nothing of what came later.
 */
export function writeOnWalls(
  seed: string,
  { sites: kinds }: Ruleset,
  { events, persons, settlements, artifacts, powers }: History,
  sites: readonly Site[],
  built: readonly HistoryEvent[],
  streams: RandomStreams,
): Account[] {
  const people = new Map(persons.map((person) => [person.id, person]));
  const towns = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  const gods = new Set(powers.map(({ id }) => id));
  const byId = new Map([...events, ...built].map((event) => [event.id, event]));
  const surfaces = new Map(
    kinds.flatMap(({ id, features }) =>
      features.flatMap(({ id: feature, shows }) =>
        shows ? [[`${id} ${feature}`, shows] as const] : [],
      ),
    ),
  );
  const heroes = new Set(
    sites.flatMap(({ purpose, person, of }) => (purpose === "tomb" ? person! : (of ?? []))),
  );
  /** What each of them took part in. */
  const own = new Map<string, HistoryEvent[]>([...heroes].map((id) => [id, []]));
  for (const event of events) {
    for (const id of new Set(event.participants.map(({ id }) => id))) own.get(id)?.push(event);
  }

  const showScene = ({ id, type, date, participants, causes }: HistoryEvent) => {
    // A heroic deed was part of a battle.
    const around = type === "heroic-deed" ? (byId.get(causes[0]!)?.participants ?? []) : [];
    const isFigure = ({ id }: { id: string }) => people.has(id) || gods.has(id);
    const figures = participants.filter(isFigure);
    for (const other of around.filter(isFigure)) {
      if (!figures.some(({ id }) => id === other.id)) figures.push(other);
    }
    const things: NonNullable<Account["scenes"]>[number]["things"] = [];
    for (const { id } of figures) {
      const artifact = carriedBy(artifacts, id, date);
      if (artifact) things.push({ kind: artifact.kind, id: artifact.id, of: id });
    }
    for (const { id, role } of [...participants, ...around]) {
      if (towns.has(id)) things.push({ kind: "settlement", id });
      if (FIGHTS.has(type) && (role === "attacker" || role === "defender")) {
        things.push({ kind: "army", id });
      }
    }
    return { event: id, figures: figures.map(({ id, role }) => ({ id, role })), things };
  };

  /** What a grave says about whoever lies in it. */
  const praise = (person: Person, date: HistoryDate, random: Random) => {
    const telling = new Telling();
    const before = own.get(person.id)!.filter((event) => !isBefore(date, event.date));
    const cause = createFact(seed, {
      about: person.id,
      kind: "cause",
      value: String(byId.get(person.death!)!.outcome["reason"]),
      events: [person.death!],
    });
    if (SHAME.has(cause.value)) telling.leaveOut(cause, "pride");
    else telling.say(cause);
    for (const { id, type, participants, outcome } of before) {
      if (type !== "heroic-deed") continue;
      if (!participants.some((other) => other.id === person.id && other.role === "hero")) continue;
      const value = String(outcome["deed"]);
      telling.say(createFact(seed, { about: person.id, kind: "deed", value, events: [id] }));
    }
    const { victory, defeat } = battlesOf(seed, before, person.id);
    if (victory) telling.say(victory);
    const luck = random.float();
    if (defeat && luck < BIAS.hidden) telling.leaveOut(defeat, "pride");
    else if (defeat && luck < BIAS.hidden + BIAS.turned) {
      telling.getWrong(defeat, { value: "victory" }, "pride");
    }
    const { weapon, mark } = weaponOf(seed, before, artifacts, person.id);
    if (weapon) telling.say(weapon);
    if (mark) telling.say(mark);
    // What people remember comes first, and then what happened last.
    const shown = before
      .filter(({ type, id }) => FIGHTS.has(type) && id !== defeat?.with)
      .sort((a, b) => b.significance - a.significance)
      .slice(0, SCENES);
    const scenes = shown.length > 0 ? shown : [byId.get(person.death!)!];
    return { telling, scenes };
  };

  /** What a monument or shrine says about what it was built for. */
  const remember = ({ of, purpose }: Site, event: HistoryEvent, random: Random) => {
    const telling = new Telling();
    const { id, type, outcome, participants } = event;
    const from = { events: [id] };
    const war = participants.find(({ role }) => role === "war")?.id;
    if (purpose === "shrine") {
      const value = String(outcome["special"] ?? type);
      telling.say(createFact(seed, { about: of!, kind: "act", value, ...from }));
    }
    if (type === "heroic-deed") {
      const value = String(outcome["deed"]);
      telling.say(createFact(seed, { about: of!, kind: "deed", value, ...from }));
    }
    if (war !== undefined && outcome["winner"] !== undefined) {
      const value = String(outcome["winner"]);
      telling.say(createFact(seed, { about: war, kind: "winner", value, ...from }));
    }
    if (purpose === "monument" && Number(outcome["deaths"] ?? 0) > 0) {
      const value = String(outcome["deaths"]);
      const about = war ?? of!;
      const deaths = createFact(seed, { about, kind: "deaths", value, ...from });
      // Those who died at home are known by name. Enemies are not.
      if (war !== undefined && random.chance(BIAS.deaths)) {
        telling.getWrong(deaths, { value: stretch(value, 1.5, 4, random) }, "pride");
      } else telling.say(deaths);
    }
    return { telling, scenes: [event] };
  };

  return sites.flatMap((site) => {
    const { id: place, purpose, person, of, built: written, building, settlement } = site;
    const event = byId.get(building)!;
    return site.features.flatMap((feature): Account[] => {
      const kind = surfaces.get(`${site.kind} ${feature.kind}`);
      const about = person ?? of;
      if (!kind || about === undefined) return [];
      const id = createId("account", seed, { feature: feature.id });
      const random = streams.open(`legacy/${id}`);
      const { telling, scenes } =
        purpose === "tomb"
          ? praise(people.get(person!)!, written, random)
          : remember(site, byId.get(event.causes[0]!)!, random);
      const { facts, errors, omits } = telling.finish();
      const shown = scenes.sort((a, b) =>
        isBefore(a.date, b.date) ? -1 : isBefore(b.date, a.date) ? 1 : 0,
      );
      const used = new Set([
        ...(kind === "mural" ? shown.map(({ id }) => id) : []),
        ...[
          ...facts,
          ...errors.map(({ truth }) => truth),
          ...omits.map(({ fact }) => fact),
        ].flatMap(({ events }) => events),
      ]);
      const viewpoint = towns
        .get(settlement ?? "")
        ?.owners.findLast(({ from }) => !isBefore(written, from))?.realm;
      return [
        {
          id,
          kind,
          about,
          written,
          writing: building,
          people: site.people,
          ...(viewpoint !== undefined && { viewpoint }),
          events: [...used].sort((a, b) => {
            const [one, other] = [byId.get(a)!.date, byId.get(b)!.date];
            return isBefore(one, other) ? -1 : isBefore(other, one) ? 1 : 0;
          }),
          facts,
          errors,
          omits,
          ...(kind === "mural" && { scenes: shown.map(showScene) }),
          copies: [
            {
              ...(settlement !== undefined && { settlement }),
              site: place,
              feature: feature.id,
            },
          ],
        },
      ];
    });
  });
}
