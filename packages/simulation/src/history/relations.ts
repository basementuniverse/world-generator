import type {
  Grievance as GrievanceRecord,
  HistoryEvent,
  Treaty as TreatyRecord,
  War as WarRecord,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { exp } from "../basics/math.ts";
import type { Cultures } from "./cultures.ts";
import type { HistoryMap } from "./history-map.ts";
import { spouseOf } from "./persons.ts";
import type { Realm, Realms } from "./realms.ts";
import type { Religions } from "./religions.ts";
import type { Town } from "./towns.ts";

/** Years after which people feel a grievance about a third as strongly. */
const FADES = 45;
/** Below this, a grievance no longer matters to anybody. */
const FORGOTTEN = 0.05;
/** What makes a realm think well or badly of another, from -1 to 1 in all. */
const OPINION = {
  /** Trade counts fully at this many loads a year. */
  trade: 0.25,
  loads: 1500,
  /** For having the same culture. */
  kin: 0.1,
  /** For having the same religion, and for having another one. */
  faith: { same: 0.08, other: -0.04 },
  /** For being on the same side of good and evil and the like, or on opposite ones. */
  alignment: 0.15,
  marriage: 0.25,
  alliance: 0.2,
  /** A border counts fully when it is this many cells long. */
  border: 0.2,
  length: 25,
};

export interface Grievance {
  record: GrievanceRecord;
  holder: Realm;
  against: Realm;
  event: HistoryEvent;
}

export interface Treaty {
  record: TreatyRecord;
  /** For tribute, the one who pays comes first. */
  between: readonly [Realm, Realm];
}

/** Those who fight together in a war. */
export interface Side {
  /** The realm whose war it is. */
  leader: Realm;
  members: Realm[];
  /** Battles won, settlements defeated, and people lost. */
  wins: number;
  taken: number;
  lost: number;
  /** Seasons in which it could do nothing. */
  idle: number;
}

export interface War {
  record: WarRecord;
  causes: ReadonlySet<string>;
  attackers: Side;
  defenders: Side;
  /** The side that goes on the attack next. It changes with the fortunes of war. */
  onAttack: Side;
  /** A settlement that lies open after a battle was won near it. */
  target: Town | undefined;
  battles: number;
  /** The last battle, or the beginning. */
  last: HistoryEvent;
}

/** How much two realms have to do with each other. */
export interface Contact {
  a: Realm;
  b: Realm;
  /** Cells of `a` that touch `b`, and one of them. */
  border: number;
  cell: number;
  /** Loads that they trade in a year. */
  loads: number;
}

/** What realms have promised, and what they hold against each other. */
export class Relations {
  readonly allTreaties: Treaty[] = [];
  readonly allGrievances: Grievance[] = [];
  treaties: Treaty[] = [];
  grievances: Grievance[] = [];
  contacts: Contact[] = [];
  readonly allWars: War[] = [];
  /** Those that go on. */
  wars: War[] = [];
  /** The year in which each realm last stopped fighting. */
  readonly #peaces = new Map<Realm, number>();
  /** The year in which each truce ends. */
  readonly #truces = new Map<string, number>();
  readonly #seed: string;
  readonly #cultures: Cultures;
  readonly #religions: Religions;

  constructor(seed: string, cultures: Cultures, religions: Religions) {
    this.#seed = seed;
    this.#cultures = cultures;
    this.#religions = religions;
  }

  /** Finds which realms meet or trade. */
  findContacts({ columns, land }: HistoryMap, { living, holder }: Realms): void {
    const found = new Map<Realm, Map<Realm, Contact>>(living.map((realm) => [realm, new Map()]));
    const contact = (one: Realm, other: Realm) => {
      const [a, b] = living.indexOf(one) < living.indexOf(other) ? [one, other] : [other, one];
      const known = found.get(a)!;
      let result = known.get(b);
      if (!result) known.set(b, (result = { a, b, border: 0, cell: -1, loads: 0 }));
      return result;
    };
    for (let cell = 0; cell < land.length; cell++) {
      const own = holder[cell];
      if (!own) continue;
      const others = [...(cell % columns < columns - 1 ? [cell + 1] : []), cell + columns];
      for (const next of others) {
        const other = holder[next];
        if (!other || other === own) continue;
        const between = contact(own, other);
        between.border++;
        if (between.cell < 0) between.cell = cell;
      }
    }
    for (const realm of living) {
      for (const { trade } of realm.towns) {
        for (const partners of trade.bought.values()) {
          for (const [{ realm: other }, loads] of partners) {
            if (other && other !== realm && !other.record.ended)
              contact(realm, other).loads += loads;
          }
        }
      }
    }
    this.contacts = [...found.values()].flatMap((others) => [...others.values()]);
  }

  contactOf(a: Realm, b: Realm): Contact | undefined {
    return this.contacts.find((c) => (c.a === a && c.b === b) || (c.a === b && c.b === a));
  }

  neighboursOf(realm: Realm): Realm[] {
    return this.contacts.flatMap(({ a, b }) => (a === realm ? [b] : b === realm ? [a] : []));
  }

  treatyOf(kind: TreatyRecord["kind"], a: Realm, b: Realm): Treaty | undefined {
    return this.treaties.find(
      ({ record, between }) => record.kind === kind && between.includes(a) && between.includes(b),
    );
  }

  alliesOf(realm: Realm): Realm[] {
    return this.treaties.flatMap(({ record, between: [a, b] }) =>
      record.kind !== "alliance" ? [] : a === realm ? [b] : b === realm ? [a] : [],
    );
  }

  /** The realm that another pays tribute to. */
  overlordOf(realm: Realm): Realm | undefined {
    return this.treaties.find(
      ({ record, between }) => record.kind === "tribute" && between[0] === realm,
    )?.between[1];
  }

  agree(kind: TreatyRecord["kind"], a: Realm, b: Realm, { id: event, date }: HistoryEvent): void {
    const id = createId("treaty", this.#seed, { kind, event });
    const record: TreatyRecord = { id, kind, between: [a.id, b.id], from: date, event };
    const treaty: Treaty = { record, between: [a, b] };
    this.allTreaties.push(treaty);
    this.treaties.push(treaty);
  }

  /** Ends a treaty because of an event. */
  cancel(treaty: Treaty, { id, date }: HistoryEvent): void {
    treaty.record.to = date;
    treaty.record.ending = id;
    this.treaties = this.treaties.filter((other) => other !== treaty);
  }

  beginWar(war: War): void {
    this.allWars.push(war);
    this.wars.push(war);
  }

  /** Ends a war because of an event. Nobody attacks an enemy of this war again before a year. */
  endWar(war: War, event: HistoryEvent, winner: WarRecord["winner"], until: number): void {
    const { record, attackers, defenders } = war;
    record.ended = event.date;
    record.ending = event.id;
    record.winner = winner!;
    this.wars = this.wars.filter((other) => other !== war);
    for (const realm of [...attackers.members, ...defenders.members]) {
      this.#peaces.set(realm, event.date.year);
    }
    for (const { id: one } of attackers.members) {
      for (const { id: other } of defenders.members) this.#truces.set(pairOf(one, other), until);
    }
  }

  isInWar(realm: Realm): boolean {
    return this.wars.some(
      ({ attackers, defenders }) =>
        attackers.members.includes(realm) || defenders.members.includes(realm),
    );
  }

  /** The years since a realm last fought in a war. */
  peaceOf(realm: Realm, year: number): number {
    return year - (this.#peaces.get(realm) ?? -Infinity);
  }

  areAtWar(a: Realm, b: Realm): boolean {
    return this.wars.some(({ attackers: { members: one }, defenders: { members: other } }) => {
      return (one.includes(a) && other.includes(b)) || (one.includes(b) && other.includes(a));
    });
  }

  hasTruce({ id: a }: Realm, { id: b }: Realm, year: number): boolean {
    return (this.#truces.get(pairOf(a, b)) ?? -Infinity) > year;
  }

  /** Lets a realm forget what it held against another, because it has had its revenge. */
  settle(holder: Realm, against: Realm): void {
    this.grievances = this.grievances.filter(
      (own) => own.holder !== holder || own.against !== against,
    );
  }

  /** Remembers a wrong. */
  resent(
    holder: Realm,
    against: Realm,
    reason: GrievanceRecord["reason"],
    strength: number,
    event: HistoryEvent,
  ): void {
    const id = createId("grievance", this.#seed, {
      holder: holder.id,
      against: against.id,
      event: event.id,
    });
    const record: GrievanceRecord = {
      id,
      holder: holder.id,
      against: against.id,
      reason,
      event: event.id,
      strength: Math.round(strength * 100) / 100,
      left: 0,
    };
    const grievance = { record, holder, against, event };
    this.allGrievances.push(grievance);
    this.grievances.push(grievance);
  }

  /** What is left of a grievance after some years. */
  feltIn({ record, event }: Grievance, year: number): number {
    return record.strength * exp(-(year - event.date.year) / FADES);
  }

  grievancesOf(holder: Realm, against: Realm): Grievance[] {
    return this.grievances.filter((other) => other.holder === holder && other.against === against);
  }

  /** How strongly a realm resents another. */
  resentment(holder: Realm, against: Realm, year: number): number {
    return this.grievancesOf(holder, against).reduce((sum, own) => sum + this.feltIn(own, year), 0);
  }

  /** What a realm thinks of another, from about -1 to 1. */
  opinion(of: Realm, about: Realm, year: number): number {
    const { loads = 0, border = 0 } = this.contactOf(of, about) ?? {};
    let result = OPINION.trade * Math.min(1, loads / OPINION.loads);
    result += OPINION.kin * this.#cultures.nearness(of.capital.culture, about.capital.culture);
    const isSame = of.capital.religion === about.capital.religion;
    result += isSame ? OPINION.faith.same : OPINION.faith.other;
    result +=
      OPINION.alignment *
      this.#religions.agreement(
        this.#religions.alignmentOf(of, year),
        this.#religions.alignmentOf(about, year),
      );
    if (this.areMarried(of, about)) result += OPINION.marriage;
    if (this.treatyOf("alliance", of, about)) result += OPINION.alliance;
    result -= OPINION.border * Math.min(1, border / OPINION.length) * 2 * of.ruler.traits.ambition;
    return result - this.resentment(of, about, year);
  }

  /** Whether a close relative of one ruler is married to a relative of the other. */
  areMarried(a: Realm, b: Realm): boolean {
    const close = [a.ruler, ...a.ruler.parents, ...a.ruler.children];
    const { family } = b.ruler.record;
    return close.some((person) => !person.death && spouseOf(person)?.record.family === family);
  }

  /** Forgets old grievances. */
  fade(year: number): void {
    this.grievances = this.grievances.filter((own) => this.feltIn(own, year) >= FORGOTTEN);
  }

  /** Ends all that a realm has to do with others. If another takes its place, that one keeps its grievances. */
  close(realm: Realm, successor: Realm | undefined, event: HistoryEvent): void {
    for (const treaty of this.treaties) {
      if (treaty.between.includes(realm)) this.cancel(treaty, event);
    }
    this.contacts = this.contacts.filter(({ a, b }) => a !== realm && b !== realm);
    const old = this.grievances.filter(
      ({ holder, against }) => holder === realm || against === realm,
    );
    this.grievances = this.grievances.filter((grievance) => !old.includes(grievance));
    if (!successor) return;
    for (const grievance of old) {
      const { holder, against, record } = grievance;
      if (holder !== realm || against === successor) continue;
      const felt = this.feltIn(grievance, event.date.year);
      this.resent(successor, against, record.reason, felt, event);
    }
  }

  finish(year: number): {
    treaties: TreatyRecord[];
    grievances: GrievanceRecord[];
    wars: WarRecord[];
  } {
    const felt = new Set(this.grievances);
    return {
      wars: this.allWars.map(({ record, battles, attackers, defenders }) => ({
        ...record,
        battles,
        lost: { attackers: Math.round(attackers.lost), defenders: Math.round(defenders.lost) },
      })),
      treaties: this.allTreaties.map(({ record }) => record),
      grievances: this.allGrievances.map((own) => ({
        ...own.record,
        left: felt.has(own) ? Math.round(this.feltIn(own, year) * 100) / 100 : 0,
      })),
    };
  }
}

function pairOf(a: string, b: string): string {
  return a < b ? `${a} ${b}` : `${b} ${a}`;
}

/** Where something between realms happens: in the capital of the first. */
export function courtOf({ capital }: Realm): HistoryEvent["place"] {
  const { x, y, region, abandoned } = capital.record;
  return { x, y, region, ...(!abandoned && { settlement: capital.id }) };
}
