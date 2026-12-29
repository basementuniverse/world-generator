import type {
  AccountBrief,
  ArtifactBrief,
  Brief,
  CommunityBrief,
  Fact,
  HistoryDate,
  HistoryEvent,
  HookBrief,
  PersonBrief,
  SettlementBrief,
  SiteBrief,
} from "@world-generator/schemas";
import { formatJsonLine } from "../basics/json.ts";
import { BRIEFS } from "./check-briefs.ts";
import type { Problem } from "./validate.ts";

export interface BriefsByKind {
  site: readonly SiteBrief[];
  account: readonly AccountBrief[];
  artifact: readonly ArtifactBrief[];
  person: readonly PersonBrief[];
  settlement: readonly SettlementBrief[];
  community: readonly CommunityBrief[];
  hook: readonly HookBrief[];
}

/** One thing that a brief says has to be so. */
interface Statement {
  /** What it is about, such as where a person is buried. Everything has only one of each. */
  what: string;
  value: unknown;
  brief: Brief;
}

/**
 * G2: what one brief requires never contradicts another brief, or the event log.
 *
 * `checkBriefs` compares each brief with its own record. This compares them with each other, because
 * several generators build from them without knowing what the others make.
 */
export function checkAgreement(
  briefs: BriefsByKind,
  events: readonly HistoryEvent[],
  isTrue: (fact: Fact) => boolean,
): Problem[] {
  const all: Brief[] = Object.values(briefs).flat();
  const dates = new Map(events.map(({ id, date }) => [id, date]));
  return [
    ...findContradictions([
      ...all.flatMap(listFacts),
      ...briefs.site.flatMap(describeSite),
      ...briefs.artifact.flatMap(describeArtifact),
      ...briefs.person.flatMap(describePerson),
      ...briefs.settlement.flatMap(describeSettlement),
      ...briefs.community.flatMap(describeCommunity),
    ]),
    ...findOneSided(briefs),
    ...all.flatMap((brief) => [
      ...factsOf(brief)
        .filter((fact) => !isTrue(fact))
        .map((fact) => report(brief, `is wrong about the ${fact.kind} of ${fact.about}`)),
      ...checkDates(brief, dates),
    ]),
    ...briefs.account.flatMap(checkClaims),
  ];
}

/** Whenever two briefs say something about the same thing, they have to say the same. */
function findContradictions(statements: readonly Statement[]): Problem[] {
  const problems: Problem[] = [];
  const said = new Map<string, Statement>();
  for (const statement of statements) {
    const { what, value, brief } = statement;
    if (value === undefined) continue;
    const first = said.get(what);
    if (!first) said.set(what, statement);
    else if (formatJsonLine(first.value) !== formatJsonLine(value)) {
      problems.push(report(brief, `contradicts ${first.brief.id} about the ${what}`));
    }
  }
  return problems;
}

/** What a brief says about the world, apart from the claims that are meant to be wrong. */
function factsOf({ kind, must }: Brief): readonly Fact[] {
  switch (kind) {
    case "account":
    case "hook":
      return must.facts;
    case "person":
      return must.deeds;
    case "community":
      return must.knows;
    default:
      return [];
  }
}

function listFacts(brief: Brief): Statement[] {
  // The events are how this brief knows it, and others can know it from other events.
  return factsOf(brief).map(({ id, events: _events, ...fact }) => ({
    what: `meaning of ${id}`,
    value: fact,
    brief,
  }));
}

function describeSite(brief: SiteBrief): Statement[] {
  const { subject, must } = brief;
  const { x, y, region, purpose, person, died, cause, occupants } = must;
  const statements: Statement[] = [
    { what: `position of ${subject}`, value: { x, y }, brief },
    { what: `region of ${subject}`, value: region, brief },
  ];
  if (purpose === "tomb" && person !== undefined) {
    statements.push(
      { what: `grave of ${person}`, value: subject, brief },
      { what: `death of ${person}`, value: died, brief },
      { what: `cause of death of ${person}`, value: cause, brief },
    );
  }
  for (const other of listContents(brief)) {
    statements.push({ what: `place of ${other}`, value: subject, brief });
  }
  for (const { wields } of occupants) {
    if (wields !== undefined)
      statements.push({ what: `place of ${wields}`, value: subject, brief });
  }
  return statements;
}

function describeArtifact(brief: ArtifactBrief): Statement[] {
  const { subject, must } = brief;
  const { state, person, place } = must.whereabouts;
  return [
    { what: `owner of ${subject}`, value: state === "owned" ? person : undefined, brief },
    // One that is somewhere else has a value too, so that no site can hold it.
    { what: `place of ${subject}`, value: place?.site ?? state, brief },
    ...(place?.site === undefined
      ? []
      : [
          { what: `position of ${place.site}`, value: { x: place.x, y: place.y }, brief },
          { what: `region of ${place.site}`, value: place.region, brief },
        ]),
  ];
}

function describePerson(brief: PersonBrief): Statement[] {
  const { subject, must } = brief;
  const { died, cause, burial, offices } = must;
  return [
    { what: `death of ${subject}`, value: died, brief },
    { what: `cause of death of ${subject}`, value: cause, brief },
    ...(burial?.site === undefined
      ? []
      : [
          { what: `grave of ${subject}`, value: burial.site, brief },
          { what: `position of ${burial.site}`, value: { x: burial.x, y: burial.y }, brief },
          { what: `region of ${burial.site}`, value: burial.region, brief },
        ]),
    ...offices
      .filter(({ office, to }) => office === "ruler" && to === undefined)
      .map(({ realm }) => ({ what: `ruler of ${realm}`, value: subject, brief })),
  ];
}

function describeSettlement(brief: SettlementBrief): Statement[] {
  const { subject, must, hidden } = brief;
  const { realm, capital } = must;
  return [
    ...(realm !== undefined && capital
      ? [{ what: `capital of ${realm}`, value: subject, brief }]
      : []),
    { what: `people who hide in ${subject}`, value: hidden.groups, brief },
  ];
}

function describeCommunity(brief: CommunityBrief): Statement[] {
  return [{ what: `people who hide in ${brief.subject}`, value: brief.hidden.groups, brief }];
}

/** Says that another subject belongs with its own, and how if that can differ. */
type Link = readonly [brief: Brief, other: string, how?: string | undefined];

/** Some things are in two briefs, and neither of them may leave them out. */
function findOneSided(briefs: BriefsByKind): Problem[] {
  const { site: sites, account: accounts, artifact: artifacts, person: people } = briefs;
  const { settlement: settlements, community: communities } = briefs;
  // Not everything has a brief.
  const described = new Set(Object.values(briefs).flatMap((all) => all.map(subjectOf)));
  const compare = (what: string, one: readonly Link[], other: readonly Link[]): Problem[] => {
    const findMissing = (from: readonly Link[], to: readonly Link[]) => {
      const said = new Set(to.map(([{ subject }, partner, how]) => [partner, subject, how].join()));
      return from
        .filter(([, partner]) => described.has(partner))
        .filter(([{ subject }, partner, how]) => !said.has([subject, partner, how].join()))
        .map(([brief, partner]) =>
          report(brief, `does not agree with the brief of ${partner} about ${what}`),
        );
    };
    return [...findMissing(one, other), ...findMissing(other, one)];
  };
  return [
    ...compare(
      "who made it",
      artifacts.map((brief): Link => [brief, brief.must.maker]),
      people.flatMap((brief) => brief.must.made.map((made): Link => [brief, made])),
    ),
    ...compare(
      "who owned it",
      artifacts.flatMap((brief) => brief.must.owners.map(({ person }): Link => [brief, person])),
      people.flatMap((brief) => brief.must.owned.map((owned): Link => [brief, owned])),
    ),
    ...compare(
      "what is in it",
      artifacts.flatMap((brief): Link[] => {
        const { site } = brief.must.whereabouts.place ?? {};
        return site === undefined ? [] : [[brief, site]];
      }),
      sites.flatMap((brief) => listContents(brief).map((held): Link => [brief, held])),
    ),
    ...compare(
      "what is written there",
      accounts.flatMap((brief) =>
        brief.must.copies.flatMap(({ site, feature }): Link[] =>
          site === undefined ? [] : [[brief, site, feature]],
        ),
      ),
      sites.flatMap((brief) =>
        brief.must.shows.map(({ account, feature }): Link => [brief, account, feature]),
      ),
    ),
    ...compare(
      "what people tell",
      accounts
        .filter(({ must }) => must.kind === "rumour" || must.kind === "legend")
        .flatMap((brief) =>
          brief.must.copies.flatMap(({ settlement, lost }): Link[] =>
            settlement === undefined || lost ? [] : [[brief, settlement]],
          ),
        ),
      communities.flatMap((brief) => brief.must.told.map((told): Link => [brief, told])),
    ),
    ...compare(
      "which settlement it belongs to",
      sites.flatMap((brief): Link[] => {
        const { settlement, condition } = brief.must;
        // Others built on it, so it is not there any more.
        return settlement === undefined || condition === "gone" ? [] : [[brief, settlement]];
      }),
      settlements.flatMap((brief) => brief.must.sites.map(({ site }): Link => [brief, site])),
    ),
  ];
}

function subjectOf({ subject }: Brief): string {
  return subject;
}

/** The artifacts in a site, but not the one who is buried there. */
function listContents({ must }: SiteBrief): string[] {
  return must.features.flatMap(({ holds }) => holds).filter((held) => held !== must.person);
}

/** Something that says when it was, and which event it was, has the date of that event. */
function checkDates(brief: Brief, dates: ReadonlyMap<string, HistoryDate>): Problem[] {
  const problems: Problem[] = [];
  const visit = (value: unknown) => {
    if (typeof value !== "object" || value === null) return;
    if (!Array.isArray(value)) {
      const { event, from, since, founded } = value as Record<string, unknown>;
      const own = from ?? since ?? founded;
      const date = typeof event === "string" ? dates.get(event) : undefined;
      if (date && typeof own === "object" && formatJsonLine(own) !== formatJsonLine(date)) {
        problems.push(report(brief, `has another date than ${event}`));
      }
    }
    Object.values(value).forEach(visit);
  };
  visit(brief.must);
  return problems;
}

/** Kinds of fact of which somebody can have more than one, as a hero can do several deeds. */
const MANY = new Set(["deed", "act"]);

/** What an account has to get wrong cannot be something that it also has to get right. */
function checkClaims(brief: AccountBrief): Problem[] {
  const keyOf = ({ about, kind, with: other }: Omit<Fact, "id" | "events" | "value">) =>
    [about, kind, other].join(" ");
  const facts = new Set(brief.must.facts.map(keyOf));
  return brief.must.claims
    .filter((claim) => !MANY.has(claim.kind) && facts.has(keyOf(claim)))
    .map(({ about, kind }) => report(brief, `says two things about the ${kind} of ${about}`));
}

function report({ id, kind }: Brief, message: string): Problem {
  return { path: BRIEFS[kind], message: `${id} ${message}` };
}
