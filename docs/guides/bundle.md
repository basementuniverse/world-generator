# How to read a world bundle

A world bundle is a folder of data about one world: its land, its history, and what the history left behind. This guide shows how to use one in your own program. You do not need any code from this project, only something that can read JSON.

The examples are in JavaScript, and together they are one program. They read a small world that comes with this repository, so you can run them without making one: put them into a file such as `read.mjs` in the main folder, and run `node read.mjs`. To use a world of your own, make one and change the first line:

```sh
npm run worldgen -- generate --seed hello --preset small   # writes worlds/hello
```

## 1. Open it

There are three kinds of file:

| Ending    | What it is                                                                  |
| --------- | --------------------------------------------------------------------------- |
| `.json`   | One JSON document                                                           |
| `.ndjson` | A list, with one JSON document on every line                                |
| `.bin`    | A map: only numbers, one after the other. The manifest says how to read it. |

Begin with `manifest.json`, and look at `formatVersion` before anything else. This guide is about version 1.

```js
import { readFileSync } from "node:fs";

const folder = "tests/samples/format-1";
const readText = (path) => readFileSync(`${folder}/${path}`, "utf8");
const readList = (path) =>
  readText(path)
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line));

const manifest = JSON.parse(readText("manifest.json"));
if (manifest.formatVersion !== 1) throw new Error("This program reads format version 1.");

// The year in which the world is seen. After this, nothing has happened yet.
const now = manifest.year ?? manifest.settings.years;
console.log(`A world in year ${now}, with ${manifest.files.length} files`);
```

`worldId` is different for every world. If your game keeps something that belongs to a world, such as a saved game, keep the `worldId` with it.

## 2. Find what an id stands for

Everything has an id, such as `settlement-vqt5g5byqqe`. The part before the code says what kind of thing it is, and this is where to find it:

| Folder         | What is in it                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| `land/`        | Regions, seas and other areas, rivers, lakes, deposits, places such as harbours, and maps                    |
| `history/`     | Every event, and maps of how the world changed                                                               |
| `records/`     | What there is or was: settlements, realms, people, wars, artifacts, sites and more                           |
| `legacy/`      | What the history left behind: accounts such as books and rumours, local stories, grievances, tales and hooks |
| `briefs/`      | What to build for each thing (section 3)                                                                     |
| `names/`       | The name of everything that has one                                                                          |
| `languages/`   | How each culture speaks, and what you need to make more names                                                |
| `maps/`        | What to draw on a map of each continent, region and realm                                                    |
| `ruleset.json` | What the words mean, such as the kinds of site, building and people                                          |

Records do not hold names, so look them up:

```js
const names = new Map(readList("names/names.ndjson").map(({ id, name }) => [id, name]));

// Records stay when something is gone. An abandoned settlement is a ruin now.
const settlements = readList("records/settlements.ndjson").filter((own) => !own.abandoned);
console.log(`${settlements.length} settlements, such as ${names.get(settlements[0].id)}`);
```

Every line of every file follows a JSON Schema in [`schemas`](../../schemas), which says what each property means. A file is named after what is on one line, so `schemas/settlement.schema.json` describes `records/settlements.ndjson`. The list of files in the [specification](../specification.md#9-the-world-bundle) shows where everything is.

## 3. Build something from its brief

If you only read one part of a bundle, read the **briefs**. A brief collects all that is known about one thing, so that you can build it without reading other files:

| Part      | What to do with it                                                                         |
| --------- | ------------------------------------------------------------------------------------------ |
| `must`    | Make sure that all of this is true. Other briefs rely on it.                               |
| `may`     | Use it, or do something better.                                                            |
| `hidden`  | Your game needs to know it, but do not tell the player.                                    |
| `secret`  | Never show or say this here. The player has to find it out somewhere else.                 |
| `names`   | The names of everything in this brief, by id                                               |
| `sources` | The events that it comes from                                                              |

Its `subject` is the id of the record that it is about. A settlement has two briefs: one for its buildings, and one for the people who live there.

```js
const briefs = readList("briefs/settlements.ndjson");
const [largest] = briefs.sort((a, b) => b.must.population - a.must.population);
const { must, may } = largest;

console.log(`${largest.names[largest.subject]} has ${must.population} people`);
// Some features are hidden. The place needs them, but nobody should be told about them.
const seen = must.features.filter((feature) => !feature.hidden);
console.log(`Buildings: ${seen.map(({ kind }) => kind).join(", ")}`);
console.log(`It feels ${may.mood.join(" and ")}`);
```

A brief does not say where the streets are, how a tomb is laid out or how strong an enemy is. That is for your game to decide. `strength` and `importance` go from 0 to 1, and only compare things within one world.

Everything is in metres and in real numbers of people. Your game can make the land smaller, and put 50 people where the brief has 1,000. Keep rooms and buildings at their real size.

## 4. Keep the secrets, and give the clues

A **hook** is something that is still unresolved: a haunted tomb, an artifact that was lost, a quarrel between two taverns. Its brief says who is involved and what each side wants. It never says who is right or how it ends, because that is up to the players.

If somebody has to find something out first, `hidden.needs` says what, and `hidden.clues` lists every place where they can:

```js
const accounts = new Map(readList("legacy/accounts.ndjson").map((own) => [own.id, own]));

const haunting = readList("briefs/hooks.ndjson").find((hook) => hook.must.kind === "haunting");
const tomb = haunting.must.about;
console.log(`${haunting.names[tomb]} is haunted`);
const [{ value }] = haunting.hidden.needs;
console.log(`What to find out: how somebody fought, which is ${value}`);
for (const { account, settlement } of haunting.hidden.clues) {
  const { kind, about } = accounts.get(account);
  console.log(`A ${kind} about ${names.get(about)} is in ${names.get(settlement)}`);
}
```

Words such as `single-combat` come from the ruleset. Look them up in `ruleset.json` to see what they mean. Here, somebody who still fights as they did in life can be beaten in the same way:

```js
const ruleset = JSON.parse(readText("ruleset.json"));
const { weakness } = ruleset.manners.find(({ id }) => id === value);
console.log(ruleset.weaknesses.find(({ id }) => id === weakness).description);
```

Books, inscriptions, murals, rumours and legends are all **accounts**, and some of them are wrong. The brief of an account lists what it says: `facts` are true and `claims` are not. Write both in the same way, so that a player cannot see the difference. The errors, and what is missing, are under `hidden`.

## 5. Ask why

Every event lists the earlier events that led to it, under `causes`. Follow them, and you have the story of anything:

```js
const events = new Map(readList("history/events.ndjson").map((event) => [event.id, event]));

let event = events.get(haunting.sources.at(-1));
while (event) {
  const { type, date, place } = event;
  console.log(`Year ${date.year}: ${type} at ${names.get(place.settlement ?? place.region)}`);
  event = events.get(event.causes[0]);
}
```

`participants` says who took part and in which role, `outcome` says what came of it, and `significance` says how much it mattered. The kinds of outcome depend on the type of event. A year has `settings.calendar.daysPerYear` days, and day 0 is the first day of spring. Years before 0 are from the deep history.

## 6. Read a map

Positions are in metres. `x` goes east and `y` goes south from the north-west corner of the world. Every map is a grid of numbers, row by row from the north. The manifest lists the maps under `grids`:

```js
const readers = {
  uint8: (bytes, at) => bytes.readUInt8(at),
  uint16: (bytes, at) => bytes.readUInt16LE(at * 2),
  uint32: (bytes, at) => bytes.readUInt32LE(at * 4),
  float32: (bytes, at) => bytes.readFloatLE(at * 4),
};

/** The value of a map at a position. Maps of the history have one grid for each year in `years`. */
function readAt(layer, { x, y }, year = now) {
  const grid = manifest.grids.find((own) => own.layer === layer);
  const { columns, rows, spacing, origin, numberType, years = [year] } = grid;
  const column = Math.round((x - origin.x) / spacing);
  const row = Math.round((y - origin.y) / spacing);
  const time = years.findLastIndex((saved) => saved <= year);
  const at = (time * rows + row) * columns + column;
  const value = readers[numberType](readFileSync(`${folder}/${grid.path}`), at);
  // Some maps hold a position in a list of names.
  return grid.names ? grid.names[value] : value;
}

console.log(`The land there is ${readAt("biome", must)}, ${Math.round(readAt("height", must))} m up`);
console.log(`Humans nearby in year 0: ${readAt("population-humans", must, 0)}`);
```

Each entry also has a `meaning`, in words. Rivers, roads, coastlines and borders are not maps but lines and shapes with exact positions, so use those when you draw or build them. `maps/index.ndjson` lists what is on a map of each continent, region and realm, and how important it is.

If you only want pictures, `npm run worldgen -- map worlds/hello --all` draws every map as an SVG image.

## 7. Be ready for more

The format can grow without a new version, so write your program like this:

- **Skip what you do not know:** a file, a property, or a word such as a new kind of hook. If it is a feature under `must`, say so instead, because your game would lack something that others rely on.
- **Do not rely on what is optional.** The schemas say what is always there. A bundle that somebody made with `worldgen land` has only the land.
- **Check a `ruleset.json` with `bundle-ruleset.schema.json`,** and a `deep-history.json` with `bundle-deep-history.schema.json`. The schemas without `bundle` in their names are for people who write such files, and refuse everything that they do not know.
- **Do not use the same seed to get the same world again** after an update of the generator. Keep the bundle.

`npm run worldgen -- migrate <folder>` brings a world of an older format version to the present one. The rules are in the [specification](../specification.md#94-versions-of-the-format).

## What the program prints

```text
A world in year 150, with 97 files
19 settlements, such as Blackworth
Blackworth has 772 people
Buildings: hall, granary, market, temple, healers-hut, meeting-house, tavern, bridge, farmhouse, farmhouse, tavern, tavern, walls
It feels proud and divided and busy
Green Mound of Yavanis Thaerion is haunted
What to find out: how somebody fought, which is single-combat
A book about Quelin War is in Celthrad
A book about Quelin War is in Blackworth
A life about Yavanis Thaerion is in Barley
A life about Yavanis Thaerion is in Blackworth
It keeps to the rules of a duel against one opponent, and holds nothing back against several.
Year 118: heroic-deed at Quelin
Year 118: battle at Quelin
Year 118: war at Blackworth
Year 116: split at Eradorel
Year 112: persecution at Eradorel
Year 91: conquest at Eradorel
Year 91: siege at Eradorel
Year 91: war at Blackworth
Year 4: discovery at Quelin
The land there is grassland, 730 m up
Humans nearby in year 0: 315
```

For a larger example, see [`examples/tabletop`](../../examples/tabletop), which turns a bundle into campaign notes that you can print.
