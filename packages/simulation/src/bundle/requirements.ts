import type {
  Account,
  AccountBrief,
  ArtifactBrief,
  HookBrief,
  PersonBrief,
  SiteBrief,
  AncientSite,
  Magic,
  Hook,
  Mine,
  Story,
  Tale,
  Artifact,
  Culture,
  War,
  Area,
  Brief,
  CommunityBrief,
  MapEntry,
  Road,
  Deposit,
  HistoryDate,
  Era,
  HistoryEvent,
  Lake,
  Language,
  Manifest,
  NamedThing,
  Organisation,
  Person,
  Power,
  Realm,
  Religion,
  River,
  Settlement,
  SettlementBrief,
  Site,
  TradeLeg,
  Fact,
  Grievance,
  Treaty,
} from "@world-generator/schemas";
import { checkAgreement } from "./check-agreement.ts";
import { BRIEFS, checkBriefs, checkTowns } from "./check-briefs.ts";
import { checkMaps, MAPS } from "./check-maps.ts";
import { checkReplay } from "./replay.ts";
import { NAMES as NAMES_IN_TEXT } from "../deep-history/check.ts";
import { readLines } from "../basics/json.ts";
import type { Bundle } from "./bundle.ts";
import { decodeGrid } from "./grid.ts";
import type { Problem } from "./validate.ts";

const RIVERS = "land/rivers.ndjson";
const LAKES = "land/lakes.ndjson";
const AREAS = "land/areas.ndjson";
const EVENTS = "history/events.ndjson";
const SETTLEMENTS = "records/settlements.ndjson";
const ROUTES = "records/routes.ndjson";
const DEPOSITS = "land/deposits.ndjson";
const CULTURES = "records/cultures.ndjson";
const RELIGIONS = "records/religions.ndjson";
const POWERS = "records/powers.ndjson";
const REALMS = "records/realms.ndjson";
const PEOPLE = "records/people.ndjson";
const TREATIES = "records/treaties.ndjson";
const GRIEVANCES = "legacy/grievances.ndjson";
const WARS = "records/wars.ndjson";
const ARTIFACTS = "records/artifacts.ndjson";
const SITES = "records/sites.ndjson";
const ORGANISATIONS = "records/organisations.ndjson";
const ACCOUNTS = "legacy/accounts.ndjson";
const ROADS = "records/roads.ndjson";
const PLACES = "land/places.ndjson";
const ANCIENT_SITES = "records/ancient-sites.ndjson";
const MINES = "records/mines.ndjson";
const HOOKS = "legacy/hooks.ndjson";
const STORIES = "legacy/stories.ndjson";
const ERAS = "legacy/eras.ndjson";
const TALES = "legacy/tales.ndjson";
const MAGIC = "records/magic.ndjson";
const NAMES = "names/names.ndjson";
const LANGUAGES = "languages/languages.ndjson";

/**
 * Checks the requirements in the specification that need more than one file, or more than a schema.
 * Every file must already match its schema. Older bundles that lack some files are not checked for
 * what those contain.
 */
export function checkRequirements(bundle: Bundle, manifest: Manifest): Problem[] {
  const read = <T>(path: string) => {
    const bytes = bundle.get(path);
    return bytes && ([...readLines(bytes)] as T[]);
  };
  const rivers = read<River>(RIVERS);
  const lakes = read<Lake>(LAKES);
  const areas = read<Area>(AREAS);
  const events = read<HistoryEvent>(EVENTS);
  const settlements = read<Settlement>(SETTLEMENTS);
  const names = read<NamedThing>(NAMES);
  const languages = read<Language>(LANGUAGES);
  const routes = read<TradeLeg>(ROUTES);
  const deposits = read<Deposit>(DEPOSITS);
  const cultures = read<Culture>(CULTURES);
  const religions = read<Religion>(RELIGIONS);
  const powers = read<Power>(POWERS);
  const realms = read<Realm>(REALMS);
  const people = read<Person>(PEOPLE);
  const treaties = read<Treaty>(TREATIES);
  const wars = read<War>(WARS);
  const grievances = read<Grievance>(GRIEVANCES);
  const artifacts = read<Artifact>(ARTIFACTS);
  const sites = read<Site>(SITES);
  const organisations = read<Organisation>(ORGANISATIONS);
  const accounts = read<Account>(ACCOUNTS);
  const maps = read<MapEntry>(MAPS);
  const roads = read<Road>(ROADS);
  const ancientSites = read<AncientSite>(ANCIENT_SITES);
  const mines = read<Mine>(MINES);
  const tales = read<Tale>(TALES);
  const eras = read<Era>(ERAS);
  const stories = read<Story>(STORIES);
  const hooks = read<Hook>(HOOKS);
  const settlementBriefs = read<SettlementBrief>(BRIEFS.settlement);
  const communityBriefs = read<CommunityBrief>(BRIEFS.community);
  /** Those that have briefs of their own. A ruin is a site. */
  const living = (settlements ?? []).filter(
    ({ abandoned, peoples }) => !abandoned && Object.values(peoples).some((count) => count > 0),
  );
  const magic = read<Magic>(MAGIC);
  const places = read<{ id: string }>(PLACES);
  const truth = events &&
    people &&
    wars &&
    settlements &&
    artifacts &&
    sites && {
      events: mapOf(events),
      people: mapOf(people),
      wars: mapOf(wars),
      settlements: mapOf(settlements),
      artifacts: mapOf(artifacts),
      sites: mapOf(sites),
      stories: mapOf(stories ?? []),
      grievances: grievances ?? [],
    };
  return [
    ...(rivers && lakes && areas ? checkRivers(rivers, lakes, areas) : []),
    ...(areas ? checkAreas(bundle, manifest, areas) : []),
    ...(events && settlements ? checkHistory(events, settlements) : []),
    ...(events && settlements && routes && deposits
      ? checkTrade(events, settlements, routes, deposits)
      : []),
    ...(events && settlements && realms && people
      ? checkRealms(events, settlements, realms, people)
      : []),
    ...(events && settlements && realms && people && cultures
      ? checkBeginnings(
          CULTURES,
          events,
          cultures,
          { role: "culture", beginnings: ["arrival", "culture-split", "culture-mixing"] },
          [
            ...settlements.flatMap(({ cultures }) => cultures),
            ...realms,
            ...people,
            ...(artifacts ?? []),
            ...(sites ?? []),
          ].map(({ culture }) => culture),
        )
      : []),
    ...(events && settlements && people && religions && powers
      ? [
          ...checkBeginnings(
            RELIGIONS,
            events,
            religions,
            { role: "religion", beginnings: ["arrival", "schism"], others: ["prophecy"] },
            [
              ...settlements.flatMap(({ religions, buildings }) => [
                ...religions.map(({ religion }) => religion),
                ...buildings.flatMap(({ religion }) => religion ?? []),
              ]),
              ...people.map(({ religion }) => religion),
              ...(sites ?? []).flatMap(({ religion }) => religion ?? []),
              ...(organisations ?? []).flatMap(({ religion }) => religion ?? []),
              ...powers.flatMap(({ religion }) => religion ?? []),
            ],
          ),
          ...checkGods(religions, powers, people),
        ]
      : []),
    ...(events && realms && treaties && grievances
      ? checkRelations(events, realms, treaties, grievances)
      : []),
    ...(events && powers && ancientSites && magic && tales
      ? checkPast(events, powers, ancientSites, magic, tales)
      : []),
    ...(events && settlements && deposits && mines
      ? checkLandChanges(events, settlements, deposits, mines)
      : []),
    ...(events && realms && wars ? checkWars(events, realms, wars) : []),
    ...(events && realms && eras
      ? checkEras(events, realms, eras, manifest.year ?? manifest.settings.years)
      : []),
    ...(events && people ? checkPresence(events, people) : []),
    ...(events && settlements && people ? checkSpecial(events, settlements, people) : []),
    ...(events && settlements && realms && people && treaties && wars
      ? checkReplay(events, {
          settlements,
          cultures,
          religions,
          realms,
          people,
          treaties,
          wars,
          artifacts,
        })
      : []),
    ...(events && settlements && people && artifacts
      ? checkArtifacts(events, settlements, people, artifacts)
      : []),
    ...(events && settlements && people && artifacts && sites && mines
      ? checkSites(events, settlements, people, artifacts, sites, mines)
      : []),
    ...(events && settlements && sites && stories
      ? checkStories(events, settlements, sites, stories)
      : []),
    ...(events && settlements && organisations
      ? checkOrganisations(events, settlements, organisations)
      : []),
    ...(truth && organisations && accounts
      ? checkAccounts(truth, organisations, accounts, new Set((powers ?? []).map(({ id }) => id)))
      : []),
    ...(truth && accounts && hooks && communityBriefs
      ? checkHooks(truth, accounts, hooks, communityBriefs)
      : []),
    ...(events && people && artifacts && sites && accounts && names && bundle.has(BRIEFS.site)
      ? checkBriefs(
          Object.fromEntries(
            Object.entries(BRIEFS).map(([kind, path]) => [kind, read<Brief>(path) ?? []]),
          ),
          {
            site: sites,
            account: accounts,
            artifact: artifacts,
            person: people,
            settlement: living,
            community: living,
            hook: hooks ?? [],
            "ancient-site": ancientSites ?? [],
          },
          [
            ...events,
            ...names,
            ...sites.flatMap(({ features }) => features),
            ...(rivers ?? []),
            ...(lakes ?? []),
            ...(mines ?? []),
            ...(powers ?? []),
            ...(stories ?? []).flatMap((story) => [story, ...story.features]),
            ...(hooks ?? []),
            ...(grievances ?? []),
            ...(settlementBriefs ?? []).flatMap(({ must }) => [
              ...must.districts,
              ...must.features,
            ]),
            ...(ancientSites ?? []).flatMap((site) => [site, ...site.objects]),
            ...(magic ?? []),
            ...(tales ?? []),
            ...accounts,
          ].map(({ id }) => id),
          names,
        )
      : []),
    ...(truth && events && bundle.has(BRIEFS.site)
      ? checkAgreement(
          {
            site: read<SiteBrief>(BRIEFS.site) ?? [],
            account: read<AccountBrief>(BRIEFS.account) ?? [],
            artifact: read<ArtifactBrief>(BRIEFS.artifact) ?? [],
            person: read<PersonBrief>(BRIEFS.person) ?? [],
            settlement: settlementBriefs ?? [],
            community: communityBriefs ?? [],
            hook: read<HookBrief>(BRIEFS.hook) ?? [],
          },
          events,
          (fact) => isTrue(fact, truth),
        )
      : []),
    ...(settlementBriefs && communityBriefs && settlements && stories
      ? checkTowns(settlementBriefs, communityBriefs, settlements, stories)
      : []),
    ...(maps && areas && realms
      ? checkMaps(
          maps,
          areas,
          realms,
          [areas, rivers, lakes, places, settlements, sites, realms, roads, routes].flatMap(
            (records) => (records ?? []).map(({ id }) => id),
          ),
        )
      : []),
    ...(names && languages && cultures && events
      ? checkLanguages(languages, names, cultures, events)
      : []),
    ...(names && settlements
      ? checkNames(names, [
          ...settlements,
          ...(cultures ?? []),
          ...(religions ?? []),
          ...(powers ?? []).filter(({ religion }) => religion),
          ...(ancientSites ?? []).filter(({ found }) => found),
          ...(realms ?? []),
          ...(people ?? []),
          ...(wars ?? []),
          ...(artifacts ?? []),
          ...(sites ?? []),
          ...(organisations ?? []),
          ...(accounts ?? []).filter(({ author }) => author !== undefined),
        ])
      : []),
  ];
}

/** L1: every river ends in a lake or the sea and never flows uphill. */
function checkRivers(
  rivers: readonly River[],
  lakes: readonly Lake[],
  areas: readonly Area[],
): Problem[] {
  const problems: Problem[] = [];
  const ends = {
    river: new Map(rivers.map((river) => [river.id, river])),
    lake: new Set(lakes.map(({ id }) => id)),
    sea: new Set(areas.filter(({ kind }) => kind === "sea").map(({ id }) => id)),
  };
  for (const { id, to, points } of rivers) {
    const report = (message: string) =>
      problems.push({ path: RIVERS, message: `${id} ${message}` });
    if (points.some(({ height }, i) => i > 0 && height > points[i - 1]!.height)) {
      report("flows uphill");
    }
    if (!ends[to.kind].has(to.id)) {
      report(`ends in the ${to.kind} ${to.id}, which does not exist`);
      continue;
    }
    // A river can end in another, but following them must lead to a lake or the sea.
    const passed = new Set([id]);
    let end = to;
    while (end.kind === "river" && !passed.has(end.id)) {
      passed.add(end.id);
      end = ends.river.get(end.id)?.to ?? { kind: "sea", id: "" };
    }
    if (end.kind === "river") report("never reaches a lake or the sea");
  }
  return problems;
}

/** L4: every place on land has a continent or island and a region, and every place at sea a sea. */
function checkAreas(bundle: Bundle, manifest: Manifest, areas: readonly Area[]): Problem[] {
  const grid = (layer: string) => {
    const info = manifest.grids.find((info) => info.layer === layer);
    const bytes = info && bundle.get(info.path);
    return bytes && decodeGrid(info, bytes);
  };
  const height = grid("height");
  const landmass = grid("landmass");
  const region = grid("region");
  if (!height || !landmass || !region) return [];
  if (landmass.length !== height.length || region.length !== height.length) {
    return [{ path: AREAS, message: "has maps that differ in size from the height map" }];
  }
  let withoutMass = 0;
  let withoutRegion = 0;
  for (let i = 0; i < height.length; i++) {
    const mass = areas[landmass[i]! - 1]?.kind;
    if (height[i]! < 0) {
      if (mass !== "sea") withoutMass++;
      continue;
    }
    if (mass !== "continent" && mass !== "island") withoutMass++;
    if (areas[region[i]! - 1]?.kind !== "region") withoutRegion++;
  }
  const problems: Problem[] = [];
  const report = (count: number, what: string) => {
    if (count > 0) problems.push({ path: AREAS, message: `leaves ${count} samples ${what}` });
  };
  report(withoutMass, "without a continent, island or sea");
  report(withoutRegion, "on land without a region");
  return problems;
}

/** H2: causes come before their effects. Part of H3: settlements agree with the events that made them. */
function checkHistory(
  events: readonly HistoryEvent[],
  settlements: readonly Settlement[],
): Problem[] {
  const problems: Problem[] = [];
  const known = new Map<string, HistoryEvent>();
  const records = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  let last: HistoryDate = { year: -Infinity, day: 0 };
  for (const event of events) {
    const report = (message: string) =>
      problems.push({ path: EVENTS, message: `${event.id} ${message}` });
    if (isBefore(event.date, last)) report("is not in the order of its date");
    last = event.date;
    // Events are in order, so a cause that comes later is not known yet.
    for (const cause of event.causes) {
      if (!known.has(cause)) report(`is caused by ${cause}, which is not an earlier event`);
    }
    for (const { id } of event.participants) {
      if (id.startsWith("settlement-") && !records.has(id)) report(`has no record for ${id}`);
    }
    if (known.has(event.id)) report("is in the log twice");
    known.set(event.id, event);
  }
  for (const settlement of settlements) {
    const report = (message: string) =>
      problems.push({ path: SETTLEMENTS, message: `${settlement.id} ${message}` });
    const agrees = (type: string, id: string | undefined, date: HistoryDate | undefined) => {
      const event = id === undefined ? undefined : known.get(id);
      return (
        event?.type === type &&
        event.place.settlement === settlement.id &&
        event.date.year === date?.year &&
        event.date.day === date.day
      );
    };
    const { founding, founded, abandonment, abandoned, previous, populations } = settlement;
    if (!agrees("founding", founding, founded)) report("does not agree with its founding");
    if ((abandoned ?? abandonment) && !agrees("abandonment", abandonment, abandoned)) {
      report("does not agree with its abandonment");
    }
    if (abandoned && populations.some(({ year }) => year > abandoned.year)) {
      report("has people after it was abandoned");
    }
    const ruined = previous === undefined ? undefined : records.get(previous)?.abandoned;
    if (previous !== undefined && !(ruined && !isBefore(founded, ruined))) {
      report(`stands on ${previous}, which was not a ruin yet`);
    }
  }
  return problems;
}

/** Part of H3: trade and buildings agree with the settlements and events that they are part of. */
function checkTrade(
  events: readonly HistoryEvent[],
  settlements: readonly Settlement[],
  routes: readonly TradeLeg[],
  deposits: readonly Deposit[],
): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  const records = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  const found = new Set(deposits.map(({ id }) => id));
  for (const { id, participants } of events) {
    for (const { id: deposit, role } of participants) {
      if (role === "deposit" && !found.has(deposit)) {
        problems.push({ path: EVENTS, message: `${id} is about ${deposit}, which does not exist` });
      }
    }
  }
  /** Whether a settlement had people at any time in a year. */
  const hasPeople = (id: string, year: number) => {
    const record = records.get(id);
    return (
      record !== undefined &&
      record.founded.year <= year &&
      year <= (record.abandoned?.year ?? year)
    );
  };
  for (const { id, between, traffic } of routes) {
    const report = (message: string) =>
      problems.push({ path: ROUTES, message: `${id} ${message}` });
    for (const end of between) {
      const record = records.get(end);
      if (!record) report(`goes to ${end}, which does not exist`);
      // Traffic is saved at the end of the years that it counts.
      else if (traffic.some(({ year }) => year < record.founded.year)) {
        report(`has traffic before ${end} was founded`);
      }
    }
  }
  const sales = new Set(
    settlements.flatMap(({ id, trade }) =>
      trade.map(({ good, direction, with: other, loads }) =>
        [id, direction, good, other, loads].join(),
      ),
    ),
  );
  for (const { id, buildings, trade } of settlements) {
    const report = (message: string) =>
      problems.push({ path: SETTLEMENTS, message: `${id} ${message}` });
    for (const { kind, built, construction, material, from } of buildings) {
      const event = byId.get(construction);
      if (
        event?.type !== "construction" ||
        event.place.settlement !== id ||
        event.outcome["built"] !== kind ||
        event.outcome["material"] !== material ||
        event.date.year !== built.year
      ) {
        report(`does not agree with the construction of its ${kind}`);
      }
      if (from !== undefined && !hasPeople(from, built.year)) {
        report(`has a ${kind} made of ${material} from ${from}, where nobody lived`);
      }
    }
    for (const { good, direction, with: other, loads } of trade) {
      const opposite = direction === "bought" ? "sold" : "bought";
      if (!sales.has([other, opposite, good, id, loads].join())) {
        report(`${direction} ${good}, but ${other} does not say so`);
      }
    }
  }
  return problems;
}

/** Part of H3: realms, their rulers and their settlements agree with each other and with the events. */
function checkRealms(
  events: readonly HistoryEvent[],
  settlements: readonly Settlement[],
  realms: readonly Realm[],
  people: readonly Person[],
): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  const known = new Set([...realms, ...people].map(({ id }) => id));
  for (const { id, participants } of events) {
    for (const { id: other } of participants) {
      if (/^(realm|person)-/.test(other) && !known.has(other)) {
        problems.push({ path: EVENTS, message: `${id} has no record for ${other}` });
      }
    }
  }
  /** Whether something changed on a date because of an event that names it. */
  const agrees = (id: string, event: string, date: HistoryDate) => {
    const { participants = [], date: other } = byId.get(event) ?? {};
    return (
      participants.some((participant) => participant.id === id) &&
      other?.year === date.year &&
      other.day === date.day
    );
  };
  const persons = new Map(people.map((person) => [person.id, person]));
  const owned = new Map(realms.map(({ id }) => [id, new Set<string>()]));
  for (const { id, abandoned, owners } of settlements) {
    const last = owners[owners.length - 1]!;
    if (!owners.every(({ from, event }) => agrees(id, event, from))) {
      problems.push({ path: SETTLEMENTS, message: `${id} does not agree with who ruled it` });
    }
    if (!abandoned && last.realm !== undefined) owned.get(last.realm)?.add(id);
  }
  for (const { id, founded, founding, ended, ending, rulers, capitals, settlements } of realms) {
    const report = (message: string) =>
      problems.push({ path: REALMS, message: `${id} ${message}` });
    if (!agrees(id, founding, founded)) report("does not agree with its founding");
    if ((ended ?? ending) && !(ending && ended && agrees(id, ending, ended))) {
      report("does not agree with its end");
    }
    if (!capitals.every(({ from, event }) => agrees(id, event, from))) {
      report("does not agree with the moves of its capital");
    }
    rulers.forEach(({ person, from, to, event }, i) => {
      const { died } = persons.get(person) ?? {};
      if (!agrees(person, event, from)) report(`does not agree with how ${person} came to power`);
      if (died && (!to || isBefore(died, to))) report(`is ruled by ${person}, who is dead`);
      const next = rulers[i + 1]?.from ?? ended;
      if (to?.year !== next?.year || to?.day !== next?.day) report(`has no ruler after ${person}`);
    });
    const own = owned.get(id)!;
    if (own.size !== settlements.length || !settlements.every((town) => own.has(town))) {
      report("does not agree with who rules its settlements");
    }
  }
  const reigns = new Set(
    realms.flatMap(({ id, rulers }) =>
      rulers.map(({ person, from, event }) => [person, id, from.year, from.day, event].join()),
    ),
  );
  for (const { id, parents, spouses, offices, born, birth, died, death } of people) {
    const report = (message: string) =>
      problems.push({ path: PEOPLE, message: `${id} ${message}` });
    if (birth !== undefined && !agrees(id, birth, born)) report("does not agree with their birth");
    if ((died ?? death) && !(died && death && agrees(id, death, died))) {
      report("does not agree with their death");
    }
    if (died && isBefore(died, born)) report("died before they were born");
    if (parents.some((parent) => !persons.has(parent))) report("has a parent without a record");
    for (const { person, from, event } of spouses) {
      if (!persons.get(person)?.spouses.some((other) => other.person === id)) {
        report(`is married to ${person}, who does not say so`);
      }
      if (event !== undefined && !agrees(id, event, from)) report("does not agree with a marriage");
    }
    for (const { office, realm, from, to, event } of offices) {
      if (!agrees(id, event, from)) report(`does not agree with how they became ${office}`);
      if (died && (!to || isBefore(died, to))) report(`is still ${office} after their death`);
      if (office !== "ruler") continue;
      if (!reigns.delete([id, realm, from.year, from.day, event].join())) {
        report(`rules ${realm}, which does not say so`);
      }
    }
  }
  if (reigns.size > 0) {
    problems.push({ path: REALMS, message: `has ${reigns.size} rulers who do not say so` });
  }
  return problems;
}

/**
 * Part of H3: everything that people follow began and ended with an event that agrees, grew out of
 * something older, and has a record if anybody follows it. The place in `beginnings` is the number of
 * parents.
 */
function checkBeginnings(
  path: string,
  events: readonly HistoryEvent[],
  records: readonly Pick<Culture, "id" | "parents" | "began" | "beginning" | "ended" | "ending">[],
  {
    role,
    beginnings,
    others = [],
  }: { role: string; beginnings: readonly string[]; others?: readonly string[] },
  users: readonly string[],
): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  const known = new Map(records.map((record) => [record.id, record]));
  for (const { id, parents, began, beginning, ended, ending } of records) {
    const report = (message: string) => problems.push({ path, message: `${id} ${message}` });
    const types = [beginnings[parents.length], ...(parents.length === 0 ? others : [])];
    if (!types.some((type) => type && agrees(byId.get(beginning), type, id, began))) {
      report("does not agree with its beginning");
    }
    const isOver = (ended ?? ending) !== undefined;
    if (isOver && !(ended && agrees(byId.get(ending ?? ""), `${role}-end`, id, ended))) {
      report("does not agree with its end");
    }
    for (const parent of parents) {
      const other = known.get(parent);
      if (!other || isBefore(began, other.began))
        report(`grew out of ${parent}, which is not older`);
    }
  }
  const missing = new Set(users.filter((id) => !known.has(id)));
  for (const id of missing) problems.push({ path, message: `has no record for ${id}` });
  return problems;
}

/** Mines and damaged buildings agree with the events that changed them. */
function checkLandChanges(
  events: readonly HistoryEvent[],
  settlements: readonly Settlement[],
  deposits: readonly Deposit[],
  mines: readonly Mine[],
): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  const places = new Set(deposits.map(({ id }) => id));
  const homes = new Set(settlements.map(({ id }) => id));
  for (const { id, deposit, settlements: workers, exhausted } of mines) {
    const report = (message: string) => problems.push({ path: MINES, message: `${id} ${message}` });
    if (!places.has(deposit)) report(`is in ${deposit}, which does not exist`);
    for (const worker of workers) {
      if (!homes.has(worker)) report(`was worked from ${worker}, which does not exist`);
    }
    for (const { from, event, to, reopening } of exhausted) {
      if (!agrees(byId.get(event), "mine-exhausted", deposit, from)) {
        report("does not agree with how it ran out");
      }
      if (to && !agrees(byId.get(reopening!), "new-vein", deposit, to)) {
        report("does not agree with how it was opened again");
      }
    }
  }
  for (const { id, buildings } of settlements) {
    for (const { kind, damaged = [] } of buildings) {
      if (damaged.some(({ date, event }) => !agrees(byId.get(event), "disaster", id, date))) {
        problems.push({
          path: SETTLEMENTS,
          message: `${id} does not agree with the damage to its ${kind}`,
        });
      }
    }
  }
  return problems;
}

/** Eras follow one another without a gap, and are about what happened in them. */
function checkEras(
  events: readonly HistoryEvent[],
  realms: readonly Realm[],
  eras: readonly Era[],
  end: number,
): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  const known = new Set(realms.map(({ id }) => id));
  let next = 0;
  for (const { id, from, to, realm, events: own } of eras) {
    const report = (message: string) => problems.push({ path: ERAS, message: `${id} ${message}` });
    if (from !== next || to <= from) report("does not follow the era before it");
    next = to;
    if (realm !== undefined && !known.has(realm)) report(`is about ${realm}, which does not exist`);
    for (const event of own) {
      const year = byId.get(event)?.date.year;
      if (year === undefined || year < from || year > to) {
        report(`lists ${event}, which did not happen in it`);
      }
    }
  }
  if (next !== end)
    problems.push({ path: ERAS, message: `The eras end in ${next}, not in ${end}` });
  return problems;
}

/** H5: whoever takes part in an event has a record, even if less important people have none. */
function checkPresence(events: readonly HistoryEvent[], people: readonly Person[]): Problem[] {
  const known = new Set(people.map(({ id }) => id));
  return events.flatMap(({ id, participants }) =>
    participants
      .filter((other) => other.id.startsWith("person-") && !known.has(other.id))
      .map((other) => ({
        path: EVENTS,
        message: `${id} mentions ${other.id}, who has no record`,
      })),
  );
}

/** Special events agree with the settlements that they gave a purpose, and those who came back. */
function checkSpecial(
  events: readonly HistoryEvent[],
  settlements: readonly Settlement[],
  people: readonly Person[],
): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  for (const { id, purposes = [] } of settlements) {
    if (purposes.some(({ from, event }) => !agrees(byId.get(event), "special", id, from))) {
      problems.push({ path: SETTLEMENTS, message: `${id} has a purpose that nothing gave it` });
    }
  }
  for (const { id, undying } of people) {
    if (undying && !agrees(byId.get(undying.event), "special", id, undying.from)) {
      problems.push({ path: PEOPLE, message: `${id} came back without an event that agrees` });
    }
  }
  return problems;
}

/** What is older than the simulation agrees with its events, and is told about things that exist. */
function checkPast(
  events: readonly HistoryEvent[],
  powers: readonly Power[],
  sites: readonly AncientSite[],
  magic: readonly Magic[],
  tales: readonly Tale[],
): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  const named = new Set([...powers, ...sites].map(({ id }) => id));
  const known = new Set([
    ...named,
    ...events.map(({ id }) => id),
    ...magic.map(({ id }) => id),
    ...sites.flatMap(({ objects }) => objects.map(({ id }) => id)),
  ]);
  for (const site of sites) {
    const { id, building, built, ruining, ruined, finding, found, power } = site;
    const report = (message: string) =>
      problems.push({ path: ANCIENT_SITES, message: `${id} ${message}` });
    if (!agrees(byId.get(building), "ancient", id, built)) report("does not agree with its making");
    if (ruined && !agrees(byId.get(ruining!), "ancient", id, ruined)) {
      report("does not agree with its fall");
    }
    if (found && !agrees(byId.get(finding!), "ancient-site-found", id, found)) {
      report("does not agree with how it was found");
    }
    if (power !== undefined && !named.has(power)) report(`belongs to ${power}, which is unknown`);
  }
  for (const { id, about, truth, myths } of tales) {
    const report = (message: string) => problems.push({ path: TALES, message: `${id} ${message}` });
    if (!known.has(about)) report(`is about ${about}, which does not exist`);
    for (const text of [truth, ...myths.map(({ text }) => text)]) {
      for (const [, name] of text.matchAll(NAMES_IN_TEXT)) {
        if (!named.has(name!)) report(`mentions ${name}, which does not exist`);
      }
    }
  }
  return problems;
}

/** Every religion has a god and, unless it is one of the oldest, a founder. */
function checkGods(
  religions: readonly Religion[],
  powers: readonly Power[],
  people: readonly Person[],
): Problem[] {
  const gods = new Set(powers.map(({ id }) => id));
  const persons = new Set(people.map(({ id }) => id));
  return religions.flatMap(({ id, power, founder }) => [
    ...(gods.has(power) ? [] : [{ path: RELIGIONS, message: `${id} has a god without a record` }]),
    ...(founder === undefined || persons.has(founder)
      ? []
      : [{ path: RELIGIONS, message: `${id} has a founder without a record` }]),
  ]);
}

/** Part of H3: treaties and grievances agree with the realms and events that they are about. */
function checkRelations(
  events: readonly HistoryEvent[],
  realms: readonly Realm[],
  treaties: readonly Treaty[],
  grievances: readonly Grievance[],
): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  const known = new Map(realms.map((realm) => [realm.id, realm]));
  /** Whether an event on this date names at least so many of these realms. */
  const agrees = (id: string, date: HistoryDate, both: readonly string[], least: number) => {
    const event = byId.get(id);
    if (event?.date.year !== date.year || event.date.day !== date.day) return false;
    const named = both.filter((realm) => event.participants.some(({ id }) => id === realm));
    return named.length >= least;
  };
  for (const { id, between, from, event, to, ending } of treaties) {
    const report = (message: string) =>
      problems.push({ path: TREATIES, message: `${id} ${message}` });
    const parties = between.map((realm) => known.get(realm));
    if (parties.includes(undefined)) report("is between realms without a record");
    if (!agrees(event, from, between, 2)) report("does not agree with how it began");
    if ((to ?? ending) && !(to && ending && agrees(ending, to, between, 1))) {
      report("does not agree with how it ended");
    }
    if (parties.some((realm) => realm?.ended && (!to || isBefore(realm.ended, to)))) {
      report("goes on after one of its realms ended");
    }
  }
  for (const { id, holder, against, event } of grievances) {
    const report = (message: string) =>
      problems.push({ path: GRIEVANCES, message: `${id} ${message}` });
    if (!known.has(holder) || !known.has(against)) report("is between realms without a record");
    if (!byId.has(event)) report(`is about ${event}, which is not in the log`);
  }
  return problems;
}

/** Every war has a cause, and agrees with the realms and events that it is about. */
function checkWars(
  events: readonly HistoryEvent[],
  realms: readonly Realm[],
  wars: readonly War[],
): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  const known = new Map(realms.map((realm) => [realm.id, realm]));
  const battles = new Map(wars.map(({ id }) => [id, 0]));
  for (const { id, type, participants } of events) {
    const war = participants.find(({ role }) => role === "war")?.id;
    if (war === undefined) continue;
    if (!battles.has(war))
      problems.push({ path: EVENTS, message: `${id} has no record for ${war}` });
    if (type === "battle" || type === "siege") battles.set(war, (battles.get(war) ?? 0) + 1);
  }
  for (const war of wars) {
    const { id, attackers, defenders, began, beginning, ended, ending } = war;
    const report = (message: string) => problems.push({ path: WARS, message: `${id} ${message}` });
    const agrees = (event: string, date: HistoryDate, ...realms: string[]) => {
      const { date: other, participants = [] } = byId.get(event) ?? {};
      return (
        other?.year === date.year &&
        other.day === date.day &&
        participants.some((participant) => realms.includes(participant.id))
      );
    };
    if (!byId.get(beginning)?.causes.length) report("has no cause");
    for (const { realm, from, event } of [...attackers, ...defenders]) {
      if (!known.has(realm)) report(`is fought by ${realm}, which has no record`);
      if (!agrees(event, from, realm)) report(`does not agree with how ${realm} joined it`);
    }
    const leaders = [attackers[0]!.realm, defenders[0]!.realm];
    if (!agrees(beginning, began, ...leaders)) report("does not agree with how it began");
    if ((ended ?? ending) && !(ended && ending && agrees(ending, ended, ...leaders))) {
      report("does not agree with how it ended");
    }
    if (battles.get(id) !== war.battles) report("does not agree with its battles");
  }
  return problems;
}

/** Part of H3: artifacts agree with the people, settlements and events that they are about. */
function checkArtifacts(
  events: readonly HistoryEvent[],
  settlements: readonly Settlement[],
  people: readonly Person[],
  artifacts: readonly Artifact[],
): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  const persons = new Map(people.map((person) => [person.id, person]));
  const towns = new Set(settlements.map(({ id }) => id));
  const known = new Set(artifacts.map(({ id }) => id));
  for (const { id, participants } of events) {
    for (const { id: other, role } of participants) {
      if (role === "artifact" && !known.has(other)) {
        problems.push({ path: EVENTS, message: `${id} has no record for ${other}` });
      }
    }
  }
  for (const artifact of artifacts) {
    const { id, made, making, maker, settlement, materials, owners, whereabouts } = artifact;
    const report = (message: string) =>
      problems.push({ path: ARTIFACTS, message: `${id} ${message}` });
    const event = byId.get(making);
    const isThere = (role: string, other: string) =>
      event?.participants.some((own) => own.role === role && own.id === other);
    if (
      event?.type !== "making" ||
      event.date.year !== made.year ||
      event.date.day !== made.day ||
      event.place.settlement !== settlement ||
      !isThere("maker", maker) ||
      materials.some(({ from }) => from !== undefined && !isThere("supplier", from))
    ) {
      report("does not agree with its making");
    }
    if (!event?.causes.length) report("was made for no reason");
    if (!towns.has(settlement)) report("was made in a settlement without a record");
    owners.forEach(({ person, from }, i) => {
      const { died } = persons.get(person) ?? {};
      const next = owners[i + 1]?.from ?? whereabouts.since;
      if (!persons.has(person)) report(`was owned by ${person}, who has no record`);
      if (died && isBefore(died, from)) report(`was given to ${person}, who was dead`);
      if (died && isBefore(died, next)) report(`belonged to ${person} after their death`);
    });
    const { state, person, place, event: since } = whereabouts;
    if ((state === "owned") !== (place === undefined)) report("does not say where it is");
    const { burial, died } = persons.get(person ?? owners[owners.length - 1]!.person) ?? {};
    if (state === "owned" && died) report("belongs to someone who is dead");
    if (state === "buried" && burial?.event !== since) report("is in a grave that does not exist");
  }
  return problems;
}

/** The events in which each kind of site comes about. */
const SITE_EVENTS: Record<Site["purpose"], readonly string[]> = {
  tomb: ["tomb-building"],
  ruin: ["abandonment"],
  battlefield: ["battle", "siege"],
  monument: ["monument-building"],
  shrine: ["shrine-building"],
  mine: ["mine-opening"],
  "old-road": ["road-loss"],
  lair: ["lair"],
};

/** Sites agree with the events that they come from, and with the people and artifacts in them. */
function checkSites(
  events: readonly HistoryEvent[],
  settlements: readonly Settlement[],
  people: readonly Person[],
  artifacts: readonly Artifact[],
  sites: readonly Site[],
  mines: readonly Mine[],
): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  const persons = new Map(people.map((person) => [person.id, person]));
  const known = new Set(sites.map(({ id }) => id));
  const inside = new Set<string>();
  for (const { id, place } of events) {
    if (place.site !== undefined && !known.has(place.site)) {
      problems.push({ path: EVENTS, message: `${id} has no record for ${place.site}` });
    }
  }
  const towns = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  const pits = new Map(mines.map((mine) => [mine.id, mine]));
  for (const site of sites) {
    const { id, x, y, purpose, of, settlement, person, built, building, ended } = site;
    const { features, haunting, lair, legend } = site;
    const report = (message: string) => problems.push({ path: SITES, message: `${id} ${message}` });
    /** Whether an event of a type happened on a date, and at the site unless it is older than that. */
    const isFrom = (event: string, types: readonly string[], date: HistoryDate, isHere = true) => {
      const { type, date: other, place } = byId.get(event) ?? {};
      return (
        types.includes(type ?? "") && (!isHere || place?.site === id) && isSameDate(other, date)
      );
    };
    const isOlder = purpose === "ruin" || purpose === "battlefield";
    if (!isFrom(building, SITE_EVENTS[purpose], built, !isOlder)) {
      report("does not agree with its building");
    }
    if (ended && isBefore(ended, built)) report("was gone before it was there");
    if (settlement !== undefined && !towns.has(settlement)) report(`is near ${settlement}`);
    if (purpose === "ruin") {
      const town = towns.get(of ?? "");
      const later = settlements.find(({ previous }) => previous === of);
      if (town?.abandonment !== building || town.x !== x || town.y !== y) {
        report(`is the ruin of ${of}, which is somewhere else`);
      }
      if (!isSameDate(ended, later?.founded)) report("does not agree with who built on it");
    }
    if (purpose === "mine") {
      const mine = pits.get(of ?? "");
      if (mine?.x !== x || mine.y !== y) report(`is the mine ${of}, which is somewhere else`);
    }
    const held = features.flatMap(({ holds }) => holds);
    for (const other of held) if (other !== person) inside.add(`${other} ${id}`);
    const before = new Set<string>();
    for (const { id: feature, place, from } of features) {
      const isReached =
        place === "open"
          ? from === undefined
          : from !== undefined
            ? before.has(from)
            : before.size === 0 && place === "way";
      if (!isReached) report(`has no way to ${feature}`);
      if (place === "way") before.add(feature);
    }
    if (lair) {
      const { since, until, event } = lair;
      if (!isFrom(event, ["lair"], since)) report("does not agree with its lair");
      if (until && !isBefore(since, until)) report("was left before anybody came");
      if (ended && !until) report("has a lair, although it is gone");
    }
    if (legend && !isSameDate(byId.get(legend.event)?.date, legend.since)) {
      report("does not agree with its legend");
    }
    if (purpose !== "tomb") {
      if (haunting || person !== undefined) report("is a grave, but not a tomb");
      continue;
    }
    const { burial, manner } = persons.get(person ?? "") ?? {};
    if (person === undefined || burial?.site !== id || burial.x !== x || burial.y !== y) {
      report(`is the grave of ${person}, who is not buried there`);
    }
    if (!held.includes(person!)) report("has no place for its dead");
    if (!haunting) continue;
    const { person: ghost, since, event, weakness, wields } = haunting;
    if (wields !== undefined && !held.includes(wields)) report(`does not hold ${wields}`);
    if (!isFrom(event, ["haunting"], since)) report("does not agree with its haunting");
    if (!byId.get(event)?.causes.length) report("is haunted for no reason");
    const { about, value, events: shown } = weakness.fact;
    if (ghost !== person || about !== ghost || value !== manner?.fighting) {
      report("is haunted by someone with another way of fighting");
    }
    if (!shown.every((other) => byId.has(other))) report("has a weakness that never showed");
  }
  for (const { id, whereabouts } of artifacts) {
    const site = whereabouts.place?.site;
    if (site !== undefined && !inside.delete(`${id} ${site}`)) {
      problems.push({ path: ARTIFACTS, message: `${id} is not in ${site}` });
    }
  }
  for (const other of inside) {
    problems.push({ path: SITES, message: `holds ${other.replace(" ", ", which is not in ")}` });
  }
  return problems;
}

/** Stories happen where somebody lives, for a reason, and what they add to a site is there. */
export function checkStories(
  events: readonly HistoryEvent[],
  settlements: readonly Settlement[],
  sites: readonly Site[],
  stories: readonly Story[],
): Problem[] {
  const problems: Problem[] = [];
  const byId = mapOf(events);
  const towns = mapOf(settlements);
  const places = mapOf(sites);
  const added = new Map(
    sites.flatMap(({ id, features }) =>
      features.flatMap((own) =>
        own.added ? [[own.id, { site: id, date: own.added }] as const] : [],
      ),
    ),
  );
  for (const { id, settlement, site, began, ended, features, groups, ...own } of stories) {
    const report = (message: string) =>
      problems.push({ path: STORIES, message: `${id} ${message}` });
    const event = byId.get(own.beginning);
    const isAgreed =
      event?.scope === "local" &&
      event.causes.length > 0 &&
      isSameDate(event.date, began) &&
      event.place.settlement === settlement &&
      event.place.site === site;
    if (!isAgreed) report("does not agree with its beginning");
    const town = towns.get(settlement);
    if (!town || isBefore(began, town.founded)) report(`is in ${settlement} before anybody was`);
    const last = town?.abandoned;
    if (last && (!ended || isBefore(last, ended))) report(`goes on when ${settlement} is a ruin`);
    if (ended && !isBefore(began, ended)) report("was over before it began");
    if (site !== undefined && !places.has(site)) report(`is in ${site}, which does not exist`);
    const known = new Set(features.map((feature) => feature.id));
    for (const { id: feature, from } of features) {
      const { site: other, date } = added.get(feature) ?? {};
      added.delete(feature);
      if (other !== site || (site !== undefined && !isSameDate(date, began))) {
        report(`does not have ${feature} where it is`);
      }
      const isThere =
        from === undefined ||
        known.has(from) ||
        places.get(site ?? "")?.features.some((way) => way.id === from);
      if (!isThere) report(`has no way to ${feature}`);
    }
    for (const place of [
      ...groups.map(({ feature }) => feature),
      ...(own.relation?.between ?? []),
    ]) {
      if (!known.has(place)) report(`has no ${place}`);
    }
    for (const { wanted } of groups) {
      if (wanted && !byId.has(wanted.for)) report("has somebody who is wanted for nothing");
    }
  }
  for (const [feature, { site }] of added) {
    problems.push({ path: SITES, message: `${site} has ${feature}, which belongs to no story` });
  }
  return problems;
}

/** Organisations use a building that is there, and last no longer than their settlement. */
function checkOrganisations(
  events: readonly HistoryEvent[],
  settlements: readonly Settlement[],
  organisations: readonly Organisation[],
): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(events.map((event) => [event.id, event]));
  const towns = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  const known = new Set(organisations.map(({ id }) => id));
  for (const organisation of organisations) {
    const { id, seat, building, founded, founding, ended, ending, religion } = organisation;
    const report = (message: string) =>
      problems.push({ path: ORGANISATIONS, message: `${id} ${message}` });
    const town = towns.get(seat);
    if (!agrees(byId.get(founding), "organisation-founding", id, founded)) {
      report("does not agree with its founding");
    }
    const house = town?.buildings.find(({ kind }) => kind === building);
    if (!house || isBefore(founded, house.built)) report(`has no ${building} in ${seat}`);
    // One that serves a religion also closes when its settlement takes up another one.
    const turned = town?.religions.find(({ event }) => event === ending);
    const end =
      religion !== undefined && turned && turned.religion !== religion
        ? turned.from
        : ending === town?.abandonment && town?.abandoned;
    if (end === false || !isSameDate(ended, end)) report("does not end with its settlement");
    for (const other of [organisation.mother, organisation.parted]) {
      if (other !== undefined && !known.has(other))
        report(`grew out of ${other}, which is unknown`);
    }
  }
  return problems;
}

function mapOf<T extends { id: string }>(records: readonly T[]): Map<string, T> {
  return new Map(records.map((record) => [record.id, record]));
}

/** What accounts are checked against. */
interface Truth {
  events: ReadonlyMap<string, HistoryEvent>;
  people: ReadonlyMap<string, Person>;
  wars: ReadonlyMap<string, War>;
  settlements: ReadonlyMap<string, Settlement>;
  artifacts: ReadonlyMap<string, Artifact>;
  sites: ReadonlyMap<string, Site>;
  stories: ReadonlyMap<string, Story>;
  grievances: readonly Grievance[];
}

/** Whether a fact is what the records say. */
function isTrue(
  { about, kind, value, with: other, events: shown }: Fact,
  { events, people, wars, settlements, artifacts, sites, stories, grievances }: Truth,
): boolean {
  const war = wars.get(about);
  const site = sites.get(about);
  const outcomes = (name: string) => shown.map((event) => events.get(event)?.outcome[name]);
  const say = (...values: unknown[]) => values.some((own) => String(own) === value);
  switch (kind) {
    case "reason":
      return say(war?.reason);
    case "winner":
      return say(war?.winner, ...(war ? outcomes("winner") : []));
    case "deaths": {
      const fallen = shown.map((event) => {
        const { outcome = {} } = events.get(event) ?? {};
        return Number(outcome["attackers-lost"]) + Number(outcome["defenders-lost"]);
      });
      return say(...outcomes("deaths"), war && war.lost.attackers + war.lost.defenders, ...fallen);
    }
    case "fighting":
      return say(people.get(about)?.manner.fighting);
    case "deed":
      return shown.some(
        (event) =>
          say(events.get(event)?.outcome["deed"]) &&
          events.get(event)!.participants.some(({ id, role }) => id === about && role === "hero"),
      );
    case "remembered": {
      const artifact = artifacts.get(other ?? "");
      if (artifact)
        return value === "weapon" && artifact.owners.some((own) => own.person === about);
      const battle = events.get(other ?? "");
      if (!battle || value === "weapon") return false;
      const role = battle.participants.find(
        ({ id, role }) => id === about && role.endsWith("-commander"),
      )?.role;
      const side = role?.startsWith("attacking") ? "attackers" : "defenders";
      return role !== undefined && (battle.outcome["winner"] === side) === (value === "victory");
    }
    case "mark":
      return say(artifacts.get(about)?.mark?.kind);
    case "place": {
      const { state, place } = artifacts.get(about)?.whereabouts ?? {};
      return value === state && place?.site === other;
    }
    case "haunted":
      return say(site?.haunting?.kind) && site?.haunting?.person === other;
    case "dwellers":
      return say(site?.lair?.kind);
    case "count":
      return say(site?.lair?.count);
    case "fall":
      return settlements.has(about) && say(...outcomes("reason"));
    case "people":
      return settlements.has(about) && say(...outcomes("peak"));
    case "cause":
      return shown.includes(people.get(about)?.death ?? "") && say(...outcomes("reason"));
    case "act":
      return say(...outcomes("special"), ...shown.map((event) => events.get(event)?.type));
    case "hiding": {
      return [...stories.values()].some(
        ({ site, settlement, features, groups }) =>
          (site ?? settlement) === about &&
          features.some((own) => own.id === other && own.kind === value) &&
          groups.some(({ feature }) => feature === other),
      );
    }
    case "quarrel": {
      const story = stories.get(other ?? "");
      return (
        story?.settlement === about && shown.includes(story.beginning) && say(...outcomes("what"))
      );
    }
    case "grievance":
      return grievances.some(
        ({ holder, against, reason, event }) =>
          holder === about && against === other && reason === value && shown.includes(event),
      );
    case "taken": {
      const owner = settlements.get(about)?.owners.at(-1);
      return owner?.realm === other && shown.includes(owner!.event);
    }
    case "owner": {
      const owner = artifacts.get(about)?.owners.at(-1);
      return owner?.person === other && say(owner?.how);
    }
    default:
      return false;
  }
}

/** G3: whatever a hook needs is true, and somebody can still find it out. */
export function checkHooks(
  truth: Truth,
  accounts: readonly Account[],
  hooks: readonly Hook[],
  communities: readonly CommunityBrief[],
): Problem[] {
  const problems: Problem[] = [];
  const told = mapOf(accounts);
  const knows = new Map(communities.map(({ subject, must }) => [subject, must.knows]));
  for (const { id, needs, clues, settlement } of hooks) {
    const report = (message: string) => problems.push({ path: HOOKS, message: `${id} ${message}` });
    const isLiving = (town: string) => {
      const { abandoned } = truth.settlements.get(town) ?? { abandoned: true };
      return !abandoned;
    };
    if (!isLiving(settlement)) report(`begins in ${settlement}, where nobody lives`);
    for (const fact of needs) {
      if (!isTrue(fact, truth)) report(`needs a ${fact.kind} that is not true`);
      if (!clues.some((clue) => clue.fact === fact.id)) report(`has no clue to ${fact.id}`);
    }
    for (const { fact, account, ...place } of clues) {
      const isReachable =
        account === undefined
          ? knows.get(place.settlement ?? "")?.some((own) => own.id === fact)
          : told.get(account)?.facts.some((own) => own.id === fact) &&
            told
              .get(account)!
              .copies.some(
                (copy) =>
                  !copy.lost &&
                  copy.settlement === place.settlement &&
                  copy.organisation === place.organisation &&
                  copy.feature === place.feature,
              ) &&
            (place.settlement === undefined || isLiving(place.settlement));
      if (!isReachable) report(`has a clue to ${fact} that nobody can find`);
    }
  }
  return problems;
}

/**
 * G4: accounts are written or told by those who could know, everything that they must say is true, and
 * whatever they get wrong or leave out is known.
 */
function checkAccounts(
  truth: Truth,
  organisations: readonly Organisation[],
  accounts: readonly Account[],
  gods: ReadonlySet<string>,
): Problem[] {
  const problems: Problem[] = [];
  const { events: byId, people, wars, settlements, artifacts, sites } = truth;
  const writers = new Map(organisations.map((organisation) => [organisation.id, organisation]));
  const subjects: { has(id: string): boolean }[] = [
    wars,
    people,
    settlements,
    artifacts,
    sites,
    gods,
  ];
  for (const account of accounts) {
    const { id, kind, about, written, writing, author, viewpoint, facts, copies } = account;
    // Bundles from before 0.36.0 do not have them.
    const { errors = [], omits = [], scenes = [] } = account as Partial<Account>;
    const report = (message: string) =>
      problems.push({ path: ACCOUNTS, message: `${id} ${message}` });
    if (!subjects.some((records) => records.has(about))) {
      report(`is about ${about}, which does not exist`);
    }
    const isBook = kind === "book" || kind === "life";
    if (isBook !== (author !== undefined)) report("has the wrong kind of author");
    if (isBook && !agrees(byId.get(writing ?? ""), "writing", id, written)) {
      report("does not agree with its writing");
    }
    const war = wars.get(about);
    if (
      war &&
      isBook &&
      ![...war.attackers, ...war.defenders].some(({ realm }) => realm === viewpoint)
    ) {
      report(`takes the side of ${viewpoint}, which was not in ${about}`);
    }
    for (const organisation of [author, ...copies.map((copy) => copy.organisation)]) {
      if (organisation === undefined) continue;
      const { founded, ended } = writers.get(organisation) ?? {};
      if (!founded || isBefore(written, founded) || (ended && !isBefore(written, ended))) {
        report(`belongs to ${organisation}, which was not there`);
      }
    }
    for (const { organisation, settlement, site: place, feature, lost } of copies) {
      if (isBook) {
        const { seat, ended } = writers.get(organisation ?? "") ?? {};
        if (seat !== settlement || !isSameDate(lost, ended)) {
          report(`has a copy that is not with ${organisation}`);
        }
      } else if (kind === "inscription" || kind === "mural") {
        const site = sites.get(place ?? "");
        if (!site?.features.some((own) => own.id === feature)) {
          report(`is at ${feature}, which does not exist`);
        }
        if (site?.building !== writing || !isSameDate(site?.built, written)) {
          report("is not as old as its site");
        }
      } else {
        const { founded, abandoned } = settlements.get(settlement ?? "") ?? {};
        const isThere = founded && !isBefore(written, founded);
        const isLeft = abandoned && (!lost || isBefore(abandoned, lost));
        if (!isThere || isLeft || (lost && !isBefore(written, lost))) {
          report(`is told in ${settlement}, where nobody could`);
        }
      }
    }
    const known = new Set(account.events);
    for (const event of known) {
      const { date } = byId.get(event) ?? {};
      if (!date || isBefore(written, date) || (isBook && !isBefore(date, written))) {
        report(`tells of ${event} before it happened`);
      }
    }
    const told = new Set(facts.map((fact) => fact.id));
    const others = [...errors.map(({ truth }) => truth), ...omits.map(({ fact }) => fact)];
    for (const fact of [...facts, ...others]) {
      const { about: subject, kind, events: shown } = fact;
      if (shown.length === 0 || !shown.every((event) => known.has(event))) {
        report(`does not say how it knows the ${kind} of ${subject}`);
      }
      if (!isTrue(fact, truth)) report(`is wrong about the ${kind} of ${subject}`);
    }
    for (const { id: fact } of others) {
      if (told.has(fact)) report(`says ${fact}, but also does not`);
    }
    for (const { truth: fact, says } of errors) {
      if (isTrue({ ...fact, ...says }, truth) && says.about === fact.about) {
        report(`is right about the ${says.kind} of ${says.about}, which should be wrong`);
      }
    }
    if ((kind === "mural") !== scenes.length > 0) report("is not a mural, or shows nothing");
    for (const { event, figures } of scenes) {
      // A heroic deed is shown together with the battle that it was part of.
      const { participants = [], causes = [] } = byId.get(event) ?? {};
      const present = [
        ...participants,
        ...causes.flatMap((cause) => byId.get(cause)?.participants ?? []),
      ];
      if (!known.has(event)) report(`shows ${event}, which it does not know`);
      if (!figures.every(({ id }) => present.some((other) => other.id === id))) {
        report(`shows someone who was not in ${event}`);
      }
    }
  }
  return problems;
}

/** Whether an event is of a type, happened on a date, and something took part in it. */
function agrees(
  event: HistoryEvent | undefined,
  type: string,
  participant: string,
  date: HistoryDate,
): boolean {
  return (
    event?.type === type &&
    isSameDate(event.date, date) &&
    event.participants.some(({ id }) => id === participant)
  );
}

/** Everything with a record has one name, and no two things share one. */
function checkNames(names: readonly NamedThing[], records: readonly { id: string }[]): Problem[] {
  const problems: Problem[] = [];
  const report = (message: string) => problems.push({ path: NAMES, message });
  const named = new Set<string>();
  const used = new Set<string>();
  for (const { id, name } of names) {
    if (named.has(id)) report(`names ${id} twice`);
    if (used.has(name)) report(`gives the name ${name} to more than one thing`);
    named.add(id);
    used.add(name);
  }
  for (const { id } of records) if (!named.has(id)) report(`has no name for ${id}`);
  return problems;
}

/**
 * Every culture has one language, which grew out of those of its parents. Every name is in one of them,
 * and changed for a reason.
 */
function checkLanguages(
  languages: readonly Language[],
  names: readonly NamedThing[],
  cultures: readonly Culture[],
  events: readonly HistoryEvent[],
): Problem[] {
  const problems: Problem[] = [];
  const known = new Map(languages.map((language) => [language.id, language]));
  for (const { id, parents, began } of cultures) {
    const own = languages.filter(({ culture }) => culture === id);
    const report = (message: string) =>
      problems.push({ path: LANGUAGES, message: `${id} ${message}` });
    if (own.length !== 1) {
      report(`has ${own.length} languages instead of one`);
      continue;
    }
    const spoken = own[0]!.parents.map((parent) => known.get(parent)?.culture);
    if (spoken.join() !== parents.join() || !isSameDate(own[0]!.began, began)) {
      report("has a language that does not agree with how it began");
    }
  }
  const byId = new Map(events.map((event) => [event.id, event]));
  for (const { id, language, earlier = [] } of names) {
    const report = (message: string) => problems.push({ path: NAMES, message: `${id} ${message}` });
    for (const used of [language, ...earlier.map((name) => name.language)]) {
      if (!known.has(used)) report(`has a name in the unknown language ${used}`);
    }
    earlier.forEach(({ until, event }, i) => {
      const cause = byId.get(event);
      if (!isSameDate(cause?.date, until) || !cause!.participants.some((own) => own.id === id)) {
        report("changed its name without an event that agrees");
      }
      if (i > 0 && isBefore(until, earlier[i - 1]!.until)) report("has names in the wrong order");
    });
  }
  return problems;
}

/** Whether two dates are the same, or both missing. */
function isSameDate(a: HistoryDate | undefined, b: HistoryDate | undefined): boolean {
  return a?.year === b?.year && a?.day === b?.day;
}

function isBefore(a: HistoryDate, b: HistoryDate): boolean {
  return a.year < b.year || (a.year === b.year && a.day < b.day);
}
