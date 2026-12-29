import type { HistoryEvent, War as WarRecord } from "@world-generator/schemas";
import type { Deposit, Ruleset } from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import type { Random } from "../basics/random.ts";
import { Armies, Battles, SIEGE, type Outcome, peoplesOf } from "./battle.ts";
import type { Season } from "./calendar.ts";
import { strongest } from "./diplomacy.ts";
import type { Cultures } from "./cultures.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Troubles } from "./famine.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Skills } from "./knowledge.ts";
import type { Nudges } from "./nudges.ts";
import type { Persons } from "./persons.ts";
import type { Population } from "./population.ts";
import type { Realm, RealmFounder, Realms } from "./realms.ts";
import { courtOf, type Relations, type Side, type War } from "./relations.ts";
import type { Successions } from "./rulers.ts";
import type { Destroyer } from "./settlements.ts";
import type { System } from "./system.ts";
import { sizeOf, type Town } from "./towns.ts";
import { byUnity, loseCapital, shareVictory } from "./unity.ts";

/** What makes a ruler want a war. Grievances count for as much as they are still felt. */
const MOTIVE = {
  /** Everything together must be above this. */
  least: 0.15,
  /** Something in the ground that the realm has none of. After enough years, it is nothing new. */
  riches: 0.2,
  known: { years: 100, riches: 0.1 },
  hunger: 0.15,
  /** A child or a new family in power is a chance, but never a reason. */
  weakness: 0.15,
  friendship: 0.6,
};
/** Chance each year for every 1 of motive, for a usual ruler who is sure to win. */
const CHANCE = 0.85;
/** How much likelier a divided and a united realm are to begin one. */
const EAGER = [0.8, 2.2] as const;
/** Years after a war until people are as ready for another as they ever were. */
const RECOVERY = 50;
/** How strong a careful and a bold ruler want to be, compared with the enemy. */
const ODDS = { careful: 1.4, bold: 0.6 };
/** How wrong rulers can be about them. */
const MISJUDGED = [0.6, 1.7] as const;
/** How much rulers count on their own allies and fear those of others. */
const EXPECTED = 0.4;
/** Chance that an ally comes, for one that is honourable and thinks well of the realm. */
const HELP = { attack: 0.5, defence: 1 };
/** Efforts are in km of easy travel. */
const REACH = {
  /** Farthest that an army goes from its own land. */
  march: 260,
  /** Farthest from its capital that a divided and a united realm can keep what they take. */
  hold: [220, 600],
  /** Distances of a battle in the open from the settlement that it is about. */
  battle: [12, 60],
} as const;
/** Below this share of the attackers' power, defenders wait behind their walls. */
const MEETS = 0.55;
/** Share of a settlement's people who die when it is sacked and destroyed. */
const DEATHS = { sacked: 0.15, destroyed: 0.4 };
/** How soon a side has had enough. */
const WEARY = { year: 0.1, lost: 0.9, idle: 0.2, least: 0.3, bold: 0.5 };
/** Years for which neither side begins another war. */
const TRUCE = 12;
/** A realm that loses its capital falls apart if it has no more settlements than this, or by chance, more so if it is divided. */
const FALL = { settlements: 2, chance: [0.3, 0], crushed: [0, 0.9] } as const;
/** Chance that a realm that is all but lost may live on if it pays tribute, for an honourable winner. */
const SUBMITS = { least: 0.25, honour: 0.6, hatred: 0.3 };
/** What the defeated and the plundered hold against the winner. */
const WRONGS = { war: 0.2, conquest: 0.3, plunder: 0.35, destruction: 0.5, betrayal: 0.5 };

/** Lets realms go to war for a reason, and fight until one of them has won or both have had enough. */
export function warSystem(
  seed: string,
  map: HistoryMap,
  ruleset: Ruleset,
  population: Population,
  skills: Skills,
  found: ReadonlyMap<Deposit, HistoryEvent>,
  troubles: Troubles,
  realms: Realms,
  relations: Relations,
  cultures: Cultures,
  persons: Persons,
  founder: RealmFounder,
  successions: Successions,
  destroyer: Destroyer,
  nudges: Nudges,
  log: EventLog,
  random: Random,
): System {
  const armies = new Armies(map, ruleset, population, skills, realms);
  const battles = new Battles(map, ruleset, armies, persons, log, random);
  const valuable = new Set(
    ruleset.resources
      .filter(({ uses }) => uses.includes("weapons") || uses.includes("money"))
      .map(({ id }) => id),
  );

  /** Something valuable that people found on the land of another realm, and that a realm has none of. */
  const findRiches = (realm: Realm, other: Realm) => {
    const known = [...found].map(([{ x, y, resource }, event]) => {
      const cell = Math.floor(y / map.cellSize) * map.columns + Math.floor(x / map.cellSize);
      return { resource, event, holder: realms.holder[cell] };
    });
    const own = new Set(known.filter(({ holder }) => holder === realm).map((one) => one.resource));
    return known.find(
      ({ resource, holder }) => holder === other && valuable.has(resource) && !own.has(resource),
    )?.event;
  };

  /** Why a realm would attack another, with the strongest reason first. */
  const findMotives = (realm: Realm, other: Realm, season: Season) => {
    const { year } = season;
    const motives: { strength: number; reason: WarRecord["reason"]; event: HistoryEvent }[] = [];
    for (const grievance of strongest(relations, realm, other, year)) {
      const { record, event } = grievance;
      motives.push({ strength: relations.feltIn(grievance, year), reason: record.reason, event });
    }
    const riches = findRiches(realm, other);
    if (riches) {
      const isOld = year - riches.date.year > MOTIVE.known.years;
      const strength = isOld ? MOTIVE.known.riches : MOTIVE.riches;
      motives.push({ strength, reason: "riches", event: riches });
    }
    const famine = troubles.famineAt(realm.capital.cell, year);
    if (famine && year - famine.date.year <= 3) {
      motives.push({ strength: MOTIVE.hunger, reason: "hunger", event: famine });
    }
    return motives.sort((a, b) => b.strength - a.strength);
  };

  /** What a realm and those who may help it could bring to a war. */
  const powerWith = (realm: Realm, enemy: Realm) =>
    relations
      .alliesOf(realm)
      .filter((ally) => ally !== enemy)
      .reduce((sum, ally) => sum + armies.powerOf(ally) * EXPECTED, armies.powerOf(realm));

  /** Decides whether a realm begins a war with a neighbour. */
  const consider = (realm: Realm, other: Realm, season: Season) => {
    const { year } = season;
    if (relations.isInWar(realm) || relations.isInWar(other)) return;
    if (relations.hasTruce(realm, other, year)) return;
    if (!persons.isAdult(realm.ruler, dateOf(season))) return;
    const motives = findMotives(realm, other, season);
    if (motives.length === 0) return;
    let motive = motives.reduce((sum, { strength }) => sum + strength, 0);
    const reigns = other.record.rulers;
    const crowned = reigns[reigns.length - 1]!;
    const isNew =
      reigns.length > 1 &&
      year - crowned.from.year <= 2 &&
      other.ruler.record.family !== other.formerFamily;
    const isWeak = isNew || !persons.isAdult(other.ruler, dateOf(season));
    if (isWeak) motive += MOTIVE.weakness;
    // Their opinion without what they hold against each other, which counts already.
    const liking = relations.opinion(realm, other, year) + relations.resentment(realm, other, year);
    motive -= Math.max(0, liking) * MOTIVE.friendship;
    if (motive < MOTIVE.least) return;
    const { ambition, boldness, honour } = realm.ruler.traits;
    const wanted = ODDS.careful + (ODDS.bold - ODDS.careful) * boldness;
    const odds = powerWith(realm, other) / Math.max(1, powerWith(other, realm));
    if (odds * random.range(...MISJUDGED) < wanted) return;
    const alliance = relations.treatyOf("alliance", realm, other);
    // Few break their word.
    const doubt = alliance ? 0.3 * (1 - honour) : 1;
    const recovered = Math.min(1, relations.peaceOf(realm, year) / RECOVERY);
    const chance =
      CHANCE *
      motive *
      (0.3 + ambition + boldness * 0.4) *
      doubt *
      recovered *
      byUnity(realm, EAGER);
    const luck = nudges.chance(random, chance, "war", realm);
    if (!luck) return;
    const causes = motives.slice(0, 2).map(({ event }) => event.id);
    if (isWeak) causes.push(crowned.event);
    begin(realm, other, motives[0]!.reason, causes, season, luck.nudges);
  };

  const begin = (
    attacker: Realm,
    defender: Realm,
    reason: WarRecord["reason"],
    causes: string[],
    season: Season,
    pushedBy: string[],
  ) => {
    const date = dateOf(season);
    const id = createId("war", seed, { attacker: attacker.id, defender: defender.id, date });
    const alliance = relations.treatyOf("alliance", attacker, defender);
    const event = log.add({
      type: "war",
      date,
      place: courtOf(attacker),
      participants: [
        { id: attacker.id, role: "attacker" },
        { id: defender.id, role: "defender" },
        { id: attacker.ruler.id, role: "attacking-ruler" },
        { id: defender.ruler.id, role: "defending-ruler" },
        { id, role: "war" },
      ],
      peoples: peoplesOf(attacker, defender),
      causes,
      outcome: { reason },
      nudges: pushedBy,
      significance: 0.55,
    });
    const newSide = (leader: Realm): Side => ({
      leader,
      members: [leader],
      wins: 0,
      taken: 0,
      lost: 0,
      idle: 0,
    });
    const member = (realm: Realm) => ({ realm: realm.id, from: date, event: event.id });
    const attack = newSide(attacker);
    const war: War = {
      record: {
        id,
        reason,
        began: date,
        beginning: event.id,
        attackers: [member(attacker)],
        defenders: [member(defender)],
        battles: 0,
        lost: { attackers: 0, defenders: 0 },
      },
      attackers: attack,
      defenders: newSide(defender),
      causes: new Set(causes),
      onAttack: attack,
      target: undefined,
      battles: 0,
      last: event,
    };
    relations.beginWar(war);
    relations.resent(defender, attacker, "invasion", WRONGS.war, event);
    if (alliance) relations.resent(defender, attacker, "betrayal", WRONGS.betrayal, event);
    for (const kind of ["alliance", "tribute"] as const) {
      const treaty = relations.treatyOf(kind, attacker, defender);
      if (treaty) relations.cancel(treaty, event);
    }
    callAllies(war, war.defenders, war.attackers, HELP.defence, season);
    callAllies(war, war.attackers, war.defenders, HELP.attack, season);
  };

  /** Asks those who promised to help. One that does not come is no ally any more. */
  const callAllies = (war: War, side: Side, enemy: Side, chance: number, season: Season) => {
    const date = dateOf(season);
    const { leader } = side;
    const overlord = relations.overlordOf(leader);
    const called = [...relations.alliesOf(leader), ...(overlord ? [overlord] : [])];
    for (const ally of called) {
      if (relations.isInWar(ally)) continue;
      // Nobody has to fight their own friends.
      if (relations.treatyOf("alliance", ally, enemy.leader)) continue;
      const treaty =
        relations.treatyOf("alliance", ally, leader) ??
        relations.treatyOf("tribute", ally, leader)!;
      const participants = [
        { id: ally.id, role: "realm" },
        { id: leader.id, role: "ally" },
        { id: enemy.leader.id, role: "enemy" },
        { id: ally.ruler.id, role: "ruler" },
        { id: war.record.id, role: "war" },
      ];
      const causes = [war.record.beginning, treaty.record.event];
      const willing =
        0.35 + ally.ruler.traits.honour * 0.8 + relations.opinion(ally, leader, season.year) * 0.5;
      if (random.chance(chance * willing)) {
        const event = log.add({
          type: "war-joined",
          date,
          place: courtOf(ally),
          participants,
          peoples: [ally.record.people],
          causes,
          significance: 0.35,
        });
        side.members.push(ally);
        war.record[side === war.attackers ? "attackers" : "defenders"].push({
          realm: ally.id,
          from: date,
          event: event.id,
        });
      } else if (side === war.defenders && treaty.record.kind === "alliance") {
        const event = log.add({
          type: "alliance-broken",
          date,
          place: courtOf(ally),
          participants,
          peoples: [ally.record.people],
          causes,
          significance: 0.35,
        });
        relations.cancel(treaty, event);
        relations.resent(leader, ally, "betrayal", WRONGS.betrayal, event);
      }
    }
  };

  const enemyOf = (war: War, side: Side) =>
    side === war.attackers ? war.defenders : war.attackers;

  /** Effort of getting to a settlement from the nearest one of a side. */
  const marchTo = ({ members }: Side, town: Town) => {
    const efforts = realms.effortsFrom(town.cell);
    let least = Infinity;
    for (const { towns } of members) {
      for (const { cell } of towns) least = Math.min(least, efforts[cell]!);
    }
    return least;
  };

  /** The settlement that a side attacks next. Near ones, large ones and those it is all about come first. */
  const findTarget = (war: War, side: Side): Town | undefined => {
    const disputed = new Set(
      [...war.causes].flatMap((cause) => log.find(cause)!.participants.map(({ id }) => id)),
    );
    let best: Town | undefined;
    let most = 0;
    for (const enemy of enemyOf(war, side).members) {
      for (const town of enemy.towns) {
        if (town.record.abandoned) continue;
        const effort = marchTo(side, town);
        if (effort > REACH.march) continue;
        const near = 1 / (1 + effort / 50);
        const value =
          Math.sqrt(sizeOf(town)) *
          near *
          near *
          (disputed.has(town.id) ? 2 : 1) *
          (enemy === enemyOf(war, side).leader ? 1.5 : 1) *
          random.range(0.8, 1.2);
        if (value > most) {
          most = value;
          best = town;
        }
      }
    }
    return best;
  };

  /** Where armies meet on the way to a settlement. */
  const findField = (side: Side, town: Town): number | undefined => {
    const to = realms.effortsFrom(town.cell);
    const nearest = side.members
      .flatMap(({ towns }) => towns)
      .sort((a, b) => to[a.cell]! - to[b.cell]!)[0]!;
    const from = realms.effortsFrom(nearest.cell);
    let best: number | undefined;
    let least = Infinity;
    for (let cell = 0; cell < map.land.length; cell++) {
      if (map.land[cell]! < 0.5 || map.region[cell]! < 0) continue;
      if (to[cell]! < REACH.battle[0] || to[cell]! > REACH.battle[1]) continue;
      const sum = to[cell]! + from[cell]!;
      if (sum < least) {
        least = sum;
        best = cell;
      }
    }
    return best;
  };

  /** Lets the side on the attack fight one battle. */
  const campaign = (war: War, season: Season) => {
    const side = war.onAttack;
    const enemy = enemyOf(war, side);
    const isOpen =
      war.target &&
      !war.target.record.abandoned &&
      war.target.realm &&
      enemy.members.includes(war.target.realm);
    const town = isOpen ? war.target! : findTarget(war, side);
    war.target = undefined;
    if (!town) {
      side.idle++;
      war.onAttack = enemy;
      return;
    }
    const commanders = [side, enemy].map(({ leader }) => battles.findCommander(leader, season));
    const attack = armies.gather(side, town.cell, commanders[0]);
    const defence = armies.gather(enemy, town.cell, commanders[1]);
    // An army that is far too weak stays at home.
    if (attack.power < defence.power * 0.3) {
      side.idle++;
      war.onAttack = enemy;
      return;
    }
    const field =
      isOpen || defence.power < attack.power * MEETS ? undefined : findField(side, town);
    if (field !== undefined) {
      const outcome = battles.meet(war, attack, defence, field, season);
      if (outcome.isWon) war.target = town;
      else war.onAttack = enemy;
      bury(outcome, season);
      return;
    }
    const garrison = armies.gather(enemy, town.cell, commanders[1], SIEGE.aid);
    const outcome = battles.attack(war, attack, garrison, town, season);
    if (outcome.isWon) take(war, side, town, outcome.event, season);
    else war.onAttack = enemy;
    bury(outcome, season);
  };

  /** Finds who rules after those who fell. */
  const bury = ({ fallen }: Outcome, season: Season) => {
    for (const { person, death } of fallen) {
      const realm = realms.living.find(({ ruler }) => ruler === person);
      if (realm) successions.succeed(realm, season, death);
    }
  };

  /** Decides what happens to a settlement that was defeated. */
  const take = (war: War, side: Side, town: Town, siege: HistoryEvent, season: Season) => {
    const loser = town.realm!;
    const { year } = season;
    const effortFrom = ({ capital }: Realm) => realms.effortsFrom(capital.cell)[town.cell]!;
    const felt = (realm: Realm) => effortFrom(realm) * (realm === side.leader ? 0.6 : 1);
    const taker = [...side.members].sort((a, b) => felt(a) - felt(b))[0]!;
    side.taken++;
    const { honour } = taker.ruler.traits;
    const isStranger = cultures.nearness(town.culture, taker.capital.culture) < 0.5;
    const hatred = Math.min(1, relations.resentment(taker, loser, year));
    const cruelty = Math.min(1, (1 - honour) * 0.6 + hatred * 0.3 + (isStranger ? 0.1 : 0));
    const others = loser.towns.filter((other) => other !== town && !other.record.abandoned);
    const isCapital = town === loser.capital;
    const isLast = others.length === 0 || (isCapital && others.length <= FALL.settlements);
    if (isLast && taker === side.leader && canPayTribute(loser, taker)) {
      const { least, honour: worth, hatred: cost } = SUBMITS;
      if (
        loser === enemyOf(war, side).leader &&
        random.chance(least + honour * worth - hatred * cost)
      ) {
        makePeace(war, side === war.attackers ? "attackers" : "defenders", season, true);
        return;
      }
    }
    const canHold = effortFrom(taker) <= byUnity(taker, REACH.hold);
    const isLarge = sizeOf(town) > 600;
    if (random.chance(cruelty * cruelty * (canHold ? 0.12 : 0.35) * (isLarge ? 0.3 : 1))) {
      const [least, most] = [DEATHS.destroyed * 0.6, DEATHS.destroyed * 1.4];
      const deaths = kill(town, random.range(least, most));
      const event = destroyer.destroy(town, season, siege, taker, deaths);
      relations.resent(loser, taker, "destruction", WRONGS.destruction, event);
      return;
    }
    const isSacked = random.chance(canHold ? cruelty * 0.6 : 0.8);
    const deaths = isSacked ? kill(town, DEATHS.sacked * random.range(0.4, 1.6)) : 0;
    const { x, y, region } = town.record;
    const shared = {
      date: dateOf(season),
      place: { x, y, region, settlement: town.id },
      peoples: peoplesOf(taker, loser),
      causes: [siege.id],
    };
    if (!canHold) {
      const event = log.add({
        ...shared,
        type: "plunder",
        participants: [
          { id: town.id, role: "settlement" },
          { id: taker.id, role: "attacker" },
          { id: loser.id, role: "defender" },
        ],
        outcome: { deaths },
        significance: 0.3,
      });
      relations.resent(loser, taker, "plunder", WRONGS.plunder, event);
      return;
    }
    const falls =
      isLast ||
      (isCapital && random.chance(byUnity(loser, FALL.chance) + byUnity(taker, FALL.crushed)));
    const near = realms.effortsFrom(taker.capital.cell);
    // The rest gives in, or is left to itself where the winner cannot hold it.
    const given = falls
      ? others.filter(({ cell }) => near[cell]! <= byUnity(taker, REACH.hold))
      : [];
    const freed = falls ? others.filter((other) => !given.includes(other)) : [];
    const event = log.add({
      ...shared,
      type: "conquest",
      participants: [
        { id: town.id, role: "settlement" },
        { id: taker.id, role: "realm" },
        { id: loser.id, role: "former-realm" },
        { id: taker.ruler.id, role: "ruler" },
        ...given.map(({ id }) => ({ id, role: "settlement" })),
        ...freed.map(({ id }) => ({ id, role: "freed" })),
      ],
      outcome: { how: isSacked ? "sacked" : "spared", deaths },
      significance: falls ? 0.7 : 0.35 + sizeOf(town) / 6000,
    });
    for (const own of [town, ...given]) realms.give(own, taker, event);
    for (const own of freed) realms.give(own, undefined, event);
    const { ruler } = loser;
    const isCaught = isCapital && random.chance(0.2 + 0.5 * (1 - honour));
    if (falls) {
      const { rulers, founded } = loser.record;
      const end = log.add({
        ...shared,
        type: "realm-end",
        participants: [
          { id: loser.id, role: "realm" },
          { id: ruler.id, role: "ruler" },
          { id: taker.id, role: "conqueror" },
        ],
        peoples: [loser.record.people],
        causes: [event.id],
        outcome: { reason: "conquered", years: year - founded.year, rulers: rulers.length },
        significance: 0.7,
      });
      relations.close(loser, undefined, end);
      realms.end(loser, end);
    } else {
      relations.resent(loser, taker, "conquest", WRONGS.conquest, event);
      if (isCapital) {
        loseCapital(loser);
        founder.relocate(loser, season, [event.id]);
      }
    }
    if (!isCaught || ruler.death) return;
    const death = persons.die(ruler, dateOf(season), "executed", [event.id], shared.place);
    if (!falls) successions.succeed(loser, season, death);
  };

  /** Kills a share of the people in a settlement, and returns how many. */
  const kill = (town: Town, share: number) => {
    const before = sizeOf(town);
    for (let p = 0; p < town.people.length; p++) town.people[p]! *= 1 - share;
    return Math.round(before * share);
  };

  /** How much a side wants peace. Above 0, it has had enough. */
  const wearinessOf = (side: Side, war: War, year: number) => {
    const { leader, lost, idle } = side;
    const years = year - war.record.began.year + 1;
    return (
      years * WEARY.year +
      (lost / Math.max(1, armies.levyOf(leader))) * WEARY.lost +
      idle * WEARY.idle -
      (WEARY.least + WEARY.bold * leader.ruler.traits.boldness)
    );
  };

  const considerPeace = (war: War, season: Season) => {
    const { attackers, defenders } = war;
    const { year } = season;
    const score = (side: Side) => side.taken * 2 + side.wins;
    const lead = score(attackers) - score(defenders);
    const [a, d] = [wearinessOf(attackers, war, year), wearinessOf(defenders, war, year)];
    // Those who break away are to be brought back whole. Otherwise a few settlements are enough.
    const goal =
      war.record.reason === "rebellion"
        ? 4
        : 1 + Math.round(attackers.leader.ruler.traits.ambition * 2 + attackers.leader.unity * 3);
    const isDone = attackers.taken >= goal || (defenders.taken >= 1 && lead < 0);
    const isLost = lead > 0 ? d > 0 : lead < 0 ? a > 0 : false;
    const chance =
      a > 0 && d > 0 ? 0.8 : isDone ? 0.6 : isLost ? 0.5 : Math.max(a, d) > 0 ? 0.15 : 0;
    if (!random.chance(chance)) return;
    makePeace(war, lead >= 2 ? "attackers" : lead <= -2 ? "defenders" : "nobody", season);
  };

  const canPayTribute = (payer: Realm, receiver: Realm) =>
    !relations.overlordOf(payer) &&
    !relations.overlordOf(receiver) &&
    !relations.treatyOf("tribute", receiver, payer);

  const makePeace = (
    war: War,
    winner: "attackers" | "defenders" | "nobody",
    season: Season,
    submits = false,
  ) => {
    const { attackers, defenders, record } = war;
    const [won, lost] =
      winner === "defenders"
        ? [defenders.leader, attackers.leader]
        : [attackers.leader, defenders.leader];
    const paysTribute =
      submits ||
      (winner !== "nobody" &&
        won.strength > lost.strength * 1.8 &&
        canPayTribute(lost, won) &&
        random.chance(0.6));
    const event = log.add({
      type: "peace",
      date: dateOf(season),
      place: courtOf(lost),
      participants: [
        ...attackers.members.map(({ id }) => ({ id, role: "attacker" })),
        ...defenders.members.map(({ id }) => ({ id, role: "defender" })),
        { id: record.id, role: "war" },
      ],
      peoples: peoplesOf(attackers.leader, defenders.leader),
      causes: [record.beginning, war.last.id],
      outcome: {
        winner,
        years: season.year - record.began.year + 1,
        battles: war.battles,
        deaths: Math.round(attackers.lost + defenders.lost),
        ...(paysTribute && { terms: "tribute" }),
      },
      significance: 0.45,
    });
    relations.endWar(war, event, winner, season.year + TRUCE);
    if (winner !== "nobody") {
      relations.settle(won, lost);
      shareVictory(won, lost);
    }
    if (paysTribute) relations.agree("tribute", lost, won, event);
  };

  /** Ends the wars of realms that are no more. */
  const clear = (season: Season) => {
    for (const war of relations.wars) {
      for (const side of [war.attackers, war.defenders]) {
        side.members = side.members.filter(({ record }) => !record.ended);
      }
      const { attackers, defenders } = war;
      const gone = [attackers, defenders].filter(({ leader }) => leader.record.ended);
      if (gone.length === 0) continue;
      const winner = gone.length > 1 ? "nobody" : gone[0] === attackers ? "defenders" : "attackers";
      const events = gone.map(({ leader }) => leader.record.ending!);
      const event = log.events.findLast(({ id }) => events.includes(id))!;
      if (winner !== "nobody") {
        const [won, lost] =
          winner === "attackers" ? [attackers, defenders] : [defenders, attackers];
        shareVictory(won.leader, lost.leader);
      }
      relations.endWar(war, event, winner, season.year + TRUCE);
    }
  };

  return {
    name: "war",
    run: (season) => {
      clear(season);
      if (season.number === 0) {
        armies.recover();
        for (const { a, b } of relations.contacts) {
          for (const [realm, other] of [
            [a, b],
            [b, a],
          ] as const) {
            if (!realm.record.ended && !other.record.ended) consider(realm, other, season);
          }
        }
      } else if (season.number < 3) {
        for (const war of relations.wars) {
          campaign(war, season);
          clear(season);
        }
      } else {
        for (const war of relations.wars) considerPeace(war, season);
      }
    },
  };
}
