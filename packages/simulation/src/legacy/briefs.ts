import type {
  AccountBrief,
  Brief,
  ArtifactBrief,
  Fact,
  HistoryDate,
  HistoryEvent,
  NamedThing,
  Person,
  PersonBrief,
  SiteBrief,
  War,
  Ruleset,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import type { LandMap } from "../land/climate.ts";
import type { Land } from "../land/land.ts";
import { createFact, FIGHTS } from "./facts.ts";
import type { Legacy } from "./legacy.ts";

/** Most events that a brief suggests to show or talk about. */
const SUGGESTED = 5;

export interface Briefs {
  sites: SiteBrief[];
  accounts: AccountBrief[];
  artifacts: ArtifactBrief[];
  people: PersonBrief[];
}

/** Says what content about each thing that history left behind must be like, from its records. */
export function writeBriefs(
  seed: string,
  year: number,
  land: Land,
  { settlements, wars, religions, powers }: History,
  { events, artifacts, persons, sites, accounts }: Legacy,
  names: readonly NamedThing[],
  { weaknesses, styles }: Pick<Ruleset, "weaknesses" | "styles">,
): Briefs {
  const byId = new Map(events.map((event) => [event.id, event]));
  const own = new Map<string, HistoryEvent[]>();
  for (const event of events) {
    for (const id of new Set(event.participants.map(({ id }) => id))) {
      const known = own.get(id);
      if (known) known.push(event);
      else own.set(id, [event]);
    }
  }
  const eventsOf = (id: string) => own.get(id) ?? [];
  const towns = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  const conflicts = new Map(wars.map((war) => [war.id, war]));
  const nameOf = new Map(names.map(({ id, name }) => [id, name]));
  const people = new Map(persons.map((person) => [person.id, person]));
  const kindOfGod = new Map(powers.map(({ id, kind }) => [id, kind]));
  const godOf = new Map(religions.map(({ id, god }) => [id, kindOfGod.get(god)!]));
  const causeOf = ({ death }: Person) => String(byId.get(death!)!.outcome["reason"]);
  /** What nobody should read outside the books, by the person whom it is about. */
  const secrets = new Map(
    sites.flatMap(({ haunting }) =>
      haunting ? [[haunting.person, haunting.weakness.fact] as const] : [],
    ),
  );
  const ruleFor = (weakness: string) => {
    const { id, description: _, ...rule } = weaknesses.find(({ id }) => id === weakness)!;
    return { kind: id, ...rule };
  };
  /** Every copy that is left of a book that tells a fact. */
  const cluesTo = (fact: string) =>
    accounts
      .filter(({ facts }) => facts.some(({ id }) => id === fact))
      .flatMap(({ id: account, copies }) =>
        copies
          .filter(({ lost }) => !lost)
          .map(({ organisation, settlement }) => ({ account, organisation, settlement })),
      );
  /** Adds the names of everything that a brief refers to. */
  const withNames = <T extends Omit<Brief, "names">>(brief: T) => {
    const own: Record<string, string> = {};
    for (const text of findTexts([brief.subject, brief.must, brief.may, brief.hidden])) {
      const name = nameOf.get(text);
      if (name !== undefined) own[text] = name;
    }
    return { ...brief, names: own };
  };
  const start = (subject: string) => ({ id: createId("brief", seed, { subject }), subject });

  /** What someone led or took part in that others would remember. */
  const greatest = (person: string) =>
    [...eventsOf(person)]
      .filter(({ scope }) => scope === "world")
      .sort((a, b) => b.significance - a.significance)
      .slice(0, SUGGESTED)
      .sort((a, b) => (isBefore(a.date, b.date) ? -1 : isBefore(b.date, a.date) ? 1 : 0))
      .map(({ id }) => id);

  const describeSite = ({ id, building: _, haunting, ...plan }: Legacy["sites"][number]) => {
    const town = towns.get(plan.settlement ?? "");
    const grave = plan.features.find(({ holds }) => holds.includes(plan.person))!;
    const occupants = haunting
      ? [
          {
            kind: haunting.kind,
            person: haunting.person,
            since: haunting.since,
            strength: haunting.strength,
            ...(haunting.wields !== undefined && { wields: haunting.wields }),
          },
        ]
      : [];
    const dead = people.get(plan.person)!;
    const { stonework, ornaments } = styles.find(({ id }) => id === plan.style)!;
    return withNames({
      ...start(id),
      kind: "site",
      must: {
        ...plan,
        purpose: "tomb",
        look: { stonework, ornaments },
        god: godOf.get(plan.religion)!,
        age: year - plan.built.year,
        condition: haunting ? "avoided" : town && !town.abandoned ? "tended" : "forgotten",
        biome: nameAt(land.surface.biome, plan),
        rock: nameAt(land.surface.rock, plan),
        died: dead.died!,
        cause: causeOf(dead),
        occupants,
      },
      may: {
        placement: occupants.map(({ person }) => ({ person, near: grave.id })),
        depicts: greatest(plan.person).filter(
          (event) => !isBefore(plan.built, byId.get(event)!.date),
        ),
      },
      hidden: {
        occupants: haunting
          ? [
              {
                person: haunting.person,
                fighting: haunting.weakness.fact.value,
                weakness: ruleFor(haunting.weakness.kind),
                clues: cluesTo(haunting.weakness.fact.id),
              },
            ]
          : [],
      },
      secret: haunting ? [haunting.weakness.fact] : [],
      sources: eventsOf(id).map((event) => event.id),
    } as const) satisfies SiteBrief;
  };

  const describeAccount = ({ id, writing, ...plan }: Legacy["accounts"][number]) => {
    const findTone = ({ winner, attackers }: War) => {
      const isAttacker = attackers.some(({ realm }) => realm === plan.viewpoint);
      if (winner === "nobody") return "weary";
      return winner === (isAttacker ? "attackers" : "defenders") ? "proud" : "bitter";
    };
    const war = conflicts.get(plan.about);
    return withNames({
      ...start(id),
      kind: "account",
      must: plan,
      may: { tone: war ? findTone(war) : "fearful" },
      hidden: {},
      secret: [],
      sources: [...plan.events, writing],
    } as const) satisfies AccountBrief;
  };

  const describeArtifact = ({ id, making, ...plan }: Legacy["artifacts"][number]) => {
    const fights = plan.owners.flatMap(({ person, from }, i) => {
      const to = plan.owners[i + 1]?.from ?? plan.whereabouts.since;
      const isOwned = (date: HistoryDate) => !isBefore(date, from) && !isBefore(to, date);
      return eventsOf(person).filter(
        ({ type, date }) =>
          FIGHTS.has(type) &&
          (plan.whereabouts.state === "owned" ? !isBefore(date, from) : isOwned(date)),
      );
    });
    return withNames({
      ...start(id),
      kind: "artifact",
      must: { ...plan, fights: [...new Set(fights.map((event) => event.id))] },
      may: { depicts: byId.get(making)!.causes },
      hidden: {},
      secret: [],
      sources: eventsOf(id).map((event) => event.id),
    } as const) satisfies ArtifactBrief;
  };

  const describePerson = (person: Person) => {
    const { id, birth: _birth, death, ...plan } = person;
    const secret = secrets.get(id);
    const { fighting: _fighting, ...others } = plan.manner;
    const deeds = new Map<string, Fact>();
    for (const { id: event, type, participants, outcome } of eventsOf(id)) {
      const isHero = participants.some((other) => other.id === id && other.role === "hero");
      if (type !== "heroic-deed" || !isHero) continue;
      const value = String(outcome["deed"]);
      const known = deeds.get(value)?.events ?? [];
      const fact = { about: id, kind: "deed", value, events: [...known, event] };
      deeds.set(value, createFact(seed, fact));
    }
    const { born, died } = plan;
    const until = died ?? { year, day: 0 };
    return withNames({
      ...start(id),
      kind: "person",
      must: {
        ...plan,
        manner: secret ? others : plan.manner,
        ...(death !== undefined && { cause: causeOf(person) }),
        age: until.year - born.year - (until.day < born.day ? 1 : 0),
        children: persons.filter(({ parents }) => parents.includes(id)).map((child) => child.id),
        deeds: [...deeds.values()],
        made: artifacts.filter(({ maker }) => maker === id).map((artifact) => artifact.id),
        owned: artifacts
          .filter(({ owners }) => owners.some(({ person }) => person === id))
          .map((artifact) => artifact.id),
      },
      may: { speaksOf: greatest(id) },
      hidden: secret ? { fighting: secret.value } : {},
      secret: secret ? [secret] : [],
      sources: eventsOf(id).map((event) => event.id),
    }) as PersonBrief;
  };

  const crafters = new Set(
    artifacts.flatMap(({ maker, owners }) => [maker, ...owners.map(({ person }) => person)]),
  );
  return {
    sites: sites.map(describeSite),
    accounts: accounts.map(describeAccount),
    artifacts: artifacts.map(describeArtifact),
    people: persons
      .filter(({ id, offices, manner, burial }) => {
        return offices.length > 0 || Object.keys(manner).length > 0 || burial || crafters.has(id);
      })
      .map(describePerson),
  };
}

/** The kind of land at a place, from a map of kinds. */
function nameAt({ info, values }: LandMap, { x, y }: { x: number; y: number }): string {
  const { spacing, columns, names } = info;
  return names![values[Math.floor(y / spacing) * columns + Math.floor(x / spacing)]!]!;
}

/** Every text inside a value. */
export function* findTexts(value: unknown): Generator<string, void, undefined> {
  if (typeof value === "string") yield value;
  else if (typeof value === "object" && value !== null) {
    for (const inner of Object.values(value)) yield* findTexts(inner);
  }
}
