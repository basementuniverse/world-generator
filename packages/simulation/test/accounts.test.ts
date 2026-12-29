import type {
  Account,
  Artifact,
  HistoryEvent,
  Organisation,
  Person,
  Ruleset,
  Site,
  SiteKind,
  War,
} from "@world-generator/schemas";
import { beforeAll, describe, expect, test } from "vitest";
import rulesetFile from "../../../rulesets/general-fantasy.json" with { type: "json" };
import {
  type Bundle,
  formatNdjson,
  generateWorld,
  readLines,
  resolveSettings,
  validateBundle,
} from "../src/index.ts";
import { checkRequirements } from "../src/bundle/requirements.ts";
import type { History } from "../src/history/history.ts";
import { createLibrary } from "../src/legacy/library.ts";
import { writeLives } from "../src/legacy/lives.ts";

const YEAR = 285;
const settings = resolveSettings({
  seed: "7",
  size: { columns: 80, rows: 80 },
  terrainSpacing: 2500,
  years: 300,
});
const ACCOUNTS = "legacy/accounts.ndjson";
const ORGANISATIONS = "records/organisations.ndjson";
const linesOf = <T>(from: Bundle, path: string) => [...readLines(from.get(path)!)] as T[];
let bundle: Bundle;
let earlier: Bundle;
let events: Map<string, HistoryEvent>;
let accounts: Account[];
/** Those that an organisation wrote. */
let written: Account[];
/** Those about wars. */
let books: Account[];
let organisations: Organisation[];
beforeAll(() => {
  bundle = generateWorld(settings, rulesetFile);
  earlier = generateWorld(settings, rulesetFile, { year: YEAR });
  const log = linesOf<HistoryEvent>(bundle, "history/events.ndjson");
  events = new Map(log.map((event) => [event.id, event]));
  accounts = linesOf(bundle, ACCOUNTS);
  written = accounts.filter(({ author }) => author !== undefined);
  books = accounts.filter(({ kind }) => kind === "book");
  organisations = linesOf(bundle, ORGANISATIONS);
});

test("a war has at most one book from each side, which is written after it ended", () => {
  expect(books.length).toBeGreaterThan(3);
  const wars = new Map(linesOf<War>(bundle, "records/wars.ndjson").map((war) => [war.id, war]));
  const sides = books.map(({ about, viewpoint }) => {
    const isAttacker = wars.get(about)!.attackers.some(({ realm }) => realm === viewpoint);
    return `${about} ${isAttacker}`;
  });
  expect(new Set(sides).size).toBe(books.length);
  for (const { about, written, events: told } of books) {
    const { beginning, ending, ended } = wars.get(about)!;
    expect(told).toEqual(expect.arrayContaining([beginning, ending]));
    expect(written.year).toBeGreaterThan(ended!.year);
  }
});

test("whoever wrote a book keeps the first copy", () => {
  for (const { author, copies } of written) {
    expect(copies[0]!.organisation).toBe(author);
    expect(new Set(copies.map(({ organisation }) => organisation)).size).toBe(copies.length);
  }
});

test("a book tells how those who led in the war fought, if they were known for it", () => {
  const people = linesOf<Person>(bundle, "records/people.ndjson");
  const manners = new Map(people.map(({ id, manner }) => [id, manner.fighting]));
  for (const { events: told, facts } of written) {
    const leaders = told
      .flatMap((id) => events.get(id)!.participants)
      .filter(({ role }) => role.endsWith("-commander"))
      .map(({ id }) => id)
      .filter((id) => manners.get(id) !== undefined);
    const known = facts.filter(({ kind }) => kind === "fighting").map(({ about }) => about);
    expect(known).toEqual(expect.arrayContaining(leaders));
  }
});

test("for every haunting, a book that is left holds the fact that beats it", () => {
  const readable = accounts.filter(({ copies }) => copies.some(({ lost }) => !lost));
  const told = new Map(
    readable.flatMap(({ facts }) => facts.map((fact) => [fact.id, fact] as const)),
  );
  const clues = linesOf<Site>(bundle, "records/sites.ndjson").flatMap(({ haunting }) =>
    haunting ? [haunting.weakness.fact] : [],
  );
  expect(clues.length).toBeGreaterThan(0);
  for (const { id, about, kind, value } of clues) {
    expect(told.get(id)).toMatchObject({ about, kind, value });
  }
});

test("a book says what sets apart each of those who led", () => {
  const artifacts = new Map(
    linesOf<Artifact>(bundle, "records/artifacts.ndjson").map((own) => [own.id, own]),
  );
  let weapons = 0;
  for (const { facts, omits, errors } of books) {
    const all = [...facts, ...errors.map(({ truth }) => truth), ...omits.map(({ fact }) => fact)];
    const known = all.filter(({ kind }) => kind === "remembered" || kind === "deed");
    for (const { about } of facts.filter(({ kind }) => kind === "fighting")) {
      expect(known.some((fact) => fact.about === about)).toBe(true);
    }
    const apart = known.map(({ value, with: other, events }) => `${value} ${other} ${events}`);
    expect(new Set(apart).size).toBe(apart.length);
    for (const { value, with: artifact } of known.filter(({ value }) => value === "weapon")) {
      weapons++;
      const mark = facts.find(({ about, kind }) => about === artifact && kind === "mark");
      expect(mark?.value, value).toBe(artifacts.get(artifact!)!.mark!.kind);
    }
  }
  expect(weapons).toBeGreaterThan(0);
});

test("each kind of account gets things wrong, or leaves them out, in ways that are known", () => {
  const kinds = new Map<string, number>();
  for (const { kind, facts, errors, omits } of accounts) {
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    const told = new Set(facts.map(({ id }) => id));
    for (const { truth, says } of errors) {
      expect(told).not.toContain(truth.id);
      expect(says).not.toMatchObject({
        about: truth.about,
        value: truth.value,
        ...(truth.with && { with: truth.with }),
      });
      // Whoever reads only this has to be able to trust how someone fought.
      expect(says.kind).not.toBe("fighting");
    }
    for (const { fact } of omits) expect(told).not.toContain(fact.id);
  }
  for (const kind of ["book", "inscription", "mural", "rumour", "legend"]) {
    expect(kinds.get(kind), kind).toBeGreaterThan(0);
  }
  expect(accounts.some(({ errors }) => errors.length > 0)).toBe(true);
  expect(accounts.some(({ omits }) => omits.length > 0)).toBe(true);
});

test("inscriptions and murals are where the ruleset has them, and murals show who was there", () => {
  const surfaces = new Map(
    (rulesetFile.sites as SiteKind[]).map(({ id, features }) => [
      id,
      features.filter(({ shows }) => shows).map(({ id }) => id),
    ]),
  );
  const found = new Set(accounts.flatMap(({ copies }) => copies.map(({ feature }) => feature)));
  for (const { kind, features } of linesOf<Site>(bundle, "records/sites.ndjson")) {
    for (const feature of features) {
      expect(found.has(feature.id)).toBe(surfaces.get(kind)!.includes(feature.kind));
    }
  }
  const scenes = accounts.flatMap(({ scenes }) => scenes ?? []);
  expect(scenes.some(({ things }) => things.some(({ kind }) => kind === "army"))).toBe(true);
  expect(scenes.some(({ figures }) => figures.length > 1)).toBe(true);
});

test("a rumour about one of the dead does not say how to beat them", () => {
  const haunted = linesOf<Site>(bundle, "records/sites.ndjson").filter(({ haunting }) => haunting);
  const rumours = accounts.filter(({ kind }) => kind === "rumour" || kind === "legend");
  let told = 0;
  for (const { id, haunting } of haunted) {
    for (const { facts, omits } of rumours.filter(({ about }) => about === id)) {
      told++;
      expect(facts.map(({ kind }) => kind)).toContain("haunted");
      expect(omits.map(({ fact }) => fact.id)).toEqual([haunting!.weakness.fact.id]);
    }
  }
  expect(told).toBeGreaterThan(0);
});

describe("the life of someone who haunts their tomb", () => {
  const year = (year: number) => ({ year, day: 0 });
  const fact = {
    id: "fact-a",
    about: "person-a",
    kind: "fighting",
    value: "a",
    events: ["event-a"],
  };
  const site = {
    x: 0,
    y: 0,
    haunting: { person: "person-a", since: year(50), event: "event-b", weakness: { fact } },
  } as unknown as Site;
  const history = {
    events: [
      {
        id: "event-a",
        type: "battle",
        scope: "world",
        participants: [{ id: "person-a", role: "soldier" }],
      },
      {
        id: "event-c",
        type: "birth",
        scope: "world",
        participants: [{ id: "person-a", role: "soldier" }],
      },
    ],
    artifacts: [],
    settlements: ["near", "middle", "far"].map((id, x) => ({ id, x, y: 0, owners: [] })),
  } as unknown as History;
  const ruleset = { organisations: [{ id: "scribes", writes: true }] } as unknown as Ruleset;
  /** Writers in those settlements, who were there from one year until another. */
  const write = (times: Record<string, [number, number?]>, known: Account[] = []) => {
    const writers = Object.entries(times).map(([seat, [from, to]]) => ({
      id: `organisation-${seat}`,
      kind: "scribes",
      people: "elves",
      seat,
      founded: year(from),
      ...(to !== undefined && { ended: year(to), ending: `event-${seat}` }),
    })) as unknown as Organisation[];
    const library = createLibrary("1", ruleset, history, writers);
    return writeLives("1", 300, history, library, [site], known);
  };
  const yearsOf = ({ accounts }: { accounts: Account[] }) =>
    accounts.map(({ written }) => written.year);

  test("is written by whoever is nearest when it begins", () => {
    const { accounts, events } = write({ far: [0], near: [0] });
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({
      kind: "life",
      about: "person-a",
      written: year(50),
      author: "organisation-near",
      events: ["event-a"],
      facts: [fact],
      copies: [{ settlement: "near" }, { settlement: "far" }],
    });
    expect(accounts[0]).not.toHaveProperty("viewpoint");
    expect(events[0]!.causes).toEqual(["event-b"]);
  });

  test("is written again when the last copy is lost", () => {
    const result = write({ near: [0, 100], middle: [0, 120], far: [110] });
    expect(yearsOf(result)).toEqual([50, 120]);
    expect(result.events[1]!.causes).toEqual(["event-b", "event-middle"]);
  });

  test("waits until there is somebody who can write", () => {
    expect(yearsOf(write({ near: [80] }))).toEqual([80]);
    expect(yearsOf(write({ near: [0, 60], far: [90] }))).toEqual([50, 90]);
    expect(yearsOf(write({}))).toEqual([]);
  });

  test("is only written if no other book that is left says the same", () => {
    const book = (written: number, lost?: number) =>
      ({
        written: year(written),
        facts: [fact],
        copies: [{ organisation: "organisation-far", ...(lost && { lost: year(lost) }) }],
      }) as unknown as Account;
    expect(yearsOf(write({ near: [0] }, [book(40)]))).toEqual([]);
    expect(yearsOf(write({ near: [0], far: [0, 70] }, [book(40, 70)]))).toEqual([70]);
    // Nobody knows yet that there will be another book.
    expect(yearsOf(write({ near: [0] }, [book(55)]))).toEqual([50]);
  });
});

test("an earlier year has the same books and organisations, but nothing that came later", () => {
  expect(validateBundle(earlier).problems).toEqual([]);
  const books = accounts
    .filter(({ written }) => written.year < YEAR)
    .map(({ copies, ...account }) => ({
      ...account,
      copies: copies.map(({ lost, ...copy }) =>
        lost && lost.year < YEAR ? { ...copy, lost } : copy,
      ),
    }));
  expect(books.length).toBeGreaterThan(0);
  expect(books.length).toBeLessThan(accounts.length);
  expect(linesOf(earlier, ACCOUNTS)).toEqual(books);
  const founded = organisations
    .filter(({ founded }) => founded.year < YEAR)
    .map(({ ended, ending, ranks, ...own }) =>
      ended && ended.year < YEAR ? { ...own, ranks, ended, ending } : own,
    );
  // How many belong to one that still exists is counted in the year that is shown.
  const known = linesOf<Organisation>(earlier, ORGANISATIONS).map(({ ranks, ...own }) =>
    own.ended ? { ...own, ranks } : own,
  );
  expect(known).toEqual(founded);
});

test("a ruleset without writers has no books", () => {
  const silent = generateWorld(settings, {
    ...rulesetFile,
    organisations: rulesetFile.organisations.map(({ writes: _, ...kind }) => kind),
  });
  expect(validateBundle(silent).problems).toEqual([]);
  expect(linesOf<Account>(silent, ACCOUNTS).filter(({ author }) => author)).toEqual([]);
  expect(linesOf(silent, ORGANISATIONS).length).toBe(organisations.length);
});

test("books and organisations that disagree with the rest are reported", () => {
  const { manifest } = validateBundle(bundle);
  const problemsWith = <T>(path: string, records: T[], change: (record: T) => void) => {
    const changed = structuredClone(records);
    change(changed[0]!);
    const files = new Map(bundle).set(path, new TextEncoder().encode(formatNdjson(changed)));
    return checkRequirements(files, manifest!)
      .map(({ message }) => message)
      .join("\n");
  };
  const inBook = (change: (account: Account) => void) => problemsWith(ACCOUNTS, accounts, change);
  expect(inBook(() => {})).toBe("");
  const inWrong = (change: (error: Account["errors"][number]) => void) =>
    problemsWith(
      ACCOUNTS,
      [...accounts].sort((a, b) => b.errors.length - a.errors.length),
      (own) => change(own.errors[0]!),
    );
  expect(inWrong((error) => (error.says = { ...error.truth }))).toContain("which should be wrong");
  expect(inWrong(({ truth }) => (truth.value = "a-song"))).toContain("is wrong about");
  const ofKind = (kind: Account["kind"], change: (account: Account) => void) =>
    problemsWith(
      ACCOUNTS,
      [...accounts].sort((a) => (a.kind === kind ? -1 : 1)),
      change,
    );
  expect(ofKind("mural", (own) => delete own.scenes)).toContain("shows nothing");
  expect(ofKind("mural", (own) => (own.copies[0]!.feature = "x"))).toContain("does not exist");
  expect(ofKind("rumour", (own) => (own.copies[0]!.settlement = "x"))).toContain("nobody could");
  expect(inBook((book) => book.written.year++)).toContain("its writing");
  expect(inBook((book) => (book.about = "war-x"))).toContain("which does not exist");
  expect(inBook((book) => (book.viewpoint = "realm-x"))).toContain("takes the side of");
  expect(inBook((book) => (book.author = "organisation-x"))).toContain("which was not there");
  expect(inBook((book) => (book.copies[0]!.settlement = "x"))).toContain("a copy that is not with");
  expect(inBook((book) => (book.events = [book.writing!]))).toContain("before it happened");
  expect(inBook((book) => (book.facts[0]!.value = "a-song"))).toContain("is wrong about");
  expect(inBook((book) => (book.facts[0]!.events = []))).toContain("how it knows");
  const inHouse = (change: (own: Organisation) => void) =>
    problemsWith(ORGANISATIONS, organisations, change);
  expect(inHouse((own) => own.founded.day++)).toContain("its founding");
  expect(inHouse((own) => (own.building = "mill"))).toContain("has no mill");
  expect(inHouse((own) => (own.ended = { year: 1, day: 0 }))).toContain("with its settlement");
});
