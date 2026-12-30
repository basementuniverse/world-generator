import Type from "typebox";
import { Id, OpenList, Point } from "./common.ts";
import { HistoryDate } from "./history.ts";
import { Closure, featurePlaces, featureSizes, sitePurposes, TrapKind } from "./ruleset.ts";

/** Something that is true in the world, which content can be required to say. */
export const Fact = Type.Object(
  {
    id: Id,
    about: Type.String({ description: "The person or other record that it is about." }),
    kind: Type.String({ description: "What it says about them, such as `fighting`." }),
    value: Type.String({
      description: "For `fighting`, it is the way that they fought, as named in the ruleset. For `remembered`, it is a `victory` or `defeat` in the battle that `with` names, or the `weapon` that it names. For `mark`, it is the mark of an artifact, and for `place` whether it is `lost` or `buried` at the site that `with` names. For `hiding`, it is the kind of the hidden feature that `with` names, where somebody is. For `deaths`, `people` and `count`, it is a number. For all others, it is what the event or record says.",
    }),
    with: Type.Optional(
      Type.String({
        description: "What else it is about, such as a battle, an artifact, a person or a site.",
      }),
    ),
    events: Type.Array(Id, { description: "Where it showed, as far as this source knows." }),
  },
  { description: "Something that is true, and that others can know, write down or get wrong." },
);
export type Fact = Type.Static<typeof Fact>;

const { about: _about, kind: _kind, value: _value, with: _with } = Fact.properties;

/** Something that an account says, although it is not true. */
export const Claim = Type.Object(
  { about: _about, kind: _kind, value: _value, with: _with },
  { description: "Something that is said, but is not true. It is written like a fact." },
);
export type Claim = Type.Static<typeof Claim>;

const Because = OpenList(["loyalty", "pride", "fear", "hearsay"], {
  description:
    "Why: `loyalty` to its side, `pride` that makes something look better, `fear` that makes it look worse, or `hearsay` that nobody checked.",
});

/** The kinds of account that somebody wrote or made, and that people only tell. */
export const accountKinds = ["book", "life", "inscription", "mural", "rumour", "legend"] as const;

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

export const compass = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"] as const;
const Direction = (description: string) => Type.Enum([...compass], { description });

/** What the land around a place is like, as far as the maps of the bundle can tell. */
export const Ground = Type.Object(
  {
    slope: Type.Number({
      minimum: 0,
      description:
        "Metres that the ground rises or falls over 100 metres, on average within about 2 km. The place itself can be levelled.",
    }),
    falls: Type.Optional(
      Direction("The way downhill. If this is left out, the land is as good as level."),
    ),
    faces: Direction("The way that its entrance or front faces."),
    water: Type.Optional(
      Type.Object(
        {
          kind: Type.Enum(["river", "lake", "sea"]),
          id: Type.Optional(Type.String({ description: "The river, lake or sea." })),
          distance: Type.Integer({ minimum: 0, description: "Metres." }),
          towards: Type.Optional(
            Direction(
              "Where it is, as seen from the place. If this is left out, the place is right on it.",
            ),
          ),
        },
        { description: "The nearest water. If this is left out, there is none within 15 km." },
      ),
    ),
  },
  { description: "The land around it. Finer ground is up to each game." },
);
export type Ground = Type.Static<typeof Ground>;

export const Lair = Type.Object(
  {
    kind: Type.String({ description: "Who lives there, as named in the ruleset, such as `bandits`." }),
    sort: OpenList(["people", "beast", "monster"]),
    since: HistoryDate,
    event: Type.String({ description: "The event in which they came, whose causes say why." }),
    until: Type.Optional({
      ...HistoryDate,
      description: "When they were gone again, because people came back to the place.",
    }),
    count: Type.Integer({ minimum: 1, description: "How many there are." }),
    strength: { ...Strength, description: "How dangerous one of them is. 1 is the most." },
  },
  { description: "Those who moved in after others had left." },
);
export type Lair = Type.Static<typeof Lair>;

export const Site = Type.Object(
  {
    id: Id,
    kind: Type.String({ description: "As named in the ruleset, such as `barrow`." }),
    purpose: OpenList([...sitePurposes], {
      description:
        "What it is: a `tomb`, the `ruin` of a settlement, a `battlefield`, a `monument` or `shrine` that people built to remember something, a `mine`, a place on an `old-road` that nobody uses any more, or a `lair` in the wild.",
    }),
    of: Type.Optional(
      Type.String({
        description:
          "What it is about: the settlement of a `ruin`, the war of a `battlefield`, the record of a `mine`, the person, war or settlement that a `monument` is for, or the god of a `shrine`.",
      }),
    ),
    x: Point.properties.x,
    y: Point.properties.y,
    height: Type.Number({ description: "Metres above the sea." }),
    region: Type.String({ description: "The region that it is in." }),
    ground: Ground,
    settlement: Type.Optional(
      Type.String({
        description:
          "The settlement that it belongs to or is near, if there was one. For a ruin, it is the one that was there.",
      }),
    ),
    built: {
      ...HistoryDate,
      description: "When it was built, or became what it is, such as the day of the battle.",
    },
    building: Type.String({ description: "The event in which that happened." }),
    ended: Type.Optional({
      ...HistoryDate,
      description:
        "When it was gone, because people built on a ruin or used an old road again. Nothing is left to find there.",
    }),
    people: Type.String({
      description: "The people of those who built it, of whoever is buried there, or of those who named it.",
    }),
    culture: Type.String({
      description:
        "The culture whose way of building it shows. If nobody built it, it is that of the people who named it.",
    }),
    religion: Type.Optional(
      Type.String({
        description: "The religion of the one who is buried there, or of those who built it.",
      }),
    ),
    style: Type.Optional(
      Type.String({
        description:
          "The way in which it was built, as in the ruleset. If this is left out, nobody built it.",
      }),
    ),
    person: Type.Optional(Type.String({ description: "Who is buried there, in a tomb." })),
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
        added: Type.Optional({
          ...HistoryDate,
          description: "When somebody added it later, because of a local story.",
        }),
        holds: Type.Array(Type.String(), {
          description:
            "The person who lies there, and the artifacts that are with them. On a battlefield, artifacts that were lost there.",
        }),
        place: Type.Enum([...featurePlaces], {
          description:
            "`open` stands in the open, `way` is on the way to the grave or to the innermost place, `side` is a dead end beside it, and `inside` is a thing that stands in a room.",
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
    lair: Type.Optional(Lair),
    legend: Type.Optional(
      Type.Object(
        {
          since: HistoryDate,
          event: Type.String({ description: "What made it famous." }),
        },
        { description: "For the few places that everybody has heard of." },
      ),
    ),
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
    kind: OpenList([...accountKinds], { description: "A `book` is about a war, and a `life` about someone who haunts their tomb. An `inscription` or a `mural` is part of a site. People tell each other a `rumour`, which few have heard, and a `legend`, which everybody has." }),
    about: Type.String({ description: "The war, person, settlement, god, site or artifact that it is about." }),
    written: { ...HistoryDate, description: "When it was written, made or first told." },
    writing: Type.Optional(Type.String({ description: "The event in which it was written or made. If this is left out, people only tell it." })),
    author: Type.Optional(Type.String({ description: "The organisation that wrote it. Only a `book` or a `life` has one." })),
    people: Type.String({ description: "The people whose way of writing or telling it shows." }),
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
    errors: Type.Array(
      Type.Object({ truth: Fact, says: Claim, because: Because }),
      { description: "What it gets wrong: what is true, and what it says instead." },
    ),
    omits: Type.Array(Type.Object({ fact: Fact, because: Because }), {
      description: "What it leaves out, although it belongs to what it tells.",
    }),
    scenes: Type.Optional(
      Type.Array(
        Type.Object({
          event: Type.String({ description: "What it shows." }),
          figures: Type.Array(
            Type.Object({
              id: Type.String({ description: "A person or a god." }),
              role: Type.String({ description: "Their part in the event, such as `hero`." }),
            }),
          ),
          things: Type.Array(
            Type.Object({
              kind: Type.String({
                description:
                  "An `army` of a realm, a `settlement`, or the kind of an artifact, such as `sword`.",
              }),
              id: Type.String(),
              of: Type.Optional(Type.String({ description: "The figure who carries it." })),
            }),
          ),
        }),
        { minItems: 1, description: "Who and what can be seen on a `mural`." },
      ),
    ),
    copies: Type.Array(
      Type.Object({
        organisation: Type.Optional(Type.String({ description: "Whose library it is in." })),
        settlement: Type.Optional(
          Type.String({ description: "Where that is, or where people tell it." }),
        ),
        site: Type.Optional(Type.String({ description: "The site that it is part of." })),
        feature: Type.Optional(Type.String({ description: "Where it is in the site." })),
        lost: Type.Optional(
          Type.Object(HistoryDate.properties, {
            description: "When it was lost, together with the settlement, or when people stopped telling it.",
          }),
        ),
      }),
      { minItems: 1, description: "Where it can be found." },
    ),
  },
  { title: "Account", description: "What somebody wrote, painted or tells about something that happened. It can be wrong." },
);
export type Account = Type.Static<typeof Account>;

const Change = (description: string) =>
  Type.Object(
    { from: Type.Integer({ minimum: 0 }), to: Type.Integer({ minimum: 0 }) },
    { description },
  );

export const Story = Type.Object(
  {
    id: Id,
    kind: Type.String({ description: "As named in the ruleset, such as `rival-taverns`." }),
    settlement: Type.String({ description: "Where it is, or the settlement that it belongs to." }),
    site: Type.Optional(
      Type.String({ description: "The site where its features are, if they are not in the settlement." }),
    ),
    began: HistoryDate,
    beginning: Type.String({
      description: "The local event that began it, whose causes say why. It says what happened.",
    }),
    ended: Type.Optional({ ...HistoryDate, description: "When it was over." }),
    features: Type.Array(
      Type.Object({
        id: Id,
        kind: Type.String({ description: "What it is, such as `tavern`." }),
        role: Type.String({ description: "Its part in the story, as named in the ruleset." }),
        size: Type.Enum([...featureSizes]),
        hidden: Type.Optional(
          Type.Literal(true, { description: "Whether most people do not know that it is there." }),
        ),
        from: Type.Optional(
          Type.String({ description: "The feature that it is reached from." }),
        ),
      }),
      {
        minItems: 1,
        description: "Places that have to exist because of it. They are still there when it is over.",
      },
    ),
    groups: Type.Array(
      Type.Object({
        kind: Type.String({ description: "As named in the ruleset, such as `bandits`." }),
        feature: Type.String({ description: "The feature where they are." }),
        count: Type.Integer({ minimum: 1 }),
        strength: Strength,
        religion: Type.Optional(
          Type.String({ description: "The religion that they keep in secret." }),
        ),
        wanted: Type.Optional(
          Type.Object(
            {
              by: Type.String({ description: "The realm or the settlement that looks for them." }),
              for: Type.String({ description: "The event that says what they did." }),
            },
            { description: "Why they hide. If this is left out, nobody looks for them." },
          ),
        ),
      }),
      { description: "People who belong to it, who are gone when it is over." },
    ),
    relation: Type.Optional(
      Type.Object({
        kind: Type.String({ description: "Such as `rivalry`." }),
        between: Type.Array(Type.String(), { minItems: 2, maxItems: 2, description: "Features." }),
      }),
    ),
  },
  {
    title: "Story",
    description: "Something small that happened in one place, and never changed the wider history.",
  },
);
export type Story = Type.Static<typeof Story>;

export const Hook = Type.Object(
  {
    id: Id,
    kind: OpenList(
      [
        "haunting",
        "lair",
        "lost-artifact",
        "captured-artifact",
        "wanted",
        "hidden-faith",
        "quarrel",
        "grievance",
        "foreign-rule",
        "disputed-war",
      ],
      { description: "What is unresolved. A `disputed-war` is one that the books of both sides tell differently." },
    ),
    about: Type.String({
      description: "The site, artifact, story, grievance, settlement or war that it is about.",
    }),
    settlement: Type.String({ description: "Where somebody could first hear of it." }),
    since: HistoryDate,
    sides: Type.Array(
      Type.Object({
        who: Type.String({
          description:
            "A person, realm, settlement, religion, feature or story. For a `lair`, it is the site, for whoever lives there.",
        }),
        kind: Type.Optional(
          Type.String({ description: "Who they are, for a group in a local story." }),
        ),
        wants: OpenList([
          "safety",
          "rest",
          "to-stay",
          "its-return",
          "to-find-it",
          "to-keep-it",
          "justice",
          "to-stay-hidden",
          "one-faith",
          "to-believe",
          "to-win",
          "land",
          "amends",
          "to-forget",
          "freedom",
          "to-rule",
          "to-be-believed",
        ]),
      }),
      { minItems: 2, description: "Who is involved, and what each of them wants." },
    ),
    strength: Type.Optional({
      ...Strength,
      description: "How dangerous those who are on the other side are, if somebody could fight them.",
    }),
    open: Type.Boolean({
      description: "Whether everybody there knows what it is about. Otherwise somebody has to find it out.",
    }),
    needs: Type.Array(Fact, {
      minItems: 1,
      description:
        "What somebody has to know to do something about it, such as how one of the dead fought or where bandits hide.",
    }),
    clues: Type.Array(
      Type.Object({
        fact: Type.String({ description: "What it gives away." }),
        account: Type.Optional(
          Type.String({
            description: "The account that says it. If this is left out, anybody who lives there knows it.",
          }),
        ),
        organisation: Type.Optional(Type.String({ description: "Whose library it is in." })),
        settlement: Type.Optional(Type.String({ description: "Where it can be read or heard." })),
        site: Type.Optional(Type.String({ description: "The site that it is part of." })),
        feature: Type.Optional(Type.String({ description: "Where it is in the site." })),
      }),
      { minItems: 1, description: "Where to learn it. Every fact has at least one that can still be reached." },
    ),
  },
  { title: "Hook", description: "Something that is unresolved at the end of the history, and could become a quest." },
);
export type Hook = Type.Static<typeof Hook>;

export const Era = Type.Object(
  {
    id: Id,
    kind: OpenList(["settling", "growth", "great-power", "strife", "peace", "dying", "balance"], {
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
