import type {
  EventType,
  HistoryEvent,
  NamedThing,
  Power,
  Realm,
  Ruleset,
  Settlement,
  Site,
  Tale,
} from "@world-generator/schemas";
import { expect, test } from "vitest";
import {
  cultureIn,
  describeEra,
  describeEvent,
  describeOutcome,
  describeThen,
  describeTraits,
  describeValues,
  fillTale,
  filterEvents,
  findSite,
  findTown,
  hasLair,
  isLegend,
  isThere,
  isInUse,
  isRealm,
  isRuin,
  nameIn,
  ownerIn,
  populationIn,
  readHistory,
  rulerIn,
  trafficIn,
  treatiesIn,
} from "../src/history.ts";

const makeEvent = (id: string, year: number, more: Partial<HistoryEvent> = {}): HistoryEvent => ({
  id,
  type: "founding",
  scope: "world",
  date: { year, day: 0 },
  place: { x: 0, y: 0, region: "region-a" },
  participants: [],
  peoples: ["hill-giants"],
  causes: [],
  outcome: {},
  significance: 0.2,
  nudges: [],
  ...more,
});

const makeSettlement = (id: string, x: number, more: Partial<Settlement> = {}): Settlement => ({
  id,
  x,
  y: 0,
  height: 10,
  region: "region-a",
  founded: { year: 14, day: 0 },
  founding: "event-a",
  owners: [{ from: { year: 14, day: 0 }, event: "event-a" }],
  cultures: [{ culture: "culture-a", from: { year: 14, day: 0 }, event: "event-a" }],
  religions: [{ religion: "religion-a", from: { year: 14, day: 0 }, event: "event-a" }],
  peoples: {},
  character: [],
  buildings: [],
  trade: [],
  peak: { year: 20, population: 200 },
  populations: [
    { year: 14, population: 80 },
    { year: 20, population: 200 },
    { year: 30, population: 100 },
  ],
  ...more,
});

test("the population between saved years is estimated", () => {
  const town = makeSettlement("a", 0);
  expect([13, 14, 17, 20, 25, 30, 99].map((year) => populationIn(town, year))).toEqual([
    0, 80, 140, 200, 150, 100, 100,
  ]);
});

test("a ruin has no people from the year in which it was abandoned", () => {
  const ruin = makeSettlement("a", 0, { abandoned: { year: 33, day: 90 } });
  expect(populationIn(ruin, 32)).toBe(100);
  expect(isRuin(ruin, 32)).toBe(false);
  expect(populationIn(ruin, 33)).toBe(0);
  expect(isRuin(ruin, 33)).toBe(true);
});

test("events are filtered, with the latest first", () => {
  const events = [
    makeEvent("a", 1, { significance: 0.9 }),
    makeEvent("b", 2, { type: "famine" }),
    makeEvent("c", 3, { place: { x: 0, y: 0, region: "region-b" } }),
    makeEvent("d", 9),
  ];
  const filter = { type: "", region: "", significance: 0, until: 5 };
  const ids = (change: Partial<typeof filter>) =>
    filterEvents(events, { ...filter, ...change })
      .map(({ id }) => id)
      .join("");
  expect(ids({})).toBe("cba");
  expect(ids({ type: "famine" })).toBe("b");
  expect(ids({ region: "region-b" })).toBe("c");
  expect(ids({ significance: 0.5 })).toBe("a");
  expect(ids({ until: 9 })).toBe("dcba");
});

test("events have short labels, even of a type that the viewer does not know", () => {
  const none = new Map<string, string>();
  const place = { x: 0, y: 0, region: "region-a", settlement: "town" };
  const founding = makeEvent("a", 1, { place, participants: [{ id: "old", role: "ruin" }] });
  const names = new Map([
    ["town", "New Harrowford"],
    ["old", "Harrowford"],
    ["region-a", "Westmark"],
  ]);
  expect(describeEvent(founding, names)).toBe(
    "Founding of New Harrowford by hill giants on the ruins of Harrowford",
  );
  expect(describeEvent(makeEvent("a", 1), none)).toBe("Founding of a settlement by hill giants");
  const persecution = makeEvent("a", 1, {
    type: "persecution",
    outcome: { result: "resisted", people: 1200 },
  });
  expect(describeEvent(persecution, none)).toBe("Someone persecutes the religion in a settlement");
  expect(describeOutcome(persecution)).toBe("1,200 people keep their religion");
  expect(describeEvent(makeEvent("a", 1, { type: "famine" }), names)).toBe("Famine in Westmark");
  expect(describeEvent(makeEvent("a", 1, { type: "royal-wedding" as EventType }), none)).toBe(
    "Royal wedding",
  );
  const participants = [{ id: "glass-making", role: "knowledge" }];
  expect(describeEvent(makeEvent("a", 1, { type: "adoption", participants }), names)).toBe(
    "Glass making becomes common in Westmark",
  );
  const loss = makeEvent("a", 1, { type: "loss", participants, outcome: { reason: "no-use" } });
  expect(describeEvent(loss, names)).toBe("Glass making forgotten in Westmark");
  expect(describeOutcome(loss)).toBe("nobody had a use for it");
  const hall = { built: "town-hall", material: "blue-stone" };
  const built = makeEvent("a", 1, { type: "construction", outcome: hall });
  expect(describeEvent(built, none)).toBe("Town hall built in a settlement");
  expect(describeOutcome(built)).toBe("mainly blue stone");
  const famine = makeEvent("a", 1, { type: "famine", outcome: { deaths: 1200, years: 1 } });
  expect(describeOutcome(famine)).toBe("1,200 deaths, lasted 1 year");
});

test("disasters and diseases say what they did", () => {
  const say = (type: EventType, outcome: HistoryEvent["outcome"]) =>
    describeOutcome(makeEvent("a", 1, { type, outcome }));
  expect(say("disaster", { kind: "locusts", deaths: 0 })).toBe("nobody died");
  expect(say("disaster", { kind: "flood", deaths: 1200, damaged: 1 })).toBe(
    "1,200 died, 1 building damaged",
  );
  expect(say("epidemic", { kind: "plague", deaths: 30, settlements: 3 })).toBe(
    "30 died, in 3 settlements",
  );
});

test("things have the names of the time that is shown", () => {
  const place = { x: 0, y: 0, region: "region-a", settlement: "town" };
  const events = [
    makeEvent("a", 5, { place }),
    makeEvent("b", 40, { type: "renaming", place }),
    makeEvent("c", 41, { type: "construction", place, outcome: { built: "town-hall" } }),
  ];
  const until = { year: 40, day: 0 };
  const town = {
    id: "town",
    name: "Barhaven",
    people: "hill-giants",
    language: "new",
    earlier: [{ name: "Oldwick", language: "old", until, event: "b" }],
  };
  const history = readHistory(50, events, [], [], [town]);
  expect([5, 39.5, 40, 50].map((year) => nameIn(history, "town", year))).toEqual([
    "Oldwick",
    "Oldwick",
    "Barhaven",
    "Barhaven",
  ]);
  expect(nameIn(history, "other", 5)).toBeUndefined();
  expect(events.map((event) => describeThen(event, history))).toEqual([
    "Founding of Oldwick by hill giants",
    "Oldwick is renamed Barhaven",
    "Town hall built in Barhaven",
  ]);
});

test("a realm that falls apart and the eras of a history are put in words", () => {
  const names = new Map([["realm-a", "Kingdom of Westmark"]]);
  const collapse = makeEvent("a", 700, {
    type: "collapse",
    participants: [{ id: "realm-a", role: "realm" }],
    outcome: { reason: "size", parts: 4, settlements: 31, years: 117 },
  });
  expect(describeEvent(collapse, names)).toBe("The Kingdom of Westmark falls apart");
  expect(describeOutcome(collapse)).toBe("into 4 parts after 117 years, the realm grew too large");
  const era = {
    id: "era-a",
    kind: "great-power" as const,
    from: 0,
    to: 90,
    realm: "realm-a",
    people: { from: 1, to: 2 },
    realms: { from: 1, to: 2 },
    wars: 0,
    events: [],
  };
  expect(describeEra(era, { names })).toBe("The Kingdom of Westmark is the great power");
  expect(describeEra({ ...era, kind: "strife" }, { names })).toBe("A time of wars");
});

test("a special event is named after its entry in the ruleset, and what it is about", () => {
  const event = makeEvent("a", 100, {
    type: "special",
    participants: [
      { id: "realm-a", role: "realm" },
      { id: "town-a", role: "settlement" },
    ],
    outcome: { special: "great-gate" },
  });
  const names = new Map([
    ["realm-a", "Kingdom of Westmark"],
    ["town-a", "Oakford"],
  ]);
  expect(describeEvent(event, names)).toBe("Great gate (Oakford)");
  expect(describeOutcome(event)).toBe("");
  expect(describeEvent(event, new Map())).toBe("Great gate");
});

test("a local story is named after its entry in the ruleset, and what began it", () => {
  const event = makeEvent("a", 100, {
    type: "quarrel",
    scope: "local",
    participants: [{ id: "town-a", role: "settlement" }],
    outcome: { story: "rival-taverns", what: "stolen-cook" },
  });
  expect(describeEvent(event, new Map([["town-a", "Oakford"]]))).toBe("Rival taverns in Oakford");
  expect(describeOutcome(event)).toBe("stolen cook");
});

test("the history links settlements with their events", () => {
  const events = [
    makeEvent("a", 1),
    makeEvent("b", 2, { causes: ["a"], participants: [{ id: "town", role: "settlement" }] }),
  ];
  const past = readHistory(10, events, [makeSettlement("town", 0)], [], []);
  expect(past.eventsOf.get("town")).toEqual([events[1]]);
});

test("the settlement under the pointer is found, and people come before ruins", () => {
  const ruin = makeSettlement("ruin", 1000, { abandoned: { year: 15, day: 0 } });
  const past = readHistory(50, [], [ruin, makeSettlement("town", 1800)], [], []);
  const at = (x: number, year: number) => findTown(past, year, { x, y: 0 }, 1000 / 5)?.id;
  expect(at(1000, 30)).toBe("ruin");
  expect(at(1500, 30)).toBe("town");
  expect(at(9000, 30)).toBeUndefined();
  expect(at(1800, 5)).toBeUndefined();
});

test("roads and trade are shown only in the years when they were used", () => {
  const road = {
    id: "a",
    quality: "track",
    built: 20,
    abandoned: 50,
    traffic: 0,
    points: [],
  } as const;
  expect([19, 20, 49, 50].map((year) => isInUse({ ...road, points: [] }, year))).toEqual([
    false,
    true,
    true,
    false,
  ]);
  const route = {
    id: "b",
    between: ["c", "d"],
    distance: { land: 1, river: 0, sea: 0 },
    points: [],
    traffic: [
      { year: 20, goods: { wool: 5, wine: 3 } },
      { year: 40, goods: { wool: 2 } },
    ],
  };
  expect([5, 11, 20, 25, 35, 41].map((year) => trafficIn(route, year, 10))).toEqual([
    0, 8, 8, 0, 2, 0,
  ]);
});

test("a realm, its ruler and its settlements are known for every year", () => {
  const at = (year: number) => ({ year, day: 0 });
  const realm: Realm = {
    id: "realm-a",
    people: "hill-giants",
    culture: "culture-a",
    founded: at(10),
    founding: "event-a",
    ended: at(40),
    ending: "event-b",
    succession: "eldest",
    rulers: [
      { person: "first", from: at(10), to: at(25), event: "event-a" },
      { person: "second", from: at(25), to: at(40), event: "event-c" },
    ],
    capitals: [{ settlement: "town", from: at(10), event: "event-a" }],
    settlements: [],
    sizes: [],
  };
  expect([9, 10, 39, 40].map((year) => isRealm(realm, year))).toEqual([false, true, true, false]);
  expect([9, 24, 25].map((year) => rulerIn(realm, year))).toEqual([undefined, "first", "second"]);
  const town = makeSettlement("town", 0, {
    owners: [
      { from: at(5), event: "event-d" },
      { realm: "realm-a", from: at(10), event: "event-a" },
    ],
    abandoned: at(30),
  });
  expect([4, 5, 10, 29, 30].map((year) => ownerIn(town, year))).toEqual([
    undefined,
    undefined,
    "realm-a",
    "realm-a",
    undefined,
  ]);
});

test("people are described by what sets them apart", () => {
  const usual = { ambition: 0.5, boldness: 0.6, honour: 0.45, warcraft: 0.5, stewardship: 0.5 };
  expect(describeTraits(usual)).toBe("");
  expect(describeTraits({ ...usual, honour: 0.1, warcraft: 0.7 })).toBe(
    "very treacherous, skilled in war",
  );
});

test("treaties are found while they last, and described with both realms", () => {
  const treaty = {
    id: "treaty-a",
    kind: "tribute" as const,
    between: ["realm-a", "realm-b"],
    from: { year: 10, day: 0 },
    event: "event-a",
    to: { year: 20, day: 0 },
    ending: "event-b",
  };
  const past = readHistory(50, [], [], [], [], [], [], [], [], [treaty]);
  const count = (year: number) => treatiesIn(past, "realm-b", year).length;
  expect([9, 10, 19, 20].map(count)).toEqual([0, 1, 1, 0]);
  const names = new Map([
    ["realm-a", "Realm of Ash"],
    ["realm-b", "Kingdom of Birch"],
    ["realm-c", "Halls of Cole"],
  ]);
  const participants = ["realm-a", "realm-b"].map((id) => ({ id, role: "realm" }));
  const say = (type: EventType) => describeEvent(makeEvent("a", 1, { type, participants }), names);
  expect(say("tribute")).toBe("The Realm of Ash begins to pay tribute to the Kingdom of Birch");
  participants[0]!.id = "realm-c";
  expect(say("tribute")).toBe("The Halls of Cole begin to pay tribute to the Kingdom of Birch");
  participants[0]!.id = "realm-a";
  expect(say("border-dispute")).toBe(
    "Border dispute between the Realm of Ash and the Kingdom of Birch",
  );
});

test("battles say who won and what it cost", () => {
  const outcome = {
    winner: "defenders",
    attackers: 1200,
    defenders: 300,
    "attackers-lost": 210,
    "defenders-lost": 15,
  };
  expect(describeOutcome(makeEvent("a", 1, { type: "siege", outcome }))).toBe(
    "the defenders win, 1,200 against 300, 210 and 15 die",
  );
});

test("the culture of a settlement is known for every year, and values are put in words", () => {
  const town = makeSettlement("town", 0, {
    cultures: [
      { culture: "old", from: { year: 14, day: 0 }, event: "event-a" },
      { culture: "new", from: { year: 90, day: 0 }, event: "event-b" },
    ],
  });
  expect([10, 14, 89, 90].map((year) => cultureIn(town, year))).toEqual([
    undefined,
    "old",
    "old",
    "new",
  ]);
  const usual = {
    honour: 0.5,
    glory: 0.5,
    wealth: 0.5,
    tradition: 0.5,
    openness: 0.5,
    freedom: 0.5,
  };
  expect(describeValues(usual)).toBe("");
  expect(describeValues({ ...usual, glory: 0.7, openness: 0.1 })).toBe(
    "keeping to themselves, glory in battle",
  );
});

test("tales use the names that people know, and describe what has none", () => {
  const ruleset = { gods: [{ id: "lord-of-mud", title: "the Lord of Mud" }] } as unknown as Ruleset;
  const powers = ["power-a", "power-b"].map((id) => ({ id, kind: "lord-of-mud" }) as Power);
  const names = [{ id: "power-b", name: "Grum" } as NamedThing];
  const event = makeEvent("event-a", -900, { type: "ancient" });
  const tale = { about: "event-a", title: "The Great Splash" } as Tale;
  const history = readHistory(
    0,
    [event],
    [],
    [],
    names,
    ...([[], [], [], [], [], [], [], [], [], [], [], [], [], [], []] as const),
    powers,
    [],
    [],
    [tale],
  );
  expect(fillTale("{power-a} fell. {power-b} saw {power-a}.", history, ruleset)).toBe(
    "The Lord of Mud fell. Grum saw the Lord of Mud.",
  );
  expect(describeThen(event, history)).toBe("The Great Splash");
});

test("sites are there until people build on them, and lairs until people come back", () => {
  const at = (year: number) => ({ year, day: 0 });
  const site = (id: string, x: number, more: Partial<Site>): Site => ({
    id,
    kind: "old-inn",
    purpose: "old-road",
    x,
    y: 0,
    height: 10,
    region: "region-a",
    ground: { slope: 0, faces: "north" },
    built: at(20),
    building: "event-a",
    people: "hill-giants",
    culture: "culture-a",
    features: [],
    ...more,
  });
  const lair = {
    kind: "bandits",
    sort: "people" as const,
    event: "event-b",
    count: 9,
    strength: 0.3,
  };
  const inn = site("inn", 0, {
    ended: at(60),
    lair: { ...lair, since: at(30), until: at(60) },
    legend: { since: at(40), event: "event-b" },
  });
  const ruin = site("ruin", 5000, { purpose: "ruin" });
  const years = [19, 20, 30, 40, 60];
  expect(years.map((year) => isThere(inn, year))).toEqual([false, true, true, true, false]);
  expect(years.map((year) => hasLair(inn, year))).toEqual([false, false, true, true, false]);
  expect(years.map((year) => isLegend(inn, year))).toEqual([false, false, false, true, true]);
  const past = { ...readHistory(100, [], [], [], []), sites: [inn, ruin] };
  expect(findSite(past, 30, { x: 100, y: 0 }, 100)?.id).toBe("inn");
  expect(findSite(past, 70, { x: 100, y: 0 }, 100)).toBeUndefined();
  // Its settlement is chosen instead, and that page links to the ruin.
  expect(findSite(past, 30, { x: 5000, y: 0 }, 100)).toBeUndefined();
});
