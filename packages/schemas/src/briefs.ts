import Type, { type TProperties } from "typebox";
import { Id } from "./common.ts";
import { Artifact, HistoryDate, Person } from "./history.ts";
import { Account, Claim, Fact, Haunting, Lair, Site, Story } from "./legacy.ts";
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
    { title: `${kind[0]!.toUpperCase()}${kind.slice(1)} brief`, description },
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
    condition: Type.Enum(["tended", "worked", "avoided", "occupied", "forgotten", "gone"], {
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
        sort: Type.Enum(["haunting", "people", "beast", "monster"]),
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
    tone: Type.Enum(["proud", "bitter", "weary", "fearful", "mournful", "devout", "wondering"], {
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

export type Brief = SiteBrief | AccountBrief | ArtifactBrief | PersonBrief;
