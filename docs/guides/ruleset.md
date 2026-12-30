# How to write a ruleset

A ruleset describes a kind of world: its peoples, cultures, gods, metals, buildings, monsters and everything else that has a name. The generator itself knows none of them. This guide shows how to change the general fantasy ruleset, add a people, and check that the result still makes good histories.

You need no programming. A ruleset is one JSON file.

## 1. Begin with a copy

```sh
cp rulesets/general-fantasy.json rulesets/marshes.json
npm run worldgen -- generate --seed hello --preset small --ruleset rulesets/marshes.json
```

Change `name`, `version` and `description` at the top of the copy. A world records the whole ruleset, so a world made with a changed ruleset is always a different world, even with the same seed.

If you open this folder in [VS Code](https://code.visualstudio.com), it explains every property when you point at it, suggests names, and underlines mistakes in any file in `rulesets`. For another editor, tell it to use [`schemas/ruleset.schema.json`](../../schemas/ruleset.schema.json). That schema describes every property, so this guide does not.

The generator refuses a ruleset that it cannot use, and lists everything that is wrong with it. It does so before it makes the world, so you do not have to wait.

## 2. What is in it

Almost everything is a list of things with an `id`, and the lists refer to each other by those ids. An id has only lower-case letters, digits and hyphens.

| Subject      | Lists                                                                           |
| ------------ | ------------------------------------------------------------------------------- |
| Land         | `rocks`, `biomes`, `resources`, `disasters`                                     |
| Peoples      | `peoples`, `cultures`, `languages`, `soundChanges`, `customs`, `styles`         |
| Beliefs      | `gods`, `tenets`, `religions`, `alignment`                                      |
| Society      | `knowledge`, `buildings`, `organisations`, `occupations`, `diseases`, `manners` |
| What is left | `artifacts`, `marks`, `sites`, `dwellers`, `hauntings`, `weaknesses`, `stories` |
| The unusual  | `specialEvents`, `nudges`, `legends`                                            |

Three things to know before you change anything:

- **In some lists, the order matters.** For `rocks`, `biomes` and `occupations`, the first entry whose conditions fit is used, so the last one must have no conditions. For `sites` of the same purpose and for `dwellers`, those that come first are also tried first.
- **One of each kind.** Every culture has one custom of each `kind` in `customs`, and every religion has one tenet of each `kind` in `tenets`. If you add a new kind, every culture or religion needs one.
- **You can leave a lot out.** These lists can be empty: `soundChanges`, `marks`, `diseases`, `disasters`, `nudges`, `specialEvents`, `hauntings` and `organisations`. Others can be empty if nothing refers to them any more.

## 3. Change some numbers

Try small changes first, and look at the result: run `npm run viewer`, and open the folder of the world that you made.

- **Fewer or more wars:** the `temperament` of each people, above all `ambition`.
- **A more dangerous world:** `each` in `diseases` and `disasters` is the number of years between two of them, so a lower number means more. In `dwellers`, raise `chance`.
- **No gods who act:** give a special event `"off": true`, or empty `specialEvents`.
- **Other names:** change the `stems`, `forms` and `persons` in `languages`.

## 4. Add a people

A people needs an entry in four lists. The rest can stay as it is, because cultures and religions can share customs, building styles, gods and tenets.

As an example, here are the marshfolk. They are small, patient, and live where nobody else wants to.

**The people.** `home` says where they like to live, which decides almost everything about their history. `least` is the number of history cells of good land without which a world is refused.

```json
{
  "peoples": [
    {
      "id": "marshfolk",
      "colour": "#4f9a94",
      "home": {
        "biomes": {
          "marsh": 1,
          "rainforest": 0.9,
          "temperate-rainforest": 0.9,
          "mixed-forest": 0.7,
          "broadleaf-forest": 0.7,
          "savanna": 0.6,
          "grassland": 0.5,
          "boreal-forest": 0.4
        },
        "soil": 0.3,
        "mountains": 0,
        "least": 4
      },
      "life": { "adult": 12, "old": 60, "children": 3.4 },
      "succession": "chosen",
      "temperament": {
        "ambition": 0.35,
        "boldness": 0.3,
        "honour": 0.6,
        "warcraft": 0.4,
        "stewardship": 0.55
      },
      "growth": 0.013,
      "density": 7,
      "knows": ["farming"],
      "restlessness": 0.3,
      "start": { "people": 1800, "reach": 60 }
    }
  ]
}
```

**Their first culture.** Other cultures will grow out of it during the history.

```json
{
  "cultures": [
    {
      "id": "reed-villages",
      "people": "marshfolk",
      "values": {
        "honour": 0.6,
        "glory": 0.2,
        "wealth": 0.45,
        "tradition": 0.7,
        "openness": 0.4,
        "freedom": 0.6
      },
      "customs": [
        "silent-nod",
        "night-of-masks",
        "songs-of-truth",
        "first-watch",
        "news-for-supper",
        "vote-of-all"
      ],
      "style": "stacked-logs",
      "fights": { "ambush-and-raid": 2, "clever-tricks": 1.5, "leads-the-charge": 0.3 },
      "makes": { "spear": 1, "dagger": 0.6 },
      "graves": { "home": "barrow", "battlefield": "cairn" },
      "language": "reed-speech"
    }
  ]
}
```

**Their language.** The first part of a name comes from `stems`, and `forms` says what to do with it: `{}` is where the stem goes. `other` is for everything without forms of its own, so you can begin with a few and add more later. Real languages need more stems than this: with fewer than about 40, many places have similar names.

```json
{
  "languages": [
    {
      "id": "reed-speech",
      "stems": [
        { "form": "Ibbel", "meaning": "still water" },
        { "form": "Oolo", "meaning": "frog" },
        { "form": "Sessa", "meaning": "reed" },
        { "form": "Mirru", "meaning": "mist" },
        { "form": "Tamba", "meaning": "drum" },
        { "form": "Weshi", "meaning": "willow" },
        { "form": "Gulla", "meaning": "deep mud" },
        { "form": "Plim", "meaning": "rain" },
        { "form": "Hesh", "meaning": "heron" },
        { "form": "Lomma", "meaning": "eel" },
        { "form": "Nubi", "meaning": "lily" },
        { "form": "Yessel", "meaning": "slow river" }
      ],
      "forms": {
        "settlement": ["{}wen", "{}dab", "{} Stilts"],
        "region": ["{}mere", "{} Wetlands"],
        "realm": ["Council of {}", "Waters of {}"],
        "family": ["{}ash", "{}ulu"],
        "god": ["{}oa", "Old {}"],
        "war": ["{} War"],
        "other": ["{}"]
      },
      "persons": {
        "female": ["Ama", "Bessu", "Illi", "Lulla", "Mossa", "Nenna", "Shuli", "Wenna"],
        "male": ["Bubbo", "Dabbi", "Gorro", "Hummo", "Oddu", "Pollo", "Tummi", "Wollo"]
      },
      "address": {
        "stranger": "dry-foot",
        "friend": "mud-kin",
        "elder": "old croaker",
        "ruler": "first voice"
      },
      "sayings": [
        { "text": "Still water sees everything." },
        { "text": "Who shouts, sinks.", "value": "glory", "when": "low" },
        { "text": "The reeds remember.", "value": "tradition", "when": "high" }
      ]
    }
  ]
}
```

**Their first religion.**

```json
{
  "religions": [
    {
      "id": "listening-water",
      "people": "marshfolk",
      "god": "lady-of-the-moon",
      "tenets": [
        "gifts-in-the-ground",
        "trust-yourself",
        "others-are-lost",
        "nothing-remains",
        "chosen-by-elders"
      ]
    }
  ]
}
```

Add each entry to the end of its list. Then see whether the worlds have enough land for them, which takes only a few seconds:

```sh
npm run worldgen -- land --seed hello --preset small --ruleset rulesets/marshes.json
```

The end of the output lists the good land of each people. If it is often too little, add biomes to their `home` or lower `least`.

**Everybody shares the same land.** The more peoples there are, the fewer of each should be there at the beginning. In the general fantasy ruleset, each of the six begins with about 2,000. If you add several peoples, lower `start.people` for all of them, or there will be many more wars.

## 5. Words that the generator knows

You can invent every id. A few words have a meaning of their own, though:

| Where                                   | Words                                                                                                                                                                                               |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uses` of a resource                    | Realms fight over what is good for `weapons` or `money`, and armies are stronger with `war`. All other uses are yours: a building, artifact or site asks for a `material` with a certain use         |
| `after` in `stories`                    | Types of event, such as `famine`                                                                                                                                                                    |
| `because` in `sites`                    | Depends on the purpose of the site. The schema lists them                                                                                                                                           |
| `deaths` in `hauntings`                 | Ways to die, such as `battle`                                                                                                                                                                       |
| `forms` in `languages`                  | Kinds of thing that need a name. The schema lists them                                                                                                                                              |
| `values` of a culture, and temperaments | The same six values and five traits in every ruleset                                                                                                                                                |

The words in a ruleset also end up in the bundle, where a game reads them. If your game cannot show a `bow` or a `drake`, take it out of the ruleset, or tell the game what to use instead.

## 6. Check that the histories are good

One world tells you little, because every seed is different. Make many of them and compare:

```sh
npm run worldgen -- survey --worlds 20 --ruleset rulesets/marshes.json
```

This takes a few minutes. For each measure, it shows the lowest value, the highest one, and three between them. For small worlds with 300 years, we look for this:

| Measure                                       | In most worlds                              |
| --------------------------------------------- | ------------------------------------------- |
| Realms at the end                             | 4 to 20                                     |
| Wars each century                             | 2 to 20                                     |
| Settlements destroyed by war                  | At most 6                                   |
| People in the largest realm                   | Less than 60% of all people in realms       |
| Peoples that survive                          | All of them                                 |
| Events that needed a nudge                    | Less than 1%                                |

When something is wrong, these are the usual reasons:

| What you see                         | What to try                                                                                          |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| A people dies out                    | More good land in `home`, a higher `density` or `growth`, or more people in `start`                  |
| One people is everywhere             | Fewer biomes in `home`, or a lower `density`, `growth` or `restlessness`                             |
| Wars all the time                    | Less `ambition`, or fewer people at the start                                                        |
| Nothing happens                      | More `ambition`, or resources that only some regions have, so that people need each other            |
| One realm rules the world            | More peoples or more `freedom` in their cultures. The nudges help too, but use them last             |
| Something that you added never comes | Its `chance` is too low, its `apart` too high, or its conditions are never true. Try it with `chance` at 1 |

The survey does not say whether a history is worth reading. Open a few worlds in the viewer, choose an event that you like, and see what led to it.
