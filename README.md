# World generator

Creates fantasy worlds by simulating their history. It makes the land, fills it with peoples, and runs centuries of settlement, trade, war and collapse.

The output is a **world bundle**: structured data about what exists, where it is, how it came to be, and what must be true about it. Separate content generators turn that data into towns, dungeons, books and characters, in whatever form a game needs.

**Status:** version 1. [Download a release](https://github.com/basementuniverse/world-generator/releases) to use it without the source, or look at a world in the [viewer](https://basementuniverse.github.io/world-generator/). What changes next is in the [roadmap](docs/roadmap.md#4-after-version-1).

It makes land, with climate, rivers, biomes, resources, regions and places such as harbours and passes. In its history, peoples spread, farm, starve and found settlements, which have simple names. The settlements trade by land and sea, wear roads into the land and put up buildings. What people know about farming, metalworking, seafaring and masonry spreads from place to place, and can be lost. The largest settlements begin realms, which have borders, generals and ruling families, whose members differ in character. Realms quarrel over borders, marry into each other's families, form alliances, demand tribute, break apart and unite. When a grievance runs deep enough, they go to war, with battles, sieges, heroes, victories against the odds, conquest and sometimes the destruction of whole settlements. Smiths make weapons with names for rulers, generals and heroes, which are inherited, captured, lost, or buried with their owners. Tombs are built for them, and some of the dead do not rest. The history also leaves ruins, battlefields, monuments, shrines, mines and old roads behind, and bandits, beasts and monsters move into some of them. A few become legends. Chroniclers write books about the wars, which can hold the clue to a haunting. Inscriptions, murals, rumours and legends tell of the past too, and the bundle records what each of them gets wrong or leaves out. Small things happen in settlements and mines as well, such as two taverns that become rivals, or bandits who hide in a mine because they are wanted. What is unresolved at the end becomes a hook for a quest, with clues that somebody can still find. A brief for each hook, settlement, tomb, book, artifact and notable person says what a content generator has to make, and another for the people of each settlement says who lives there and what they do. Victories unite realms, some of which become great powers, and when nothing holds them together any more they fall apart. Looking back, the history is divided into eras. Now and then something special happens, such as a god who helps in a hopeless war, or a hero who comes back from the dead to rule. An index lists what is on the map of every continent, region and realm.

- **Guides:** how to [read a world bundle](docs/guides/bundle.md), [write a ruleset](docs/guides/ruleset.md) and [write a deep history](docs/guides/deep-history.md)
- [Specification](docs/specification.md): what it does and why
- [Roadmap](docs/roadmap.md): the order of work
- [Ideas](docs/ideas.md): things to explore later

## Try it

You need [Node](https://nodejs.org) 22.18 or later.

```sh
npm install
npm run viewer                                          # open the viewer
npm run worldgen -- generate --seed hello               # create a world in worlds/hello, and describe it
npm run worldgen -- generate --seed hello --at 180 --out worlds/then  # the same world as it stood in year 180
npm run worldgen -- generate --seed hello --deep-history deep-histories/general-fantasy.json  # with facts from before year 0
npm run worldgen -- land --seed hello --out worlds/land  # create only the land, and describe it
npm run worldgen -- validate worlds/hello               # check it
npm run worldgen -- migrate worlds/old                  # bring a world of an older format to the present one
npm run worldgen -- map worlds/hello --all              # draw maps of the world, and of every continent, region and realm
npm run worldgen -- survey --worlds 20                  # make many worlds, and compare their histories
npm run worldgen -- help                                # every option
```

The viewer can generate a world itself, or open a folder that `generate` created. Drag to move the map, and scroll to zoom. Press Play to watch the history, and choose a settlement or realm to read about it. Choose any event to see what led to it, back to where it all began. The address holds the seed and size, so a link such as `#seed=4&size=standard&years=300` opens the same world.

## Working on it

| Folder                | Contents                                                      |
| --------------------- | ------------------------------------------------------------- |
| `packages/schemas`    | The definitions of settings, rulesets and bundle files        |
| `packages/simulation` | The generator itself, which runs in both Node and browsers    |
| `packages/cli`        | The `worldgen` command                                        |
| `packages/viewer`     | The viewer                                                    |
| `rulesets`            | The general fantasy ruleset                                   |
| `docs/guides`         | How to use it. A test runs every example in them              |
| `examples`            | Programs that use a bundle, and nothing else from here        |
| `deep-histories`      | An example of what happened before year 0                     |
| `schemas`             | JSON Schemas for other programs, written by `npm run schemas` |
| `tests/stored`        | Results that generated worlds are compared with               |
| `tests/samples`       | A small world in every version of the bundle format           |

- `npm run check` runs everything that a pull request must pass, except for building the viewer and the release.
- **The same inputs must give the same bytes on every computer.** In `packages/simulation`, use its own `math`, `RandomStreams` and `createId` instead of functions such as `Math.sin` or `Math.random`. A test looks for the unsafe ones.
- **When a change to generated worlds is intended**, raise the version in every `package.json` and in `packages/simulation/src/version.ts`, so that a new world never shares an id with an old one. Then run `npm run stored` and include the new result.

### Make a release

1. Raise the version as above, and describe the release in `docs/releases/<version>.md`. `npm run release` puts together what it holds in `dist/release`, and tries it.
2. After merging, run the [Draft release](https://github.com/basementuniverse/world-generator/actions/workflows/release.yml) workflow. It attaches everything to a draft that only you can see.
3. Read the draft under [Releases](https://github.com/basementuniverse/world-generator/releases), and publish it.

## Licence

[MIT](LICENSE)
