# Notes for a tabletop campaign

Writes a page about one settlement and the land around it: what is going on, what people tell, who lives there, what is nearby and how it came to be. Boxes hold what only the game master should know. Print it, or read it on a screen.

```sh
npm run worldgen -- generate --seed 6 --preset small --deep-history deep-histories/general-fantasy.json
node examples/tabletop/notes.mjs worlds/6
```

| Option                | What it does                                                           |
| --------------------- | ---------------------------------------------------------------------- |
| `--settlement <name>` | Which settlement (default: one where a lot is going on)                |
| `--players`           | Leave out all secrets, for a page that the players can have            |
| `--out <file>`        | Where to write the page (default: the name of the settlement, `.html`) |

It is also an example of how to use a bundle. It has no dependencies and shares no code with the world generator, so you can copy the folder and change it:

- `bundle.mjs` reads the files, and finds a record, a name or a brief by its id.
- `words.mjs` turns facts and events into sentences. A bundle never contains finished text about its world, so this is where a game puts its own voice. Kinds that it does not know are left out.
- `map.mjs` draws the map from the shapes and lines in the bundle.
- `notes.mjs` chooses what goes on the page.
