import Type from "typebox";
import { Id, Point } from "./common.ts";

export const HistoryDate = Type.Object({
  year: Type.Integer({ description: "Year 0 is the start of the simulation." }),
  day: Type.Integer({ minimum: 0, description: "Day 0 is the spring equinox." }),
});
export type HistoryDate = Type.Static<typeof HistoryDate>;

/** Something that happened. Later parts of the generator are derived from these. */
export const HistoryEvent = Type.Object(
  {
    id: Id,
    type: Type.String({
      description:
        "`arrival`, `failed-harvest`, `famine`, `founding` `discovery`, `construction`, `invention`, `adoption`, `loss` or `abandonment`. More will be added.",
    }),
    scope: Type.Enum(["world", "local"], {
      description: "Local events are small ones that never changed the wider history.",
    }),
    date: HistoryDate,
    place: Type.Object({
      x: Point.properties.x,
      y: Point.properties.y,
      region: Type.Optional(Type.String({ description: "The region that it happened in." })),
      settlement: Type.Optional(Type.String()),
    }),
    participants: Type.Array(
      Type.Object({
        id: Type.String({ description: "A named thing, such as a settlement." }),
        role: Type.String(),
      }),
    ),
    peoples: Type.Array(Type.String(), {
      description: "The peoples who took part, as named in the ruleset. The main one comes first.",
    }),
    causes: Type.Array(Id, { description: "Earlier events that led to this one." }),
    outcome: Type.Record(Type.String(), Type.Union([Type.Number(), Type.String()]), {
      description: "What came of it, such as the number of deaths.",
    }),
    significance: Type.Number({
      minimum: 0,
      maximum: 1,
      description: "How much it mattered to the world.",
    }),
    nudges: Type.Array(Type.String(), {
      description: "Rules in the ruleset that pushed the simulation toward this event.",
    }),
  },
  { title: "Event" },
);
export type HistoryEvent = Type.Static<typeof HistoryEvent>;

export const Settlement = Type.Object(
  {
    id: Id,
    x: Point.properties.x,
    y: Point.properties.y,
    height: Type.Number({ description: "Metres above the sea." }),
    region: Type.String({ description: "The region that it is in." }),
    place: Type.Optional(
      Type.String({ description: "The natural place that it was built at, such as a harbour." }),
    ),
    founded: HistoryDate,
    founding: Type.String({ description: "The event in which it was founded." }),
    abandoned: Type.Optional(HistoryDate),
    abandonment: Type.Optional(
      Type.String({ description: "The event in which it was abandoned. It is a ruin since then." }),
    ),
    previous: Type.Optional(
      Type.String({ description: "The ruined settlement that this one was built on." }),
    ),
    peoples: Type.Record(Type.String(), Type.Integer({ minimum: 0 }), {
      description: "How many of each people lived in it at the end of the history.",
    }),
    character: Type.Array(Type.Enum(["port", "crossroads", "mining"]), {
      description:
        "What it lived from at the end, or when it was abandoned: ships, travellers or mines. Many settlements have none of these. It is worked out from trade, and never decides anything.",
    }),
    buildings: Type.Array(
      Type.Object({
        kind: Type.String({ description: "The name of the building in the ruleset." }),
        built: HistoryDate,
        construction: Type.String({ description: "The event in which it was built." }),
        material: Type.String({ description: "The resource that it is mainly made of." }),
        from: Type.Optional(
          Type.String({
            description:
              "The settlement that supplied the material. If this is left out, it came from the land around.",
          }),
        ),
      }),
      { description: "What was built, in order." },
    ),
    trade: Type.Array(
      Type.Object({
        good: Type.String({ description: "A resource in the ruleset, or `food`." }),
        direction: Type.Enum(["bought", "sold"]),
        with: Type.String({ description: "The other settlement." }),
        loads: Type.Integer({ minimum: 1, description: "Loads in the last year." }),
      }),
      { description: "What it bought and sold in the last year. It is empty for a ruin." },
    ),
    peak: Type.Object(
      { year: Type.Integer(), population: Type.Integer({ minimum: 0 }) },
      { description: "When it was largest." },
    ),
    populations: Type.Array(
      Type.Object({ year: Type.Integer(), population: Type.Integer({ minimum: 0 }) }),
      {
        minItems: 1,
        description:
          "People in it when it was founded, and at the start of every saved year until it was abandoned. Those who live on the land around it are only on the maps.",
      },
    ),
  },
  { title: "Settlement" },
);
export type Settlement = Type.Static<typeof Settlement>;

/** A direct connection between two settlements. Goods that go farther use several of them. */
export const TradeLeg = Type.Object(
  {
    id: Id,
    between: Type.Array(Type.String(), {
      minItems: 2,
      maxItems: 2,
      description: "The two settlements.",
    }),
    distance: Type.Object(
      { land: Type.Number(), river: Type.Number(), sea: Type.Number() },
      { description: "Km travelled on land, on rivers and at sea." },
    ),
    points: Type.Array(Point, {
      minItems: 2,
      description: "The way from the first settlement to the second, as it was last used.",
    }),
    traffic: Type.Array(
      Type.Object({
        year: Type.Integer(),
        goods: Type.Record(Type.String(), Type.Integer({ minimum: 1 })),
      }),
      {
        minItems: 1,
        description:
          "Loads carried each year in both directions, by good, as an average over the time since the saved year before. Years without traffic are left out.",
      },
    ),
  },
  { title: "Trade route" },
);
export type TradeLeg = Type.Static<typeof TradeLeg>;

export const Road = Type.Object(
  {
    id: Id,
    quality: Type.Enum(["track", "road"], {
      description: "The best that it ever was. A road has bridges, and a track may not.",
    }),
    built: Type.Integer({ description: "The year in which it first became a track." }),
    abandoned: Type.Optional(
      Type.Integer({ description: "The year in which it was lost, if it was not used any more." }),
    ),
    traffic: Type.Integer({
      minimum: 0,
      description: "Loads and travellers a year at the end of the history.",
    }),
    points: Type.Array(Point, { minItems: 2 }),
  },
  {
    title: "Road",
    description:
      "Something built on the ground. It ends where it meets other roads, or where its history differs.",
  },
);
export type Road = Type.Static<typeof Road>;
