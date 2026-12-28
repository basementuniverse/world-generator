import type { HistoryDate, HistoryEvent, Values } from "@world-generator/schemas";
import type { RandomStreams } from "../basics/random.ts";
import { NEIGHBOURS } from "../land/drainage.ts";
import type { Season } from "./calendar.ts";
import { addTo, type Culture, type Cultures, mostIn } from "./cultures.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Population } from "./population.ts";
import type { Realm, Realms } from "./realms.ts";
import type { System } from "./system.ts";
import { sizeOf, type Town, type Towns } from "./towns.ts";

/** What makes people take up the ways of others. */
const ADOPTION = {
  /** People of another kind count for this much of their number. */
  strangers: 0.25,
  /** Those in the next cells count for this much, and a settlement for its people times this. */
  near: 0.35,
  town: 1.5,
  /** The ways of the ruler, compared with everyone in the cell. */
  ruler: 1.2,
  /** How much stronger the others have to be than their own ways. */
  stronger: 1.15,
  /** Chance each year in a cell and in a settlement. */
  chance: 0.04,
  townChance: 0.05,
};
/** Years between two looks at who drifts apart, and who grows together. */
const LOOK = 10;
/** What makes a part of a culture go its own way. */
const SPLIT = {
  /** Fewest people, and the least share of everyone, who can go their own way. */
  people: 1500,
  share: 0.015,
  /** Years under another realm than most others. With distance, it takes less time. */
  years: 150,
  /** Distance that counts as much as another realm, in km as the crow flies, and the most it counts. */
  far: 450,
  distance: 0.6,
  /** How much of its strangeness a region forgets, once nothing sets it apart. */
  forgets: 0.5,
  /** Chance each time, once it is ready. */
  chance: 0.3,
};
/** When two cultures that live together become one of its own. */
const MIXING = {
  people: 1500,
  /** Least share that each has in a region. */
  share: 0.2,
  years: 80,
  /** Those who are more alike than this do not notice any difference. */
  alike: 0.65,
  chance: 0.3,
};

interface Group {
  people: number;
  cells: { people: number; cell: number }[];
  towns: Town[];
  realms: Map<Realm | undefined, number>;
}

/** Lets cultures spread, part from each other, mix and come to an end. */
export function cultureSystem(
  map: HistoryMap,
  cultures: Cultures,
  population: Population,
  towns: Towns,
  realms: Realms,
  log: EventLog,
  streams: RandomStreams,
): System {
  const random = streams.open("history/cultures");
  const { columns, rows } = map;
  const { people } = population;
  /** For two cultures in a region, for how many years they have lived together there. */
  const together = new Map<string, number>();

  /** Finds whose ways people would take up, if they are strong enough. */
  const findPull = (own: Culture, pulls: ReadonlyMap<Culture, number>) => {
    const [strongest, second] = [...pulls].sort(([, a], [, b]) => b - a);
    const best = strongest?.[0] === own ? second : strongest;
    if (!best || best[1] < (pulls.get(own) ?? 0) * ADOPTION.stronger) return undefined;
    const { tradition } = own.record.values;
    const { openness } = own.record.values;
    return { culture: best[0], willing: (1.5 - tradition) * (0.5 + openness) };
  };

  const adopt = () => {
    const changes: { p: number; cell: number; culture: Culture }[] = [];
    const pulls = new Map<Culture, number>();
    for (let cell = 0; cell < map.land.length; cell++) {
      const town = towns.market[cell];
      const realm = realms.holder[cell];
      for (let p = 0; p < people.length; p++) {
        const count = people[p]![cell]!;
        if (count === 0) continue;
        const own = cultures.at(p, cell);
        pulls.clear();
        const add = (other: number, weight: number) => {
          for (let q = 0; q < people.length; q++) {
            const near = people[q]![other]!;
            if (near === 0) continue;
            const kind = q === p ? 1 : ADOPTION.strangers;
            addTo(pulls, cultures.at(q, other), near * weight * kind);
          }
        };
        add(cell, 1);
        const column = cell % columns;
        const row = Math.floor(cell / columns);
        for (const { across, down } of NEIGHBOURS) {
          const c = column + across;
          const r = row + down;
          if (c < 0 || r < 0 || c >= columns || r >= rows) continue;
          add(r * columns + c, ADOPTION.near);
        }
        if (town && town.cell === cell) addTo(pulls, town.culture, sizeOf(town) * ADOPTION.town);
        if (realm) addTo(pulls, realm.capital.culture, count * ADOPTION.ruler);
        // Where all are alike, nothing changes.
        if (pulls.size < 2) continue;
        const pull = findPull(own, pulls);
        if (pull && random.chance(ADOPTION.chance * pull.willing)) {
          changes.push({ p, cell, culture: pull.culture });
        }
      }
    }
    for (const { p, cell, culture } of changes) cultures.set(p, cell, culture);
  };

  /** Lets settlements take up the ways of the people around them, or of their ruler. */
  const adoptInTowns = (date: HistoryDate) => {
    const around = new Map<Town, Map<Culture, number>>(
      towns.living.map((town) => [town, new Map()]),
    );
    towns.market.forEach((town, cell) => {
      const counts = town && around.get(town);
      if (counts) cultures.countAt(cell, counts);
    });
    for (const town of towns.living) {
      const pulls = around.get(town)!;
      const size = sizeOf(town);
      addTo(pulls, town.culture, size * 4);
      if (town.realm) addTo(pulls, town.realm.capital.culture, size * 3);
      const pull = findPull(town.culture, pulls);
      if (!pull || !random.chance(ADOPTION.townChance * pull.willing)) continue;
      const { x, y, region, owners } = town.record;
      const { realm } = town;
      const isRuled = realm !== undefined && realm.capital.culture === pull.culture;
      const event = log.add({
        type: "culture-change",
        date,
        place: { x, y, region, settlement: town.id },
        participants: [
          { id: town.id, role: "settlement" },
          { id: pull.culture.id, role: "culture" },
          { id: town.culture.id, role: "former-culture" },
          ...(isRuled ? [{ id: realm.id, role: "realm" }] : []),
        ],
        peoples: [pull.culture.record.people],
        causes: [isRuled ? owners[owners.length - 1]!.event : pull.culture.record.beginning],
        outcome: { reason: isRuled ? "rulers" : "neighbours", people: Math.round(size) },
        significance: 0.15 + size / 5000,
      });
      cultures.give(town, pull.culture, event);
    }
  };

  /** Finds how many people of each culture live in each region, and where. */
  const findGroups = () => {
    const groups = new Map<Culture, Map<number, Group>>(
      cultures.living.map((culture) => [culture, new Map()]),
    );
    const groupOf = (culture: Culture, region: number) => {
      const own = groups.get(culture)!;
      let group = own.get(region);
      if (!group) own.set(region, (group = { people: 0, cells: [], towns: [], realms: new Map() }));
      return group;
    };
    const counts = new Map<Culture, number>();
    for (let cell = 0; cell < map.land.length; cell++) {
      if (map.region[cell]! < 0) continue;
      counts.clear();
      cultures.countAt(cell, counts);
      for (const [culture, count] of counts) {
        const group = groupOf(culture, map.region[cell]!);
        group.people += count;
        group.cells.push({ people: count, cell });
        addTo(group.realms, realms.holder[cell], count);
      }
    }
    for (const town of towns.living) {
      const group = groupOf(town.culture, map.region[town.cell]!);
      group.people += sizeOf(town);
      group.towns.push(town);
      addTo(group.realms, town.realm, sizeOf(town));
    }
    return groups;
  };

  const countAll = (groups: ReturnType<typeof findGroups>) => {
    let sum = 0;
    for (const own of groups.values()) for (const { people } of own.values()) sum += people;
    return sum;
  };

  /** Gives everyone in some groups a new culture. */
  const change = (
    groups: readonly Group[],
    from: readonly Culture[],
    to: Culture,
    event: HistoryEvent,
  ) => {
    for (const { cells, towns } of groups) {
      for (const { cell } of cells) {
        for (let p = 0; p < people.length; p++) {
          if (people[p]![cell]! > 0 && from.includes(cultures.at(p, cell)))
            cultures.set(p, cell, to);
        }
      }
      for (const town of towns) cultures.give(town, to, event);
    }
  };

  /** What there is to build with where a new culture begins. */
  const findMaterials = (groups: readonly Group[]) => {
    const materials = new Map<string, number>();
    for (const [id, values] of map.covers) {
      let sum = 0;
      for (const { cells } of groups) for (const { cell } of cells) sum += values[cell]!;
      if (sum > 0) materials.set(id, sum);
    }
    return materials;
  };

  /** Begins a culture among those who live in some regions. */
  const begin = (
    type: "culture-split" | "culture-mixing",
    region: number,
    parents: readonly [Culture, ...Culture[]],
    groups: readonly Group[],
    leanings: Partial<Values>,
    causes: readonly string[],
    reason: string,
    date: HistoryDate,
  ) => {
    const { id: place, x, y } = map.regions[region]!;
    const id = cultures.createId({
      parents: parents.map((parent) => parent.id),
      date,
      region: place,
    });
    const culture = cultures.begin(
      id,
      parents,
      leanings,
      findMaterials(groups),
      // Each has its own, so that one more choice does not change what happens to others.
      streams.open(`history/${id}`),
    );
    const count = groups.reduce((sum, group) => sum + group.people, 0);
    const holders = new Map<Realm | undefined, number>();
    for (const { realms } of groups) for (const [realm, n] of realms) addTo(holders, realm, n);
    const realm = mostIn(holders);
    const event = log.add({
      type,
      date,
      place: { x, y, region: place },
      participants: [
        { id, role: "culture" },
        ...parents.map((parent) => ({ id: parent.id, role: "parent" })),
        ...(realm ? [{ id: realm.id, role: "realm" }] : []),
        ...groups.flatMap(({ towns }) =>
          towns.map((town) => ({ id: town.id, role: "settlement" })),
        ),
      ],
      peoples: [...new Set(parents.map(({ record }) => record.people))],
      causes: [...causes],
      outcome: { reason, people: Math.round(count) },
      significance: 0.6,
    });
    Object.assign(culture.record, { began: date, beginning: event.id, region: place });
    change(groups, parents, culture, event);
  };

  /** Lets parts of a culture that are ruled by others, or far away, become a culture of their own. */
  const split = (
    culture: Culture,
    own: ReadonlyMap<number, Group>,
    everyone: number,
    date: HistoryDate,
  ) => {
    const heart = mostIn(new Map([...own].map(([region, group]) => [region, group.people])));
    if (heart === undefined) return;
    const ruler = mostIn(own.get(heart)!.realms);
    const middle = map.regions[heart]!;
    let ready: number | undefined;
    for (const region of [...culture.apart.keys()]) {
      if (!own.has(region)) culture.apart.delete(region);
    }
    for (const [region, group] of own) {
      const { x, y } = map.regions[region]!;
      const [across, down] = [x - middle.x, y - middle.y];
      const distance = Math.sqrt(across * across + down * down) / 1000;
      const realm = mostIn(group.realms);
      const isOther = region !== heart && realm !== ruler;
      const far = Math.min(1, distance / SPLIT.far) * SPLIT.distance;
      const before = culture.apart.get(region) ?? 0;
      // Where a common ruler keeps them together, distance matters little.
      const now = isOther
        ? before + LOOK * (1 + far) * (1.4 - culture.record.values.tradition * 0.8)
        : before * SPLIT.forgets;
      culture.apart.set(region, now);
      if (now >= SPLIT.years && now > (culture.apart.get(ready ?? -1) ?? 0)) ready = region;
    }
    if (ready === undefined || !random.chance(SPLIT.chance)) return;
    const realm = mostIn(own.get(ready)!.realms);
    // Neighbours who have the same ruler and have drifted for a while go with them.
    const leaving = [...own].filter(
      ([region, group]) =>
        culture.apart.get(region)! >= SPLIT.years * 0.4 && mostIn(group.realms) === realm,
    );
    const groups = leaving.map(([, group]) => group);
    const least = Math.max(SPLIT.people, everyone * SPLIT.share);
    if (groups.reduce((sum, group) => sum + group.people, 0) < least) return;
    for (const [region] of leaving) culture.apart.delete(region);
    const leanings: Partial<Values> = {};
    const founding = realm?.founding;
    if (founding?.outcome["how"] === "rebellion") leanings.freedom = 0.15;
    if (groups.some((group) => group.towns.some(({ trade }) => trade.shipped > 60))) {
      leanings.openness = 0.12;
    }
    const oldest = groups
      .flatMap((group) => group.towns)
      .sort((a, b) => a.record.founded.year - b.record.founded.year)[0];
    const cause = founding?.id ?? oldest?.record.founding;
    begin(
      "culture-split",
      ready,
      [culture],
      groups,
      leanings,
      cause === undefined ? [] : [cause],
      realm ? "other-ruler" : "no-ruler",
      date,
    );
  };

  /** Lets two cultures that share a region under one ruler become one. */
  const mix = (groups: ReadonlyMap<Culture, ReadonlyMap<number, Group>>, date: HistoryDate) => {
    for (let region = 0; region < map.regions.length; region++) {
      const present = [...groups]
        .flatMap(([culture, own]) => {
          const group = own.get(region);
          return group ? [{ culture, group }] : [];
        })
        .sort((a, b) => b.group.people - a.group.people);
      const [first, second] = present;
      if (!first || !second) continue;
      const total = present.reduce((sum, { group }) => sum + group.people, 0);
      const pair = [first.culture.index, second.culture.index].sort((a, b) => a - b);
      const key = `${region} ${pair.join(" ")}`;
      const realm = mostIn(first.group.realms);
      const isShared =
        second.group.people >= total * MIXING.share &&
        realm !== undefined &&
        mostIn(second.group.realms) === realm &&
        cultures.nearness(first.culture, second.culture) < MIXING.alike;
      if (!isShared) {
        together.delete(key);
        continue;
      }
      const [a, b] = [first.culture.record.values, second.culture.record.values];
      const years = (together.get(key) ?? 0) + LOOK * (0.5 + (a.openness + b.openness) / 2);
      together.set(key, years);
      if (years < MIXING.years || !random.chance(MIXING.chance)) continue;
      if (first.group.people + second.group.people < MIXING.people) continue;
      together.delete(key);
      const joined = second.group.towns.map(({ record }) => record.owners.at(-1)!.event);
      begin(
        "culture-mixing",
        region,
        [first.culture, second.culture],
        [first.group, second.group],
        {},
        [joined[0] ?? realm.founding.id],
        "shared-land",
        date,
      );
      // Its people are counted anew before anything else happens to them.
      return;
    }
  };

  const endForgotten = (date: HistoryDate) => {
    const counts = new Map<Culture, number>();
    for (let cell = 0; cell < map.land.length; cell++) cultures.countAt(cell, counts);
    for (const town of towns.living) addTo(counts, town.culture, sizeOf(town));
    for (const culture of cultures.living) {
      if (counts.has(culture)) continue;
      const region = map.regions.find(({ id }) => id === culture.record.region)!;
      const event = log.add({
        type: "culture-end",
        date,
        place: { x: region.x, y: region.y, region: region.id },
        participants: [{ id: culture.id, role: "culture" }],
        peoples: [culture.record.people],
        outcome: { years: date.year - culture.record.began.year },
        significance: 0.4,
      });
      cultures.end(culture, event);
    }
  };

  return {
    name: "cultures",
    run: (season: Season) => {
      // In winter, when people sit together and tell stories.
      if (season.number !== 3) return;
      const date = dateOf(season);
      cultures.tidy();
      adopt();
      adoptInTowns(date);
      if (season.year % LOOK === LOOK - 1) {
        const groups = findGroups();
        mix(groups, date);
        for (const culture of [...cultures.living]) {
          // Earlier changes in this season can have moved some of the others.
          const groups = findGroups();
          split(culture, groups.get(culture)!, countAll(groups), date);
        }
      }
      endForgotten(date);
    },
  };
}
