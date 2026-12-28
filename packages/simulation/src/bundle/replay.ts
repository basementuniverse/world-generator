import type {
  Artifact,
  Culture,
  HistoryDate,
  HistoryEvent,
  Person,
  Realm,
  Religion,
  Settlement,
  Treaty,
  War,
} from "@world-generator/schemas";
import type { Problem } from "./validate.ts";

/** Something that changed because of an event. */
interface Change<T> {
  to: T;
  from: HistoryDate;
  event: string;
}

/** What the event log alone says about everything with a record. */
export interface Replay {
  settlements: Map<
    string,
    {
      isRuin: boolean;
      owners: Change<string | undefined>[];
      cultures: Change<string>[];
      religions: Change<string>[];
      buildings: string[];
    }
  >;
  realms: Map<
    string,
    { isOver: boolean; rulers: Change<string>[]; capitals: Change<string>[]; general?: string }
  >;
  /** For each culture, whether nobody has it any more. */
  cultures: Map<string, { isOver: boolean }>;
  /** The same for each religion. */
  religions: Map<string, { isOver: boolean }>;
  /** Those who died. Everyone else in the log is still alive. */
  dead: Set<string>;
  /** For each person, those they married, in order. */
  marriages: Map<string, string[]>;
  /** Treaties that still hold, as their kind and the two realms. The payer of tribute comes first. */
  treaties: Set<string>;
  /** For each war that goes on, its attackers and defenders. */
  wars: Map<string, { attackers: string[]; defenders: string[] }>;
  artifacts: Map<string, { owners: Change<string>[]; state: string; grave?: string }>;
  /** For each person who was buried, the event. */
  burials: Map<string, string>;
}

/** Goes through the events in order, and follows what each of them changed. */
export function replay(events: Iterable<HistoryEvent>): Replay {
  const state: Replay = {
    settlements: new Map(),
    realms: new Map(),
    cultures: new Map(),
    religions: new Map(),
    dead: new Set(),
    marriages: new Map(),
    treaties: new Set(),
    wars: new Map(),
    artifacts: new Map(),
    burials: new Map(),
  };
  const {
    settlements,
    realms,
    cultures,
    religions,
    dead,
    marriages,
    treaties,
    wars,
    artifacts,
    burials,
  } = state;
  for (const event of events) follow(event);
  return state;

  function follow({ id, type, date, participants, outcome }: HistoryEvent): void {
    const all = (role: string) =>
      participants.filter((other) => other.role === role).map((other) => other.id);
    const one = (role: string) => participants.find((other) => other.role === role)?.id;
    const change = <T>(to: T): Change<T> => ({ to, from: date, event: id });
    const give = (towns: string[], realm: string | undefined) => {
      for (const town of towns) settlements.get(town)?.owners.push(change(realm));
    };
    const convert = (towns: string[], culture: string) => {
      for (const town of towns) settlements.get(town)?.cultures.push(change(culture));
    };
    const preach = (towns: string[], religion: string) => {
      for (const town of towns) settlements.get(town)?.religions.push(change(religion));
    };
    /** Ends what a realm was part of. Its wars end if it was their leader. */
    const endRealm = (realm: string) => {
      const ended = realms.get(realm);
      if (ended) {
        ended.isOver = true;
        delete ended.general;
      }
      for (const treaty of treaties) if (treaty.split(" ").includes(realm)) treaties.delete(treaty);
      for (const [war, { attackers, defenders }] of wars) {
        if (attackers[0] === realm || defenders[0] === realm) wars.delete(war);
      }
    };
    const endTreaty = (kind: string, a: string, b: string) => {
      treaties.delete(`${kind} ${a} ${b}`);
      treaties.delete(`${kind} ${b} ${a}`);
    };

    // A log that lacks something is compared all the same, to say what it lacks.
    const town = settlements.get(one("settlement") ?? "");
    const realm = realms.get(one("realm") ?? "");
    switch (type) {
      case "founding": {
        const owners = [change(one("realm"))];
        const ways = one("culture");
        const belief = one("religion");
        settlements.set(one("settlement")!, {
          isRuin: false,
          owners,
          cultures: ways === undefined ? [] : [change(ways)],
          religions: belief === undefined ? [] : [change(belief)],
          buildings: [],
        });
        break;
      }
      case "arrival":
        cultures.set(one("culture")!, { isOver: false });
        religions.set(one("religion")!, { isOver: false });
        break;
      case "prophecy":
      case "schism":
        religions.set(one("religion")!, { isOver: false });
        preach(all("settlement"), one("religion")!);
        break;
      case "conversion":
        preach(all("settlement"), one("religion")!);
        break;
      case "persecution":
        if (outcome["result"] === "converted") preach(all("settlement"), one("religion")!);
        break;
      case "religion-end": {
        const religion = religions.get(one("religion")!);
        if (religion) religion.isOver = true;
        break;
      }
      case "culture-split":
      case "culture-mixing":
        cultures.set(one("culture")!, { isOver: false });
        convert(all("settlement"), one("culture")!);
        break;
      case "culture-change":
        convert(all("settlement"), one("culture")!);
        break;
      case "culture-end": {
        const culture = cultures.get(one("culture")!);
        if (culture) culture.isOver = true;
        break;
      }
      case "abandonment":
        if (town) town.isRuin = true;
        break;
      case "construction":
        town?.buildings.push(String(outcome["built"]));
        break;
      case "realm-founding":
      case "split": {
        const id = one("realm")!;
        const [founder, capital] = [one("founder")!, one("capital")!];
        // A general who leads others away is no longer general.
        for (const other of realms.values()) if (other.general === founder) delete other.general;
        realms.set(id, {
          isOver: false,
          rulers: [change(founder)],
          capitals: [change(capital)],
        });
        give([capital, ...all("settlement")], id);
        break;
      }
      case "joining":
        give(all("settlement"), one("realm"));
        break;
      case "capital-move":
        realm?.capitals.push(change(one("capital")!));
        break;
      case "succession":
        realm?.rulers.push(change(one("ruler")!));
        break;
      case "appointment":
        if (realm) realm.general = one("general")!;
        break;
      case "union":
        give(all("settlement"), one("successor"));
        endRealm(one("realm")!);
        break;
      case "realm-end":
        endRealm(one("realm")!);
        break;
      case "conquest":
        give(all("settlement"), one("realm"));
        give(all("freed"), undefined);
        break;
      case "death": {
        const person = one("person")!;
        dead.add(person);
        for (const other of realms.values()) if (other.general === person) delete other.general;
        break;
      }
      case "marriage": {
        const [a, b] = all("spouse") as [string, string];
        marriages.set(a, [...(marriages.get(a) ?? []), b]);
        marriages.set(b, [...(marriages.get(b) ?? []), a]);
        break;
      }
      case "alliance":
      case "tribute": {
        const [a, b] = all("realm");
        treaties.add(`${type} ${a} ${b}`);
        break;
      }
      case "alliance-end":
      case "tribute-end": {
        const [a, b] = all("realm") as [string, string];
        endTreaty(type.slice(0, -"-end".length), a, b);
        break;
      }
      case "alliance-broken":
        endTreaty("alliance", one("realm")!, one("ally")!);
        break;
      case "war": {
        const [attacker, defender] = [one("attacker")!, one("defender")!];
        endTreaty("alliance", attacker, defender);
        endTreaty("tribute", attacker, defender);
        wars.set(one("war")!, { attackers: [attacker], defenders: [defender] });
        break;
      }
      case "war-joined": {
        const war = wars.get(one("war")!);
        if (!war) break;
        const side = war.attackers[0] === one("ally") ? war.attackers : war.defenders;
        side.push(one("realm")!);
        break;
      }
      case "peace": {
        wars.delete(one("war")!);
        if (outcome["terms"] !== "tribute") break;
        const [attacker, defender] = [one("attacker")!, one("defender")!];
        const isWon = outcome["winner"] === "attackers";
        treaties.add(`tribute ${isWon ? defender : attacker} ${isWon ? attacker : defender}`);
        break;
      }
      case "making":
        artifacts.set(one("artifact")!, { owners: [change(one("owner")!)], state: "owned" });
        break;
      case "inheritance":
      case "capture":
        artifacts.get(one("artifact")!)?.owners.push(change(one("owner")!));
        break;
      case "artifact-loss": {
        const lost = artifacts.get(one("artifact")!);
        if (lost) lost.state = "lost";
        break;
      }
      case "burial": {
        const person = one("person")!;
        burials.set(person, id);
        for (const artifact of all("artifact")) {
          const buried = artifacts.get(artifact);
          if (buried) Object.assign(buried, { state: "buried", grave: person });
        }
        break;
      }
    }
  }
}

/** H3: replays the log, and compares what it says with every record. */
export function checkReplay(
  events: readonly HistoryEvent[],
  records: {
    settlements: readonly Settlement[];
    realms: readonly Realm[];
    people: readonly Person[];
    treaties: readonly Treaty[];
    wars: readonly War[];
    /** Older worlds have none of these. */
    cultures?: readonly Culture[] | undefined;
    religions?: readonly Religion[] | undefined;
    artifacts?: readonly Artifact[] | undefined;
  },
): Problem[] {
  const problems: Problem[] = [];
  const state = replay(events);
  const compare = (file: string, id: string, what: string, expected: unknown, found: unknown) => {
    if (JSON.stringify(expected) === JSON.stringify(found)) return;
    problems.push({
      path: `records/${file}.ndjson`,
      message: `${id} differs from the log in ${what}`,
    });
  };
  const flat = <T>(changes: readonly Change<T>[] = []) =>
    changes.map(({ to, from, event }) => [to ?? null, from.year, from.day, event]);

  for (const { id, abandoned, owners, cultures, religions, buildings } of records.settlements) {
    const known = state.settlements.get(id);
    compare("settlements", id, "whether it is a ruin", known?.isRuin, abandoned !== undefined);
    const own = owners.map(({ realm, from, event }) => ({ to: realm, from, event }));
    compare("settlements", id, "who ruled it", flat(known?.owners), flat(own));
    if (records.cultures) {
      const ways = cultures.map(({ culture, from, event }) => ({ to: culture, from, event }));
      compare("settlements", id, "whose ways it followed", flat(known?.cultures), flat(ways));
    }
    if (records.religions) {
      const own = religions.map(({ religion, from, event }) => ({ to: religion, from, event }));
      compare("settlements", id, "what it believed", flat(known?.religions), flat(own));
    }
    const kinds = buildings.map(({ kind }) => kind);
    compare("settlements", id, "what was built", known?.buildings, kinds);
  }
  for (const { id, ended } of records.religions ?? []) {
    const known = state.religions.get(id);
    compare("religions", id, "whether it has ended", known?.isOver, ended !== undefined);
  }
  for (const { id, ended } of records.cultures ?? []) {
    const known = state.cultures.get(id);
    compare("cultures", id, "whether it has ended", known?.isOver, ended !== undefined);
  }
  const generals = new Map<string, string>();
  for (const { id, offices } of records.people) {
    for (const { office, realm, to } of offices) {
      if (office === "general" && !to) generals.set(realm, id);
    }
  }
  for (const { id, ended, rulers, capitals } of records.realms) {
    const known = state.realms.get(id);
    compare("realms", id, "whether it has ended", known?.isOver, ended !== undefined);
    const ruled = rulers.map(({ person, from, event }) => ({ to: person, from, event }));
    compare("realms", id, "its rulers", flat(known?.rulers), flat(ruled));
    const seats = capitals.map(({ settlement, from, event }) => ({ to: settlement, from, event }));
    compare("realms", id, "its capitals", flat(known?.capitals), flat(seats));
    compare("realms", id, "its general", known?.general, generals.get(id));
  }
  for (const { id, died, spouses } of records.people) {
    compare("people", id, "whether they died", state.dead.has(id), died !== undefined);
    // Weddings from before the history began have no event.
    const married = spouses.filter(({ event }) => event !== undefined).map(({ person }) => person);
    compare("people", id, "whom they married", state.marriages.get(id) ?? [], married);
  }
  const treaties = new Set(
    records.treaties
      .filter(({ to }) => !to)
      .map(({ kind, between: [a, b] }) => `${kind} ${a} ${b}`),
  );
  for (const treaty of new Set([...treaties, ...state.treaties])) {
    compare(
      "treaties",
      treaty,
      "whether it holds",
      state.treaties.has(treaty),
      treaties.has(treaty),
    );
  }
  for (const { id, ended, attackers, defenders } of records.wars) {
    const known = state.wars.get(id);
    compare("wars", id, "whether it goes on", known !== undefined, ended === undefined);
    if (!known || ended) continue;
    const sides = [attackers, defenders].map((side) => side.map(({ realm }) => realm));
    compare("wars", id, "who fights in it", [known.attackers, known.defenders], sides);
  }
  if (records.artifacts) {
    for (const { id, owners, whereabouts } of records.artifacts) {
      const known = state.artifacts.get(id);
      const owned = owners.map(({ person, from, event }) => ({ to: person, from, event }));
      compare("artifacts", id, "who owned it", flat(known?.owners), flat(owned));
      const { state: now, person } = whereabouts;
      compare("artifacts", id, "where it is", [known?.state, known?.grave], [now, person]);
    }
    for (const { id, burial } of records.people) {
      compare("people", id, "their burial", state.burials.get(id), burial?.event);
    }
  }
  const counts = { settlements: state.settlements.size, realms: state.realms.size } as const;
  for (const file of ["settlements", "realms"] as const) {
    compare(
      file,
      "The number of records",
      "how many there were",
      counts[file],
      records[file].length,
    );
  }
  return problems;
}
