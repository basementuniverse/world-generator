import type {
  Account,
  Artifact,
  Culture,
  HistoryEvent,
  Hook,
  Manifest,
  Person,
  Realm,
  Religion,
  Settlement,
  Site,
  Story,
  War,
} from "@world-generator/schemas";
import { readLines } from "./basics/json.ts";
import type { Bundle } from "./bundle/bundle.ts";
import { summariseHistory } from "./history/summary.ts";

/** What a survey measures in each world, with a label for people. Shares are in %. */
export const measures = {
  people: "people at the end",
  peoples: "peoples that survive",
  cultures: "cultures at the end",
  "cultures-ended": "cultures that nobody has any more",
  religions: "religions at the end",
  "religions-ended": "religions that nobody follows any more",
  "largest-religion": "% of all people in the largest religion",
  settlements: "settlements at the end",
  ruins: "ruins at the end",
  destroyed: "settlements destroyed by war",
  "realms-early": "realms after a third of the time",
  "realms-late": "realms after two thirds",
  realms: "realms at the end",
  "realm-years": "years that a fallen realm lasted",
  "largest-share": "% of all people in the largest realm",
  "largest-share-peak": "most % that one realm ever had",
  "realms-founded": "realms founded, each century",
  "realms-ended": "realms ended, each century",
  splits: "splits, each century",
  wars: "wars, each century",
  "war-years": "years that a war lasted",
  battles: "battles in a war",
  "won-by-attackers": "% of wars won by attackers",
  "won-by-smaller": "% of wars won by the smaller realm",
  upsets: "battles won against the odds, each century",
  conquests: "conquests, each century",
  alliances: "alliances, each century",
  heroes: "heroes",
  fighting: "% of leaders and heroes with the commonest way of fighting",
  artifacts: "artifacts made",
  owners: "owners that an artifact had",
  tombs: "tombs",
  hauntings: "haunted tombs",
  battlefields: "battlefields",
  monuments: "monuments and shrines",
  mines: "mines",
  oldRoads: "old roads",
  lairs: "places that something moved into",
  legends: "legendary sites",
  accounts: "books about wars",
  disagreeing: "wars that both sides wrote about",
  walls: "inscriptions and murals",
  rumours: "rumours and legends",
  wrong: "% of accounts that get something wrong",
  stories: "local stories",
  hooks: "hooks",
  secrets: "of them, with something to find out",
  lives: "lives of the dead who haunt their tombs",
  famines: "famines, each century",
  events: "events",
  caused: "% of events with a cause",
  "longest-chain": "events in the longest chain of causes",
  nudged: "% of events that needed a nudge",
  special: "special events",
  "gods-acting": "of them, with a god who takes part",
} as const;
export type Measure = keyof typeof measures;

/** Situations that a good history produces by itself, from section 3.2 of the specification. */
export const situations = {
  "fallen-hero": "a hero who died, and whose war is known",
  "hero-grave": "a hero buried with an artifact",
  "haunted-hero": "a haunted tomb of someone who fought in a war, with an artifact",
  "heros-tomb": "such a tomb, and a book that tells how to beat the haunting",
  "parted-ports": "ports that trade, in realms that parted in peace",
  "port-and-oak": "two such ports, and one of them has a building of material from far away",
  "village-quarrel":
    "a settlement with two places that are rivals, and a mine where somebody wanted hides",
  "foreign-material": "a building of material from far away",
  "lasting-grudge": "a war over something that happened 30 years before",
  "fallen-capital": "a ruined capital",
} as const;
export type Situation = keyof typeof situations;

export interface WorldMeasures {
  values: Record<Measure, number>;
  situations: Record<Situation, boolean>;
  /** How many wars there were for each reason. */
  reasons: Partial<Record<War["reason"], number>>;
}

/** Measures the history of a valid bundle, to compare it with others. */
export function measureWorld(bundle: Bundle, manifest: Manifest): WorldMeasures {
  const read = <T>(path: string) => [...readLines(bundle.get(path)!)] as T[];
  const events = read<HistoryEvent>("history/events.ndjson");
  const religions = read<Religion>("records/religions.ndjson");
  const cultures = read<Culture>("records/cultures.ndjson");
  const people = read<Person>("records/people.ndjson");
  const realms = read<Realm>("records/realms.ndjson");
  const settlements = read<Settlement>("records/settlements.ndjson");
  const wars = read<War>("records/wars.ndjson");
  const artifacts = read<Artifact>("records/artifacts.ndjson");
  const sites = read<Site>("records/sites.ndjson");
  const accounts = read<Account>("legacy/accounts.ndjson");
  const stories = read<Story>("legacy/stories.ndjson");
  const hooks = read<Hook>("legacy/hooks.ndjson");
  const books = accounts.filter(({ kind }) => kind === "book");
  const count = (purpose: Site["purpose"]) =>
    sites.filter((site) => site.purpose === purpose).length;
  /** Haunted tombs of those who fought in a war, with something in them that is worth finding. */
  const haunted = sites.filter(
    ({ haunting, features }) =>
      haunting?.weakness.fact.events.length && features.some(({ holds }) => holds.length > 1),
  );
  /** What can be read somewhere. */
  const readable = new Set(
    accounts
      .filter(({ copies }) => copies.some(({ lost }) => !lost))
      .flatMap(({ facts }) => facts.map(({ id }) => id)),
  );
  const { years, peoples, settlements: towns, events: counts } = summariseHistory(bundle, manifest);
  const everyone = peoples.reduce((sum, own) => sum + own.people, towns.people);
  const fighters = new Map<string, number>();
  for (const { manner } of people) {
    const { fighting } = manner;
    if (fighting !== undefined) fighters.set(fighting, (fighters.get(fighting) ?? 0) + 1);
  }
  const each = (type: string) => ((counts[type] ?? 0) / years) * 100;
  const byId = new Map(events.map((event) => [event.id, event]));
  const partedPorts = findPartedPorts(settlements, realms, byId);

  const saved = [...new Set(realms.flatMap(({ sizes }) => sizes.map(({ year }) => year)))];
  const sizesAt = (year: number) =>
    realms.flatMap(({ sizes }) => sizes.filter((size) => size.year === year));
  /** The realms at the last saved year before a share of the time had passed. */
  const realmsAfter = (share: number) =>
    sizesAt(Math.max(0, ...saved.filter((year) => year <= years * share))).length;
  const largest = (year: number) => Math.max(0, ...sizesAt(year).map((size) => size.people));
  // Those outside of any realm are only counted at the end, so before that it is a share of these.
  const shares = saved
    .filter((year) => sizesAt(year).length > 1)
    .map((year) => largest(year) / sizesAt(year).reduce((sum, size) => sum + size.people, 1));

  /** How many events led to each one, one after another. */
  const lengths = new Map<string, number>();
  for (const { id, causes } of events) {
    lengths.set(id, 1 + Math.max(0, ...causes.map((cause) => lengths.get(cause) ?? 0)));
  }
  const ended = realms.filter((realm) => realm.ended);
  const over = wars.filter((war) => war.ended);
  /** Wars that someone won, and how many people both realms had when they were last counted before. */
  const compared = over.flatMap(({ winner, began, attackers, defenders }) => {
    if (winner === "nobody") return [];
    const sizes = [attackers[0]!, defenders[0]!].map(
      ({ realm }) =>
        realms.find(({ id }) => id === realm)!.sizes.findLast(({ year }) => year <= began.year)
          ?.people,
    );
    const [attacker, defender] = sizes;
    if (attacker === undefined || defender === undefined) return [];
    return [{ winner, sizes: [attacker, defender] as const }];
  });
  const believers = religions
    .filter(({ ended }) => !ended)
    .map(({ sizes }) => sizes.at(-1)?.people ?? 0);
  const percent = (count: number, of: number) => (of === 0 ? 0 : (count / of) * 100);
  const reasons: WorldMeasures["reasons"] = {};
  for (const { reason } of wars) reasons[reason] = (reasons[reason] ?? 0) + 1;

  const heroes = new Set(
    events
      .filter(({ type }) => type === "heroic-deed")
      .map(({ participants }) => participants.find(({ role }) => role === "hero")!.id),
  );
  const dead = new Set(
    events
      .filter(({ type }) => type === "death")
      .map(({ participants }) => participants.find(({ role }) => role === "person")!.id),
  );
  const special = events.filter(({ type }) => type === "special");
  return {
    values: {
      people: everyone,
      peoples: peoples.filter((own) => own.people > 0).length,
      cultures: cultures.filter(({ ended }) => !ended).length,
      "cultures-ended": cultures.filter(({ ended }) => ended).length,
      religions: believers.length,
      "religions-ended": religions.length - believers.length,
      "largest-religion": percent(
        Math.max(0, ...believers),
        believers.reduce((sum, people) => sum + people, 0),
      ),
      settlements: towns.living,
      ruins: towns.ruined,
      destroyed: events.filter(({ type, outcome }) => {
        return type === "abandonment" && outcome["reason"] === "destroyed";
      }).length,
      "realms-early": realmsAfter(1 / 3),
      "realms-late": realmsAfter(2 / 3),
      realms: realms.length - ended.length,
      "realm-years": average(ended.map((realm) => realm.ended!.year - realm.founded.year)),
      "largest-share": percent(largest(years), everyone),
      "largest-share-peak": Math.max(0, ...shares) * 100,
      "realms-founded": each("realm-founding") + each("split"),
      "realms-ended": each("realm-end") + each("union"),
      splits: each("split"),
      wars: each("war"),
      "war-years": average(over.map((war) => war.ended!.year - war.began.year + 1)),
      battles: average(wars.map((war) => war.battles)),
      "won-by-attackers": percent(
        over.filter(({ winner }) => winner === "attackers").length,
        over.length,
      ),
      "won-by-smaller": percent(
        compared.filter(({ winner, sizes: [attacker, defender] }) =>
          winner === "attackers" ? attacker < defender : defender < attacker,
        ).length,
        compared.length,
      ),
      upsets: (events.filter(({ outcome }) => outcome["odds"]).length / years) * 100,
      conquests: each("conquest"),
      alliances: each("alliance"),
      heroes: heroes.size,
      fighting: percent(
        Math.max(0, ...fighters.values()),
        [...fighters.values()].reduce((sum, count) => sum + count, 0),
      ),
      artifacts: artifacts.length,
      owners: average(artifacts.map(({ owners }) => owners.length)),
      tombs: count("tomb"),
      hauntings: sites.filter(({ haunting }) => haunting).length,
      battlefields: count("battlefield"),
      monuments: count("monument") + count("shrine"),
      mines: count("mine"),
      oldRoads: count("old-road"),
      lairs: sites.filter(({ lair }) => lair).length,
      legends: sites.filter(({ legend }) => legend).length,
      accounts: books.length,
      disagreeing: books.length - new Set(books.map(({ about }) => about)).size,
      walls: accounts.filter(({ kind }) => kind === "inscription" || kind === "mural").length,
      rumours: accounts.filter(({ kind }) => kind === "rumour" || kind === "legend").length,
      wrong: percent(accounts.filter(({ errors }) => errors.length > 0).length, accounts.length),
      stories: stories.length,
      hooks: hooks.length,
      secrets: hooks.filter(({ open }) => !open).length,
      lives: accounts.filter(({ kind }) => kind === "life").length,
      famines: each("famine"),
      events: events.length,
      caused: percent(events.filter(({ causes }) => causes.length > 0).length, events.length),
      "longest-chain": Math.max(0, ...lengths.values()),
      nudged: percent(events.filter(({ nudges }) => nudges.length > 0).length, events.length),
      special: special.length,
      "gods-acting": special.filter(({ participants }) =>
        participants.some(({ role }) => role === "power"),
      ).length,
    },
    situations: {
      "fallen-hero": [...heroes].some((hero) => dead.has(hero)),
      "hero-grave": artifacts.some(({ whereabouts }) => heroes.has(whereabouts.person ?? "")),
      "haunted-hero": haunted.length > 0,
      "heros-tomb": haunted.some(({ haunting }) => readable.has(haunting!.weakness.fact.id)),
      "parted-ports": partedPorts.length > 0,
      "port-and-oak": partedPorts.some(({ buildings }) => buildings.some(({ from }) => from)),
      "village-quarrel":
        stories.some(({ relation, ended }) => relation?.kind === "rivalry" && !ended) &&
        stories.some(
          ({ site, ended, groups }) =>
            site !== undefined && !ended && groups.some(({ wanted }) => wanted),
        ),
      "foreign-material": settlements.some(({ buildings }) => buildings.some(({ from }) => from)),
      "lasting-grudge": wars.some(({ beginning, began }) =>
        byId.get(beginning)!.causes.some((cause) => {
          const { type, date } = byId.get(cause)!;
          // What lies in the ground is no grudge.
          return type !== "discovery" && began.year - date.year >= 30;
        }),
      ),
      "fallen-capital": realms.some(({ capitals }) =>
        capitals.some(({ settlement }) =>
          settlements.some(({ id, abandoned }) => id === settlement && abandoned),
        ),
      ),
    },
    reasons,
  };
}

/** Ports that trade with a port of another realm, where the two were one until they agreed to part. */
function findPartedPorts(
  settlements: readonly Settlement[],
  realms: readonly Realm[],
  events: ReadonlyMap<string, HistoryEvent>,
): Settlement[] {
  const ports = new Map(
    settlements
      .filter(({ character, abandoned }) => character.includes("port") && !abandoned)
      .map((port) => [port.id, port]),
  );
  const parted = new Set(
    realms
      .filter(({ founding }) => events.get(founding)!.outcome["how"] === "agreement")
      .map(({ id, parent }) => `${id} ${parent}`),
  );
  const realmOf = ({ owners }: Settlement) => owners[owners.length - 1]!.realm;
  return [...ports.values()].filter((port) =>
    port.trade.some(({ with: other }) => {
      const partner = ports.get(other);
      if (!partner) return false;
      const [a, b] = [realmOf(port), realmOf(partner)];
      return parted.has(`${a} ${b}`) || parted.has(`${b} ${a}`);
    }),
  );
}

export interface Spread {
  lowest: number;
  /** A tenth of the worlds are below this. */
  low: number;
  middle: number;
  /** A tenth of the worlds are above this. */
  high: number;
  highest: number;
}

/** How a number differs between worlds. */
export function findSpread(values: readonly number[]): Spread {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.round((sorted.length - 1) * share)] ?? 0;
  return { lowest: at(0), low: at(0.1), middle: at(0.5), high: at(0.9), highest: at(1) };
}

function average(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}
