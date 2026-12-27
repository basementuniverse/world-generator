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
      description: "For `fighting`, it is the way that they fought, as named in the ruleset. For `deed`, `reason` and `winner`, it is what the event or war says.",
    }),
    events: Type.Array(Id, { description: "Where it showed, as far as this source knows." }),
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

export const Organisation = Type.Object(
  {
    id: Id,
    kind: Type.String({ description: "As named in the ruleset, such as `chroniclers`." }),
    people: Type.String({ description: "The people whose ways it keeps." }),
    seat: Type.String({ description: "The settlement that it is in." }),
    building: Type.String({ description: "The kind of building there that it uses." }),
    library: Type.Enum(["open", "members"], {
      description: "Who can read its books: everybody, or only those who join it.",
    }),
    founded: HistoryDate,
    founding: Type.String({ description: "The event in which it was founded." }),
    ended: Type.Optional(HistoryDate),
    ending: Type.Optional(Type.String({ description: "The event that ended it." })),
  },
  { title: "Organisation", description: "People with a common purpose, whom others can join." },
);
export type Organisation = Type.Static<typeof Organisation>;

export const Account = Type.Object(
  {
    id: Id,
    kind: Type.String({ description: "`book`. More will be added." }),
    about: Type.String({ description: "The war that it is about." }),
    written: HistoryDate,
    writing: Type.String({ description: "The event in which it was written." }),
    author: Type.String({ description: "The organisation that wrote it." }),
    people: Type.String({ description: "The people whose way of writing it shows." }),
    viewpoint: Type.String({ description: "The realm on whose side it is." }),
    events: Type.Array(Id, {
      minItems: 1,
      description: "What it is based on, in the order that it happened.",
    }),
    facts: Type.Array(Fact, { description: "What it must say. All of it is true." }),
    copies: Type.Array(
      Type.Object({
        organisation: Type.String({ description: "Whose library it is in." }),
        settlement: Type.String(),
        lost: Type.Optional(
          Type.Object(HistoryDate.properties, {
            description: "When it was lost, together with the settlement.",
          }),
        ),
      }),
      { minItems: 1, description: "Where it can be found." },
    ),
  },
  { title: "Account", description: "What somebody wrote about something that happened." },
);
export type Account = Type.Static<typeof Account>;
