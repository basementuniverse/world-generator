# How to write a deep history

A deep history is what happened before the simulation begins: what the gods really are, who lived in the land before, which ruins they left, and where today's peoples came from. You write it once, and it fits every world. This guide builds a small one step by step.

A world does not need one. Without it, the peoples begin on empty land.

## 1. How it works

You write the story, and the generator finds a place for it. The file therefore never says _where_ something is. It says _what kind of place_ it is in, such as high up and far from the sea, and each world has its own.

Everything in it has two sides:

- the **truth**, which is what really happened
- **myths**, which are what the peoples of today say about it. They can be wrong, funny, or partly right, and each people can have another one.

If you mark something as `secret`, nobody in the world knows the truth. A game can still tell the myths, and let players work it out from what they find.

## 2. The smallest file

Create `deep-histories/river-turners.json`. All of these lists have to be there, but any of them can be empty:

```json
{
  "name": "river-turners",
  "version": "0.1.0",
  "description": "Giants who turned the rivers, and drowned in one of them.",
  "powers": [],
  "events": [],
  "sites": [],
  "arrivals": [],
  "magic": []
}
```

If you open this folder in [VS Code](https://code.visualstudio.com), it explains every property when you point at it, and underlines mistakes. For another editor, tell it to use [`schemas/deep-history.schema.json`](../../schemas/deep-history.schema.json).

Now fill the lists. The names of gods, peoples, biomes and resources are those of the [ruleset](ruleset.md).

## 3. Events

Write down what happened, in order. Years before the simulation are below 0, and no two events can share one. If an event led to another, say so under `causes`: the bundle keeps these links, so somebody can follow a ruin of today back to its beginning.

```json
{
  "events": [
    {
      "id": "turning-of-the-rivers",
      "title": "The Turning of the Rivers",
      "year": -1900,
      "gods": ["storm-bringer"],
      "truth": "Giants came down from the mountains and built dams, to lead the rivers to their own fields. They never asked {storm-bringer}, whose rivers they were.",
      "myths": [
        { "people": "humans", "text": "Giants drank the rivers dry, and that is why they were so tall." },
        { "people": "dwarves", "text": "It was good work. Nobody has built a better dam since." }
      ]
    },
    {
      "id": "night-of-water",
      "title": "The Night of Water",
      "year": -1420,
      "gods": ["storm-bringer", "harvest-mother"],
      "causes": ["turning-of-the-rivers"],
      "truth": "{harvest-mother} wanted the fields for her own people, and told {storm-bringer} where the largest dam was weak. It broke in one night.",
      "secret": true,
      "myths": [
        { "people": "humans", "text": "{storm-bringer} asked the giants for one cup of water, and they said no." }
      ]
    }
  ]
}
```

A name in braces stands for a god or a site, by its `id`. Every world gives them names of its own, so never write such a name yourself.

## 4. Sites and objects

A site is something that still stands, or lies in ruins. `built` and `ruined` name the events in which it was made and in which it fell. `features` says what a game should build there, and `objects` are things that are still inside.

```json
{
  "sites": [
    {
      "id": "broken-dam",
      "kind": "giant-dam",
      "where": { "height": { "min": 200, "max": 900 }, "fromSea": { "min": 40 } },
      "built": "turning-of-the-rivers",
      "ruined": "night-of-water",
      "god": "storm-bringer",
      "features": ["cracked-wall", "dry-lake-bed", "flooded-gatehouse"],
      "objects": [
        {
          "id": "gatekeepers-horn",
          "kind": "horn",
          "material": "silver",
          "truth": "The gatekeeper blew it all night, but everybody thought that it was the wind.",
          "myths": [{ "people": "dwarves", "text": "Blow it, and every tap in the world drips." }]
        }
      ],
      "truth": "The largest dam of the giants. Somebody had marked its weak stones with ears of wheat.",
      "secret": true,
      "myths": [{ "people": "humans", "text": "A wall that a giant built to keep his mother-in-law out." }]
    },
    {
      "id": "giant-steps",
      "kind": "giant-stairs",
      "count": { "least": 2, "most": 4 },
      "where": { "places": ["pass", "hill"] },
      "built": "turning-of-the-rivers",
      "features": ["steps-as-high-as-a-man", "worn-carvings"],
      "truth": "The giants came down here. All the carvings on them point to {broken-dam}."
    }
  ]
}
```

`where` can use the height, the temperature, the distance from the sea, a side of the world, and lists of biomes, rocks or natural places. If a world has no place like that, the site goes where most of it is true. The less you ask for, the better it fits.

Nobody knows of a site at first. During the history, people who live nearby may find it, and give it a name. One that nobody has found has no name, so a game can only say what it is, such as "a giant dam". If it belongs to a god, prophets of that god often appear there.

**Leave a trail.** Here, the steps point to the dam, and the marks on the dam say who betrayed the giants. No text ever has to tell the secret, because somebody who sees all of it can work it out.

## 5. Powers

A power is a god of the ruleset, and what it really is. You only need the ones that matter to your story.

```json
{
  "powers": [
    {
      "god": "harvest-mother",
      "interests": ["to have the best fields", "that nobody looks closely at the dam"],
      "relations": [{ "to": "storm-bringer", "kind": "debtor" }],
      "truth": "{harvest-mother} is kind to those who remember her, and to nobody else.",
      "secret": true,
      "myths": [{ "people": "halflings", "text": "{harvest-mother} never hurt anybody. She has not got the time." }]
    }
  ]
}
```

## 6. Arrivals

An arrival says when a people came to the land, and what it remembers. Those with a year before 0 already live there when the simulation begins. Those with a later year arrive in the middle of the history. At least one people has to be there in year 0. Peoples that you leave out simply live there from the beginning.

```json
{
  "arrivals": [
    {
      "people": "humans",
      "year": -60,
      "where": { "fromSea": { "max": 100 } },
      "truth": "The humans followed a dream of empty fields, which {harvest-mother} had sent to them.",
      "myths": [{ "people": "humans", "text": "Our grandmothers were lost, and too proud to turn back." }]
    },
    {
      "people": "orcs",
      "year": 80,
      "truth": "The orcs were driven out of the land beyond the mountains, and found that this one was taken."
    }
  ]
}
```

## 7. Magic

This says where magic comes from, who can use it, and what holds it. The simulation does nothing with it. It is for your game.

```json
{
  "magic": [
    {
      "id": "water-calling",
      "gods": ["storm-bringer"],
      "sites": ["broken-dam"],
      "resources": ["silver"],
      "truth": "Water still listens to the words that the giants used. It does not like to be reminded."
    }
  ]
}
```

## 8. Try it

```sh
npm run worldgen -- generate --seed hello --preset small --deep-history deep-histories/river-turners.json
npm run viewer    # then open worlds/hello
```

If something does not fit, the generator lists every mistake before it begins, such as a name in braces that is neither a god nor a site.

In the bundle, `records/ancient-sites.ndjson`, `records/powers.ndjson` and `records/magic.ndjson` say what became of everything, `legacy/tales.ndjson` has every truth and myth with the ids of that world, and `briefs/ancient-sites.ndjson` says what to build. The events are in the history, like all others. [How to read a world bundle](bundle.md) explains the rest.

[`deep-histories/general-fantasy.json`](../../deep-histories/general-fantasy.json) is a longer example.

## 9. What makes a good one

- **Few facts, with many traces.** Four events that left ruins, objects and quarrels are better than twenty that nobody can find.
- **Myths that disagree.** If each people tells it differently, players begin to ask what is true.
- **No instructions for today.** The simulation decides what happens after year 0, so say what a god wants, not what it will do.
- **More than one world.** Generate a few with different seeds. If the story only works when two things are close together, link them with a text such as "the carvings point to `{broken-dam}`" instead.
