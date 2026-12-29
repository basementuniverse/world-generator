import type {
  CommunityBrief,
  HistoryDate,
  HistoryEvent,
  Ruleset,
  Settlement,
  SettlementBrief,
  Story,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import type { Land } from "../land/land.ts";
import { distanceBetween, directionOf, Surroundings } from "./ground.ts";
import { FOREIGN } from "./hooks.ts";
import type { Legacy } from "./legacy.ts";

/** What the briefs of a settlement and of its people say, before their names are added. */
export interface TownPlans {
  settlement: Omit<SettlementBrief, "id" | "names">;
  community: Omit<CommunityBrief, "id" | "names">;
}

/** A settlement gets a new district when it has grown by this much since the last one. */
const GROWN = { times: 1.6, people: 40 };
/** Share of the usual old age from which somebody counts as old. */
const OLD = 0.8;
/** Hardly anybody lives longer than this many times the usual old age. */
const OLDEST = 1.2;
/** Share of the children of a couple who still live with them, on average. */
const AT_HOME = 0.7;
/** Years in which people still think of what happened. */
const LATELY = 10;
/** Most events that people there talk about. */
const SUGGESTED = 5;

type Feature = SettlementBrief["must"]["features"][number];
type Mood = SettlementBrief["may"]["mood"][number];

/** Says what each settlement where people live is like, and who lives in it. */
export function planTowns(
  seed: string,
  year: number,
  ruleset: Ruleset,
  land: Land,
  history: History,
  { stories, sites, organisations, accounts, persons, hooks }: Legacy,
  eventsOf: (id: string) => readonly HistoryEvent[],
  kindOfLand: (place: Settlement) => { biome: string; rock: string },
): TownPlans[] {
  const { settlements, realms, cultures, religions, powers, roads } = history;
  const byId = <T extends { id: string }>(records: readonly T[]) =>
    new Map(records.map((record) => [record.id, record]));
  const states = byId(realms);
  const ways = byId(cultures);
  const faiths = byId(religions);
  const gods = byId(powers);
  const events = byId(settlements.flatMap(({ id }) => eventsOf(id)));
  const surroundings = new Surroundings(land);
  const streams = new RandomStreams(seed);
  const living = settlements.filter(
    ({ abandoned, peoples }) => !abandoned && Object.values(peoples).some((count) => count > 0),
  );
  const isLate = (date: HistoryDate, years: number) => date.year >= year - years;

  /** Loads that each settlement buys and sells for each person, and how much it has built. */
  const riches = new Map(
    living.map(({ id, trade, peoples, buildings }) => [
      id,
      [
        sum(trade.map(({ loads }) => loads)) / sum(Object.values(peoples)),
        buildings.length,
      ] as const,
    ]),
  );
  const wealthOf = (id: string) => {
    const own = riches.get(id)!;
    const all = [...riches.values()];
    const poorer = sum(own.map((value, i) => all.filter((other) => other[i]! < value).length));
    return Math.round((poorer / 2 / Math.max(1, all.length - 1)) * 100) / 100;
  };

  return living.map((town) => {
    const { id, x, y, height, region, place, founded, previous, character, purposes } = town;
    const { peoples, peak } = town;
    const population = sum(Object.values(peoples));
    const { realm } = town.owners.at(-1)!;
    const capital = states.get(realm ?? "")?.capitals.at(-1)!.settlement;
    const culture = ways.get(town.cultures.at(-1)!.culture)!;
    const { religion } = town.religions.at(-1)!;
    const style = ruleset.styles.find((own) => own.id === culture.style);
    const own = stories.filter(({ settlement }) => settlement === id);
    const going = own.filter(({ ended }) => !ended);
    const inTown = going.filter(({ site }) => site === undefined);
    const seated = organisations.filter(({ seat, ended }) => seat === id && !ended);
    const districts = findDistricts(seed, town, population);
    const features = listFeatures(town, own, seated);
    const families = countFamilies(peoples);
    const households = sum(families.map((family) => family.households));
    const wealth = wealthOf(id);
    const { faces: _, ...ground } = surroundings.describe(
      town,
      undefined,
      streams.open(`briefs/${id}/ground`),
    );
    const relations = inTown.flatMap(({ relation, beginning }) =>
      relation ? [{ ...relation, since: beginning }] : [],
    );
    const groups = inTown.flatMap(({ id: story, groups }) =>
      groups.map((group) => ({ story, ...group })),
    );
    const tensions = [
      ...inTown.flatMap(({ id: story, relation, beginning }) =>
        relation ? [{ kind: relation.kind, since: beginning, story }] : [],
      ),
      ...findTensions(town, capital),
    ];
    const recent = eventsOf(id).filter(({ date }) => isLate(date, LATELY));
    const remembered = Math.max(...families.map(({ elder }) => elder / OLD));
    const greatest = eventsOf(id)
      .filter(({ scope, date }) => scope === "world" && isLate(date, remembered))
      .sort((a, b) => b.significance - a.significance)
      .slice(0, SUGGESTED)
      .sort((a, b) => (isBefore(a.date, b.date) ? -1 : isBefore(b.date, a.date) ? 1 : 0))
      .map((event) => event.id);
    const sources = inOrder([
      town.founding,
      town.owners.at(-1)!.event,
      town.cultures.at(-1)!.event,
      town.religions.at(-1)!.event,
      ...features.map(({ event }) => event),
      ...(purposes ?? []).map(({ event }) => event),
      ...tensions.map(({ since }) => since),
    ]);

    return {
      settlement: {
        kind: "settlement",
        subject: id,
        must: {
          x,
          y,
          height,
          region,
          ...(place !== undefined && { place }),
          founded,
          ...(previous !== undefined && { previous }),
          character,
          ...(purposes && { purposes }),
          peoples,
          peak,
          population,
          households,
          wealth,
          ground,
          ...kindOfLand(town),
          ...(realm !== undefined && { realm }),
          capital: capital === id,
          culture: culture.id,
          religion,
          ...(style && {
            look: { style: style.id, stonework: style.stonework, ornaments: style.ornaments },
          }),
          districts,
          features,
          relations,
          roads: findRoads(town),
          sites: sites
            .filter(({ settlement, ended }) => settlement === id && !ended)
            .map((site) => ({
              site: site.id,
              distance: Math.round(distanceBetween(site, town)),
              towards: directionOf(site.x - x, site.y - y),
            })),
          buys: countGoods(town, "bought"),
          sells: countGoods(town, "sold"),
        },
        may: {
          mood: findMood(town, recent, capital === id, population, relations.length > 0, inTown),
          placement: placeFeatures(features, districts, relations),
        },
        hidden: { groups },
        secret: [],
        sources,
      },
      community: {
        kind: "community",
        subject: id,
        must: {
          population,
          households,
          wealth,
          culture: culture.id,
          customs: culture.customs,
          values: culture.values,
          religion,
          god: gods.get(faiths.get(religion)!.god)!.kind,
          families,
          occupations: countWorkers(town, population, families, features),
          organisations: seated.map((organisation) => organisation.id),
          notable:
            capital === id
              ? persons
                  .filter(
                    ({ died, offices }) =>
                      !died && offices.some((office) => office.realm === realm && !office.to),
                  )
                  .map((person) => person.id)
              : [],
          tensions,
          knows: hooks.flatMap(({ needs, clues }) =>
            needs.filter((fact) =>
              clues.some(
                (clue) =>
                  clue.fact === fact.id && clue.settlement === id && clue.account === undefined,
              ),
            ),
          ),
          told: accounts
            .filter(({ copies }) =>
              copies.some(
                ({ settlement, organisation, site, lost }) =>
                  settlement === id && organisation === undefined && site === undefined && !lost,
              ),
            )
            .map((account) => account.id),
        },
        may: { speaksOf: greatest },
        hidden: { groups },
        secret: [],
        sources,
      },
    };
  });

  /** What divides a settlement, apart from its local stories. */
  function findTensions({ id, owners, religions }: Settlement, capital: string | undefined) {
    const { event, from } = owners.at(-1)!;
    const isTaken = events.get(event)?.type === "conquest" && isLate(from, FOREIGN);
    const faith = religions.at(-1)!;
    const other = settlements.find((town) => town.id === capital)?.religions.at(-1)!;
    // Whichever of them changed last is what set them apart, or else the one who rules them now.
    const apart =
      other && capital !== id && other.religion !== faith.religion
        ? [event, faith.event, other.event]
            .flatMap((cause) => events.get(cause) ?? [])
            .reduce<HistoryEvent | undefined>(
              (last, next) => (last && isBefore(next.date, last.date) ? last : next),
              undefined,
            )
        : undefined;
    return [
      ...(isTaken ? [{ kind: "foreign-rule", since: event }] : []),
      ...(apart ? [{ kind: "other-faith", since: apart.id }] : []),
    ];
  }

  function inOrder(ids: readonly string[]): string[] {
    const order = (id: string) => events.get(id)?.date ?? { year: 0, day: 0 };
    return [...new Set(ids)].sort((a, b) =>
      isBefore(order(a), order(b)) ? -1 : isBefore(order(b), order(a)) ? 1 : 0,
    );
  }

  function findRoads({ x, y }: Settlement): SettlementBrief["must"]["roads"] {
    return roads.flatMap(({ id: road, quality, points, abandoned }) => {
      if (abandoned !== undefined) return [];
      const [first, second] = points as [Settlement, Settlement];
      const half = Math.max(Math.abs(first.x - second.x), Math.abs(first.y - second.y)) / 2;
      const at = points.findIndex(
        (point) => Math.abs(point.x - x) <= half && Math.abs(point.y - y) <= half,
      );
      if (at < 0) return [];
      const here = points[at]!;
      const ends = new Set(
        [points[at - 1], points[at + 1]].flatMap((next) =>
          next ? [directionOf(next.x - here.x, next.y - here.y)] : [],
        ),
      );
      return [...ends].map((towards) => ({ road, quality, towards }));
    });
  }

  function countFamilies(peoples: Settlement["peoples"]): CommunityBrief["must"]["families"] {
    return Object.entries(peoples)
      .filter(([, count]) => count > 0)
      .sort(([, a], [, b]) => b - a)
      .map(([people, count]) => {
        const { adult, old, children } = ruleset.peoples.find(({ id }) => id === people)!.life;
        // The more children couples raise, the younger everybody is.
        const young = Math.min(0.5, (adult / old) * (children / 2));
        // Fewer and fewer of the grown-ups are left with every year.
        const left = (OLDEST - OLD) / (OLDEST - adult / old);
        const minors = Math.round(count * young);
        const elders = Math.round((count - minors) * left * left);
        return {
          people,
          count,
          households: Math.max(1, Math.round(count / (2 + children * AT_HOME))),
          ages: { children: minors, grown: count - minors - elders, old: elders },
          adult,
          elder: Math.round(old * OLD),
          children,
        };
      });
  }

  function countWorkers(
    { character, buildings }: Settlement,
    population: number,
    families: CommunityBrief["must"]["families"],
    features: readonly Feature[],
  ): CommunityBrief["must"]["occupations"] {
    const grown = sum(families.map(({ ages }) => ages.grown + ages.old));
    let left = grown;
    return ruleset.occupations.flatMap(({ id: occupation, share, when, runs }) => {
      const isDone =
        !when ||
        (population >= (when.people ?? 0) &&
          (!when.building || buildings.some(({ kind }) => kind === when.building)) &&
          (!when.character || character.includes(when.character)));
      const places = features.filter(({ kind }) => kind === runs).length;
      const wanted = when ? (isDone ? Math.max(1, Math.round(grown * share)) : 0) : left;
      const count = Math.min(left, Math.max(places, wanted));
      left -= count;
      return count > 0 ? [{ occupation, count }] : [];
    });
  }

  function listFeatures(
    { id, buildings }: Settlement,
    own: readonly Story[],
    seated: Legacy["organisations"],
  ): Feature[] {
    return [
      ...buildings.map(({ kind, built, construction, ...plan }) => ({
        id: createId("feature", seed, { settlement: id, kind, construction }),
        kind,
        founded: built,
        event: construction,
        ...plan,
        organisations: seated.filter(({ building }) => building === kind).map((other) => other.id),
      })),
      ...own
        .filter(({ site }) => site === undefined)
        .flatMap(({ id: story, began, beginning, features }) =>
          features.map(({ id: feature, kind, size, hidden, from }) => ({
            id: feature,
            kind,
            founded: began,
            event: beginning,
            size,
            ...(hidden && { hidden }),
            ...(from !== undefined && { reached: from }),
            organisations: [],
            story,
          })),
        ),
    ].sort((a, b) =>
      isBefore(a.founded, b.founded) ? -1 : isBefore(b.founded, a.founded) ? 1 : 0,
    );
  }

  function findMood(
    { peak, populations }: Settlement,
    recent: readonly HistoryEvent[],
    isCapital: boolean,
    population: number,
    isDivided: boolean,
    going: readonly Story[],
  ): Mood[] {
    const had = (...types: string[]) => recent.some(({ type }) => types.includes(type));
    const before =
      populations.findLast((saved) => saved.year <= year - LATELY)?.population ?? Infinity;
    const moods: [Mood, boolean][] = [
      ["grieving", had("epidemic", "disaster")],
      ["wary-of-strangers", had("siege", "conquest", "plunder", "crime")],
      ["proud", isCapital],
      ["divided", isDivided],
      ["secretive", going.some(({ groups }) => groups.some(({ wanted }) => !wanted))],
      ["fading", population < peak.population * 0.6],
      ["busy", had("construction") || population > before * 1.1],
    ];
    return moods.flatMap(([mood, isSo]) => (isSo ? [mood] : []));
  }
}

function sum(numbers: readonly number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}

/** The parts of a settlement, by when it grew. Together they have room for the most who lived there. */
function findDistricts(seed: string, { id, populations, peak, founded }: Settlement, now: number) {
  const steps = [{ year: founded.year, people: Math.max(1, populations[0]!.population) }];
  for (const { year, population } of populations) {
    const { people } = steps.at(-1)!;
    if (population >= Math.max(people * GROWN.times, people + GROWN.people)) {
      steps.push({ year, people: population });
    }
  }
  return steps.map(({ year: since, people }, i) => {
    const total = i === steps.length - 1 ? Math.max(peak.population, people, now) : people;
    return {
      id: createId("district", seed, { settlement: id, since }),
      since,
      room: total - (steps[i - 1]?.people ?? 0),
    };
  });
}

function countGoods({ trade }: Settlement, direction: "bought" | "sold") {
  const goods = new Map<string, number>();
  for (const deal of trade) {
    if (deal.direction === direction)
      goods.set(deal.good, (goods.get(deal.good) ?? 0) + deal.loads);
  }
  return [...goods]
    .map(([good, loads]) => ({ good, loads }))
    .sort((a, b) => b.loads - a.loads || (a.good < b.good ? -1 : 1));
}

/** Rivals are close to each other, and everything else is in the part that was new at the time. */
function placeFeatures(
  features: readonly Feature[],
  districts: SettlementBrief["must"]["districts"],
  relations: SettlementBrief["must"]["relations"],
): SettlementBrief["may"]["placement"] {
  return features.map(({ id, founded, reached }) => {
    const rival = relations.find(({ between }) => between[1] === id)?.between[0];
    const district = districts.findLast(({ since }) => since <= founded.year) ?? districts[0]!;
    return { feature: id, near: reached ?? rival ?? district.id };
  });
}
