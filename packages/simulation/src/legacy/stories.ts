import type {
  HistoryDate,
  HistoryEvent,
  Ruleset,
  Settlement,
  Site,
  Story,
  StoryKind,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random, RandomStreams } from "../basics/random.ts";
import { isBefore } from "../history/event-log.ts";
import type { History } from "../history/history.ts";
import { distanceBetween } from "./ground.ts";
import { createLocalEvent } from "./local-event.ts";
import { NEAR, waysAt } from "./occasions.ts";

/**
 * Lets small things happen in settlements and mines, out of what the history did to them. They follow
 * the patterns of the ruleset, and never change the wider history. What they add to a mine is added to
 * its site.
 */
export function tellStories(
  seed: string,
  years: number,
  { stories: kinds }: Ruleset,
  { events, settlements, cultures }: History,
  sites: readonly Site[],
  streams: RandomStreams,
): { stories: Story[]; events: HistoryEvent[] } {
  const cultureOf = new Map(cultures.map((culture) => [culture.id, culture]));
  const mines = sites.filter(({ purpose }) => purpose === "mine");
  const found: { kind: StoryKind; cause: HistoryEvent; began: HistoryDate; random: Random }[] = [];
  for (const cause of events) {
    for (const kind of kinds) {
      if (!kind.after.some((type) => type === cause.type)) continue;
      const random = streams.open(`legacy/${kind.id}/${cause.id}`);
      if (!random.chance(kind.chance)) continue;
      const year = cause.date.year + random.integer(kind.later.least, kind.later.most);
      if (year < years) {
        found.push({ kind, cause, began: { year, day: cause.date.day }, random });
      }
    }
  }
  found.sort((a, b) => (isBefore(a.began, b.began) ? -1 : isBefore(b.began, a.began) ? 1 : 0));

  /** When the last one of each kind began, and where each kind already was. */
  const last = new Map<string, number>();
  const taken = new Set<string>();
  const result: { stories: Story[]; events: HistoryEvent[] } = { stories: [], events: [] };

  const canHave = (town: Settlement, { id, people, building }: StoryKind, date: HistoryDate) => {
    if (taken.has(`${id} ${town.id}`) || !isLivedIn(town, date)) return false;
    const count = town.populations.findLast(({ year }) => year <= date.year)?.population ?? 0;
    if (count < (people?.least ?? 1) || count > (people?.most ?? Infinity)) return false;
    return (
      building === undefined ||
      town.buildings.some(({ kind, built }) => kind === building && !isBefore(date, built))
    );
  };

  for (const { kind, cause, began, random } of found) {
    if (began.year - (last.get(kind.id) ?? -Infinity) < kind.apart) continue;
    const { place } = cause;
    const isReached = ({ id, x, y, region }: Settlement | Site) =>
      place.settlement === undefined
        ? region === place.region || distanceBetween({ x, y }, place) < NEAR
        : id === place.settlement || distanceBetween({ x, y }, place) < NEAR;
    let town: Settlement | undefined;
    let site: Site | undefined;
    if (kind.in === "mine") {
      const open = mines.filter(
        (mine) =>
          !isBefore(began, mine.built) &&
          !(mine.ended && !isBefore(began, mine.ended)) &&
          !hasLair(mine, began) &&
          !taken.has(`${kind.id} ${mine.id}`) &&
          isReached(mine),
      );
      if (open.length === 0) continue;
      site = random.pick(open);
      const pit = site;
      const [nearest] = settlements
        .filter((own) => isLivedIn(own, began) && distanceBetween(own, pit) < NEAR)
        .sort((a, b) => distanceBetween(a, pit) - distanceBetween(b, pit));
      if (!nearest || !canHave(nearest, kind, began)) continue;
      town = nearest;
    } else {
      const able = settlements.filter((own) => isReached(own) && canHave(own, kind, began));
      if (able.length === 0) continue;
      town = able.find(({ id }) => id === place.settlement) ?? random.pick(able);
    }
    last.set(kind.id, began.year);
    taken.add(`${kind.id} ${town.id}`);
    if (site) taken.add(`${kind.id} ${site.id}`);
    const { story, event } = write(kind, town, site, cause, began, random);
    result.stories.push(story);
    result.events.push(event);
  }
  return result;

  function write(
    kind: StoryKind,
    town: Settlement,
    site: Site | undefined,
    cause: HistoryEvent,
    began: HistoryDate,
    random: Random,
  ): { story: Story; event: HistoryEvent } {
    const id = createId("story", seed, { kind: kind.id, cause: cause.id });
    const idOf = (feature: string) => createId("feature", seed, { story: id, feature });
    const what = random.pick(
      kind.what.filter(({ after }) => !after || after.some((type) => type === cause.type)),
    );
    const realm = town.owners.findLast(({ from }) => !isBefore(began, from))?.realm;
    const { x, y, region } = site ?? town;
    // A mine can have tunnels that something new leads off, or be only a pit.
    const ways = site?.features.filter(({ place }) => place === "way") ?? [];
    const way = ways.findLast(({ added }) => !added) ?? ways[0];
    const features = kind.features.map(({ id: role, kind: own, size, hidden, from }) => {
      const before = from === undefined ? way?.id : idOf(from);
      return {
        id: idOf(role),
        kind: own,
        role,
        size,
        ...(hidden && { hidden }),
        ...(before !== undefined && { from: before }),
      };
    });
    const event = createLocalEvent(seed, {
      type: kind.begins,
      date: began,
      place: { x, y, region, settlement: town.id, ...(site && { site: site.id }) },
      participants: [
        { id, role: "story" },
        { id: town.id, role: "settlement" },
        ...(site ? [{ id: site.id, role: "site" }] : []),
      ],
      peoples: [cultureOf.get(waysAt(town, began))!.people],
      causes: [cause.id],
      outcome: { story: kind.id, what: what.id },
      significance: 0.1,
    });
    const until = {
      year: began.year + random.integer(kind.lasts.least, kind.lasts.most),
      day: began.day,
    };
    // Nobody hides in a mine after something worse moved in, and nobody quarrels in a ruin.
    const ended = [until, town.abandoned, site?.lair?.since]
      .filter((date) => date !== undefined)
      .filter((date) => isBefore(began, date) && date.year < years)
      .reduce<HistoryDate | undefined>((a, b) => (a && isBefore(a, b) ? a : b), undefined);
    const faith = cause.participants.find(({ role }) => role === "former-religion")?.id;
    const groups = (kind.groups ?? []).map(({ kind: who, in: place, count, strength }) => ({
      kind: who,
      feature: idOf(place),
      count: random.integer(Math.max(1, count.least), Math.max(1, count.most)),
      strength: Math.round(random.range(strength.least, strength.most) * 100) / 100,
      ...(kind.begins === "secret" && faith !== undefined && { religion: faith }),
      ...(kind.begins === "crime" && { wanted: { by: realm ?? town.id, for: event.id } }),
    }));
    if (site) {
      for (const [i, { id: feature, kind: own, size, from }] of features.entries()) {
        const closed = kind.features[i]!.closed;
        site.features.push({
          id: feature,
          kind: own,
          added: began,
          holds: [],
          place:
            from === undefined || features.some((own) => own.from === feature) ? "way" : "side",
          ...(from !== undefined && { from }),
          size,
          count: 1,
          ...(closed && { closed: close(closed, random) }),
        });
      }
    }
    const story: Story = {
      id,
      kind: kind.id,
      settlement: town.id,
      ...(site && { site: site.id }),
      began,
      beginning: event.id,
      ...(ended && { ended }),
      features,
      groups,
      ...(kind.relation && {
        relation: { kind: kind.relation.kind, between: kind.relation.between.map(idOf) },
      }),
    };
    return { story, event };
  }
}

function close(options: NonNullable<StoryKind["features"][number]["closed"]>, random: Random) {
  const { with: by, opens, strength } = random.pickWeighted(options, ({ weight }) => weight);
  const { least, most } = strength;
  return { with: by, opens, strength: Math.round(random.range(least, most) * 100) / 100 };
}

function hasLair({ lair }: Site, date: HistoryDate): boolean {
  return (
    lair !== undefined &&
    !isBefore(date, lair.since) &&
    !(lair.until && !isBefore(date, lair.until))
  );
}

function isLivedIn({ founded, abandoned }: Settlement, date: HistoryDate): boolean {
  return !isBefore(date, founded) && !(abandoned && !isBefore(date, abandoned));
}
