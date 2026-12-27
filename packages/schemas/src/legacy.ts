import Type from "typebox";
import { Id, Point } from "./common.ts";
import { HistoryDate } from "./history.ts";

/** Something that is true in the world, which content can be required to say. */
export const Fact = Type.Object(
  {
    id: Id,
    about: Type.String({ description: "The person or other record that it is about." }),
    kind: Type.String({ description: "What it says about them, such as `fighting`." }),
    value: Type.String({
      description: "For `fighting`, it is the way that they fought, as named in the ruleset.",
    }),
    events: Type.Array(Id, { description: "Where it showed." }),
  },
  { description: "Something that is true, and that others can know, write down or get wrong." },
);
export type Fact = Type.Static<typeof Fact>;

export const Haunting = Type.Object(
  {
    kind: Type.String({ description: "As named in the ruleset." }),
    person: Type.String({ description: "Who it was in life." }),
    since: HistoryDate,
    event: Type.String({ description: "The event in which it began, whose causes say why." }),
    weakness: Type.Object(
      {
        kind: Type.String({ description: "What defeats it, as named in the ruleset." }),
        fact: Type.Object(Fact.properties, {
          description: "What somebody has to know about the person to work it out.",
        }),
      },
      { description: "The haunting itself gives no hint of this." },
    ),
  },
  { description: "One of the dead who does not rest." },
);
export type Haunting = Type.Static<typeof Haunting>;

export const Site = Type.Object(
  {
    id: Id,
    kind: Type.String({ description: "As named in the ruleset, such as `barrow`." }),
    x: Point.properties.x,
    y: Point.properties.y,
    height: Type.Number({ description: "Metres above the sea." }),
    region: Type.String({ description: "The region that it is in." }),
    settlement: Type.Optional(
      Type.String({ description: "The settlement that it was built near, if there was one." }),
    ),
    built: HistoryDate,
    building: Type.String({ description: "The event in which it was built." }),
    people: Type.String({ description: "The people whose way of building it shows." }),
    person: Type.String({ description: "Who is buried there." }),
    material: Type.Optional(
      Type.Object(
        {
          resource: Type.String(),
          from: Type.Optional(
            Type.String({
              description:
                "The settlement that supplied it. If this is left out, it came from nearby.",
            }),
          ),
        },
        { description: "What it is built of. If this is left out, it is only earth and loose stone." },
      ),
    ),
    features: Type.Array(
      Type.Object({
        id: Id,
        kind: Type.String({ description: "As named in the ruleset, such as `burial-chamber`." }),
        holds: Type.Array(Type.String(), {
          description: "The person who lies there, and the artifacts that are with them.",
        }),
      }),
      { minItems: 1, description: "What it has, from the outside in. It is not a layout." },
    ),
    haunting: Type.Optional(Haunting),
  },
  { title: "Site", description: "A place other than a settlement that history left behind." },
);
export type Site = Type.Static<typeof Site>;
