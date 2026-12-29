import type {
  Account,
  Artifact,
  Fact,
  Hook,
  Point,
  Settlement,
  Site,
  Story,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { History } from "../history/history.ts";
import { createFact } from "./facts.ts";
import { distanceBetween } from "./ground.ts";

/** How strongly a realm has to feel about something that was done to it, before others notice. */
const FELT = 0.1;
/** Years after a conquest in which people still want their old ruler back. */
export const FOREIGN = 60;

type Side = Hook["sides"][number];
type Clue = Hook["clues"][number];

/** What a hook is about, before it is known whether anybody can find out what it takes. */
interface Tension {
  kind: Hook["kind"];
  about: string;
  /** What sets it apart from others about the same thing. */
  key?: string;
  settlement: string;
  since: Hook["since"];
  sides: [Side, Side];
  strength?: number;
  needs: Fact[];
  /** The settlement where everybody knows it, if it is no secret. */
  known?: string;
}

/**
 * Finds what is still unresolved at the end of a history, what each side wants, and where somebody
 * can learn what it takes to do something about it. A tension without any such clue is left out.
 */
export function findHooks(
  seed: string,
  year: number,
  { settlements, realms, grievances, wars, persons, events }: History,
  {
    artifacts,
    sites,
    stories,
    accounts,
  }: {
    artifacts: readonly Artifact[];
    sites: readonly Site[];
    stories: readonly Story[];
    accounts: readonly Account[];
  },
): Hook[] {
  const living = settlements.filter(({ abandoned }) => !abandoned);
  const towns = new Map(living.map((town) => [town.id, town]));
  const states = new Map(realms.filter(({ ended }) => !ended).map((realm) => [realm.id, realm]));
  const people = new Map(persons.map((person) => [person.id, person]));
  const byId = new Map(events.map((event) => [event.id, event]));
  const spots = new Map(sites.map((site) => [site.id, site]));
  const capitalOf = (realm: string) => states.get(realm)!.capitals.at(-1)!.settlement;
  const nearest = (place: Point, own?: string) =>
    towns.get(own ?? "")?.id ??
    living.reduce<Settlement | undefined>(
      (best, town) =>
        best && distanceBetween(best, place) <= distanceBetween(town, place) ? best : town,
      undefined,
    )?.id;

  /** Where each fact can be read or heard. */
  const sources = new Map<string, Clue[]>();
  for (const { id: account, facts, copies } of accounts) {
    for (const { lost, ...place } of copies) {
      const isReachable =
        !lost &&
        (place.settlement === undefined || towns.has(place.settlement)) &&
        !(place.site !== undefined && spots.get(place.site)!.ended);
      if (!isReachable) continue;
      for (const { id: fact } of facts) {
        const clue = { fact, account, ...place };
        const known = sources.get(fact);
        if (known) known.push(clue);
        else sources.set(fact, [clue]);
      }
    }
  }

  const tensions: Tension[] = [];
  for (const site of sites) {
    const { id, haunting, lair, ended } = site;
    const settlement = nearest(site, site.settlement);
    if (ended || settlement === undefined) continue;
    if (haunting) {
      const { person, since, strength, weakness } = haunting;
      tensions.push({
        kind: "haunting",
        about: id,
        settlement,
        since,
        sides: [
          { who: settlement, wants: "safety" },
          { who: person, wants: "rest" },
        ],
        strength,
        needs: [weakness.fact],
      });
    }
    if (lair && !lair.until) {
      const { kind, since, event, strength } = lair;
      const shared = { about: id, events: [event] };
      tensions.push({
        kind: "lair",
        about: id,
        settlement,
        since,
        sides: [
          { who: settlement, wants: "safety" },
          { who: id, wants: "to-stay" },
        ],
        strength,
        needs: [createFact(seed, { ...shared, kind: "dwellers", value: kind })],
      });
    }
  }
  for (const { id, owners, whereabouts } of artifacts) {
    const { state, since, event, place } = whereabouts;
    const [before, last] = owners.slice(-2);
    const realmOf = (person: string) =>
      people.get(person)?.offices.findLast(({ realm }) => states.has(realm))?.realm;
    if (state === "lost" && place?.site !== undefined) {
      const owner = owners.at(-1)!.person;
      const settlement = nearest(spots.get(place.site)!);
      if (settlement === undefined) continue;
      tensions.push({
        kind: "lost-artifact",
        about: id,
        settlement,
        since,
        sides: [
          { who: realmOf(owner) ?? owner, wants: "its-return" },
          { who: settlement, wants: "to-find-it" },
        ],
        needs: [
          createFact(seed, {
            about: id,
            kind: "place",
            value: "lost",
            with: place.site,
            events: [event],
          }),
        ],
      });
    }
    if (state === "owned" && last?.how === "captured") {
      const [loser, winner] = [realmOf(before!.person), realmOf(last.person)];
      if (loser === undefined || winner === undefined || loser === winner) continue;
      const settlement = capitalOf(winner);
      tensions.push({
        kind: "captured-artifact",
        about: id,
        settlement,
        since: last.from,
        sides: [
          { who: loser, wants: "its-return" },
          { who: last.person, wants: "to-keep-it" },
        ],
        needs: [
          createFact(seed, {
            about: id,
            kind: "owner",
            value: last.how,
            with: last.person,
            events: [last.event],
          }),
        ],
        known: settlement,
      });
    }
  }
  for (const story of stories) {
    const { id, settlement, began, beginning, ended, groups, relation } = story;
    const town = towns.get(settlement);
    if (ended || !town) continue;
    for (const { kind, feature, strength, religion, wanted } of groups) {
      tensions.push({
        kind: wanted ? "wanted" : "hidden-faith",
        about: id,
        key: feature,
        settlement,
        since: began,
        sides: [
          { who: wanted?.by ?? settlement, wants: wanted ? "justice" : "one-faith" },
          { who: religion ?? id, kind, wants: religion ? "to-believe" : "to-stay-hidden" },
        ],
        strength,
        needs: [createHidingFact(seed, story, feature)],
      });
    }
    if (relation) {
      const [a, b] = relation.between as [string, string];
      const value = String(byId.get(beginning)?.outcome["what"] ?? relation.kind);
      tensions.push({
        kind: "quarrel",
        about: id,
        settlement,
        since: began,
        sides: [
          { who: a, wants: "to-win" },
          { who: b, wants: "to-win" },
        ],
        needs: [
          createFact(seed, {
            about: settlement,
            kind: "quarrel",
            value,
            with: id,
            events: [beginning],
          }),
        ],
        known: settlement,
      });
    }
  }
  /** Of all that lies between two realms, only what is felt most strongly. */
  const worst = new Map<string, History["grievances"][number]>();
  for (const grievance of grievances) {
    const { holder, against, left } = grievance;
    if (left < FELT || !states.has(holder) || !states.has(against)) continue;
    const pair = `${holder} ${against}`;
    if (left > (worst.get(pair)?.left ?? 0)) worst.set(pair, grievance);
  }
  for (const { id, holder, against, reason, event } of worst.values()) {
    const settlement = capitalOf(holder);
    tensions.push({
      kind: "grievance",
      about: id,
      settlement,
      since: byId.get(event)!.date,
      sides: [
        { who: holder, wants: reason === "border" ? "land" : "amends" },
        { who: against, wants: reason === "border" ? "land" : "to-forget" },
      ],
      needs: [
        createFact(seed, {
          about: holder,
          kind: "grievance",
          value: reason,
          with: against,
          events: [event],
        }),
      ],
      known: settlement,
    });
  }
  for (const { id, owners } of living) {
    const { realm, from, event } = owners.at(-1)!;
    if (realm === undefined || byId.get(event)?.type !== "conquest" || from.year < year - FOREIGN) {
      continue;
    }
    tensions.push({
      kind: "foreign-rule",
      about: id,
      settlement: id,
      since: from,
      sides: [
        { who: id, wants: "freedom" },
        { who: realm, wants: "to-rule" },
      ],
      needs: [
        createFact(seed, {
          about: id,
          kind: "taken",
          value: "conquest",
          with: realm,
          events: [event],
        }),
      ],
      known: id,
    });
  }
  for (const { id, ended } of wars) {
    const books = accounts.filter(({ kind, about }) => kind === "book" && about === id);
    const [first, second] = [...new Set(books.map(({ viewpoint }) => viewpoint!))];
    if (!ended || first === undefined || second === undefined) continue;
    // What one book gets wrong counts only if somebody can still read the truth elsewhere.
    const truths = books.flatMap(({ errors }) => errors.map(({ truth }) => truth));
    const needs = [...new Map(truths.map((fact) => [fact.id, fact])).values()].filter((fact) =>
      sources.has(fact.id),
    );
    const read = books.flatMap(({ copies }) => copies.filter(({ lost }) => !lost));
    const settlement = read.find((copy) => towns.has(copy.settlement!))?.settlement;
    if (needs.length === 0 || settlement === undefined) continue;
    tensions.push({
      kind: "disputed-war",
      about: id,
      settlement,
      since: ended,
      sides: [
        { who: first, wants: "to-be-believed" },
        { who: second, wants: "to-be-believed" },
      ],
      needs,
    });
  }

  return tensions.flatMap(({ key, known, needs, ...tension }) => {
    const clues = needs.flatMap(({ id: fact }) => [
      ...(sources.get(fact) ?? []),
      ...(known === undefined ? [] : [{ fact, settlement: known }]),
    ]);
    if (!needs.every(({ id }) => clues.some(({ fact }) => fact === id))) return [];
    const { kind, about } = tension;
    return [
      {
        id: createId("hook", seed, { kind, about, ...(key !== undefined && { key }) }),
        ...tension,
        open: known !== undefined,
        needs,
        clues,
      },
    ];
  });
}

/** Where somebody of a local story hides. Only a few people have heard of it. */
export function createHidingFact(
  seed: string,
  { settlement, site, beginning, features }: Story,
  feature: string,
): Fact {
  return createFact(seed, {
    about: site ?? settlement,
    kind: "hiding",
    value: features.find(({ id }) => id === feature)!.kind,
    with: feature,
    events: [beginning],
  });
}
