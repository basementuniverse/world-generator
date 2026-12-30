import Type from "typebox";
import { Id, OpenList, Point } from "./common.ts";

/** What a river ends in. */
export const RiverEnd = Type.Object({
  kind: Type.Enum(["sea", "lake", "river"]),
  id: Type.String({ description: "The sea, lake or river." }),
});

export const River = Type.Object(
  {
    id: Id,
    from: Type.Optional(
      Type.String({ description: "The lake that it flows out of. Other rivers start at springs." }),
    ),
    to: RiverEnd,
    points: Type.Array(
      Type.Object({
        x: Point.properties.x,
        y: Point.properties.y,
        height: Type.Number({ description: "Height of the water in metres. It never rises." }),
        width: Type.Number({ minimum: 0, description: "Metres from bank to bank." }),
        flow: Type.Number({ minimum: 0, description: "Cubic metres a second, as a yearly average." }),
      }),
      {
        minItems: 2,
        description:
          "The course, from its start to its end. A river that ends in another ends at one of that river's points.",
      },
    ),
  },
  { title: "River" },
);
export type River = Type.Static<typeof River>;

export const Lake = Type.Object(
  {
    id: Id,
    surface: Type.Number({
      description: "Height of the water in metres. The height map gives the bottom of the lake.",
    }),
    depth: Type.Number({ minimum: 0, description: "Depth at the deepest point, in metres." }),
    area: Type.Number({ exclusiveMinimum: 0, description: "Square metres, without islands." }),
    outline: Type.Array(Type.Array(Point, { minItems: 4 }), {
      minItems: 1,
      description:
        "The shores of the lake and of its islands. Each is a closed shape whose last point joins its first. A place is in the lake if a line from it to the edge of the map crosses the shores an odd number of times.",
    }),
  },
  { title: "Lake" },
);
export type Lake = Type.Static<typeof Lake>;

export const Deposit = Type.Object(
  {
    id: Id,
    resource: Type.String({ description: "The name of the resource in the ruleset." }),
    x: Point.properties.x,
    y: Point.properties.y,
    amount: Type.Number({
      exclusiveMinimum: 0,
      description: "Size, where 1 is a typical deposit of this resource.",
    }),
  },
  { title: "Deposit" },
);
export type Deposit = Type.Static<typeof Deposit>;

export const Area = Type.Object(
  {
    id: Id,
    kind: Type.String({
      description:
        "`continent`, `island`, `sea`, `region`, `mountain-range`, `river-basin`, or a kind that the ruleset gives to biomes, such as `forest`. Every place on land is in one continent or island and in one region. Every place at sea is in one sea.",
    }),
    area: Type.Number({ exclusiveMinimum: 0, description: "Square metres." }),
    centre: Type.Object(Point.properties, {
      description: "A place inside it, as near as possible to its middle.",
    }),
    within: Type.Optional(
      Type.String({
        description:
          "The continent or island that most of it is on. Seas, continents and islands have none.",
      }),
    ),
    river: Type.Optional(Type.String({ description: "The main river of a river basin." })),
    outline: Type.Array(Type.Array(Point, { minItems: 3 }), {
      minItems: 1,
      description:
        "Its borders, as closed shapes like the shores of a lake. An area can have several parts, and holes. Borders are simplified, so for continents, islands, seas and regions the maps are more exact.",
    }),
  },
  { title: "Area" },
);
export type Area = Type.Static<typeof Area>;

export const placeKinds = [
  "harbour",
  "river-mouth",
  "confluence",
  "ford",
  "pass",
  "hill",
] as const;

export const Place = Type.Object(
  {
    id: Id,
    kind: OpenList([...placeKinds], {
      description:
        "A sheltered harbour, the mouth of a river, a meeting of two rivers, a place to cross a river on foot, a way through mountains, or a hill that is easy to defend.",
    }),
    x: Point.properties.x,
    y: Point.properties.y,
    height: Type.Number({ description: "Metres above the sea." }),
    value: Type.Number({
      minimum: 0,
      maximum: 1,
      description: "How good it is, compared with others of its kind.",
    }),
    region: Type.String({ description: "The region that it is in." }),
    river: Type.Optional(
      Type.String({ description: "The river of a mouth or ford, or the smaller one that joins." }),
    ),
  },
  { title: "Place" },
);
export type Place = Type.Static<typeof Place>;
