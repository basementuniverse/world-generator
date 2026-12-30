import Type from "typebox";
import { Id, OpenList, Point } from "./common.ts";
import { Alignment, cultureWays, Traits } from "./ruleset.ts";

export const HistoryDate = Type.Object({
  year: Type.Integer({ description: "Year 0 is the start of the simulation." }),
  day: Type.Integer({ minimum: 0, description: "Day 0 is the spring equinox." }),
});
export type HistoryDate = Type.Static<typeof HistoryDate>;

/** Where something is, without its exact position in a settlement. */
export const Spot = Type.Object({
  x: Point.properties.x,
  y: Point.properties.y,
  region: Type.Optional(Type.String()),
  settlement: Type.Optional(Type.String({ description: "The settlement that was there then." })),
  site: Type.Optional(
    Type.String({ description: "The site that it is in. The position is then exact." }),
  ),
});

/** Something that happened. Later parts of the generator are derived from these. */
export const HistoryEvent = Type.Object(
  {
    id: Id,
    type: Type.String({
      description:
        "`arrival`, `failed-harvest`, `famine`, `founding`, `discovery`, `construction`, `invention`, `adoption`, `loss`, `abandonment`, `realm-founding`, `joining`, `capital-move`, `realm-end`, `birth`, `death`, `marriage`, `appointment`, `succession`, `split`, `collapse`, `union`, `border-dispute`, `alliance`, `alliance-end`, `tribute`, `tribute-refused`, `tribute-end`, `war`, `war-joined`, `alliance-broken`, `turn-of-fortune`, `battle`, `siege`, `heroic-deed`, `conquest`, `plunder`, `peace`, `making`, `inheritance`, `capture`, `artifact-loss`, `burial`, `tomb-building`, `monument-building`, `shrine-building`, `mine-opening`, `road-loss`, `haunting`, `lair`, `quarrel`, `crime`, `secret`, `organisation-founding`, `writing`, `renaming`, `prophecy`, `schism`, `conversion`, `persecution`, `religion-end`, `culture-split`, `culture-mixing`, `culture-change`, `culture-end`, `ancient`, `ancient-site-found`, `disaster`, `epidemic`, `forest-cleared`, `forest-return`, `mine-exhausted`, `new-vein` or `special`. More will be added.",
    }),
    scope: Type.Enum(["world", "local"], {
      description: "Local events are small ones that never changed the wider history.",
    }),
    date: HistoryDate,
    place: Type.Object({
      x: Point.properties.x,
      y: Point.properties.y,
      region: Type.Optional(Type.String({ description: "The region that it happened in." })),
      settlement: Type.Optional(Type.String()),
      site: Type.Optional(Type.String()),
    }),
    participants: Type.Array(
      Type.Object({
        id: Type.String({ description: "A named thing, such as a settlement." }),
        role: Type.String(),
      }),
    ),
    peoples: Type.Array(Type.String(), {
      description: "The peoples who took part, as named in the ruleset. The main one comes first.",
    }),
    causes: Type.Array(Id, { description: "Earlier events that led to this one." }),
    outcome: Type.Record(Type.String(), Type.Union([Type.Number(), Type.String()]), {
      description: "What came of it, such as the number of deaths.",
    }),
    significance: Type.Number({
      minimum: 0,
      maximum: 1,
      description: "How much it mattered to the world.",
    }),
    nudges: Type.Array(Type.String(), {
      description: "Rules in the ruleset that pushed the simulation toward this event.",
    }),
  },
  { title: "Event" },
);
export type HistoryEvent = Type.Static<typeof HistoryEvent>;

export const Mine = Type.Object(
  {
    id: Id,
    deposit: Type.String(),
    resource: Type.String({ description: "The name of the resource in the ruleset." }),
    x: Point.properties.x,
    y: Point.properties.y,
    region: Type.Optional(Type.String()),
    discovery: Type.String({ description: "The event in which the deposit was found." }),
    opened: Type.Integer({ description: "The first year in which people sold what they dug." }),
    settlements: Type.Array(Type.String(), {
      description: "The settlements whose people worked it, in order.",
    }),
    left: Type.Integer({
      minimum: 0,
      maximum: 100,
      description: "How much is left of what people know how to reach, in percent.",
    }),
    exhausted: Type.Array(
      Type.Object({
        from: HistoryDate,
        event: Type.String({ description: "The event in which it ran out." }),
        to: Type.Optional(HistoryDate),
        reopening: Type.Optional(
          Type.String({ description: "The event in which people found more of it." }),
        ),
      }),
      { description: "When there was nothing left to dig." },
    ),
  },
  { title: "Mine", description: "A deposit that people dug, and sold." },
);
export type Mine = Type.Static<typeof Mine>;

export const Culture = Type.Object(
  {
    id: Id,
    people: Type.String({ description: "The people who had it first, as named in the ruleset." }),
    root: Type.String({
      description: "The starting culture in the ruleset that it comes from. For a mixed one, it is that of its first parent.",
    }),
    parents: Type.Array(Type.String(), {
      description:
        "The cultures that it grew out of. A starting culture has none, one that parted from another has one, and a mixed one has two.",
    }),
    began: HistoryDate,
    beginning: Type.String({ description: "The event in which it began." }),
    region: Type.String({ description: "The region where it began." }),
    ended: Type.Optional(HistoryDate),
    ending: Type.Optional(
      Type.String({ description: "The event in which the last of its people took up other ways." }),
    ),
    ...cultureWays,
    changes: Type.Array(Type.String(), {
      description:
        "What sets it apart from its first parent: the names of values, and `style`, `graves` or the kinds of customs. The largest change comes first.",
    }),
    sizes: Type.Array(
      Type.Object({
        year: Type.Integer(),
        people: Type.Integer({ minimum: 0 }),
        settlements: Type.Integer({ minimum: 0 }),
      }),
      { description: "How many people had it at the start of every saved year." },
    ),
  },
  {
    title: "Culture",
    description:
      "A way of life. It never changes by itself, because a group whose ways change becomes a culture of its own.",
  },
);
export type Culture = Type.Static<typeof Culture>;

export const Power = Type.Object(
  {
    id: Id,
    kind: Type.String({ description: "The god in the ruleset that it is." }),
    alignment: Alignment,
    religion: Type.Optional(
      Type.String({
        description: "The religion that worshipped it first. It is left out if nobody has.",
      }),
    ),
    interests: Type.Optional(
      Type.Array(Type.String(), { description: "What it wants, from the deep history." }),
    ),
    relations: Type.Optional(
      Type.Array(
        Type.Object({
          power: Type.String(),
          kind: Type.String({ description: "What the other is to it, such as `enemy`." }),
        }),
      ),
    ),
  },
  {
    title: "Power",
    description: "A god that somebody worships, or that the deep history tells of. Without a deep history, whether it exists is not known to anybody.",
  },
);
export type Power = Type.Static<typeof Power>;

export const Religion = Type.Object(
  {
    id: Id,
    people: Type.String({ description: "The people who had it first, as named in the ruleset." }),
    power: Type.String({ description: "The god that it worships above all others." }),
    parents: Type.Array(Type.String(), {
      maxItems: 1,
      description: "The religion that it parted from, if it did.",
    }),
    founder: Type.Optional(
      Type.String({ description: "The person who began it. Nobody knows who began the oldest." }),
    ),
    began: HistoryDate,
    beginning: Type.String({ description: "The event in which it began." }),
    region: Type.String({ description: "The region where it began." }),
    holy: Type.Optional(
      Type.String({ description: "The settlement where it began, which is sacred to it." }),
    ),
    ended: Type.Optional(HistoryDate),
    ending: Type.Optional(
      Type.String({ description: "The event in which it lost the last who believed in it." }),
    ),
    tenets: Type.Array(Type.String(), {
      description: "What it teaches, with one of each kind of tenet in the ruleset.",
    }),
    alignment: Alignment,
    changes: Type.Array(Type.String(), {
      description: "The kinds of tenets that set it apart from the religion that it parted from.",
    }),
    sizes: Type.Array(
      Type.Object({
        year: Type.Integer(),
        people: Type.Integer({ minimum: 0 }),
        settlements: Type.Integer({ minimum: 0 }),
      }),
      { description: "How many people had it at the start of every saved year." },
    ),
  },
  {
    title: "Religion",
    description: "What people believe. It never changes by itself, but parts of it can go their own way.",
  },
);
export type Religion = Type.Static<typeof Religion>;

export const Settlement = Type.Object(
  {
    id: Id,
    x: Point.properties.x,
    y: Point.properties.y,
    height: Type.Number({ description: "Metres above the sea." }),
    region: Type.String({ description: "The region that it is in." }),
    place: Type.Optional(
      Type.String({ description: "The natural place that it was built at, such as a harbour." }),
    ),
    founded: HistoryDate,
    founding: Type.String({ description: "The event in which it was founded." }),
    owners: Type.Array(
      Type.Object({
        realm: Type.Optional(
          Type.String({ description: "The realm, or nothing while it was independent." }),
        ),
        from: HistoryDate,
        event: Type.String({ description: "The event that brought it about." }),
      }),
      { minItems: 1, description: "Who ruled it, in order. The last one is the latest." },
    ),
    cultures: Type.Array(
      Type.Object({
        culture: Type.String(),
        from: HistoryDate,
        event: Type.String({ description: "The event that brought it about." }),
      }),
      { minItems: 1, description: "Whose ways it followed, in order. The last one is the latest." },
    ),
    religions: Type.Array(
      Type.Object({
        religion: Type.String(),
        from: HistoryDate,
        event: Type.String({ description: "The event that brought it about." }),
      }),
      { minItems: 1, description: "What most people there believed, in order." },
    ),
    abandoned: Type.Optional(HistoryDate),
    abandonment: Type.Optional(
      Type.String({ description: "The event in which it was abandoned. It is a ruin since then." }),
    ),
    previous: Type.Optional(
      Type.String({ description: "The ruined settlement that this one was built on." }),
    ),
    peoples: Type.Record(Type.String(), Type.Integer({ minimum: 0 }), {
      description: "How many of each people lived in it at the end of the history.",
    }),
    character: Type.Array(OpenList(["port", "crossroads", "mining"]), {
      description:
        "What it lived from at the end, or when it was abandoned: ships, travellers or mines. Many settlements have none of these. It is worked out from trade, and never decides anything.",
    }),
    buildings: Type.Array(
      Type.Object({
        kind: Type.String({ description: "The name of the building in the ruleset." }),
        built: HistoryDate,
        construction: Type.String({ description: "The event in which it was built." }),
        style: Type.String({ description: "The way in which it was built, as in the ruleset." }),
        material: Type.String({ description: "The resource that it is mainly made of." }),
        religion: Type.Optional(
          Type.String({ description: "The religion that it was built for, if it is sacred." }),
        ),
        from: Type.Optional(
          Type.String({
            description:
              "The settlement that supplied the material. If this is left out, it came from the land around.",
          }),
        ),
        damaged: Type.Optional(
          Type.Array(
            Type.Object({
              date: HistoryDate,
              event: Type.String({ description: "The disaster that did it." }),
            }),
            { description: "When it was damaged, and then repaired." },
          ),
        ),
      }),
      { description: "What was built, in order." },
    ),
    purposes: Type.Optional(
      Type.Array(
        Type.Object({
          purpose: Type.String({ description: "As named in the ruleset, such as `fortress`." }),
          from: HistoryDate,
          event: Type.String({ description: "The special event that gave it this purpose." }),
        }),
        { minItems: 1, description: "What it was for, in order, if a special event decided that." },
      ),
    ),
    trade: Type.Array(
      Type.Object({
        good: Type.String({ description: "A resource in the ruleset, or `food`." }),
        direction: Type.Enum(["bought", "sold"]),
        with: Type.String({ description: "The other settlement." }),
        loads: Type.Integer({ minimum: 1, description: "Loads in the last year." }),
      }),
      { description: "What it bought and sold in the last year. It is empty for a ruin." },
    ),
    peak: Type.Object(
      { year: Type.Integer(), population: Type.Integer({ minimum: 0 }) },
      { description: "When it was largest." },
    ),
    populations: Type.Array(
      Type.Object({ year: Type.Integer(), population: Type.Integer({ minimum: 0 }) }),
      {
        minItems: 1,
        description:
          "People in it when it was founded, and at the start of every saved year until it was abandoned. Those who live on the land around it are only on the maps.",
      },
    ),
  },
  { title: "Settlement" },
);
export type Settlement = Type.Static<typeof Settlement>;

export const Realm = Type.Object(
  {
    id: Id,
    people: Type.String({ description: "The people who founded it, as named in the ruleset." }),
    culture: Type.String({ description: "The culture of its first capital when it was founded." }),
    founded: HistoryDate,
    founding: Type.String({ description: "The event in which it was founded." }),
    ended: Type.Optional(HistoryDate),
    ending: Type.Optional(Type.String({ description: "The event in which it ended." })),
    parent: Type.Optional(Type.String({ description: "The realm that it broke away from." })),
    alignment: Type.Optional({
      ...Alignment,
      description:
        "Where it is on each axis of the ruleset, from the religions of its people and the character of its ruler, in the last saved year.",
    }),
    succession: Type.String({
      description: "How it finds its next ruler, as in the ruleset.",
    }),
    rulers: Type.Array(
      Type.Object({
        person: Type.String(),
        from: HistoryDate,
        event: Type.String({ description: "The event that brought them to power." }),
        to: Type.Optional(HistoryDate),
      }),
      { minItems: 1, description: "Everyone who ruled it, in order." },
    ),
    capitals: Type.Array(
      Type.Object({ settlement: Type.String(), from: HistoryDate, event: Type.String() }),
      { minItems: 1, description: "Where it was ruled from, in order." },
    ),
    settlements: Type.Array(Type.String(), {
      description: "Its settlements at the end of the history. It is empty for one that ended.",
    }),
    sizes: Type.Array(
      Type.Object({
        year: Type.Integer(),
        settlements: Type.Integer({ minimum: 0 }),
        area: Type.Number({ minimum: 0, description: "Square km of land." }),
        people: Type.Integer({
          minimum: 0,
          description: "Everyone who lived in it, on the land and in settlements.",
        }),
        unity: Type.Integer({
          minimum: 0,
          maximum: 100,
          description:
            "How well it held together, in %. Wars that are won add to it, and it fades over the generations. A united realm can hold more land, and a large one that is divided can collapse.",
        }),
      }),
      { description: "How large it was at the start of every saved year." },
    ),
  },
  { title: "Realm" },
);
export type Realm = Type.Static<typeof Realm>;

export const Person = Type.Object(
  {
    id: Id,
    people: Type.String({ description: "As named in the ruleset." }),
    culture: Type.String({ description: "The culture that they grew up in." }),
    religion: Type.String({ description: "The religion that they grew up in." }),
    sex: Type.Enum(["female", "male"]),
    family: Type.String({
      description: "Shared by those who descend from the same founder. It has a name of its own.",
    }),
    parents: Type.Array(Type.String(), {
      description: "Those who have a record. The one whose family they belong to comes first. For most people, nobody knows who they were.",
    }),
    traits: Type.Object(Traits.properties, {
      description: "What they were like, from 0 to 1, where 0.5 is usual. It decided what they did.",
    }),
    manner: Type.Object(
      { ruling: Type.Optional(Type.String()), fighting: Type.Optional(Type.String()) },
      { description: "How they ruled and fought, as named in the ruleset, if they ever did." },
    ),
    spouses: Type.Array(
      Type.Object({
        person: Type.String(),
        from: HistoryDate,
        event: Type.Optional(Type.String({ description: "Left out if it was before year 0." })),
      }),
      { description: "Those they married, in order. A marriage lasts until one of them dies." },
    ),
    offices: Type.Array(
      Type.Object({
        office: OpenList(["ruler", "general"]),
        realm: Type.String(),
        from: HistoryDate,
        to: Type.Optional(HistoryDate),
        event: Type.String({ description: "The event that brought them to it." }),
      }),
    ),
    born: Type.Object(HistoryDate.properties, {
      description: "It can be before year 0. There is no event for that.",
    }),
    birth: Type.Optional(Type.String({ description: "The event in which they were born." })),
    died: Type.Optional(HistoryDate),
    death: Type.Optional(Type.String({ description: "The event in which they died." })),
    undying: Type.Optional(
      Type.Object(
        { from: HistoryDate, event: Type.String() },
        { description: "When they died and came back, and the special event. Since then, age, illness and wounds do not kill them." },
      ),
    ),
    burial: Type.Optional(
      Type.Object(
        { ...Spot.properties, event: Type.String() },
        { description: "Where they are buried. It is only known for rulers, generals, heroes and those who owned an artifact." },
      ),
    ),
  },
  {
    title: "Person",
    description: "Someone who mattered to the history, or a close relative. Most people have none.",
  },
);
export type Person = Type.Static<typeof Person>;

export const Artifact = Type.Object(
  {
    id: Id,
    kind: Type.String({ description: "As named in the ruleset, such as `sword`." }),
    purpose: Type.String({ description: "What it is for, as in the ruleset." }),
    people: Type.String({ description: "The people of its maker." }),
    culture: Type.String({ description: "The culture whose way of making things it shows." }),
    made: HistoryDate,
    making: Type.String({ description: "The event in which it was made, whose cause is why." }),
    maker: Type.String({ description: "The person who made it." }),
    settlement: Type.String({ description: "Where it was made." }),
    materials: Type.Array(
      Type.Object({
        resource: Type.String(),
        from: Type.Optional(
          Type.String({
            description: "The settlement that supplied it. If this is left out, it came from nearby.",
          }),
        ),
      }),
      { minItems: 1 },
    ),
    mark: Type.Optional(
      Type.Object(
        {
          kind: Type.String({ description: "As named in the ruleset, which also describes it." }),
          names: Type.Optional(
            Type.String({ description: "Whoever is named in it, if it is an inscription." }),
          ),
        },
        { description: "What sets it apart from others of its kind, so that people know it by sight." },
      ),
    ),
    owners: Type.Array(
      Type.Object({
        person: Type.String(),
        from: HistoryDate,
        how: OpenList(["made", "inherited", "returned", "captured"], {
          description:
            "`made` is for the one it was made for, and `returned` is a ruler who got it back from someone without an heir.",
        }),
        event: Type.String({ description: "The event in which they got it." }),
      }),
      { minItems: 1, description: "Everyone who owned it, in order." },
    ),
    whereabouts: Type.Object(
      {
        state: Type.Enum(["owned", "buried", "lost"], {
          description: "`owned` is by the last of its owners.",
        }),
        since: HistoryDate,
        event: Type.String({ description: "The event that brought it about." }),
        person: Type.Optional(
          Type.String({ description: "Whose grave it is in, if it is buried." }),
        ),
        place: Type.Optional(
          Type.Object(Spot.properties, {
            description: "Where it is buried, or where it was lost.",
          }),
        ),
      },
      { description: "Where it is at the end of the history." },
    ),
  },
  { title: "Artifact", description: "Something made for someone important, which has a name." },
);
export type Artifact = Type.Static<typeof Artifact>;

const grievanceReasons = [
  "border",
  "rebellion",
  "misrule",
  "tribute",
  "refused-tribute",
  "passed-over",
  "invasion",
  "betrayal",
  "conquest",
  "plunder",
  "destruction",
  "persecution",
  "schism",
] as const;

export const Treaty = Type.Object(
  {
    id: Id,
    kind: OpenList(["alliance", "tribute"], {
      description: "Allies help each other. With tribute, the first realm pays the second.",
    }),
    between: Type.Array(Type.String(), {
      minItems: 2,
      maxItems: 2,
      description: "The two realms.",
    }),
    from: HistoryDate,
    event: Type.String({ description: "The event in which it was agreed." }),
    to: Type.Optional(HistoryDate),
    ending: Type.Optional(Type.String({ description: "The event that ended it." })),
  },
  { title: "Treaty" },
);
export type Treaty = Type.Static<typeof Treaty>;

export const Grievance = Type.Object(
  {
    id: Id,
    holder: Type.String({ description: "The realm that was wronged, or thinks so." }),
    against: Type.String({ description: "The realm that it blames." }),
    reason: OpenList(
      [...grievanceReasons],
      {
        description:
          "`invasion` is an attack, `betrayal` is an ally who attacked or did not come to help, `misrule` is why a new realm broke away, `persecution` is bad treatment of those who share its religion, `schism` is a religion that split, and `passed-over` is a ruler who was next in line for the other realm.",
      },
    ),
    event: Type.String({ description: "The event that it is about." }),
    strength: Type.Number({ minimum: 0, description: "How strongly it was felt at first." }),
    left: Type.Number({
      minimum: 0,
      description: "How strongly it is still felt at the end of the history. 0 is forgotten.",
    }),
  },
  { title: "Grievance", description: "A wrong that a realm remembers, often for generations." },
);
export type Grievance = Type.Static<typeof Grievance>;

const Member = Type.Object({
  realm: Type.String(),
  from: HistoryDate,
  event: Type.String({ description: "The event that brought it into the war." }),
});

export const War = Type.Object(
  {
    id: Id,
    reason: OpenList([...grievanceReasons, "riches", "hunger"], {
      description:
        "What it was mainly about: a grievance, as in `legacy/grievances.ndjson`, `riches` in the ground of the other realm, or `hunger` at home.",
    }),
    began: HistoryDate,
    beginning: Type.String({ description: "The event that began it, which has its causes." }),
    attackers: Type.Array(Member, {
      minItems: 1,
      description: "The realm that began it, and then those that came to its aid.",
    }),
    defenders: Type.Array(Member, {
      minItems: 1,
      description: "The realm that was attacked, and then those that came to its aid.",
    }),
    ended: Type.Optional(HistoryDate),
    ending: Type.Optional(
      Type.String({ description: "The peace, or the end of the last realm that it was about." }),
    ),
    winner: Type.Optional(Type.Enum(["attackers", "defenders", "nobody"])),
    battles: Type.Integer({ minimum: 0, description: "Battles and sieges." }),
    lost: Type.Object(
      { attackers: Type.Integer({ minimum: 0 }), defenders: Type.Integer({ minimum: 0 }) },
      { description: "Soldiers who died." },
    ),
  },
  { title: "War" },
);
export type War = Type.Static<typeof War>;

/** A direct connection between two settlements. Goods that go farther use several of them. */
export const TradeLeg = Type.Object(
  {
    id: Id,
    between: Type.Array(Type.String(), {
      minItems: 2,
      maxItems: 2,
      description: "The two settlements.",
    }),
    distance: Type.Object(
      { land: Type.Number(), river: Type.Number(), sea: Type.Number() },
      { description: "Km travelled on land, on rivers and at sea." },
    ),
    points: Type.Array(Point, {
      minItems: 2,
      description: "The way from the first settlement to the second, as it was last used.",
    }),
    traffic: Type.Array(
      Type.Object({
        year: Type.Integer(),
        goods: Type.Record(Type.String(), Type.Integer({ minimum: 1 })),
      }),
      {
        minItems: 1,
        description:
          "Loads carried each year in both directions, by good, as an average over the time since the saved year before. Years without traffic are left out.",
      },
    ),
  },
  { title: "Trade route" },
);
export type TradeLeg = Type.Static<typeof TradeLeg>;

export const Road = Type.Object(
  {
    id: Id,
    quality: Type.Enum(["track", "road"], {
      description: "The best that it ever was. A road has bridges, and a track may not.",
    }),
    built: Type.Integer({ description: "The year in which it first became a track." }),
    abandoned: Type.Optional(
      Type.Integer({ description: "The year in which it was lost, if it was not used any more." }),
    ),
    traffic: Type.Integer({
      minimum: 0,
      description: "Loads and travellers a year at the end of the history.",
    }),
    points: Type.Array(Point, { minItems: 2 }),
  },
  {
    title: "Road",
    description:
      "Something built on the ground. It ends where it meets other roads, or where its history differs.",
  },
);
export type Road = Type.Static<typeof Road>;
