import Type from "typebox";
import { Id, Point } from "./common.ts";
import { HistoryDate } from "./history.ts";
import { Closure, featurePlaces, featureSizes, TrapKind } from "./ruleset.ts";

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

const Strength = Type.Number({
  minimum: 0,
  maximum: 1,
  description: "Compared with others in the same world, where 1 is the strongest.",
});

export const Haunting = Type.Object(
  {
    kind: Type.String({ description: "As named in the ruleset." }),
    person: Type.String({ description: "Who it was in life." }),
    since: HistoryDate,
    event: Type.String({ description: "The event in which it began, whose causes say why." }),
    strength: {
      ...Strength,
      description: "How dangerous it is, from what the person was like in life. 1 is the most.",
    },
    wields: Type.Optional(
      Type.String({
        description:
          "The artifact that it fights with, out of those in the grave. If this is left out, it has nothing special.",
      }),
    ),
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
    people: Type.String({ description: "The people of the one who is buried there." }),
    culture: Type.String({ description: "The culture whose way of building it shows." }),
    religion: Type.String({ description: "The religion of the one who is buried there." }),
    style: Type.String({ description: "The way in which it was built, as in the ruleset." }),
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
        place: Type.Enum([...featurePlaces], {
          description:
            "`way` is on the way to the grave, `side` is a dead end beside it, and `inside` is a thing that stands in a room.",
        }),
        from: Type.Optional(
          Type.String({
            description:
              "The feature that it is reached from, or that it stands in. If this is left out, it is reached from outside.",
          }),
        ),
        size: Type.Enum([...featureSizes], {
          description:
            "For a room or passage, `small` is up to about 4 metres across, `medium` about 8, and `large` 12 or more. For a thing, it is compared with others of its kind.",
        }),
        count: Type.Integer({ minimum: 1, description: "How many of it there are." }),
        closed: Type.Optional(
          Type.Object(
            {
              with: Closure.properties.with,
              opens: Closure.properties.opens,
              strength: Strength,
            },
            {
              description:
                "What closes the way into it. Nobody has opened it since. If this is left out, the way is open.",
            },
          ),
        ),
        trap: Type.Optional(
          Type.Object(
            {
              trigger: TrapKind.properties.trigger,
              does: TrapKind.properties.does,
              strength: Strength,
            },
            { description: "What is waiting in it. It still works." },
          ),
        ),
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
    purpose: Type.String({ description: "What its members do, as in the ruleset." }),
    religion: Type.Optional(
      Type.String({ description: "The religion that it serves, if it is religious." }),
    ),
    mother: Type.Optional(
      Type.String({
        description:
          "The older organisation of its kind that sent its first members. Those of one religion all lead back to the first.",
      }),
    ),
    parted: Type.Optional(
      Type.String({
        description:
          "The organisation in the same place that it grew out of, when its religion split or gave way to another.",
      }),
    ),
    ranks: Type.Array(
      Type.Object({
        rank: Type.String({ description: "As named in the ruleset." }),
        people: Type.Integer({ minimum: 0 }),
      }),
      { description: "How many held each rank at the end, from the highest to the lowest." },
    ),
    seat: Type.String({ description: "The settlement that it is in." }),
    building: Type.String({ description: "The kind of building there that it uses." }),
    library: Type.Optional(
      Type.Enum(["open", "members"], {
        description:
          "Who can read its books: everybody, or only those who join it. If this is left out, it has none.",
      }),
    ),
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
    kind: Type.String({ description: "`book` is about a war, and `life` is about someone who haunts their tomb. More will be added." }),
    about: Type.String({ description: "The war or person that it is about." }),
    written: HistoryDate,
    writing: Type.String({ description: "The event in which it was written." }),
    author: Type.String({ description: "The organisation that wrote it." }),
    people: Type.String({ description: "The people whose way of writing it shows." }),
    viewpoint: Type.Optional(
      Type.String({
        description:
          "The realm on whose side it is. If this is left out, its author belonged to none.",
      }),
    ),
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

const Change = (description: string) =>
  Type.Object(
    { from: Type.Integer({ minimum: 0 }), to: Type.Integer({ minimum: 0 }) },
    { description },
  );

export const Era = Type.Object(
  {
    id: Id,
    kind: Type.Enum(["settling", "growth", "great-power", "strife", "peace", "dying", "balance"], {
      description:
        "What stands out in it: people settle an empty land, there are many more of them, one realm holds a large part of the world, there are more or fewer wars than usual, hunger and disease kill more people than are born, or none of these.",
    }),
    from: Type.Integer(),
    to: Type.Integer({ description: "The year in which the next one begins, or the last year." }),
    realm: Type.Optional(Type.String({ description: "The realm of a `great-power`." })),
    people: Change("Everyone in the world."),
    realms: Change("How many realms there were."),
    wars: Type.Integer({ minimum: 0, description: "Wars that began in it." }),
    events: Type.Array(Id, { description: "What mattered most, in the order that it happened." }),
  },
  {
    title: "Era",
    description:
      "A part of the history that stands out, as somebody would see it who looks back from the end. Nothing in the simulation knows about it.",
  },
);
export type Era = Type.Static<typeof Era>;
