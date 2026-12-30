import Type, { type TProperties } from "typebox";
import { Id, OpenList } from "./common.ts";
import { AncientSite } from "./deep-history.ts";
import { Artifact, Culture, HistoryDate, Person, Settlement } from "./history.ts";
import { Account, Claim, Fact, Ground, Haunting, Hook, Lair, Site, Story } from "./legacy.ts";
import { BuildingStyle, Weakness } from "./ruleset.ts";

/** What every brief has. What it must and may say depends on the kind of thing that it describes. */
function createBrief<
  K extends string,
  M extends TProperties,
  N extends TProperties,
  H extends TProperties,
>(
  kind: K,
  description: string,
  must: M,
  may: N,
  hidden: H,
) {
  return Type.Object(
    {
      id: Id,
      kind: Type.Literal(kind),
      subject: Type.String({ description: "The record that it describes." }),
      must: Type.Object(must, { description: "What the content has to have, show or say." }),
      may: Type.Object(may, { description: "Suggestions, which can be ignored." }),
      hidden: Type.Object(hidden, {
        description:
          "What the game needs to know, but the content must not tell. It can show it in what happens.",
      }),
      secret: Type.Array(Fact, {
        description:
          "What the content must not tell, although it is true. Someone has to find it out elsewhere.",
      }),
      names: Type.Record(Type.String(), Type.String(), {
        description:
          "The name of everything that the brief refers to and that has one, by id. They are the same as in `names/names.ndjson`.",
      }),
      sources: Type.Array(Id, { minItems: 1, description: "The events behind it, in order." }),
    },
    { title: `${kind[0]!.toUpperCase()}${kind.slice(1).replace("-", " ")} brief`, description },
  );
}

const Cause = Type.String({
  description: "What they died of, such as `battle` or `old-age`.",
});

const { id: _site, building: _building, haunting: _haunting, lair: _lair, ...sitePlan } = Site.properties;

const { id: _weakness, description: _description, ...weaknessRule } = Weakness.properties;

const { stonework, ornaments } = BuildingStyle.properties;

export const SiteBrief = createBrief(
  "site",
  "What a generator of tombs, dungeons and other places has to build.",
  {
    ...sitePlan,
    look: Type.Optional(
      Type.Object(
        { stonework, ornaments },
        { description: "What is typical of the way in which it was built, if somebody built it." },
      ),
    ),
    god: Type.Optional(
      Type.String({
        description:
          "The kind of god that the dead or the builders believed in, as in the ruleset.",
      }),
    ),
    age: Type.Integer({ minimum: 0, description: "Years since it was built." }),
    condition: OpenList(["tended", "worked", "avoided", "occupied", "forgotten", "gone"], {
      description:
        "`worked` is for a mine where people dig, `avoided` for a haunted place, `occupied` for one where somebody dangerous lives, `gone` for one that others built over, and `forgotten` for one that nobody looks after.",
    }),
    biome: Type.String({ description: "What grows around it." }),
    rock: Type.String({ description: "The rock that lies below it." }),
    died: Type.Optional({ ...HistoryDate, description: "When the one who is buried there died." }),
    cause: Type.Optional({
      ...Cause,
      description: "What they died of, such as `battle`. For a ruin, why people left, such as `hunger`.",
    }),
    remembers: Type.Array(Id, {
      description:
        "The events that led to it, such as a battle, or what a monument is for. The first one matters most.",
    }),
    shows: Type.Array(
      Type.Object({
        feature: Type.String({ description: "Where it is." }),
        account: Type.String({
          description: "The inscription or mural, whose own brief says what is on it.",
        }),
      }),
      { description: "What is written or painted there." },
    ),
    occupants: Type.Array(
      Type.Object({
        kind: Type.String({ description: "As named in the ruleset, under `hauntings`, `dwellers` or `stories`." }),
        sort: OpenList(["haunting", "people", "beast", "monster"]),
        person: Type.Optional(Haunting.properties.person),
        since: HistoryDate,
        count: Lair.properties.count,
        strength: Haunting.properties.strength,
        wields: Haunting.properties.wields,
        story: Type.Optional(
          Type.String({ description: "The local story that they belong to, if they hide there." }),
        ),
        wanted: Story.properties.groups.items.properties.wanted,
      }),
      { description: "Whoever or whatever is in it, apart from the dead who rest." },
    ),
  },
  {
    placement: Type.Array(
      Type.Object({
        kind: Type.String({ description: "The kind of occupant." }),
        person: Type.Optional(Type.String()),
        near: Type.String({ description: "A feature." }),
      }),
      { description: "Where occupants can be found." },
    ),
    depicts: Type.Array(Id, {
      description:
        "Events that its builders would have wanted to show, such as on its walls. If one of them is in a secret, only what happened can be shown, and not what the secret says.",
    }),
  },
  {
    occupants: Type.Array(
      Type.Object({
        person: Haunting.properties.person,
        fighting: Type.String({ description: "How they fight, as named in the ruleset." }),
        weakness: Type.Object(
          {
            kind: Type.String({ description: "As named in the ruleset, which also explains it." }),
            ...weaknessRule,
          },
          { description: "What defeats them: who has to do what, and how much weaker they are then." },
        ),
        clues: Type.Array(
          Type.Object({
            account: Type.String({ description: "The book that tells how they fought." }),
            organisation: Type.String({ description: "Who has a copy." }),
            settlement: Type.String({ description: "Where that is." }),
          }),
          { description: "Every copy that can still be found. There is at least one, unless nobody was left to write it. If there is none, the game has to place a clue of its own." },
        ),
      }),
    ),
  },
);
export type SiteBrief = Type.Static<typeof SiteBrief>;

const { id: _account, writing: _writing, errors, omits, ...accountPlan } = Account.properties;

export const AccountBrief = createBrief(
  "account",
  "What a generator of books and other texts has to write.",
  {
    ...accountPlan,
    claims: Type.Array(Claim, {
      description:
        "What it must also say, although it is wrong. Nothing in it shows that this is not true.",
    }),
  },
  {
    tone: OpenList(["proud", "bitter", "weary", "fearful", "mournful", "devout", "wondering"], {
      description:
        "How its side would tell it: `proud` of a victory or a hero, `bitter` after a defeat, `weary` after a war nobody won, `fearful` of someone or something dangerous, `mournful` for the dead, `devout` about a god, and `wondering` about something old.",
    }),
  },
  { errors, omits },
);
export type AccountBrief = Type.Static<typeof AccountBrief>;

const { id: _artifact, making: _making, ...artifactPlan } = Artifact.properties;

export const ArtifactBrief = createBrief(
  "artifact",
  "What a generator of items has to make.",
  {
    ...artifactPlan,
    fights: Type.Array(Id, {
      description: "Battles, sieges and heroic deeds of its owners while they had it.",
    }),
  },
  { depicts: Type.Array(Id, { description: "Events that its maker could have shown on it." }) },
  {},
);
export type ArtifactBrief = Type.Static<typeof ArtifactBrief>;

const { id: _person, birth: _birth, death: _death, ...personPlan } = Person.properties;

export const PersonBrief = createBrief(
  "person",
  "What a generator of characters has to know. There is one for everybody who led, fought, made or owned something that is remembered.",
  {
    ...personPlan,
    cause: Type.Optional(Cause),
    age: Type.Integer({ minimum: 0, description: "In years, now or when they died." }),
    children: Type.Array(Type.String(), { description: "Those who have a record." }),
    deeds: Type.Array(Fact, { description: "What they are remembered for." }),
    made: Type.Array(Type.String(), { description: "Artifacts." }),
    owned: Type.Array(Type.String(), { description: "Artifacts." }),
  },
  {
    speaksOf: Type.Array(Id, {
      description: "The events that mattered most to them, or to those who remember them.",
    }),
  },
  {
    fighting: Type.Optional(
      Type.String({
        description:
          "How they fought, for someone whose way of fighting is a secret. For others, `manner` says it.",
      }),
    ),
  },
);
export type PersonBrief = Type.Static<typeof PersonBrief>;

const { x, y, height, region, place, founded, previous, peoples, character, peak, purposes } =
  Settlement.properties;
const building = Settlement.properties.buildings.items.properties;
const { faces, ...ground } = Ground.properties;
const Towards = { ...faces, description: "The way there from the middle of the settlement." };

const Goods = (description: string) =>
  Type.Array(
    Type.Object({
      good: Type.String({ description: "A resource in the ruleset, or `food`." }),
      loads: Type.Integer({ minimum: 1, description: "Loads in the last year." }),
    }),
    { description },
  );

const Population = Type.Integer({ minimum: 1, description: "People who live there." });
const Households = Type.Integer({
  minimum: 1,
  description: "Homes that people live in, with one family in each.",
});
const Wealth = Type.Number({
  minimum: 0,
  maximum: 1,
  description:
    "How rich it is, compared with the others. It is the average of two shares: the living settlements that trade less for each person, and those that have built less.",
});
/** Where those who hide are, which only the game should know. */
const Hiding = {
  groups: Type.Array(
    Type.Object({
      story: Type.String({ description: "The local story that they belong to." }),
      ...Story.properties.groups.items.properties,
    }),
    { description: "People who hide in one of its features." },
  ),
};

export const SettlementBrief = createBrief(
  "settlement",
  "What a generator of towns and villages has to build. There is one for every settlement where people live. A ruin has the brief of a site.",
  {
    x,
    y,
    height,
    region,
    place,
    founded,
    previous,
    character,
    purposes,
    peoples,
    peak,
    population: Population,
    households: Households,
    wealth: Wealth,
    ground: Type.Object(ground, {
      description: "The land around it. Finer ground is up to each game.",
    }),
    biome: Type.String({ description: "What grows around it." }),
    rock: Type.String({ description: "The rock that lies below it." }),
    realm: Type.Optional(
      Type.String({ description: "Who rules it. If this is left out, it is independent." }),
    ),
    capital: Type.Boolean({ description: "Whether its realm is ruled from here." }),
    culture: Type.String(),
    religion: Type.String({ description: "What most people there believe." }),
    look: Type.Optional(
      Type.Object(
        { style: building.style, stonework, ornaments },
        { description: "What is typical of the way in which its people build now." },
      ),
    ),
    districts: Type.Array(
      Type.Object({
        id: Id,
        since: Type.Integer({ description: "The year in which it was needed." }),
        room: Type.Integer({
          minimum: 1,
          description: "People that it was built for. All of them together are the most that ever lived there, so some homes can be empty now.",
        }),
      }),
      { minItems: 1, description: "The parts in which it grew, from the oldest to the newest." },
    ),
    features: Type.Array(
      Type.Object({
        id: Id,
        kind: Type.String({
          description: "A building or a place in a local story, as named in the ruleset.",
        }),
        founded: { ...HistoryDate, description: "When it was built or began." },
        event: Type.String({ description: "The event that says why it is there." }),
        style: Type.Optional(building.style),
        material: Type.Optional(building.material),
        from: building.from,
        religion: building.religion,
        damaged: building.damaged,
        size: Type.Optional(Story.properties.features.items.properties.size),
        hidden: Story.properties.features.items.properties.hidden,
        reached: Type.Optional(
          Type.String({ description: "The feature that it is reached from." }),
        ),
        organisations: Type.Array(Type.String(), { description: "Who uses it." }),
        story: Type.Optional(Type.String({ description: "The local story that it belongs to." })),
      }),
      {
        description:
          "What it has to have, in order. It has homes and other ordinary places as well, which are up to the generator.",
      },
    ),
    relations: Type.Array(
      Type.Object({
        kind: Type.String({ description: "Such as `rivalry`, as in the ruleset." }),
        between: Type.Array(Type.String(), { minItems: 2, maxItems: 2, description: "Features." }),
        event: Type.String({ description: "The event that began it." }),
      }),
      { description: "What is still going on between them." },
    ),
    roads: Type.Array(
      Type.Object({
        road: Type.String(),
        quality: Type.Enum(["track", "road"]),
        towards: Towards,
        to: Type.Optional(
          Type.Object(
            {
              settlement: Type.String(),
              distance: Type.Integer({ minimum: 0, description: "Metres along the road." }),
            },
            {
              description:
                "The next settlement on the way. If this is left out, there is none where people live.",
            },
          ),
        ),
      }),
      { description: "The roads that leave it, and which way each of them goes." },
    ),
    sites: Type.Array(
      Type.Object({
        site: Type.String(),
        distance: Type.Integer({ minimum: 0, description: "Metres." }),
        towards: Towards,
      }),
      { description: "The tombs and other places that belong to it, which have briefs of their own." },
    ),
    buys: Goods("What it buys, the most first."),
    sells: Goods("What it sells, the most first."),
  },
  {
    mood: Type.Array(
      OpenList([
        "proud",
        "busy",
        "fading",
        "grieving",
        "wary-of-strangers",
        "divided",
        "secretive",
      ]),
      { description: "How it could feel to a visitor, from what happened there lately." },
    ),
    placement: Type.Array(
      Type.Object({
        feature: Type.String(),
        near: Type.String({ description: "Another feature, or a district." }),
      }),
      { description: "Where features could be." },
    ),
  },
  Hiding,
);
export type SettlementBrief = Type.Static<typeof SettlementBrief>;

const { customs, values } = Culture.properties;

export const CommunityBrief = createBrief(
  "community",
  "What a generator of ordinary residents has to know. There is one for every settlement where people live.",
  {
    population: Population,
    households: Households,
    wealth: Wealth,
    culture: Type.String({ description: "Its record has more about their ways." }),
    customs,
    values,
    religion: Type.String({ description: "What most of them believe." }),
    god: Type.String({ description: "The kind of god that they pray to, as in the ruleset." }),
    families: Type.Array(
      Type.Object({
        people: Type.String({ description: "As named in the ruleset." }),
        count: Type.Integer({ minimum: 1 }),
        households: Households,
        ages: Type.Object(
          {
            children: Type.Integer({ minimum: 0 }),
            grown: Type.Integer({ minimum: 0 }),
            old: Type.Integer({ minimum: 0 }),
          },
          { description: "How many are of each age." },
        ),
        adult: Type.Integer({ minimum: 1, description: "Age at which they count as grown up." }),
        elder: Type.Integer({ minimum: 1, description: "Age from which they are counted as old." }),
        children: Type.Number({ minimum: 0, description: "Children that a couple raises, on average." }),
      }),
      { minItems: 1, description: "How each people there lives, the largest first." },
    ),
    occupations: Type.Array(
      Type.Object({
        occupation: Type.String({ description: "As named in the ruleset." }),
        count: Type.Integer({ minimum: 1 }),
      }),
      {
        description:
          "What the grown-ups do, old and young. Those who serve an organisation or hide are among them.",
      },
    ),
    organisations: Type.Array(Type.String(), { description: "Those that are based there." }),
    notable: Type.Array(Type.String(), {
      description: "The ruler and generals who live there. They have briefs of their own.",
    }),
    tensions: Type.Array(
      Type.Object({
        kind: Type.String({
          description:
            "The relation of a local story, `foreign-rule` if its ruler took it by force, or `other-faith` if the capital believes something else.",
        }),
        event: Type.String({ description: "The event that began it." }),
        story: Type.Optional(Type.String()),
      }),
      { description: "What divides people. Everybody there knows about it." },
    ),
    knows: Type.Array(Fact, {
      description: "What anybody there can tell, because it matters to them.",
    }),
    told: Type.Array(Type.String(), {
      description: "The rumours and legends that people tell there. They are accounts, with briefs of their own.",
    }),
  },
  {
    speaksOf: Type.Array(Id, {
      description: "The greatest events there that the oldest can remember.",
    }),
  },
  Hiding,
);
export type CommunityBrief = Type.Static<typeof CommunityBrief>;

const {
  id: _ancient,
  building: _built,
  ruining: _ruining,
  finding: _finding,
  ...ancientPlan
} = AncientSite.properties;

export const AncientSiteBrief = createBrief(
  "ancient-site",
  "What a generator of tombs, dungeons and other places has to build, for a place that is older than the simulation.",
  {
    ...ancientPlan,
    biome: Type.String({ description: "What grows around it, or the kind of sea above it." }),
    rock: Type.String({ description: "The rock that lies below it." }),
    god: Type.Optional(Type.String({ description: "The kind of the god that it belongs to." })),
    magic: Type.Array(Type.String(), { description: "The sources of magic that are strong there." }),
    tales: Type.Array(Type.String(), {
      description: "What is true about it and the things in it, and what each people tells.",
    }),
  },
  { depicts: Type.Array(Id, { description: "Events that it could show." }) },
  {
    tales: Type.Array(Type.String(), {
      description: "Those tales whose truth nobody knows. The content can only tell their myths.",
    }),
  },
);
export type AncientSiteBrief = Type.Static<typeof AncientSiteBrief>;

const { id: _hook, open: _open, needs, clues, ...hookPlan } = Hook.properties;

export const HookBrief = createBrief(
  "hook",
  "What a generator of quests has to know.",
  {
    ...hookPlan,
    facts: Type.Array(Fact, {
      description: "What everybody there knows about it. If it is empty, somebody has to find out.",
    }),
  },
  {
    heard: Type.Array(Type.String(), {
      description: "Accounts that could make somebody curious, but do not give it away.",
    }),
  },
  { needs, clues },
);
export type HookBrief = Type.Static<typeof HookBrief>;

export type Brief =
  | HookBrief
  | SiteBrief
  | AccountBrief
  | ArtifactBrief
  | PersonBrief
  | SettlementBrief
  | CommunityBrief
  | AncientSiteBrief;
