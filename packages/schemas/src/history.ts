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
        "`arrival`, `failed-harvest`, `famine`, `founding` or `abandonment`. More will be added.",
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
