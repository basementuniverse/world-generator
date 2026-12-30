import Type from "typebox";
import { Id, OpenList, Point } from "./common.ts";

const importance = Type.Number({
  minimum: 0,
  maximum: 1,
  description: "Compared with the most important of its kind in the world. A map can leave out those with less.",
});

const Mark = Type.Object({ id: Id, x: Point.properties.x, y: Point.properties.y, importance });

export const Crossing = Type.Object({
  x: Point.properties.x,
  y: Point.properties.y,
  enters: Type.Boolean({ description: "Whether it comes into the map here. Otherwise it leaves." }),
  other: Type.Optional(
    Type.String({
      description:
        "What is on the other side. The map of it has the same crossing at exactly the same place.",
    }),
  ),
});
export type Crossing = Type.Static<typeof Crossing>;

const Line = Type.Object({
  id: Id,
  crossings: Type.Array(Crossing, {
    description: "Where it crosses the border, in order from its start.",
  }),
});

export const MapEntry = Type.Object(
  {
    id: Id,
    kind: OpenList(["world", "continent", "region", "realm"]),
    of: Type.Optional(
      Type.String({ description: "The area or realm that it shows. A map of the world has none." }),
    ),
    extent: Type.Object(
      {
        x: Type.Number({ description: "The western edge." }),
        y: Type.Number({ description: "The northern edge." }),
        width: Type.Number({ exclusiveMinimum: 0 }),
        height: Type.Number({ exclusiveMinimum: 0 }),
      },
      { description: "The smallest rectangle around it, in metres." },
    ),
    outline: Type.Array(Type.Array(Point, { minItems: 3 }), {
      minItems: 1,
      description: "Its borders, as closed shapes. It can have several parts, and holes. Those of a realm follow its history cells exactly, and others are simplified like the outline of an area.",
    }),
    settlements: Type.Array(Mark, { description: "Those that people live in." }),
    sites: Type.Array(Mark),
    features: Type.Array(
      Type.Object({ kind: Type.String(), ...Mark.properties }),
      {
        description:
          "Natural features and ruins. The kind is that of the area or place, `lake`, or `ruin` for a settlement that nobody lives in. A large one is listed where its middle is.",
      },
    ),
    rivers: Type.Array(Line),
    roads: Type.Array(Line, { description: "Tracks and roads that are still used." }),
    routes: Type.Array(Line, { description: "Trade routes that still carry goods." }),
    neighbours: Type.Array(Type.String(), {
      description:
        "What it borders on: realms for a realm, regions for a region, and seas for a continent.",
    }),
    grids: Type.Array(
      Type.Object({
        paths: Type.Array(Type.String(), { minItems: 1 }),
        column: Type.Integer({ minimum: 0 }),
        row: Type.Integer({ minimum: 0 }),
        columns: Type.Integer({ minimum: 1 }),
        rows: Type.Integer({ minimum: 1 }),
      }),
      {
        description:
          "Which part of each map file covers it, counted in samples from the north-west corner. Files with the same samples are listed together.",
      },
    ),
  },
  {
    title: "Map entry",
    description:
      "What is on a map of the world, or of one continent, region or realm, at the time that the bundle shows.",
  },
);
export type MapEntry = Type.Static<typeof MapEntry>;
