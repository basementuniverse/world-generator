import Type from "typebox";
import { Id, Point } from "./common.ts";

/** What a river ends in. */
export const RiverEnd = Type.Object({
  kind: Type.Enum(["sea", "lake", "river"]),
  id: Type.Optional(Type.String({ description: "The lake or river. The sea has no id yet." })),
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
