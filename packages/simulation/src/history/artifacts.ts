import type {
  Artifact,
  ArtifactKind,
  Deposit,
  HistoryDate,
  HistoryEvent,
  Ruleset,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random } from "../basics/random.ts";
import { SEASONS, type Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Skills } from "./knowledge.ts";
import type { Figure, Persons } from "./persons.ts";
import type { Realm, Realms } from "./realms.ts";
import { findHeir } from "./rulers.ts";
import type { System } from "./system.ts";
import { mainPeople, type Town, type Towns } from "./towns.ts";

/** Chance that someone without an artifact is given one, for what they did or became. */
const GIVEN: Readonly<Record<string, { role: string; chance: number }>> = {
  "heroic-deed": { role: "hero", chance: 0.7 },
  appointment: { role: "general", chance: 0.2 },
  succession: { role: "ruler", chance: 0.08 },
  "realm-founding": { role: "founder", chance: 0.3 },
  split: { role: "founder", chance: 0.3 },
};
/** Most seasons that it takes to make one. */
const WORK = 4;
/** How likely a material that has to be bought is chosen, compared with one from nearby. */
const BOUGHT = 0.7;
/** What happens to the artifacts of someone who dies while the enemy has the field, or is their prisoner. */
const FALLEN = { captured: 0.55, lost: 0.2 };
/** Chance that whoever killed someone takes what they had, instead of their commander. */
const TROPHY = 0.7;
/** Chance that people bury artifacts with a hero, and with anyone else, although there is an heir. */
const BURIED = { hero: 0.6, other: 0.12 };
/** Chance that a hero who left nothing is buried with something that was made for them. */
const GRAVE_GIFT = 0.8;
/** Chance that the artifacts of someone without an heir go to the ruler, instead of the grave. */
const RETURNED = 0.3;
/** Chance that someone who falls in the open is buried there, and not at home. */
const FIELD = 0.5;

/** Something that has been made, while the history runs. */
interface Relic {
  record: Artifact;
  /** Nobody, once it is buried or lost. */
  owner: Figure | undefined;
}

interface Order {
  figure: Figure;
  realm: Realm;
  event: HistoryEvent;
  /** The season in which it is finished, counted from the start of year 0. */
  due: number;
}

export interface Artifacts extends System {
  readonly records: readonly Artifact[];
}

/**
 * Gives the rulers, generals and heroes of the history things that are worth remembering, and follows
 * each from hand to hand, until it is lost or buried. It also records where such people are buried. It
 * only watches what the others do, and never changes the history itself.
 */
export function artifactSystem(
  seed: string,
  map: HistoryMap,
  { artifacts: kinds, resources }: Ruleset,
  towns: Towns,
  skills: Skills,
  found: ReadonlyMap<Deposit, HistoryEvent>,
  realms: Realms,
  persons: Persons,
  log: EventLog,
  random: Random,
): Artifacts {
  const relics: Relic[] = [];
  const makers = new Map<Town, Figure>();
  const heroes = new Set<Figure>();
  const known = new Map<string, HistoryEvent>();
  let orders: Order[] = [];
  /** Events that have been looked at. */
  let seen = 0;

  const roleIn = ({ participants }: HistoryEvent, role: string) =>
    participants.find((other) => other.role === role)?.id;
  const personIn = (event: HistoryEvent, role: string) => persons.byId.get(roleIn(event, role)!);
  const ownedBy = (figure: Figure) => relics.filter(({ owner }) => owner === figure);

  /** What people in a settlement could make something of, and who would supply it. */
  const findMaterials = (use: string, town: Town) =>
    resources.flatMap((resource) => {
      const { id, uses } = resource;
      const skill = skills.canUse(resource, town.cell);
      if (!uses.includes(use) || skill === 0) return [];
      const isNear = [...found.keys()].some(
        ({ resource, x, y }) =>
          resource === id &&
          towns.market[
            Math.floor(y / map.cellSize) * map.columns + Math.floor(x / map.cellSize)
          ] === town,
      );
      const [supplier] = [...(town.trade.bought.get(id) ?? [])].sort(([, a], [, b]) => b - a);
      return [
        ...(isNear ? [{ id, from: undefined, weight: skill }] : []),
        ...(supplier ? [{ id, from: supplier[0], weight: BOUGHT * skill }] : []),
      ];
    });

  /** The one in a settlement who makes such things. They have an apprentice who follows them. */
  const findMaker = (town: Town, date: HistoryDate): Figure => {
    const last = makers.get(town);
    if (last && !last.death) return last;
    const maker = persons.introduce(
      {
        people: mainPeople(town),
        home: town,
        date,
        why: `makes things in ${town.id} from ${date.year}.${date.day}`,
      },
      random,
    );
    makers.set(town, maker);
    return maker;
  };

  const make = ({ figure, realm, event: reason }: Order, season: Season) => {
    if (figure.death || ownedBy(figure).length > 0) return;
    forge(figure, realm, reason, dateOf(season));
  };

  /** Makes something for someone, if their realm can. */
  const forge = (
    figure: Figure,
    realm: Realm,
    reason: HistoryEvent,
    date: HistoryDate,
  ): Relic | undefined => {
    const town = realm.capital;
    if (realm.record.ended || town.record.abandoned) return undefined;
    const makes = town.culture.record.makes;
    const possible = kinds
      .map((kind) => ({ kind, materials: findMaterials(kind.material, town) }))
      .filter(({ kind, materials }) => materials.length > 0 && (makes[kind.id] ?? 0) > 0);
    if (possible.length === 0) return undefined;
    const { kind, materials } = random.pickWeighted(possible, ({ kind }) => makes[kind.id]!);
    const { id: material, from } = random.pickWeighted(materials, ({ weight }) => weight);
    const maker = findMaker(town, date);
    const { x, y, region } = town.record;
    const id = createId("artifact", seed, { owner: figure.id, date, maker: maker.id });
    const event = log.add({
      type: "making",
      date,
      place: { x, y, region, settlement: town.id },
      participants: [
        { id, role: "artifact" },
        { id: maker.id, role: "maker" },
        { id: figure.id, role: "owner" },
        { id: realm.id, role: "realm" },
        ...(from ? [{ id: from.id, role: "supplier" }] : []),
      ],
      peoples: [maker.record.people],
      causes: [reason.id],
      outcome: { made: kind.id, material },
      significance: 0.2,
    });
    const record = describe(id, kind, event, maker, town);
    record.materials.push({ resource: material, ...(from && { from: from.id }) });
    record.owners.push({ person: figure.id, from: date, how: "made", event: event.id });
    const relic = { record, owner: figure };
    relics.push(relic);
    return relic;
  };

  const describe = (
    id: string,
    { id: kind, purpose }: ArtifactKind,
    event: HistoryEvent,
    maker: Figure,
    town: Town,
  ): Artifact => ({
    id,
    kind,
    purpose,
    people: maker.record.people,
    culture: town.culture.id,
    made: event.date,
    making: event.id,
    maker: maker.id,
    settlement: town.id,
    materials: [],
    owners: [],
    whereabouts: { state: "owned", since: event.date, event: event.id },
  });

  /** Gives an artifact to someone else. */
  const pass = (
    relic: Relic,
    to: Figure,
    how: "inherited" | "returned" | "captured",
    death: HistoryEvent,
    causes = [death.id],
  ) => {
    const { date, place } = death;
    const event = log.add({
      type: how === "captured" ? "capture" : "inheritance",
      date,
      place,
      participants: [
        { id: relic.record.id, role: "artifact" },
        { id: to.id, role: "owner" },
        { id: relic.owner!.id, role: "former-owner" },
      ],
      peoples: [to.record.people],
      causes,
      ...(how !== "captured" && { outcome: { by: how === "returned" ? "ruler" : "family" } }),
      significance: how === "captured" ? 0.3 : 0.08,
    });
    relic.owner = to;
    relic.record.owners.push({ person: to.id, from: date, how, event: event.id });
    relic.record.whereabouts = { state: "owned", since: date, event: event.id };
  };

  /** The battle that someone died in or after. */
  const battleOf = ({ causes }: HistoryEvent): HistoryEvent | undefined =>
    causes.map((id) => known.get(id)!).find(({ type }) => type === "battle" || type === "siege");

  /** Who can take what someone had when they fell, or were put to death. */
  const findCaptor = (
    figure: Figure,
    death: HistoryEvent,
    recent: readonly HistoryEvent[],
  ): { captor: Figure; deed?: HistoryEvent } | undefined => {
    const isAlive = (other: Figure | undefined): other is Figure =>
      other !== undefined && other !== figure && !other.death;
    if (death.outcome["reason"] === "executed") {
      const captor = personIn(known.get(death.causes[0]!)!, "ruler");
      return isAlive(captor) ? { captor } : undefined;
    }
    const battle = battleOf(death);
    if (!battle) return undefined;
    const isAttacker = roleIn(battle, "attacking-commander") === figure.id;
    const isDefender = roleIn(battle, "defending-commander") === figure.id;
    const { winner } = battle.outcome;
    // Those who won keep their dead, and what they had.
    if (!(isAttacker && winner === "defenders") && !(isDefender && winner === "attackers")) {
      return undefined;
    }
    const deed = recent.find(
      (event) => event.type === "heroic-deed" && roleIn(event, "victim") === figure.id,
    );
    const hero = deed && personIn(deed, "hero");
    if (deed && isAlive(hero) && random.chance(TROPHY)) return { captor: hero, deed };
    const commander = personIn(battle, isAttacker ? "defending-commander" : "attacking-commander");
    const realm = roleIn(battle, isAttacker ? "defender" : "attacker");
    const ruler = realms.all.find(({ id }) => id === realm)?.ruler;
    const captor = [commander, ruler].find(isAlive);
    return captor && { captor };
  };

  /** Decides what becomes of someone's artifacts after their death, and where they are buried. */
  const settle = (figure: Figure, death: HistoryEvent, recent: readonly HistoryEvent[]) => {
    const isHero = heroes.has(figure);
    const own = ownedBy(figure);
    if (!isHero && own.length === 0 && figure.record.offices.length === 0) return;
    const { date } = death;
    const taker = findCaptor(figure, death, recent);
    const grave: Relic[] = [];
    for (const relic of own) {
      const chance = random.float();
      if (taker && chance < FALLEN.captured) {
        const { captor, deed } = taker;
        pass(relic, captor, "captured", death, [death.id, ...(deed ? [deed.id] : [])]);
        continue;
      }
      if (taker && chance < FALLEN.captured + FALLEN.lost) {
        lose(relic, figure, death);
        continue;
      }
      const heir = findHeir(figure, (other) => !other.death && persons.isAdult(other, date));
      const ruler = realms.living.find(({ heroes, general }) => {
        return general === figure || heroes.includes(figure);
      })?.ruler;
      if (random.chance(isHero ? BURIED.hero : BURIED.other)) grave.push(relic);
      else if (heir) pass(relic, heir, "inherited", death);
      else if (ruler && ruler !== figure && !ruler.death && random.chance(RETURNED)) {
        pass(relic, ruler, "returned", death);
      } else grave.push(relic);
    }
    // Most heroes who die young never owned anything that others remember.
    if (isHero && grave.length === 0 && random.chance(GRAVE_GIFT)) {
      const realm = realms.living.find(({ heroes }) => heroes.includes(figure));
      const gift = realm && forge(figure, realm, death, date);
      if (gift) grave.push(gift);
    }
    bury(figure, death, grave);
  };

  const lose = (relic: Relic, figure: Figure, death: HistoryEvent) => {
    const { date, place } = death;
    const { x, y, region, settlement } = place;
    const event = log.add({
      type: "artifact-loss",
      date,
      place,
      participants: [
        { id: relic.record.id, role: "artifact" },
        { id: figure.id, role: "former-owner" },
      ],
      peoples: [figure.record.people],
      causes: [death.id],
      significance: 0.25,
    });
    relic.owner = undefined;
    relic.record.whereabouts = {
      state: "lost",
      since: date,
      event: event.id,
      place: { x, y, ...(region && { region }), ...(settlement && { settlement }) },
    };
  };

  const bury = (figure: Figure, death: HistoryEvent, grave: readonly Relic[]) => {
    const { date } = death;
    const isInOpen = battleOf(death)?.type === "battle" && random.chance(FIELD);
    const place = isInOpen ? death.place : persons.homeOf(figure, date);
    const { x, y, region, settlement } = place;
    const event = log.add({
      type: "burial",
      date,
      place,
      participants: [
        { id: figure.id, role: "person" },
        ...grave.map(({ record }) => ({ id: record.id, role: "artifact" })),
      ],
      peoples: [figure.record.people],
      causes: [death.id],
      outcome: { where: isInOpen ? "battlefield" : "home" },
      significance: 0.05 + (heroes.has(figure) ? 0.1 : 0) + (grave.length > 0 ? 0.15 : 0),
    });
    const spot = { x, y, ...(region && { region }), ...(settlement && { settlement }) };
    figure.record.burial = { event: event.id, ...spot };
    for (const relic of grave) {
      relic.owner = undefined;
      relic.record.whereabouts = {
        state: "buried",
        since: date,
        event: event.id,
        person: figure.id,
        place: spot,
      };
    }
  };

  return {
    name: "artifacts",
    get records() {
      return relics.map(({ record }) => record);
    },
    run: (season) => {
      const recent = log.events.slice(seen);
      for (const event of recent) known.set(event.id, event);
      for (const event of recent) {
        if (event.type === "heroic-deed") {
          const hero = personIn(event, "hero")!;
          heroes.add(hero);
          persons.learnToFight(hero, random);
        }
        const gift = GIVEN[event.type];
        if (gift && random.chance(gift.chance)) {
          const now = season.year * SEASONS + season.number;
          const realm = realms.all.find(({ id }) => id === roleIn(event, "realm"))!;
          const figure = personIn(event, gift.role)!;
          orders.push({ figure, realm, event, due: now + random.integer(1, WORK) });
        }
      }
      for (const event of recent) {
        if (event.type === "death") settle(personIn(event, "person")!, event, recent);
      }
      const now = season.year * SEASONS + season.number;
      for (const order of orders) if (order.due <= now) make(order, season);
      orders = orders.filter(({ due }) => due > now);
      seen = log.events.length;
    },
  };
}
