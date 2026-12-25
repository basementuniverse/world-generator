import Type from "typebox";
import { Version } from "./common.ts";

export const Ruleset = Type.Object(
  {
    name: Type.String({ pattern: "^[a-z0-9]+(-[a-z0-9]+)*$" }),
    version: Version,
    description: Type.Optional(Type.String()),
  },
  {
    additionalProperties: false,
    title: "World generator ruleset",
    description: "Describes a kind of world. It can be shared between worlds.",
  },
);
export type Ruleset = Type.Static<typeof Ruleset>;
