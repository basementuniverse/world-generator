# World generator VERSION

Creates fantasy worlds by simulating their history. It makes the land, fills it with peoples, and runs centuries of settlement, trade, war and collapse. What comes out is a **world bundle**: structured data that your own program can turn into towns, dungeons, books and characters.

## Make a world

You need [Node](https://nodejs.org) 22.18 or later, and nothing else. There is nothing to install. Open a terminal in this folder, and run:

```sh
npm run worldgen -- generate --seed hello --preset small   # writes worlds/hello, in about 15 seconds
npm run worldgen -- map worlds/hello --all                 # draws maps of it
npm run worldgen -- help                                   # every command and option
```

To explore a world and watch its history, open the [viewer](https://basementuniverse.github.io/world-generator/), and choose the folder of the world in it. Your world stays on your computer.

## Use it

- [How to read a world bundle](docs/guides/bundle.md), in a program of your own
- [How to write a ruleset](docs/guides/ruleset.md): your own peoples, resources, religions and stories
- [How to write a deep history](docs/guides/deep-history.md): what happened before year 0

| Folder           | Contents                                                         |
| ---------------- | ---------------------------------------------------------------- |
| `docs`           | The guides, and the specification, which says what everything is |
| `rulesets`       | The general fantasy ruleset, to use or to copy                   |
| `deep-histories` | An example of what happened before year 0                        |
| `schemas`        | JSON Schemas for every file that you read or write               |
| `examples`       | A program that turns a bundle into notes for a tabletop campaign |
| `tests/samples`  | The very small world that the guide to bundles reads             |
| `lib`            | The program itself                                               |

A later version can make a different world from the same seed, so keep the worlds that you use. Bundles of this format stay readable: the [specification](docs/specification.md#94-versions-of-the-format) says what can change.

The source is at [github.com/basementuniverse/world-generator](https://github.com/basementuniverse/world-generator). It has the [MIT licence](LICENSE), and `THIRD-PARTY.txt` has the licence of the library inside it.
