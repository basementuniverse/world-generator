import type {
  Account,
  HistoryEvent,
  Organisation,
  Person,
  Site,
  War,
} from "@world-generator/schemas";
import { beforeAll, expect, test } from "vitest";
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
let organisations: Organisation[];
beforeAll(() => {
  bundle = generateWorld(settings, rulesetFile);
  earlier = generateWorld(settings, rulesetFile, { year: YEAR });
  const log = linesOf<HistoryEvent>(bundle, "history/events.ndjson");
  events = new Map(log.map((event) => [event.id, event]));
  accounts = linesOf(bundle, ACCOUNTS);
  organisations = linesOf(bundle, ORGANISATIONS);
});

test("a war has at most one book, which is written after it ended", () => {
  expect(accounts.length).toBeGreaterThan(3);
  expect(new Set(accounts.map(({ about }) => about)).size).toBe(accounts.length);
  const wars = new Map(linesOf<War>(bundle, "records/wars.ndjson").map((war) => [war.id, war]));
  for (const { about, written, events: told } of accounts) {
    const { beginning, ending, ended } = wars.get(about)!;
    expect(told).toEqual(expect.arrayContaining([beginning, ending]));
    expect(written.year).toBeGreaterThan(ended!.year);
  }
});

test("whoever wrote a book keeps the first copy", () => {
  for (const { author, copies } of accounts) {
    expect(copies[0]!.organisation).toBe(author);
    expect(new Set(copies.map(({ organisation }) => organisation)).size).toBe(copies.length);
  }
});

test("a book tells how those who led in the war fought, if they were known for it", () => {
  const people = linesOf<Person>(bundle, "records/people.ndjson");
  const manners = new Map(people.map(({ id, manner }) => [id, manner.fighting]));
  for (const { events: told, facts } of accounts) {
    const leaders = told
      .flatMap((id) => events.get(id)!.participants)
      .filter(({ role }) => role.endsWith("-commander"))
      .map(({ id }) => id)
      .filter((id) => manners.get(id) !== undefined);
    const known = facts.filter(({ kind }) => kind === "fighting").map(({ about }) => about);
    expect(known).toEqual(expect.arrayContaining(leaders));
  }
});

test("some book holds the fact that beats a haunting", () => {
  const told = new Map(
    accounts.flatMap(({ facts }) => facts.map((fact) => [fact.id, fact] as const)),
  );
  const clues = linesOf<Site>(bundle, "records/sites.ndjson").flatMap(({ haunting }) =>
    haunting && told.has(haunting.weakness.fact.id) ? [haunting.weakness.fact] : [],
  );
  expect(clues.length).toBeGreaterThan(0);
  for (const { id, about, kind, value } of clues) {
    expect(told.get(id)).toMatchObject({ about, kind, value });
  }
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
    .map(({ ended, ending, ...own }) =>
      ended && ended.year < YEAR ? { ...own, ended, ending } : own,
    );
  expect(linesOf(earlier, ORGANISATIONS)).toEqual(founded);
});

test("a ruleset without writers has no books", () => {
  const silent = generateWorld(settings, {
    ...rulesetFile,
    organisations: rulesetFile.organisations.map(({ writes: _, ...kind }) => kind),
  });
  expect(validateBundle(silent).problems).toEqual([]);
  expect(linesOf(silent, ACCOUNTS)).toEqual([]);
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
  expect(inBook((book) => book.written.year++)).toContain("its writing");
  expect(inBook((book) => (book.about = "war-x"))).toContain("which does not exist");
  expect(inBook((book) => (book.viewpoint = "realm-x"))).toContain("takes the side of");
  expect(inBook((book) => (book.author = "organisation-x"))).toContain("which was not there");
  expect(inBook((book) => (book.copies[0]!.settlement = "x"))).toContain("a copy that is not with");
  expect(inBook((book) => (book.events = [book.writing]))).toContain("before it happened");
  expect(inBook((book) => (book.facts[0]!.value = "a-song"))).toContain("is wrong about");
  expect(inBook((book) => (book.facts[0]!.events = []))).toContain("how it knows");
  const inHouse = (change: (own: Organisation) => void) =>
    problemsWith(ORGANISATIONS, organisations, change);
  expect(inHouse((own) => own.founded.day++)).toContain("its founding");
  expect(inHouse((own) => (own.building = "mill"))).toContain("has no mill");
  expect(inHouse((own) => (own.ended = { year: 1, day: 0 }))).toContain("with its settlement");
});
