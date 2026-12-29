import type { HistoryEvent, Ruleset } from "@world-generator/schemas";
import { pow } from "../basics/math.ts";
import type { Random } from "../basics/random.ts";
import type { Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Skills } from "./knowledge.ts";
import type { Figure, Persons } from "./persons.ts";
import type { Population } from "./population.ts";
import type { Realm, Realms } from "./realms.ts";
import type { Side, War } from "./relations.ts";
import { findRelatives } from "./rulers.ts";
import { sizeOf, type Town } from "./towns.ts";
import { byUnity } from "./unity.ts";

/**
 * Share of a realm's people who can fight, and how much of what is missing returns each year. A realm
 * with this many settlements needs half of them to keep order at home, if it is divided or united.
 */
const LEVY = { share: 0.045, returns: 0.35, guards: [11, 32] } as const;
/** How much a leader is worth, from no skill to the most. Without one, it is as if there was no skill. */
const LEADER = { least: 0.75, most: 1.3 };
/** How much better an army fights with animals or anything else that is of use in war. */
const EQUIPPED = 0.15;
/** How much better the people of a united realm fight than those of a divided one. */
const UNITED = [0.85, 1.45] as const;
/** How much of its land must have a resource for a settlement to be used to it, in %. */
const COVERED = 15;
/** Effort from its capital at which an army is only half as strong, in km of easy travel. */
const SUPPLY = 200;
/** Share of its army that a realm sends, as the one whose war it is or as an ally. */
const SENT = { leader: 0.7, ally: 0.5 };
/** How surely the stronger army wins. */
const CERTAINTY = 2;
/** Shares of an army that are lost by the winner and the loser. */
const LOST = { winner: [0.04, 0.14], loser: [0.12, 0.35] } as const;
/** Chance that the leader of the losing and the winning army dies. */
const FALLS = { loser: 0.18, winner: 0.04 };
/** People of a settlement who defend it, how much a settlement helps them, and who comes to its aid. */
export const SIEGE = { militia: 0.15, shelter: 2, aid: 0.6 };
/** Chance that someone stands out in a battle, and that it costs them their life. */
const HEROES = { chance: 0.12, upset: 0.3, dies: 0.2 };
/** Below this share of the enemy's power, only luck, courage or a good plan can save an army. */
const OUTMATCHED = 0.7;
/** Chance that the weaker side makes the most of something, and how many times stronger that makes it. */
const FORTUNE = { chance: 0.24, helps: 2.6 };

/** A part of a side that has come to a battle. */
interface Force {
  realm: Realm;
  men: number;
  power: number;
}

export interface Army {
  side: Side;
  forces: Force[];
  men: number;
  power: number;
  commander: Figure | undefined;
}

/** Those who can fight for each realm. */
export class Armies {
  readonly #men = new Map<Realm, number>();
  readonly #map: HistoryMap;
  readonly #population: Population;
  readonly #skills: Skills;
  readonly #realms: Realms;
  readonly #equipment: readonly string[];

  constructor(
    map: HistoryMap,
    { resources }: Ruleset,
    population: Population,
    skills: Skills,
    realms: Realms,
  ) {
    this.#map = map;
    this.#population = population;
    this.#skills = skills;
    this.#realms = realms;
    this.#equipment = resources.filter(({ uses }) => uses.includes("war")).map(({ id }) => id);
  }

  /** People who could fight if nobody had died in a war lately. */
  levyOf(realm: Realm): number {
    const { strength, towns } = realm;
    return (strength * LEVY.share) / (1 + towns.length / byUnity(realm, LEVY.guards));
  }

  menOf(realm: Realm): number {
    return Math.min(this.levyOf(realm), this.#men.get(realm) ?? Infinity);
  }

  /** Lets young people take the place of those who died. */
  recover(): void {
    for (const [realm, men] of this.#men) {
      const levy = this.levyOf(realm);
      if (realm.record.ended || men >= levy) this.#men.delete(realm);
      else this.#men.set(realm, men + (levy - men) * LEVY.returns);
    }
  }

  /** How well a realm's people fight, compared with those who know and have nothing of use. */
  qualityOf({ capital, towns }: Realm): number {
    const isEquipped = this.#equipment.some((id) =>
      towns.some(
        ({ cell, trade }) =>
          trade.bought.has(id) || (this.#map.covers.get(id)?.[cell] ?? 0) >= COVERED,
      ),
    );
    return (1 + this.#skills.warAt(capital.cell)) * (isEquipped ? 1 + EQUIPPED : 1);
  }

  /** What a realm could bring to a war near its own land. */
  powerOf(realm: Realm): number {
    return this.menOf(realm) * this.qualityOf(realm) * byUnity(realm, UNITED) * aidOf(realm);
  }

  /** Brings what a side has to a place. */
  gather(side: Side, cell: number, commander: Figure | undefined, share = 1): Army {
    const skill = commander?.traits.warcraft ?? 0;
    const led = LEADER.least + (LEADER.most - LEADER.least) * skill;
    const forces = side.members.map((realm) => {
      const effort = this.#realms.effortsFrom(realm.capital.cell)[cell]!;
      const sent = realm === side.leader ? SENT.leader : SENT.ally;
      const men = (this.menOf(realm) * sent * share) / (1 + effort / SUPPLY);
      const power = men * this.qualityOf(realm) * byUnity(realm, UNITED) * aidOf(realm) * led;
      return { realm, men, power };
    });
    const sum = (key: "men" | "power") => forces.reduce((total, force) => total + force[key], 0);
    return { side, forces, men: sum("men"), power: sum("power"), commander };
  }

  /** Takes the dead from those who can fight, and from the people of their realms. */
  lose({ forces, side }: Army, share: number): number {
    let sum = 0;
    for (const { realm, men } of forces) {
      const dead = men * share;
      sum += dead;
      this.#men.set(realm, Math.max(0, this.menOf(realm) - dead));
      const left = 1 - Math.min(0.5, dead / Math.max(1, realm.strength));
      for (const town of realm.towns) {
        for (let p = 0; p < town.people.length; p++) town.people[p]! *= left;
      }
      this.#realms.holder.forEach((holder, cell) => {
        if (holder !== realm) return;
        for (const values of this.#population.people) values[cell]! *= left;
      });
    }
    side.lost += sum;
    return Math.round(sum);
  }
}

/** Fights battles, and decides who falls or becomes famous in them. */
export class Battles {
  readonly #map: HistoryMap;
  readonly #armies: Armies;
  readonly #persons: Persons;
  readonly #walls: ReadonlyMap<string, number>;
  readonly #log: EventLog;
  readonly #random: Random;

  constructor(
    map: HistoryMap,
    { buildings }: Ruleset,
    armies: Armies,
    persons: Persons,
    log: EventLog,
    random: Random,
  ) {
    this.#map = map;
    this.#armies = armies;
    this.#persons = persons;
    this.#walls = new Map(buildings.map(({ id, defence = 0 }) => [id, defence]));
    this.#log = log;
    this.#random = random;
  }

  /** Who leads the army of a realm: its general, or its ruler if there is none or they insist. */
  findCommander({ ruler, general }: Realm, season: Season): Figure | undefined {
    const date = dateOf(season);
    const canLead = (person: Figure) => !person.death && this.#persons.isAdult(person, date);
    const insists = general && this.#random.chance(ruler.traits.boldness - 0.45);
    if (general && !general.death && !(insists && canLead(ruler))) return general;
    return canLead(ruler) ? ruler : findRelatives(ruler).slice(0, 8).find(canLead);
  }

  /** Two armies meet in the open. The first one is on the attack. */
  meet(war: War, attack: Army, defence: Army, cell: number, season: Season): Outcome {
    const place = {
      x: ((cell % this.#map.columns) + 0.5) * this.#map.cellSize,
      y: (Math.floor(cell / this.#map.columns) + 0.5) * this.#map.cellSize,
      region: this.#map.regions[this.#map.region[cell]!]!.id,
    };
    return this.#fight("battle", war, attack, defence, defence.power, place, [], season);
  }

  /** An army attacks a settlement, which its own people defend, with whoever comes to their aid. */
  attack(war: War, attack: Army, defence: Army, town: Town, season: Season): Outcome {
    const { x, y, region, buildings } = town.record;
    const militia = sizeOf(town) * SIEGE.militia;
    const walls = buildings.reduce((sum, { kind }) => sum + (this.#walls.get(kind) ?? 0), 0);
    const power = (defence.power + militia) * (SIEGE.shelter + walls);
    const place = { x, y, region, settlement: town.id };
    const participants = [{ id: town.id, role: "settlement" }];
    return this.#fight("siege", war, attack, defence, power, place, participants, season, militia);
  }

  #fight(
    type: "battle" | "siege",
    war: War,
    attack: Army,
    defence: Army,
    power: number,
    place: HistoryEvent["place"],
    participants: HistoryEvent["participants"],
    season: Season,
    militia = 0,
  ): Outcome {
    const random = this.#random;
    const odds = attack.power / Math.max(1, power);
    const isAttackWeaker = odds < 1;
    const [weak, strong] = isAttackWeaker ? [attack, defence] : [defence, attack];
    const hope = isAttackWeaker ? odds : 1 / odds;
    const isOutmatched = hope < OUTMATCHED;
    const luck = isOutmatched ? FORTUNE.chance * spiritOf(weak) : 0;
    const chance = (1 - luck) * chanceAt(hope) + luck * chanceAt(hope * FORTUNE.helps);
    const isWon = random.chance(chance) === isAttackWeaker;
    const [winner, loser] = isWon ? [attack, defence] : [defence, attack];
    const isUpset = isOutmatched && winner === weak;
    const turn = isUpset ? this.#explain(type, war, weak, strong, place, season) : undefined;
    // A victory that nobody expected lifts one side, and makes the other doubt.
    winner.side.wins += isUpset ? 2 : 1;
    if (isUpset) loser.side.idle++;
    war.battles++;
    const [won, lost] = [random.range(...LOST.winner), random.range(...LOST.loser)];
    const attackersLost = this.#armies.lose(attack, isWon ? won : lost);
    const defendersLost = this.#armies.lose(defence, isWon ? lost : won);
    const { aid } = winner.side.leader;
    const soldiers = [Math.round(attack.men), Math.round(defence.men + militia)] as const;
    const event = this.#log.add({
      type,
      date: dateOf(season),
      place,
      participants: [
        ...attack.side.members.map(({ id }) => ({ id, role: "attacker" })),
        ...defence.side.members.map(({ id }) => ({ id, role: "defender" })),
        { id: war.record.id, role: "war" },
        ...participants,
        ...(attack.commander ? [{ id: attack.commander.id, role: "attacking-commander" }] : []),
        ...(defence.commander ? [{ id: defence.commander.id, role: "defending-commander" }] : []),
      ],
      peoples: peoplesOf(attack.side.leader, defence.side.leader),
      causes: [war.last.id, ...(turn ? [turn.id] : []), ...(aid ? [aid.event.id] : [])],
      outcome: {
        winner: isWon ? "attackers" : "defenders",
        attackers: soldiers[0],
        defenders: soldiers[1],
        "attackers-lost": attackersLost,
        "defenders-lost": defendersLost,
        ...(isUpset && { odds: "against" }),
      },
      significance: (isUpset ? 0.4 : 0.25) + (soldiers[0] + soldiers[1]) / 15000,
    });
    war.last = event;
    const fallen: Outcome["fallen"] = [];
    for (const army of [loser, winner]) {
      const { commander } = army;
      if (!commander || commander.death || commander.record.undying) continue;
      if (!random.chance(army === loser ? FALLS.loser : FALLS.winner)) continue;
      const death = this.#persons.die(commander, dateOf(season), "battle", [event.id], place);
      fallen.push({ person: commander, death });
    }
    if (random.chance(isUpset ? HEROES.upset : HEROES.chance)) {
      const enemy = fallen.find(({ person }) => person === loser.commander);
      const deaths = this.#makeHero(winner, type, enemy?.person, event, season);
      fallen.push(...deaths);
    }
    return { event, isWon, fallen };
  }

  /** Finds what let the weaker side win a battle that it should have lost. */
  #explain(
    type: "battle" | "siege",
    war: War,
    weak: Army,
    strong: Army,
    place: HistoryEvent["place"],
    season: Season,
  ): HistoryEvent {
    const random = this.#random;
    const { warcraft = 0, boldness = 0 } = weak.commander?.traits ?? {};
    const isBesieged = type === "siege" && weak.side !== war.onAttack;
    // Allies who came late to a war are the first to doubt it.
    const ally = strong.side.members.find((realm) => realm !== strong.side.leader);
    const joined = [...war.record.attackers, ...war.record.defenders].find(
      ({ realm }) => realm === ally?.id,
    );
    const ways: [string, number][] = [
      ["surprise", 0.3 + warcraft],
      ["storm", 0.4],
      ["sickness", isBesieged ? 0.9 : 0.2],
      ["last-stand", isBesieged ? 0.3 + boldness : 0],
      ["overconfidence", 0.8 * (1 - (strong.commander?.traits.warcraft ?? 0))],
      ["quarrel", joined ? 0.7 : 0],
    ];
    let left = random.float() * ways.reduce((sum, [, weight]) => sum + weight, 0);
    const [how] = ways.find(([, weight]) => (left -= weight) < 0) ?? ways[0]!;
    return this.#log.add({
      type: "turn-of-fortune",
      date: dateOf(season),
      place,
      participants: [
        { id: weak.side.leader.id, role: "favoured" },
        { id: strong.side.leader.id, role: "unlucky" },
        { id: war.record.id, role: "war" },
        ...(weak.commander ? [{ id: weak.commander.id, role: "commander" }] : []),
      ],
      peoples: peoplesOf(weak.side.leader, strong.side.leader),
      causes: [war.last.id, ...(how === "quarrel" ? [joined!.event] : [])].filter(
        (id, i, all) => all.indexOf(id) === i,
      ),
      outcome: { how },
      significance: 0.3,
    });
  }

  /** Someone who fought for the winning side stands out: a hero already, a relative of the ruler, or anyone. */
  #makeHero(
    { forces, commander }: Army,
    type: string,
    victim: Figure | undefined,
    battle: HistoryEvent,
    season: Season,
  ): Outcome["fallen"] {
    const date = dateOf(season);
    const random = this.#random;
    const { realm } = [...forces].sort((a, b) => b.men - a.men)[0]!;
    const isFit = (person: Figure) =>
      person !== commander &&
      person !== realm.ruler &&
      !person.death &&
      this.#persons.isAdult(person, date) &&
      !this.#persons.isOld(person, date) &&
      person.traits.boldness > 0.55;
    const known = realm.heroes.find(isFit);
    const relative = findRelatives(realm.ruler).slice(0, 8).find(isFit);
    const hero =
      (random.chance(0.6) ? known : undefined) ??
      (random.chance(0.4) ? relative : undefined) ??
      this.#persons.introduce({
        people: realm.people,
        home: realm.capital,
        date,
        why: `hero of ${battle.id}`,
        known: ["boldness", "warcraft"],
        age: { least: 0, most: 0.35 },
      });
    if (!realm.heroes.includes(hero)) realm.heroes.push(hero);
    const deeds =
      type === "siege" ? ["first-in", "held-the-gate"] : ["held-the-line", "broke-the-line"];
    const isAttacker = battle.outcome["winner"] === "attackers";
    const deed = victim
      ? "killed-the-commander"
      : deeds[(type === "siege") === isAttacker ? 0 : 1]!;
    this.#log.add({
      type: "heroic-deed",
      date,
      place: battle.place,
      participants: [
        { id: hero.id, role: "hero" },
        { id: realm.id, role: "realm" },
        ...(victim ? [{ id: victim.id, role: "victim" }] : []),
      ],
      peoples: [hero.record.people],
      causes: [battle.id],
      outcome: { deed },
      significance: victim ? 0.4 : 0.3,
    });
    if (!random.chance(HEROES.dies)) return [];
    const death = this.#persons.die(hero, date, "battle", [battle.id], battle.place);
    return [{ person: hero, death }];
  }
}

export interface Outcome {
  event: HistoryEvent;
  /** Whether those on the attack won. */
  isWon: boolean;
  fallen: { person: Figure; death: HistoryEvent }[];
}

/** How many times stronger a special event makes a realm. */
function aidOf({ aid }: Realm): number {
  return aid?.times ?? 1;
}

/** Chance that an army wins, for how strong it is compared with its enemy. */
function chanceAt(odds: number): number {
  const ratio = pow(odds, CERTAINTY);
  return ratio / (1 + ratio);
}

/** How well an army uses its luck, from its commander. */
function spiritOf({ commander }: Army): number {
  const { warcraft = 0, boldness = 0 } = commander?.traits ?? {};
  return 0.6 + 0.5 * warcraft + 0.3 * boldness;
}

export function peoplesOf(...realms: Realm[]): string[] {
  return [...new Set(realms.map(({ record }) => record.people))];
}
