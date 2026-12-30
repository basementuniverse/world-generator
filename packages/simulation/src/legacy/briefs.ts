import type {
  AccountBrief,
  AncientSiteBrief,
  Brief,
  CommunityBrief,
  ArtifactBrief,
  Fact,
  HistoryDate,
  HistoryEvent,
  HookBrief,
  NamedThing,
  Person,
  PersonBrief,
  SettlementBrief,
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
import { planTowns } from "./town-briefs.ts";

/** Most events that a brief suggests to show or talk about. */
const SUGGESTED = 5;

export interface Briefs {
  sites: SiteBrief[];
  accounts: AccountBrief[];
  artifacts: ArtifactBrief[];
  people: PersonBrief[];
  hooks: HookBrief[];
  settlements: SettlementBrief[];
  communities: CommunityBrief[];
  ancientSites: AncientSiteBrief[];
}

/** Says what content about each thing that history left behind must be like, from its records. */
export function writeBriefs(
  seed: string,
  year: number,
  land: Land,
  history: History,
  legacy: Legacy,
  names: readonly NamedThing[],
  ruleset: Ruleset,
): Briefs {
  const { settlements, wars, religions, powers, mines, ancientSites, magic, tales } = history;
  const { events, artifacts, persons, sites, accounts, stories, hooks } = legacy;
  const { weaknesses, styles } = ruleset;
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
  const townById = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  const pits = new Map(mines.map((mine) => [mine.id, mine]));
  const conflicts = new Map(wars.map((war) => [war.id, war]));
  const nameOf = new Map(names.map(({ id, name }) => [id, name]));
  const people = new Map(persons.map((person) => [person.id, person]));
  const kindOfGod = new Map(powers.map(({ id, kind }) => [id, kind]));
  const godOf = new Map(religions.map(({ id, power }) => [id, kindOfGod.get(power)!]));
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
        copies.flatMap(({ organisation, settlement, lost }) =>
          lost || organisation === undefined || settlement === undefined
            ? []
            : [{ account, organisation, settlement }],
        ),
      );
  /** What is written or painted at each site. */
  const shownAt = new Map<string, SiteBrief["must"]["shows"]>();
  for (const { id: account, copies } of accounts) {
    for (const { site, feature } of copies) {
      if (site === undefined || feature === undefined) continue;
      shownAt.set(site, [...(shownAt.get(site) ?? []), { feature, account }]);
    }
  }
  /** Adds the names of everything that a brief refers to. */
  const withNames = <T extends Omit<Brief, "names">>(brief: T): T & Pick<Brief, "names"> => {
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

  const lairs = new Set(sites.flatMap(({ id, lair }) => (lair ? [id] : [])));
  type Site = Legacy["sites"][number];
  const isAlive = (id: string | undefined) => {
    const town = townById.get(id ?? "");
    return town !== undefined && !town.abandoned;
  };
  const conditionOf = (site: Site): SiteBrief["must"]["condition"] => {
    const { purpose, of, ended, haunting, lair, settlement } = site;
    if (ended) return "gone";
    if (haunting) return "avoided";
    if (lair && !lair.until) return "occupied";
    if (purpose === "mine") {
      const { exhausted, settlements: diggers } = pits.get(of!)!;
      const isEmpty = exhausted.length > 0 && !exhausted.at(-1)!.to;
      return !isEmpty && diggers.some(isAlive) ? "worked" : "forgotten";
    }
    const isKept = purpose === "tomb" || purpose === "monument" || purpose === "shrine";
    return isKept && isAlive(settlement) ? "tended" : "forgotten";
  };

  const describeSite = (site: Site) => {
    const { id, building, haunting, lair, ...plan } = site;
    const dead = people.get(plan.person ?? "");
    const origin = byId.get(building)!;
    // Whoever is in a place is in its innermost part, and one of the dead is in their grave.
    const inside =
      plan.features.find(({ holds }) => dead && holds.includes(dead.id)) ??
      plan.features.findLast(({ place, added }) => place === "way" && !added) ??
      plan.features.at(-1)!;
    const occupants: SiteBrief["must"]["occupants"] = [];
    if (haunting) {
      const { kind, person, since, strength, wields } = haunting;
      occupants.push({
        kind,
        sort: "haunting",
        person,
        since,
        count: 1,
        strength,
        ...(wields !== undefined && { wields }),
      });
    }
    if (lair && !lair.until) {
      const { kind, sort, since, count, strength } = lair;
      occupants.push({ kind, sort, since, count, strength });
    }
    // Those who hide there are in a place of their own.
    const hiding = stories
      .filter((story) => story.site === id && !story.ended)
      .flatMap(({ id: story, began, groups }) =>
        groups.map(({ feature, religion: _, ...group }) => ({
          occupant: { ...group, sort: "people" as const, since: began, story },
          near: feature,
        })),
      );
    const places = [
      ...occupants.map(({ kind, person }) => ({
        kind,
        ...(person !== undefined && { person }),
        near: inside.id,
      })),
      ...hiding.map(({ occupant, near }) => ({ kind: occupant.kind, near })),
    ];
    occupants.push(...hiding.map(({ occupant }) => occupant));
    const style = styles.find(({ id }) => id === plan.style);
    const isShown = (event: string) => !isBefore(plan.built, byId.get(event)!.date);
    const remembers =
      origin.scope === "world" ? [building] : origin.causes.filter((cause) => byId.has(cause));
    return withNames({
      ...start(id),
      kind: "site" as const,
      must: {
        ...plan,
        ...(style && { look: { stonework: style.stonework, ornaments: style.ornaments } }),
        ...(plan.religion !== undefined && { god: godOf.get(plan.religion)! }),
        age: year - plan.built.year,
        condition: conditionOf(site),
        biome: nameAt(land.surface.biome, plan),
        rock: nameAt(land.surface.rock, plan),
        ...(dead && { died: dead.died!, cause: causeOf(dead) }),
        ...(plan.purpose === "ruin" && { cause: String(origin.outcome["reason"]) }),
        remembers,
        shows: shownAt.get(id) ?? [],
        occupants,
      },
      may: {
        placement: places,
        depicts: dead
          ? greatest(dead.id).filter(isShown)
          : ["monument", "shrine"].includes(plan.purpose)
            ? remembers
            : [],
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
      sources: [...new Set([building, ...eventsOf(id).map((event) => event.id)])],
    }) satisfies SiteBrief;
  };

  const describeAccount = ({ id, writing, errors, omits, ...plan }: Legacy["accounts"][number]) => {
    const findTone = ({ winner, attackers }: War) => {
      const isAttacker = attackers.some(({ realm }) => realm === plan.viewpoint);
      if (winner === "nobody") return "weary";
      return winner === (isAttacker ? "attackers" : "defenders") ? "proud" : "bitter";
    };
    const toneOf = ({ kind, about, facts }: Pick<typeof plan, "kind" | "about" | "facts">) => {
      if (kind === "life") return "fearful";
      if (kind === "inscription" || kind === "mural") {
        if (facts.some(({ kind }) => kind === "deed")) return "proud";
        return kindOfGod.has(about) ? "devout" : "mournful";
      }
      return facts.some(({ kind }) => kind === "haunted") || lairs.has(about)
        ? "fearful"
        : "wondering";
    };
    const war = conflicts.get(plan.about);
    return withNames({
      ...start(id),
      kind: "account",
      must: { ...plan, claims: errors.map(({ says }) => says) },
      may: { tone: war ? findTone(war) : toneOf(plan) },
      hidden: { errors, omits },
      secret: [...errors.map(({ truth }) => truth), ...omits.map(({ fact }) => fact)],
      sources: [...new Set([...plan.events, ...(writing === undefined ? [] : [writing])])],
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

  const childrenOf = new Map<string, string[]>();
  for (const { id, parents } of persons) {
    for (const parent of parents) {
      const known = childrenOf.get(parent);
      if (known) known.push(id);
      else childrenOf.set(parent, [id]);
    }
  }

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
        children: childrenOf.get(id) ?? [],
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

  const describeAncientSite = ({
    id,
    building,
    ruining,
    finding,
    ...plan
  }: History["ancientSites"][number]) => {
    const about = new Set([id, ...plan.objects.map((object) => object.id)]);
    const own = tales.filter((tale) => about.has(tale.about));
    const past = [building, ...(ruining === undefined ? [] : [ruining])];
    return withNames({
      ...start(id),
      kind: "ancient-site",
      must: {
        ...plan,
        biome: nameAt(land.surface.biome, plan),
        rock: nameAt(land.surface.rock, plan),
        ...(plan.power !== undefined && { god: kindOfGod.get(plan.power)! }),
        magic: magic.filter(({ sites }) => sites.includes(id)).map((source) => source.id),
        tales: own.map((tale) => tale.id),
      },
      may: { depicts: past },
      hidden: { tales: own.filter(({ secret }) => secret).map((tale) => tale.id) },
      secret: [],
      sources: [...past, ...(finding === undefined ? [] : [finding])],
    } as const) satisfies AncientSiteBrief;
  };

  const describeHook = ({ id, open, needs, clues, ...plan }: Legacy["hooks"][number]) => {
    const secret = open ? [] : needs;
    const answers = new Set(secret.map((fact) => fact.id));
    // A rumour about the place, or a book about the war.
    const story = stories.find((own) => own.id === plan.about);
    const about = new Set([plan.about, story?.site]);
    return withNames({
      ...start(id),
      kind: "hook",
      must: { ...plan, facts: open ? needs : [] },
      may: {
        heard: accounts
          .filter(
            (account) =>
              about.has(account.about) &&
              !account.facts.some((fact) => answers.has(fact.id)) &&
              account.copies.some(({ lost }) => !lost),
          )
          .map((account) => account.id),
      },
      hidden: { needs, clues },
      secret,
      sources: [...new Set(needs.flatMap((fact) => fact.events))],
    } as const) satisfies HookBrief;
  };

  const towns = planTowns(seed, year, ruleset, land, history, legacy, eventsOf, (town) => ({
    biome: nameAt(land.surface.biome, town),
    rock: nameAt(land.surface.rock, town),
  }));

  const crafters = new Set(
    artifacts.flatMap(({ maker, owners }) => [maker, ...owners.map(({ person }) => person)]),
  );
  return {
    sites: sites.map(describeSite),
    settlements: towns.map(({ settlement }) =>
      withNames({ ...start(settlement.subject), ...settlement }),
    ),
    // A settlement and its people are the same record, so the kind is part of the id.
    communities: towns.map(({ community }) =>
      withNames({
        id: createId("brief", seed, { subject: community.subject, kind: "community" }),
        ...community,
      }),
    ),
    ancientSites: ancientSites.map(describeAncientSite),
    hooks: hooks.map(describeHook),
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
