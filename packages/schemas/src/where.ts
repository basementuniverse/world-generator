import Type from "typebox";
import { placeKinds } from "./land.ts";

const strict = { additionalProperties: false };

const Name = Type.String({ pattern: "^[a-z][a-z0-9]*(-[a-z0-9]+)*$" });

const Range = (description: string) =>
  Type.Optional(
    Type.Object(
      { min: Type.Optional(Type.Number()), max: Type.Optional(Type.Number()) },
      { ...strict, description },
    ),
  );

export const sides = ["north", "east", "south", "west"] as const;

/** A description of a kind of place, which fits any world. */
export const Where = Type.Object(
  {
    side: Type.Optional(
      Type.Enum([...sides], { description: "It is in this third of the world." }),
    ),
    height: Range("Metres above the sea."),
    temperature: Range("Average over the year, in °C."),
    fromSea: Range("Distance from the sea, in kilometres."),
    biomes: Type.Optional(Type.Array(Name, { minItems: 1, description: "Any of these." })),
    rocks: Type.Optional(Type.Array(Name, { minItems: 1, description: "Any of these." })),
    places: Type.Optional(
      Type.Array(Type.Enum([...placeKinds]), {
        minItems: 1,
        description: "Any of these natural places.",
      }),
    ),
  },
  {
    ...strict,
    description: "What kind of place it is in."
  },
);
export type Where = Type.Static<typeof Where>;

