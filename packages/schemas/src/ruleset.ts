import Type from "typebox";
import { Version } from "./common.ts";
import { Where } from "./where.ts";
import { deathReasons, simulatedEvents } from "./words.ts";

// Rulesets are written by people, so unknown properties are rejected, as in settings.
const strict = { additionalProperties: false };

/** The names that a ruleset gives to its own kinds of things, such as `boreal-forest`. */
const Name = Type.String({ pattern: "^[a-z0-9]+(-[a-z0-9]+)*$" });
const Share = Type.Number({ minimum: 0, maximum: 1 });
const Colour = Type.String({
  pattern: "^#[0-9a-f]{6}$",
  description: "For maps that people look at, such as `#4a7c3f`.",
});

const Range = (description: string) =>
  Type.Optional(
    Type.Object(
      { min: Type.Optional(Type.Number()), max: Type.Optional(Type.Number()) },
      { ...strict, description },
    ),
  );

const variation = Range(
  "A random value from 0 to 1 that changes gradually from place to place. It gives variety where nothing else differs.",
);

export const Rock = Type.Object(
  {
    id: Name,
    colour: Colour,
    when: Type.Optional(
      Type.Object(
        {
          youngMountains: Range("How strongly plates push the ground up today, from 0 to about 1."),
          oldMountains: Range("The same for ranges that wore down long ago."),
          rift: Range("How strongly plates pull apart, from 0 to about 1."),
          height: Range("Metres above the sea."),
          variation,
        },
        { ...strict, description: "Every condition given here must hold." },
      ),
    ),
  },
  strict,
);
export type Rock = Type.Static<typeof Rock>;

export const Biome = Type.Object(
  {
    id: Name,
    colour: Colour,
    on: Type.Optional(
      Type.Enum(["land", "lake", "sea"], { description: "Where it occurs. The default is land." }),
    ),
    when: Type.Optional(
      Type.Object(
        {
          temperature: Range("Average over the year, in °C."),
          warmest: Range("Average in the middle of summer, in °C."),
          coldest: Range("Average in the middle of winter, in °C."),
          rainfall: Range("Millimetres a year."),
          wetness: Range(
            "Rainfall as a multiple of what could evaporate. Deserts are below about 0.2, and forests are usually above 0.7.",
          ),
          height: Range("Metres above the sea. Below 0, it is the depth of the sea."),
          slope: Range("Metres of climb for each metre along."),
          variation,
        },
        { ...strict, description: "Every condition given here must hold." },
      ),
    ),
    soil: Type.Number({
      minimum: 0,
      maximum: 1,
      description:
        "How well crops grow on flat ground here. Rivers improve it, unless it is 0, when nothing can grow.",
    }),
    area: Type.Optional(
      Type.String({
        pattern: "^[a-z]+(-[a-z]+)*$",
        description:
          "What a large stretch of it is called, such as `forest`. Neighbouring biomes with the same name form one area.",
      }),
    ),
    trees: Type.Optional({
      ...Share,
      description:
        "Share of the ground that is under trees before anybody clears it. Leave it out if there are none.",
    }),
    travel: Type.Number({
      minimum: 0.1,
      maximum: 100,
      description: "Effort of crossing it on foot, or by boat on water. Open, dry ground is 1.",
    }),
  },
  strict,
);
export type Biome = Type.Static<typeof Biome>;

const Trade = Type.Object(
  {
    need: Type.Object(
      { land: Type.Number({ minimum: 0 }), settlements: Type.Number({ minimum: 0 }) },
      {
        ...strict,
        description:
          "Loads that 1,000 people want each year, for those on the land and those in settlements.",
      },
    ),
    output: Type.Number({
      exclusiveMinimum: 0,
      description:
        "Loads a year from a typical deposit, or from each square km that is covered by it.",
    }),
    labour: Type.Number({ minimum: 0, description: "Workers needed for each load a year." }),
    lasts: Type.Optional(
      Type.Number({
        exclusiveMinimum: 0,
        description:
          "Years until a deposit is empty, if all that it gives is sold. Leave it out if it never runs out.",
      }),
    ),
    carry: Type.Number({
      exclusiveMinimum: 0,
      description:
        "Farthest that it is worth carrying, in km of easy travel. Ships and roads make travel easier.",
    }),
  },
  { ...strict, description: "Leave this out for a resource that is not traded yet." },
);

const resource = {
  id: Name,
  colour: Colour,
  uses: Type.Array(Name, {
    minItems: 1,
    description: "What it is good for, such as `tools`, `fuel`, `building` `luxury` or `war`. Realms fight over anything good for `weapons` or `money`.",
  }),
  knowledge: Type.Optional({
    ...Name,
    description: "What people must know to dig it, or to build with it. Those who do not know it buy little of it.",
  }),
  trade: Type.Optional(Trade),
  regions: Type.Number({
    exclusiveMinimum: 0,
    maximum: 1,
    description:
      "Share of the suitable places that have it, gathered into regions. Low values make it something to trade.",
  }),
};

export const DepositResource = Type.Object(
  {
    ...resource,
    kind: Type.Literal("deposit"),
    rocks: Type.Array(Name, { minItems: 1, description: "The rocks that it is found in." }),
    density: Type.Number({
      exclusiveMinimum: 0,
      description: "Deposits for each 100,000 square km of land. Every world has at least one.",
    }),
  },
  { ...strict, description: "Found in particular spots, where it can be mined." },
);
export type DepositResource = Type.Static<typeof DepositResource>;

export const CoverResource = Type.Object(
  {
    ...resource,
    kind: Type.Literal("cover"),
    biomes: Type.Optional(
      Type.Record(Name, Share, { description: "How much of it each biome has, from 0 to 1." }),
    ),
    rocks: Type.Optional(
      Type.Record(Name, Share, { description: "How much of it each rock has, from 0 to 1." }),
    ),
    needsForest: Type.Optional(
      Type.Literal(true, { description: "Whether there is less of it where the trees are cleared." }),
    ),
    regrows: Type.Boolean({ description: "Whether it comes back after it is used." }),
    feeds: Type.Optional(
      Type.Number({
        minimum: 0,
        description:
          "People that each square km of it feeds, for those who live beside it. It does not depend on harvests.",
      }),
    ),
  },
  {
    ...strict,
    description:
      "Spread over the land or sea, such as timber, fish or building stone. If it has both biomes and rocks, a place needs both.",
  },
);
export type CoverResource = Type.Static<typeof CoverResource>;

export type Resource = DepositResource | CoverResource;

const AtLeast = (description: string) =>
  Type.Optional(Type.Number({ exclusiveMinimum: 0, description }));

export const Building = Type.Object(
  {
    id: Name,
    when: Type.Object(
      {
        people: AtLeast("People in the settlement."),
        loads: AtLeast("Loads of goods that pass through it in a year."),
        shipped: AtLeast("Loads that are moved to or from ships there in a year."),
        mining: AtLeast("People there who live from mines."),
        roads: AtLeast("Tracks and roads that meet there."),
      },
      { ...strict, description: "What a settlement needs before it builds one, at least." },
    ),
    material: Type.String({
      description:
        "The use that its main material must have, such as `building`. It can be any resource with this use that is found nearby, or that the settlement buys.",
    }),
    sacred: Type.Optional(
      Type.Literal(true, {
        description: "Whether it belongs to the religion that the settlement follows.",
      }),
    ),
    special: Type.Optional(
      Type.Literal(true, {
        description: "Whether it is only built in a special event. Nothing else is needed then.",
      }),
    ),
    defence: AtLeast(
      "How much stronger it makes those who defend the settlement, as a share. Leave it out if it is no help.",
    ),
  },
  { ...strict, description: "Something that settlements build, once each." },
);
export type Building = Type.Static<typeof Building>;

export const Knowledge = Type.Object(
  {
    id: Name,
    colour: Colour,
    needs: Type.Optional(
      Type.Object(
        {
          resources: Type.Optional(
            Type.Array(Name, {
              minItems: 1,
              description: "Resources to work with. One of them, found nearby or bought, is enough.",
            }),
          ),
          shore: Type.Optional(Type.Literal(true, { description: "The sea or a large lake." })),
        },
        {
          ...strict,
          description:
            "Where it is of use. Elsewhere, nobody learns it, and those who know it forget it. Leave this out if it is useful everywhere.",
        },
      ),
    ),
    begins: Type.Object(
      {
        people: Type.Integer({
          minimum: 1,
          description: "People who must live in a history cell and those around it.",
        }),
        chance: Type.Number({
          minimum: 0,
          maximum: 1,
          description: "Chance each year that people in such a cell work it out for themselves.",
        }),
      },
      strict,
    ),
    spread: Type.Number({
      minimum: 0,
      maximum: 1,
      description: "How quickly people learn it from neighbours and traders, from 0 to 1.",
    }),
    keptBy: Type.Integer({
      minimum: 1,
      description:
        "People in a history cell and those around it who are needed to keep it alive. With fewer, it is slowly forgotten.",
    }),
    effects: Type.Object(
      {
        food: Type.Optional(
          Type.Number({
            minimum: 0,
            description:
              "Extra people that the land can feed, as a share of those it feeds without any knowledge.",
          }),
        ),
        sea: Type.Optional(
          Type.Number({
            minimum: 0,
            maximum: 0.95,
            description: "Share of the effort of travelling at sea that it saves.",
          }),
        ),
        war: Type.Optional(
          Type.Number({
            minimum: 0,
            description: "How much better an army fights, as a share.",
          }),
        ),
      },
      {
        ...strict,
        description:
          "What changes for those who know it. Resources and buildings can need it as well.",
      },
    ),
  },
  {
    ...strict,
    description: "Something useful that people can work out, teach to others, and lose again.",
  },
);
export type Knowledge = Type.Static<typeof Knowledge>;

/** What sets people apart. Each is a number from 0 to 1, where 0.5 is usual. */
export const traitNames = ["ambition", "boldness", "honour", "warcraft", "stewardship"] as const;
export type Trait = (typeof traitNames)[number];
export const Traits = Type.Object(
  {
    ambition: { ...Share, description: "How much they want more power and land." },
    boldness: { ...Share, description: "How readily they take risks." },
    honour: { ...Share, description: "How well they keep promises, and spare the weak." },
    warcraft: { ...Share, description: "How well they lead in battle." },
    stewardship: { ...Share, description: "How well they govern." },
  },
  strict,
);
export type Traits = Type.Static<typeof Traits>;

export const Manner = Type.Object(
  {
    id: Name,
    of: Type.Enum(["ruling", "fighting"]),
    trait: Type.Enum([...traitNames], { description: "The trait that leads to it." }),
    when: Type.Enum(["high", "low"], { description: "Whether they have much or little of it." }),
    weakness: Type.Optional({
      ...Name,
      description:
        "For a way of fighting: which of the weaknesses defeats someone who fights like this, and still does so after their death.",
    }),
  },
  { ...strict, description: "A way of ruling or fighting that someone can be known for." },
);
export type Manner = Type.Static<typeof Manner>;

/** What a culture thinks is important. Each is a number from 0 to 1, where 0.5 is usual. */
export const valueNames = ["honour", "glory", "wealth", "tradition", "openness", "freedom"] as const;
export type Value = (typeof valueNames)[number];
export const Values = Type.Object(
  {
    honour: { ...Share, description: "Keeping promises and sparing the weak. It makes people honourable." },
    glory: { ...Share, description: "Winning fame in battle. It makes people bold and ambitious." },
    wealth: { ...Share, description: "Work, trade and good order. It makes people better stewards." },
    tradition: {
      ...Share,
      description: "Keeping to the old ways. It takes longer to change them, or to part from others.",
    },
    openness: { ...Share, description: "Welcoming strangers and what they bring." },
    freedom: { ...Share, description: "Ruling themselves. Settlements break away more easily." },
  },
  strict,
);
export type Values = Type.Static<typeof Values>;

export const Custom = Type.Object(
  {
    id: Name,
    kind: {
      ...Name,
      description:
        "What it is about, such as `greeting` or `feast`. Every culture has one custom of each kind.",
    },
    description: Type.String({
      minLength: 1,
      description: "What people do, for whoever makes a game. It is not in the bundle's records.",
    }),
    value: Type.Optional(
      Type.Enum([...valueNames], {
        description: "The value that leads to it. If this is left out, it suits everybody.",
      }),
    ),
    when: Type.Optional(
      Type.Enum(["high", "low"], { description: "Whether they have much or little of it." }),
    ),
  },
  { ...strict, description: "Something that the people of a culture do in their own way." },
);
export type Custom = Type.Static<typeof Custom>;

export const BuildingStyle = Type.Object(
  {
    id: Name,
    description: Type.String({
      minLength: 1,
      description: "What it looks like, for whoever makes a game.",
    }),
    method: {
      ...Name,
      description: "How they build, such as `cut-into-rock`, `dressed-stone` or `timber-frame`.",
    },
    stonework: {
      ...Name,
      description:
        "How they work stone, such as `cut-into-rock`, `dressed-blocks` or `rough-stones`. It also holds for the tombs of those who build of something else.",
    },
    materials: Type.Record(Name, Type.Number({ exclusiveMinimum: 0 }), {
      description:
        "How much they prefer each resource, compared with 1 for one that is left out. A new culture chooses a style whose materials it has.",
    }),
    shapes: Type.Array(Name, { minItems: 1, description: "Shapes that are typical of it." }),
    ornaments: Type.Array(Name, { description: "How they decorate what they build." }),
  },
  { ...strict, description: "A way of building that somebody can recognise." },
);
export type BuildingStyle = Type.Static<typeof BuildingStyle>;

/** What an opponent of one of the dead can take away from it. */
const Loss = { ...Share, description: "How much of it is lost. At 1, nothing is left." };

export const Weakness = Type.Object(
  {
    id: Name,
    description: Type.String({
      minLength: 1,
      description: "What it means, for whoever makes a game. It is not in the bundle.",
    }),
    who: Type.Enum(["opponent", "all-opponents", "itself"], {
      description: "Whose behaviour matters: whoever fights it, all of them together, or its own.",
    }),
    does: { ...Name, description: "What they have to do or be, such as `brings-light`." },
    when: Type.Optional({
      ...Name,
      description: "When they have to do it, such as `before-its-first-blow`. If this is left out, any time counts.",
    }),
    lasts: Type.Enum(["meanwhile", "whole-fight"], {
      description: "Whether it is weaker only as long as this is so, or from then on.",
    }),
    loses: Type.Object(
      {
        attack: Type.Optional(Loss),
        defence: Type.Optional(Loss),
        speed: Type.Optional(Loss),
        senses: Type.Optional(Loss),
        hostility: Type.Optional(Loss),
      },
      { ...strict, minProperties: 1, description: "How much weaker it is then." },
    ),
  },
  {
    ...strict,
    description: "How to defeat someone who fights in a certain way, as a condition and its effect.",
  },
);
export type Weakness = Type.Static<typeof Weakness>;

const Strengths = Type.Object(
  { least: Share, most: Share },
  { ...strict, description: "How strong it can be, compared with others in the same world." },
);
const Weight = Type.Number({ exclusiveMinimum: 0, description: "How common it is." });

export const Closure = Type.Object(
  {
    with: { ...Name, description: "What closes the way, such as `stone-slab`." },
    opens: Type.Enum(["force", "mechanism", "search"], {
      description:
        "How to get past it: by breaking it, by working something nearby, or by finding it first, because it is hidden.",
    }),
    strength: Strengths,
    weight: Weight,
  },
  strict,
);

export const TrapKind = Type.Object(
  {
    trigger: { ...Name, description: "What sets it off, such as `tripwire`." },
    does: { ...Name, description: "What happens then, such as `arrows`." },
    strength: Strengths,
    weight: Weight,
  },
  strict,
);

export const featurePlaces = ["way", "side", "inside", "open"] as const;
export const featureSizes = ["small", "medium", "large"] as const;

/** What a site is. The code knows how each of these comes about, and the ruleset which kinds there are. */
export const sitePurposes = [
  "tomb",
  "ruin",
  "battlefield",
  "monument",
  "shrine",
  "mine",
  "old-road",
  "lair",
] as const;
export type SitePurpose = (typeof sitePurposes)[number];

export const SiteKind = Type.Object(
  {
    id: Name,
    purpose: Type.Enum([...sitePurposes], {
      description:
        "What it is. Cultures choose their own kinds of `tomb`. For all others, the kinds are looked at in the order of the ruleset, and the first one that fits is used.",
    }),
    when: Type.Optional(
      Type.Object(
        {
          because: Type.Optional(
            Type.Array(Name, {
              minItems: 1,
              description:
                "What it can come from. For a `ruin`, it is why people left: `hunger`, `no-work`, `no-ore`, `disease`, `disaster` or `destroyed`. For a `mine`, it is the resource, and for an `old-road`, it is `track` or `road`. For a `battlefield`, it is `battle` or `siege`. For a `monument` or a `shrine`, it is `peace`, `heroic-deed`, `disaster`, `epidemic`, `famine`, `prophecy` or the name of a special event. For a `lair`, it is `battle`, `plunder`, `conquest`, `famine`, `peace`, `forest-return` or `persecution`. If this is left out, anything fits.",
            }),
          ),
          least: Type.Optional(
            Type.Number({
              minimum: 0,
              description:
                "The least size. For a `ruin`, it is the most people that it ever had, for a `battlefield` the soldiers who fought, for an `old-road` its length in km, and for others how many died.",
            }),
          ),
        },
        { ...strict, minProperties: 1, description: "Not for tombs. If this is left out, it always fits." },
      ),
    ),
    chance: Type.Optional({
      ...Share,
      description: "How often it is there when it fits. If this is left out, it always is. Not for tombs.",
    }),
    apart: Type.Optional(
      Type.Integer({
        minimum: 0,
        description: "Fewest years between two of this kind in one world, so that they stay special. Not for tombs.",
      }),
    ),
    stands: Type.Optional(
      Type.Enum(["high", "level", "low"], {
        description:
          "Which ground it is on, if it can be anywhere near: where it can be seen from afar, where it is level, or in a hollow. Tombs stand high.",
      }),
    ),
    ruined: Type.Optional(
      Type.Literal(true, {
        description: "For a `ruin`: what is left of every building of the settlement is one of its features.",
      }),
    ),
    material: Type.Optional({
      ...Name,
      description:
        "The use that its material must have, such as `building`. Leave it out for something made of earth and loose stone.",
    }),
    features: Type.Array(
      Type.Object(
        {
          id: Name,
          chance: { ...Share, description: "How often it is there. At 1, it always is." },
          holdsGrave: Type.Optional(
            Type.Literal(true, {
              description: "Whether the dead and what they own lie there. Only tombs have it.",
            }),
          ),
          holdsLost: Type.Optional(
            Type.Literal(true, {
              description: "Whether an artifact that was lost there can be found in it. For a `battlefield`.",
            }),
          ),
          shows: Type.Optional(
            Type.Enum(["inscription", "mural"], {
              description:
                "Whether it has words or pictures of what happened. Only `tomb`, `monument` and `shrine` can have them.",
            }),
          ),
          place: Type.Enum([...featurePlaces], {
            description:
              "`open` stands in the open. `way` is on the way to the grave or to the innermost place, `side` is a dead end beside it, and `inside` is a thing that stands in a room. The last two belong to the last `way` before them.",
          }),
          size: Type.Enum([...featureSizes]),
          count: Type.Optional(
            Type.Object(
              { least: Type.Integer({ minimum: 1 }), most: Type.Integer({ minimum: 1 }) },
              { ...strict, description: "How many there are. If this is left out, there is one." },
            ),
          ),
          closed: Type.Optional(
            Type.Array(Closure, { minItems: 1, description: "What can close the way into it." }),
          ),
          hides: Type.Optional(
            Type.Array(Closure, {
              minItems: 1,
              description: "What can close the way on from it, for something that hides the rest.",
            }),
          ),
          trap: Type.Optional(
            Type.Array(TrapKind, { minItems: 1, description: "What can be in it. One of them is." }),
          ),
        },
        strict,
      ),
      { minItems: 1, description: "What it can have, from the outside in. In a tomb, one must hold the grave." },
    ),
  },
  { ...strict, description: "A kind of place that history leaves behind. Content generators decide what it looks like." },
);
export type SiteKind = Type.Static<typeof SiteKind>;

export const OrganisationKind = Type.Object(
  {
    id: Name,
    building: {
      ...Name,
      description: "The building that it needs. A settlement with one also has the organisation.",
    },
    writes: Type.Optional(
      Type.Literal(true, { description: "Whether it writes books about what happened." }),
    ),
    library: Type.Optional(
      Type.Enum(["open", "members"], {
        description: "Who can read its books. Leave it out if it has none.",
      }),
    ),
    purpose: Type.String({ minLength: 1, description: "What its members do, in a few words." }),
    religious: Type.Optional(
      Type.Literal(true, {
        description:
          "Whether it serves the religion of the settlement. It closes when the settlement takes up another one, and parts from the others when its religion splits.",
      }),
    ),
    members: { ...Share, description: "Share of the people in the settlement who belong to it." },
    ranks: Type.Array(
      Type.Object(
        {
          id: Name,
          each: Type.Optional(
            Type.Integer({
              minimum: 1,
              description:
                "Members for each one of this rank. If this is left out, there is only one. The last rank has everyone else.",
            }),
          ),
        },
        strict,
      ),
      { minItems: 1, description: "From the highest to the lowest." },
    ),
  },
  { ...strict, description: "A kind of organisation that people can join." },
);
export type OrganisationKind = Type.Static<typeof OrganisationKind>;

const Pull = Type.Optional(Type.Number({ minimum: -1, maximum: 1 }));

export const AlignmentAxis = Type.Object(
  {
    id: Name,
    low: { ...Name, description: "What it is called at -1, such as `evil`." },
    middle: { ...Name, description: "What it is called around 0." },
    high: { ...Name, description: "What it is called at 1, such as `good`." },
    traits: Type.Object(
      { ambition: Pull, boldness: Pull, honour: Pull, warcraft: Pull, stewardship: Pull },
      { ...strict, description: "How much the character of a ruler pulls their realm along it." },
    ),
  },
  {
    ...strict,
    description:
      "One direction in which gods, religions and realms can differ. A ruleset can have any number of them, or none.",
  },
);
export type AlignmentAxis = Type.Static<typeof AlignmentAxis>;

/** Where something is on each axis. */
export const Alignment = Type.Record(Name, Type.Number({ minimum: -1, maximum: 1 }), {
  description: "The place on each axis of the ruleset, from -1 to 1.",
});
export type Alignment = Type.Static<typeof Alignment>;

export const God = Type.Object(
  {
    id: Name,
    title: Type.String({ minLength: 1, description: "Such as `the Harvest Mother`." }),
    domains: Type.Array(Name, { minItems: 1, description: "What people ask them for." }),
    alignment: Type.Record(
      Name,
      Type.Object(
        {
          least: Type.Number({ minimum: -1, maximum: 1 }),
          most: Type.Number({ minimum: -1, maximum: 1 }),
        },
        strict,
      ),
      { description: "The range on each axis in which they are. Each world picks a place in it." },
    ),
    suits: Type.Array(Type.Enum([...valueNames]), {
      uniqueItems: true,
      description: "Those who care for these values turn to them more often.",
    }),
  },
  {
    ...strict,
    description:
      "A kind of god that a world can have. Each world gives them names. They act only in special events.",
  },
);
export type God = Type.Static<typeof God>;

export const Tenet = Type.Object(
  {
    id: Name,
    kind: { ...Name, description: "A religion has one of each kind." },
    description: Type.String({ minLength: 1 }),
    alignment: Type.Optional(
      Type.Record(Name, Type.Number({ minimum: -1, maximum: 1 }), {
        description: "How far it moves a religion away from its god on some axes.",
      }),
    ),
    tolerance: Type.Optional({
      ...Share,
      description:
        "How well those who believe it bear other religions, from 0 to 1. It is 0.5 for a religion that says nothing about it.",
    }),
  },
  { ...strict, description: "Something that a religion teaches." },
);
export type Tenet = Type.Static<typeof Tenet>;

export const StartingReligion = Type.Object(
  {
    id: Name,
    people: { ...Name, description: "The people who have it when the history begins." },
    god: Name,
    tenets: Type.Array(Name, { uniqueItems: true, description: "One of each kind." }),
  },
  {
    ...strict,
    description:
      "Each people begins with one. Later ones are founded by prophets, or part from another.",
  },
);
export type StartingReligion = Type.Static<typeof StartingReligion>;

export const HauntingKind = Type.Object(
  {
    id: Name,
    deaths: Type.Array(Type.Enum([...deathReasons]), {
      minItems: 1,
      description: "The ways to die that can lead to it.",
    }),
    chance: { ...Share, description: "How often someone who died like that comes back." },
    after: Type.Object(
      { least: Type.Integer({ minimum: 0 }), most: Type.Integer({ minimum: 0 }) },
      { ...strict, description: "Years until they do." },
    ),
    wields: Type.Optional({
      ...Name,
      description: "The purpose of the artifacts that it fights with, such as `weapon`.",
    }),
    apart: Type.Integer({
      minimum: 0,
      description: "Fewest years between two of this kind in one world, so that it stays special.",
    }),
  },
  {
    ...strict,
    description:
      "A way in which the dead haunt their tombs. They fight as they did in life, so whoever knows how they fought can work out their weakness.",
  },
);
export type HauntingKind = Type.Static<typeof HauntingKind>;

const Count = (description: string) =>
  Type.Object(
    { least: Type.Integer({ minimum: 0 }), most: Type.Integer({ minimum: 0 }) },
    { ...strict, description },
  );

export const DwellerKind = Type.Object(
  {
    id: Name,
    sort: Type.Enum(["people", "beast", "monster"]),
    in: Type.Array(Name, {
      minItems: 1,
      description: "The kinds of site where they can live. A mine has to be empty first.",
    }),
    chance: { ...Share, description: "How often such a site gets them." },
    after: Count("Years until they come, after people have left."),
    count: Count("How many there are."),
    strength: Strengths,
    apart: Type.Integer({
      minimum: 0,
      description: "Fewest years between two groups of this kind in one world.",
    }),
  },
  {
    ...strict,
    description: "Those who live in places that others have left, and make them dangerous.",
  },
);
export type DwellerKind = Type.Static<typeof DwellerKind>;

export const StoryKind = Type.Object(
  {
    id: Name,
    begins: Type.Enum(["quarrel", "crime", "secret"], {
      description:
        "What sort of thing begins it. A `crime` makes its groups wanted, and nobody else knows of a `secret`.",
    }),
    in: Type.Enum(["settlement", "mine"], {
      description: "Where its places are. If it is a `mine`, a settlement nearby is part of it.",
    }),
    after: Type.Array(Type.Enum([...simulatedEvents]), {
      minItems: 1,
      uniqueItems: true,
      description:
        "The types of world event that can lead to it, such as `famine`. It is in the same settlement, or somewhere in the same region.",
    }),
    later: Count("Years until it begins."),
    lasts: Count("Years until it is over. What was built for it stays."),
    people: Type.Optional(
      Type.Object(
        { least: Type.Integer({ minimum: 1 }), most: Type.Optional(Type.Integer({ minimum: 1 })) },
        { ...strict, description: "How many people the settlement has to have." },
      ),
    ),
    building: Type.Optional({ ...Name, description: "A building that it has to have." }),
    chance: { ...Share, description: "How often such an event leads to it." },
    apart: Type.Integer({
      minimum: 0,
      description: "Fewest years between two of this kind in one world.",
    }),
    what: Type.Array(
      Type.Object(
        {
          id: Name,
          description: Type.String({ minLength: 1, description: "What happened, in one sentence." }),
          after: Type.Optional(
            Type.Array(Type.Enum([...simulatedEvents]), {
              minItems: 1,
              description: "The only types of event that it fits. If this is left out, it fits all.",
            }),
          ),
        },
        strict,
      ),
      { minItems: 1, description: "What can begin it. One of them did." },
    ),
    features: Type.Array(
      Type.Object(
        {
          id: { ...Name, description: "Its part in the story, such as `newer`." },
          kind: { ...Name, description: "What it is, such as `tavern`." },
          size: Type.Enum([...featureSizes]),
          hidden: Type.Optional(
            Type.Literal(true, { description: "Whether most people do not know that it is there." }),
          ),
          from: Type.Optional({
            ...Name,
            description: "The feature of this story that it is reached from.",
          }),
          closed: Type.Optional(Type.Array(Closure, { minItems: 1 })),
        },
        strict,
      ),
      { minItems: 1, description: "Places that have to exist because of it." },
    ),
    groups: Type.Optional(
      Type.Array(
        Type.Object(
          {
            kind: { ...Name, description: "Who they are, such as `smugglers`." },
            in: { ...Name, description: "The feature of this story where they are." },
            count: Count("How many there are."),
            strength: Strengths,
          },
          strict,
        ),
      ),
    ),
    relation: Type.Optional(
      Type.Object(
        {
          kind: { ...Name, description: "Such as `rivalry`." },
          between: Type.Array(Name, {
            minItems: 2,
            maxItems: 2,
            description: "Two features of this story.",
          }),
        },
        strict,
      ),
    ),
  },
  {
    ...strict,
    description: "A pattern for something small that happens in one place, and never changes the wider history.",
  },
);
export type StoryKind = Type.Static<typeof StoryKind>;

export const Occupation = Type.Object(
  {
    id: Name,
    share: { ...Share, description: "Share of the grown-ups who do this." },
    when: Type.Optional(
      Type.Object(
        {
          people: AtLeast("People in the settlement."),
          building: Type.Optional({ ...Name, description: "A building that it has to have." }),
          character: Type.Optional(
            Type.Enum(["port", "crossroads", "mining"], {
              description: "What the settlement has to live from.",
            }),
          ),
        },
        { ...strict, description: "Where people do this. Leave it out for the work of all others." },
      ),
    ),
    runs: Type.Optional({
      ...Name,
      description:
        "A kind of place in a local story, such as `tavern`. Somebody does this for each one, wherever it is.",
    }),
  },
  {
    ...strict,
    description: "What ordinary people do. The last one is for everyone who is left over.",
  },
);
export type Occupation = Type.Static<typeof Occupation>;

export const ArtifactKind = Type.Object(
  {
    id: Name,
    purpose: { ...Name, description: "What it is for, such as `weapon`." },
    material: {
      ...Name,
      description:
        "The use that its material must have, such as `weapons`. It can be any resource with this use that is found near the maker, or that their settlement buys.",
    },
  },
  {
    ...strict,
    description: "A kind of thing that can be made for a ruler, general or hero, and be remembered.",
  },
);
export type ArtifactKind = Type.Static<typeof ArtifactKind>;

export const Mark = Type.Object(
  {
    id: Name,
    description: Type.String({ minLength: 1, description: "What it looks like, in one sentence." }),
    on: Type.Array(Name, {
      minItems: 1,
      uniqueItems: true,
      description: "The kinds of artifact that can have it.",
    }),
    names: Type.Optional(
      Type.Enum(["owner", "maker"], {
        description: "For an inscription: whether it names the first owner or the maker.",
      }),
    ),
  },
  {
    ...strict,
    description:
      "Something that people know an artifact by. Two of the same kind only share one when all are in use.",
  },
);
export type Mark = Type.Static<typeof Mark>;

const Makes = Type.Record(Name, Share, {
  description: "How often they make each kind of artifact, from 0 to 1. It is 0 for any left out.",
});
const Graves = Type.Object(
  { home: Name, battlefield: Name },
  { ...strict, description: "The kinds of site that they build for their dead." },
);
const Fights = Type.Record(Name, Type.Number({ exclusiveMinimum: 0 }), {
  description:
    "How common each way of fighting is among them, compared with 1 for any that is left out. It counts together with what someone is like.",
});

/** What cultures pass on, and change. */
export const cultureWays = {
  values: Values,
  customs: Type.Array(Name, {
    uniqueItems: true,
    description: "One of each kind of custom in the ruleset.",
  }),
  style: { ...Name, description: "How they build, as one of the building styles in the ruleset." },
  fights: Fights,
  makes: Makes,
  graves: Graves,
};

export const StartingCulture = Type.Object(
  {
    id: Name,
    people: { ...Name, description: "The people who have it when the history begins." },
    language: { ...Name, description: "What they speak, as one of the languages in the ruleset." },
    ...cultureWays,
  },
  {
    ...strict,
    description:
      "A way of life. Each people begins with one. Later ones grow out of them, by parting from each other and by mixing.",
  },
);
export type StartingCulture = Type.Static<typeof StartingCulture>;

const ProperName = Type.String({ pattern: "^\\p{Lu}[\\p{L}'’-]*\\p{L}$" });
const GivenNames = Type.Array(ProperName, { minItems: 1, uniqueItems: true });

export const RootLanguage = Type.Object(
  {
    id: Name,
    stems: Type.Array(
      Type.Object(
        {
          form: { ...ProperName, description: "Such as `Harrow`." },
          meaning: Type.String({ minLength: 1 }),
        },
        strict,
      ),
      { minItems: 1, description: "The first part of every name, and what it means." },
    ),
    forms: Type.Record(
      Name,
      Type.Array(Type.String({ pattern: "^[^{}]*\\{\\}[^{}]*$" }), { minItems: 1 }),
      {
        description:
          "How to make a name from a stem, which takes the place of `{}`, for each kind of thing. The kinds are `settlement`, `family`, `river`, `lake`, and the kinds of natural place and area, such as `harbour`, `sea` or `forest`. A settlement at a natural place uses the forms for that place or for any settlement. `renewed` is for a settlement built on a ruin, and takes the name of the ruin. `realm` takes the name of the region or settlement that the realm began in. An artifact uses the forms for its kind and for `artifact`. A tomb uses the forms for its kind, or `grave`, and takes the name of the one who is buried there. An organisation uses the forms for its kind, or `organisation`, with the name of its settlement. A book uses `book`, with the name of the war. An organisation that serves a religion takes the name of its god, and `[]` in its form is the name of its settlement. `god` is for gods, and `religion` takes the name of the god, or of the region where the religion began. A culture uses `culture`, with the name of the region where it began. The life of someone uses `life`, with their name. `other` is used for anything left out.",
      },
    ),
    persons: Type.Object(
      { female: GivenNames, male: GivenNames },
      { ...strict, description: "Names that they give to their children." },
    ),
    address: Type.Object(
      {
        stranger: Type.String({ minLength: 1 }),
        friend: Type.String({ minLength: 1 }),
        elder: Type.String({ minLength: 1 }),
        ruler: Type.String({ minLength: 1 }),
      },
      { ...strict, description: "What they call each other, for whoever writes dialogue." },
    ),
    sayings: Type.Array(
      Type.Object(
        {
          text: Type.String({ minLength: 1 }),
          value: Type.Optional(
            Type.Enum([...valueNames], {
              description: "The value of a culture that it fits. If this is left out, it fits all.",
            }),
          ),
          when: Type.Optional(
            Type.Enum(["high", "low"], { description: "Whether they have much or little of it." }),
          ),
        },
        strict,
      ),
      { description: "What people often say." },
    ),
  },
  { ...strict, description: "A language that a starting culture speaks. Later cultures have languages that grow out of it." },
);
export type RootLanguage = Type.Static<typeof RootLanguage>;

export const SoundChange = Type.Object(
  {
    id: Name,
    from: Type.String({ pattern: "^[a-z]+$" }),
    to: Type.String({ pattern: "^[a-z]*$" }),
    where: Type.Enum(["start", "end", "anywhere"], { description: "The place in a word." }),
  },
  {
    ...strict,
    description:
      "One way in which languages change. Each new language takes up a few that make a difference to it, but not to most of its words.",
  },
);
export type SoundChange = Type.Static<typeof SoundChange>;



export const People = Type.Object(
  {
    id: Name,
    colour: Colour,
    home: Type.Object(
      {
        biomes: Type.Record(Name, Share, {
          description: "How well they live in each biome, from 0 to 1. It is 0 for any left out.",
        }),
        soil: Type.Number({
          minimum: 0,
          maximum: 1,
          description:
            "How much they depend on good soil. At 1 they cannot live on barren land, and at 0 it makes no difference.",
        }),
        mountains: Type.Number({
          minimum: 0,
          maximum: 1,
          description: "How much they depend on mountains. At 1 they cannot live anywhere else.",
        }),
        least: Type.Integer({
          minimum: 1,
          description: "Good history cells that a world must have for them.",
        }),
      },
      { ...strict, description: "The land that suits them." },
    ),
    life: Type.Object(
      {
        adult: Type.Integer({ minimum: 1, description: "Age at which they count as grown up." }),
        old: Type.Integer({
          minimum: 2,
          description: "Age that many of them reach. Few live more than a fifth longer.",
        }),
        children: Type.Number({
          minimum: 0,
          description: "Children who survive their first years, for each couple, on average.",
        }),
      },
      { ...strict, description: "How long they live, in years." },
    ),
    succession: Type.Enum(["eldest", "chosen"], {
      description:
        "How their realms find the next ruler. `eldest` is the eldest child of the last one, and `chosen` is any grown-up relative that the others agree on.",
    }),
    temperament: Type.Object(Traits.properties, {
      ...strict,
      description: "What they are usually like in their first culture. Each person differs from it, and so do later cultures.",
    }),
    growth: Type.Number({
      minimum: 0,
      maximum: 0.1,
      description: "Share by which they increase each year when they have plenty of food.",
    }),
    density: Type.Number({
      exclusiveMinimum: 0,
      description:
        "People that each square km of the best land can feed, with the simplest way of life.",
    }),
    knows: Type.Optional(
      Type.Array(Name, { uniqueItems: true, description: "What all of them know at the beginning." }),
    ),
    restlessness: Type.Number({
      minimum: 0,
      maximum: 1,
      description: "How readily they leave for better land, from 0 to 1.",
    }),
    start: Type.Object(
      {
        people: Type.Integer({ minimum: 1 }),
        reach: Type.Number({
          minimum: 0,
          description:
            "How far from the middle of their first homeland they may live, in km of easy travel.",
        }),
      },
      { ...strict, description: "Who there is at the beginning. They all live in one homeland." },
    ),
  },
  strict,
);
export type People = Type.Static<typeof People>;

export const Disaster = Type.Object(
  {
    id: Name,
    where: {
      ...Where,
      description: "The land where it can strike. Everything given here must be true of a place.",
    },
    each: Type.Number({
      exclusiveMinimum: 0,
      description: "Years between two of them on 100,000 square km of such land.",
    }),
    season: Type.Optional(
      Type.Enum(["spring", "summer", "autumn", "winter"], {
        description: "When it strikes. If this is left out, it can be at any time.",
      }),
    ),
    reach: Type.Number({
      minimum: 0,
      description: "How far from its middle it does harm, in km. The harm is less farther away.",
    }),
    afterClearing: Type.Optional(
      Type.Number({
        minimum: 0,
        description:
          "How much likelier it is where the trees are cleared, as a share. Leave it out if they make no difference.",
      }),
    ),
    effects: Type.Object(
      {
        deaths: { ...Share, description: "Share of the people who die." },
        damage: { ...Share, description: "Chance for each building that it is damaged." },
        harvest: { ...Share, description: "Share of the harvest of that year that is lost." },
        trees: { ...Share, description: "Share of the trees that are lost." },
      },
      { ...strict, description: "The harm that it does in its middle." },
    ),
  },
  { ...strict, description: "Something that the land does to those who live on it." },
);
export type Disaster = Type.Static<typeof Disaster>;

export const Disease = Type.Object(
  {
    id: Name,
    each: Type.Number({
      exclusiveMinimum: 0,
      description: "Years between two outbreaks for 100,000 people in settlements.",
    }),
    spread: Type.Number({
      minimum: 0,
      description:
        "How easily it goes from one settlement to another, for each 100 loads that they trade in a year.",
    }),
    deaths: { ...Share, description: "Share of the people in a settlement who die, on average." },
    remembered: Type.Integer({
      minimum: 0,
      description: "Years until everybody can fall ill again after an outbreak.",
    }),
  },
  { ...strict, description: "A disease that begins in a settlement, and follows trade." },
);
export type Disease = Type.Static<typeof Disease>;

export const Nudge = Type.Object(
  {
    id: Name,
    description: Type.String(),
    when: Type.Object(
      {
        measure: Type.Enum(["largest-share", "realms", "wars"], {
          description:
            "The share of all people in realms who live in the largest one, in %, the number of realms, or the wars that began in the last year.",
        }),
        above: Type.Optional(Type.Number()),
        below: Type.Optional(Type.Number()),
        years: Type.Integer({
          minimum: 1,
          description: "How long it must have been so, without a break.",
        }),
      },
      { ...strict, description: "When the simulation has been stuck for so long that it needs help." },
    ),
    effect: Type.Object(
      {
        on: Type.Enum(["unrest", "war"], {
          description:
            "Whether settlements break away from the largest realm, or realms begin wars.",
        }),
        times: Type.Number({ exclusiveMinimum: 1, maximum: 10, description: "How much likelier." }),
      },
      strict,
    ),
    off: Type.Optional(Type.Boolean({ description: "Switches it off." })),
  },
  {
    ...strict,
    description:
      "A limited correction to the simulation. Every event that would not have happened without it is marked.",
  },
);
export type Nudge = Type.Static<typeof Nudge>;

const Lasts = Type.Union([
  Type.Enum(["war", "reign"], { description: "Until the war or the reign of the ruler ends." }),
  Type.Integer({ minimum: 1, description: "Years." }),
]);

/** What a special event can look at, for each scene. */
export const eventMeasures = {
  war: ["strength", "settlements-lost", "war-years", "heroes", "devotion", "unity", "settlements"],
  realm: ["heroes", "devotion", "unity", "settlements", "undying", "danger"],
  settlement: ["people", "attacks", "quiet-years", "danger", "distance-from-capital"],
  "ancient-site": ["years-known", "people-near"],
} as const;

export const SpecialEvent = Type.Object(
  {
    id: Name,
    description: Type.String({
      minLength: 1,
      description: "What happens, for whoever reads about it. The bundle has only the name.",
    }),
    scene: Type.Enum(["war", "realm", "settlement", "ancient-site"], {
      description:
        "What it is about: one side of a war, a realm, a settlement that belongs to a realm, or an ancient site that people know of.",
    }),
    when: Type.Array(
      Type.Object(
        {
          measure: Type.Enum([...new Set(Object.values(eventMeasures).flat())], {
            description:
              "`strength`: people on this side of the war, in % of the enemy's. `settlements-lost`: in this war. `war-years`: how long it has gone on. `heroes`: living ones who could still fight. `devotion`: people of the realm who have the religion of its capital, in %. `unity`: in %. `settlements`: in the realm. `undying`: years for which someone who does not die has ruled it. `danger`: km of easy travel to the nearest realm with such a ruler, or ancient site that has woken. It is very far if there is none. `people`: in the settlement. `attacks`: sieges of it in the last 100 years. `quiet-years`: since the last siege, or since it was founded. `distance-from-capital`: in km of easy travel. `years-known`: since people found the ancient site. `people-near`: in the nearest settlement to it.",
          }),
          above: Type.Optional(Type.Number()),
          below: Type.Optional(Type.Number()),
        },
        strict,
      ),
      { description: "All of these must be so." },
    ),
    after: Type.Optional(
      Type.Object(
        {
          event: { ...Name, description: "Another special event, in the same place or realm." },
          years: Type.Integer({ minimum: 0, description: "Years since then, at least." }),
        },
        strict,
      ),
    ),
    god: Type.Optional(
      Type.Object(
        {
          alignment: Type.Record(
            Name,
            Type.Object(
              {
                least: Type.Optional(Type.Number({ minimum: -1, maximum: 1 })),
                most: Type.Optional(Type.Number({ minimum: -1, maximum: 1 })),
              },
              strict,
            ),
            { description: "Where the god must be on some axes." },
          ),
        },
        {
          ...strict,
          description:
            "If this is there, a god takes part: the one of the religion in the capital or the settlement, or the one that the ancient site belongs to.",
        },
      ),
    ),
    chance: { ...Share, description: "Chance each year, once everything else is so." },
    apart: Type.Integer({
      minimum: 0,
      description: "Fewest years between two of this kind in one world, so that it stays special.",
    }),
    effects: Type.Object(
      {
        unity: Type.Optional({ ...Share, description: "How united the realm is then." }),
        army: Type.Optional(
          Type.Object(
            { times: Type.Number({ exclusiveMinimum: 0, maximum: 10 }), lasts: Lasts },
            { ...strict, description: "How many times stronger the armies of the realm are." },
          ),
        ),
        undying: Type.Optional(
          Type.Partial(Traits, {
            ...strict,
            description:
              "The most famous hero of the realm dies, comes back at once, rules it, and does not die of age, illness or wounds. These traits change.",
          }),
        ),
        ends: Type.Optional(
          Type.Literal("reign", { description: "The ruler dies, even one who does not die." }),
        ),
        harvest: Type.Optional(
          Type.Object(
            {
              loses: { ...Share, description: "Share of each harvest that is lost." },
              lasts: Lasts,
              reach: AtLeast(
                "How far from the place, in km. If it is left out, it is all the land of the realm.",
              ),
            },
            { ...strict, description: "The land bears less." },
          ),
        ),
        wakes: Type.Optional(
          Type.Integer({
            minimum: 1,
            description: "Years for which the ancient site is a danger.",
          }),
        ),
        builds: Type.Optional({
          ...Name,
          description: "A building that the settlement, or the capital, puts up.",
        }),
        purpose: Type.Optional({
          ...Name,
          description: "What the settlement, or the capital, is for from then on.",
        }),
      },
      { ...strict, minProperties: 1 },
    ),
    significance: Share,
    off: Type.Optional(Type.Boolean({ description: "Switches it off." })),
  },
  {
    ...strict,
    description:
      "Something rare that the rest of the simulation would not do. It is a pattern: who and what it happens to depends on the world.",
  },
);
export type SpecialEvent = Type.Static<typeof SpecialEvent>;

export const Ruleset = Type.Object(
  {
    name: Name,
    version: Version,
    description: Type.Optional(Type.String()),
    rocks: Type.Array(Rock, {
      minItems: 1,
      description: "The first one whose conditions hold is used, so the last must have none.",
    }),
    biomes: Type.Array(Biome, {
      minItems: 3,
      description:
        "The first one whose conditions hold is used. Land, lake and sea must each have one without conditions, after the others.",
    }),
    resources: Type.Array(Type.Union([DepositResource, CoverResource])),
    knowledge: Type.Array(Knowledge),
    peoples: Type.Array(People),
    cultures: Type.Array(StartingCulture),
    languages: Type.Array(RootLanguage),
    soundChanges: Type.Array(SoundChange),
    customs: Type.Array(Custom),
    styles: Type.Array(BuildingStyle),
    manners: Type.Array(Manner),
    buildings: Type.Array(Building),
    artifacts: Type.Array(ArtifactKind),
    sites: Type.Array(SiteKind),
    stories: Type.Array(StoryKind),
    occupations: Type.Array(Occupation, { minItems: 1 }),
    marks: Type.Array(Mark),
    weaknesses: Type.Array(Weakness),
    hauntings: Type.Array(HauntingKind),
    dwellers: Type.Array(DwellerKind, { description: "Each site gets the first of them that comes." }),
    legends: Type.Object(
      {
        apart: Type.Integer({
          minimum: 1,
          description: "Fewest years between two sites that become legendary.",
        }),
      },
      { ...strict, description: "Limits how many places everybody has heard of." },
    ),
    organisations: Type.Array(OrganisationKind),
    alignment: Type.Array(AlignmentAxis),
    gods: Type.Array(God),
    tenets: Type.Array(Tenet),
    religions: Type.Array(StartingReligion),
    disasters: Type.Array(Disaster),
    diseases: Type.Array(Disease),
    nudges: Type.Array(Nudge),
    specialEvents: Type.Array(SpecialEvent, {
      description: "Each year, they are looked at in this order.",
    }),
  },
  {
    ...strict,
    title: "World generator ruleset",
    description: "Describes a kind of world. It can be shared between worlds.",
  },
);
export type Ruleset = Type.Static<typeof Ruleset>;
