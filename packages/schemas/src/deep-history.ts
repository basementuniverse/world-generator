import Type, { type TProperties } from "typebox";
import { Id, Point } from "./common.ts";
import { HistoryDate } from "./history.ts";
import { placeKinds } from "./land.ts";

// A deep history is written by people, so unknown properties are rejected, as in settings and rulesets.
const strict = { additionalProperties: false };

const Name = Type.String({ pattern: "^[a-z][a-z0-9]*(-[a-z0-9]+)*$" });

const Range = (description: string) =>
  Type.Optional(
    Type.Object(
      { min: Type.Optional(Type.Number()), max: Type.Optional(Type.Number()) },
      { ...strict, description },
    ),
  );

/** What is true, whether anybody knows it, and what people say instead. */
const telling = {
  truth: Type.String({
    minLength: 1,
    description:
      "What really happened, or what it really is. The id of a god or a site in braces, such as `{maker}`, stands for its name.",
  }),
  secret: Type.Optional(
    Type.Boolean({
      description:
        "Whether nobody in the world knows the truth. Content must then not tell it, but can tell the myths.",
    }),
  ),
  myths: Type.Optional(
    Type.Array(
      Type.Object({ people: Name, text: Type.String({ minLength: 1 }) }, strict),
      {
        description:
          "What a people tells about it. It can be wrong. Names in braces work here too.",
      },
    ),
  ),
};

export const sides = ["north", "east", "south", "west"] as const;

/** Where something is likely to be. */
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
    description:
      "Where it is likely to be. If a world has no such place, it is where most of this is true.",
  },
);
export type Where = Type.Static<typeof Where>;

const entry = <P extends TProperties>(properties: P, description: string) =>
  Type.Array(Type.Object({ ...properties, ...telling }, strict), { description });

export const DeepHistory = Type.Object(
  {
    name: Name,
    version: Type.String({ pattern: "^\\d+\\.\\d+\\.\\d+$" }),
    description: Type.String(),
    powers: entry(
      {
        god: { ...Name, description: "The god in the ruleset." },
        interests: Type.Array(Type.String({ minLength: 1 }), {
          description: "What it wants, such as `to be freed`.",
        }),
        relations: Type.Array(
          Type.Object(
            {
              to: { ...Name, description: "Another god in the ruleset." },
              kind: { ...Name, description: "What that one is to it, such as `enemy`." },
            },
            strict,
          ),
        ),
      },
      "Gods or similar beings, and what they really are.",
    ),
    events: entry(
      {
        id: Name,
        title: Type.String({ minLength: 1, description: "Such as `The Long Night`." }),
        year: Type.Integer({ maximum: -1, description: "The simulation begins in year 0." }),
        where: Type.Optional(Where),
        gods: Type.Optional(Type.Array(Name, { description: "The gods who took part." })),
        peoples: Type.Optional(Type.Array(Name, { description: "The peoples who took part." })),
        causes: Type.Optional(
          Type.Array(Name, { description: "Earlier events in this file that led to it." }),
        ),
      },
      "What happened before the simulation begins. An event is where the first site that began or fell in it is, unless it says something else.",
    ),
    sites: entry(
      {
        id: Name,
        kind: { ...Name, description: "Such as `sunken-city`." },
        count: Type.Optional(
          Type.Object(
            { least: Type.Integer({ minimum: 0 }), most: Type.Integer({ minimum: 0 }) },
            { ...strict, description: "How many there are. If this is left out, it is one." },
          ),
        ),
        where: Type.Optional(Where),
        built: { ...Name, description: "The event in which it was made." },
        ruined: Type.Optional({ ...Name, description: "The event in which it fell." }),
        god: Type.Optional({
          ...Name,
          description:
            "The god that it belongs to. Prophets near a site that has been found often speak for its god.",
        }),
        features: Type.Array(Name, {
          description: "What a generator of places should build, such as `sealed-door`.",
        }),
        objects: Type.Optional(
          entry(
            {
              id: Name,
              kind: { ...Name, description: "Such as `crown`." },
              material: Type.Optional(Name),
            },
            "Ancient things that are still there. If there are several such sites, they are in the first one.",
          ),
        ),
      },
      "Places from before the simulation. Nobody knows of them until people live nearby.",
    ),
    arrivals: entry(
      {
        people: Name,
        year: Type.Integer({
          description:
            "When they came to this land. Those who came before year 0 already live there when the simulation begins.",
        }),
        where: Type.Optional(Where),
      },
      "How peoples came to the land. Those that are left out come in year 0, to any good land.",
    ),
    magic: entry(
      {
        id: Name,
        peoples: Type.Optional(
          Type.Array(Name, {
            description: "Who can use it. If this is left out, anybody could learn it.",
          }),
        ),
        gods: Type.Optional(Type.Array(Name, { description: "The gods that it comes from." })),
        sites: Type.Optional(Type.Array(Name, { description: "Where it is strong." })),
        resources: Type.Optional(
          Type.Array(Name, { description: "Materials that hold it, as in the ruleset." }),
        ),
      },
      "Sources of magic. Nothing in the simulation uses them yet, but content can.",
    ),
  },
  {
    ...strict,
    title: "World generator deep history",
    description:
      "Facts that are older than the simulation. The same file fits any world, because it says what kind of place things are in.",
  },
);
export type DeepHistory = Type.Static<typeof DeepHistory>;

const Links = (description: string) => Type.Array(Type.String(), { description });

export const AncientSite = Type.Object(
  {
    id: Id,
    source: Type.String({ description: "Its id in the deep history file." }),
    kind: Type.String({ description: "As in the deep history file, such as `sunken-city`." }),
    x: Point.properties.x,
    y: Point.properties.y,
    height: Type.Number({ description: "Metres above the sea." }),
    region: Type.String({ description: "The region that it is in." }),
    built: HistoryDate,
    building: Type.String({ description: "The event in which it was made." }),
    ruined: Type.Optional(HistoryDate),
    ruining: Type.Optional(Type.String({ description: "The event in which it fell." })),
    power: Type.Optional(Type.String({ description: "The god that it belongs to." })),
    features: Type.Array(Type.String(), { description: "What it has. It is not a layout." }),
    objects: Type.Array(
      Type.Object({ id: Id, kind: Type.String(), material: Type.Optional(Type.String()) }),
      { description: "Ancient things that are still there." },
    ),
    found: Type.Optional(
      Type.Object(HistoryDate.properties, {
        description: "When people found it. If this is left out, nobody knows of it.",
      }),
    ),
    finding: Type.Optional(Type.String({ description: "The event in which it was found." })),
  },
  {
    title: "Ancient site",
    description: "A place that is older than the simulation. It has a name once it was found.",
  },
);
export type AncientSite = Type.Static<typeof AncientSite>;

export const Magic = Type.Object(
  {
    id: Id,
    source: Type.String({ description: "Its id in the deep history file." }),
    peoples: Links("Who can use it. If it is empty, anybody could learn it."),
    powers: Links("The gods that it comes from."),
    sites: Links("The ancient sites where it is strong."),
    resources: Links("Materials that hold it."),
  },
  { title: "Magic", description: "A source of magic." },
);
export type Magic = Type.Static<typeof Magic>;

export const Tale = Type.Object(
  {
    id: Id,
    about: Type.String({
      description: "The event, god, ancient site, ancient object or source of magic.",
    }),
    kind: Type.Enum(["event", "arrival", "power", "site", "object", "magic"]),
    title: Type.Optional(Type.String({ description: "What an event is called." })),
    truth: Type.String({
      description: "What is true. An id in braces stands for the name of that thing.",
    }),
    secret: Type.Boolean({
      description: "Whether nobody in the world knows the truth. Content must then not tell it.",
    }),
    myths: Type.Array(Type.Object({ people: Type.String(), text: Type.String() }), {
      description: "What a people tells about it, which can be wrong.",
    }),
  },
  {
    title: "Tale",
    description: "What is true about something ancient, and what people say about it.",
  },
);
export type Tale = Type.Static<typeof Tale>;
