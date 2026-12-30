# World generator roadmap

**Status:** approved, 25 December 2026. All milestones are finished, and version 1.0.0 is the first release. Section 4 has what could come next.

This is the order of work for version 1 of the world generator, as described in the [specification](specification.md). Codes such as L1 or H3 refer to its requirements.

The order follows three rules:

- **Get to a watchable history early.** The biggest risk is that the simulated history is dull. A small world that you can watch comes before any depth.
- **Try the output in a real game before building all of it.** One content generator reads a bundle halfway through, while the format is still cheap to change.
- **Always have something that runs.** Every milestone ends with a world you can open in the viewer.

## 1. What is decided

| Topic | Decision |
| --- | --- |
| R1 Merging | Gordon merges every pull request. At most three wait for review at a time, and new ones stop until those are merged. |
| R2 Viewer | Published as a web page with GitHub Pages, and updated with every merge. |
| R3 First test of the bundle | A dungeon generator in the RPG project builds the hero's tomb in milestone 4. A rough version is enough, because the aim is to find out what the data lacks. |

## 2. Overview

| Milestone | Result you can see | Steps |
| --- | --- | --- |
| 0. Foundations | A repository with checks running and an empty viewer | 5 |
| 1. Land | Explore generated continents, rivers and biomes | 7 |
| 2. First peoples | Watch two peoples spread, settle and trade | 7 |
| 3. Realms and wars | Watch 300 years of history on a small world | 6 |
| **Checkpoint A** | **Is the history interesting?** | |
| 4. One story, end to end | A hero's tomb goes from simulation to game | 6 |
| **Checkpoint B** | **Does the bundle give a game what it needs?** | |
| 5. Deeper history | 1,000 years on a Standard world | 9 |
| 6. Full legacy | Local stories, accounts, hooks and all briefs | 6 |
| 7. Version 1 | A documented release that others can use | 5 |

Each step is intended to be one pull request. That makes about 50, though some will split or merge as we learn more. I have not estimated dates, because the pace depends mostly on review and on how much tuning the history needs.

**The checkpoints are real stops.** If the history is dull at checkpoint A, we change the simulation before building anything on top of it.

## 3. Milestones

### Milestone 0: foundations

1. **Repository.** Git setup, MIT licence, README, `resources/` ignored, `docs/` included.
2. **Project structure.** TypeScript packages for the simulation, schemas, command line and viewer. Tests run with Vitest, and the viewer builds with Vite. *(T1)*
3. **Repeatable basics.** Seeded random streams, our own versions of the unsafe maths functions, id creation and sorted file output. *(T2, T3)*
4. **Automated checks.** Tests, plus a stored-result comparison on Linux, Windows and macOS. *(T4)*
5. **Bundle skeleton.** The manifest, first schemas, `worldgen generate` and `worldgen validate`, and a viewer that opens a bundle. *(B1, B2, B3, B6, T6)*

**Done when** the same command produces identical files on all three systems, and the viewer opens the result.

### Milestone 1: land

1. **Height.** Plates, continents, mountains and an ocean border.
2. **Map view.** Pan, zoom, switch layers, change the seed and regenerate in the viewer.
3. **Climate.** Temperature, wind and rainfall.
4. **Water and erosion.** Rivers, lakes and valleys. *(L1)*
5. **Biomes, soil and resources.** The first version of the ruleset file. *(B4)*
6. **Useful places and geographic areas.** Harbours, passes and fords, plus continents, regions and seas. *(L4)*
7. **Checks and command line.** Enough good land for each people, and a command that makes only the land. *(L2, L3)*

**Done when** ten different seeds all produce believable maps that you would be happy to explore.

### Milestone 2: first peoples

1. **Simulation loop.** Seasons, separate systems, small test maps, and snapshots over time. *(T5, H4)*
2. **Population and food.** Humans and dwarves grow, starve and migrate.
3. **Event log and settlements.** Settlements are founded, grow, shrink and become ruins. *(H1, H2)*
4. **Playback.** Play, pause, timeline, event list and a page for each settlement.
5. **Simple names.** One naming style for each people, so that the history is readable. Milestone 5 replaces this with full languages.
6. **Trade and roads.** Three resources, routes that strengthen with use, and construction records that say where materials came from.
7. **Knowledge.** Farming, metalworking, seafaring and masonry spread by contact and can be lost.

**Done when** ports, crossroads and mining towns appear in sensible places without being told to.

### Milestone 3: realms and wars

1. **Realms.** Influence, borders, rulers and simple succession.
2. **Notable people.** Founders, rulers, generals and heroes, with traits and close family.
3. **Diplomacy.** Alliances, marriages, tribute, splits, unions and grievances.
4. **War.** Causes, battles, conquest and destruction.
5. **History checks.** Replay the log and compare it with the final state, and export any saved year. *(H3, H6)*
6. **"Why?" view and survey.** Follow causes backward in the viewer, and compare many seeds with `worldgen survey`.

**Done when** a small world runs for 300 years and every war has a cause you can trace.

### Checkpoint A: is the history interesting?

You watch several worlds and read their events. I bring survey results from at least 100 seeds. We decide together whether to:

- continue
- spend time tuning
- change part of the design

We also set the first acceptable ranges for the survey and replace the speed targets with measured ones.

**Decided on 27 December 2026:** continue with milestone 4, after one round of tuning. The [specification](specification.md#111-speed-targets) has the ranges and the targets.

### Milestone 4: one story, end to end

This builds a narrow path through the legacy stage, enough for the hero's tomb and nothing more.

1. **Artifacts.** Makers, owners, inheritance, loss and burial.
2. **Tombs and a haunting.** A small set of sites derived from deaths and battles.
3. **One account.** A brief for a book about a war, which includes the facts needed to beat the haunting.
4. **Briefs.** The shared format, with the site, artifact, person and account kinds. *(G1, G5, B5)*
5. **Maps.** Entries and images for the world, continents, regions and realms, with roads, trade routes and rivers. *(M1, M2, M3)*
6. **Test in a game.** A rough content generator in the RPG project reads the bundle, as described in R3. This work happens in that project.

**Done when** a hero's tomb found by the simulation can be built in the RPG from its brief alone.

### Checkpoint B: does the bundle give a game what it needs?

We list what the test generator was missing, had to guess or did not use. The bundle format changes now, before the remaining briefs are written.

**What the tests found, December 2026.** The first test led to nine changes to the briefs. The RPG then built 335 tombs from about 20 worlds, 328 of them with nothing missing. Two things were changed because of it: every haunting now has a clue, and most haunted tombs hold a named weapon. The other findings are part of later steps:

- the balance between ways of fighting, and how each people builds: milestone 5, step 2
- one remembered deed for each person in a book, a mark that a book can describe an artifact by, and who and what a mural shows: milestone 6, step 2
- the land around a site, with its slope, the nearest water and the way its entrance faces: milestone 6, step 1


### Milestone 5: deeper history

1. **Speed.** Measure and improve until Standard worlds are practical to run repeatedly.
2. **Cultures.** Values, customs, building styles, mixing and splitting. This includes how a people builds, such as dwarves cutting rock, and a better balance between ways of fighting, because a few of them were far too common.
3. **Languages.** Sounds, stems, dialect notes, names that change over time and place names from earlier inhabitants. Each culture has a language, which drifts away from the one it came from.
4. **Religions and organisations.** Founding, spread, splits, ranks and libraries. Gods have a place on an alignment chart, religions shape the alignment of peoples, and alignment affects diplomacy.
5. **Deep history file.** Powers, ancient sites, arrivals and secret facts, with one general fantasy example.
6. **Changes to the land.** Disasters, disease, cleared forests and exhausted mines.
7. **Long-term balance.** Collapse, recovery, eras and nudges. Minor events are trimmed from the bundle. *(H5)*
8. **Special events.** The [library of special events](ideas.md#special-events-library) in the ruleset, including the few in which a god takes part. These are rare, marked in the event log, and can be switched off in the ruleset.
9. **More peoples.** Orcs, elves, goblins and halflings, as data only. If this needs new code, the ruleset design has failed and is corrected here.

**Done when** 1,000 years on a Standard world stays interesting to the end, and the survey ranges hold.

### Milestone 6: full legacy

1. **Remaining sites.** Ruins, battlefields, monuments, shrines, lairs and abandoned roads, with limits on how many are legendary. Each says how steep the land around it is, how near water is, and which way its entrance faces. *(G6)*
2. **Accounts.** Books, inscriptions, murals, rumours and legends, with recorded errors and omissions. A book sets people apart by what each is remembered for, and describes an artifact by a mark such as a jewel or an inscription. A mural lists the figures and things in it. *(G4)*
3. **Local stories.** Small events in settlements and sites, such as rival taverns and hidden bandits.
4. **Settlement and community briefs.** Including required features and the data for ordinary residents.
5. **Hooks.** Unresolved tensions, with clues that can be found. *(G3)*
6. **Consistency checks.** Confirm that required facts never conflict across a whole bundle. *(G2)*

**Done when** the survey finds the hero's tomb and the village quarrel from section 3.2 of the specification in many generated worlds.

### Milestone 7: version 1

1. **Format version 1.** Fix the schemas, store a sample bundle and add the first migration test.
2. **Second kind of user.** Make something small that is not the RPG from the same bundle, such as a page of notes for a tabletop campaign. This tests that the format favours no single game.
3. **Guides.** How to write a ruleset, write a deep history and read a bundle.
4. **Final tuning.** Survey ranges, speed and default settings.
5. **Release.** A versioned GitHub release with the command line, schemas and example worlds. Unpacked, it runs without installing anything else but Node.

**Done when** somebody who has never seen the project can generate a world and use its data by following the guides.

## 4. After version 1

These are in no fixed order:

- **Setup from a prompt.** An LLM turns a description and optional background into the starting files, which you check before pressing play.
- **Next steps.** A bundle describes a world that stands still, but many things in it are only half resolved when the simulation ends: wars, unrest, rising tensions, peoples and beliefs forced together in small towns. These could come with guidance on what might happen next, for games to build questlines from. Quick notes, to explore later:
  - It could grow out of hooks, which already say who is involved, what each side wants and what somebody has to know. What is missing is where each could lead.
  - A situation could have several possible outcomes, each with the triggers that bring it about and what would change in the world. The player might choose a side and tip the balance, as with the Stormcloaks and the Empire in Skyrim.
  - No outcome is marked as the real one, and no side as the right one. The generator still does not decide how anything ends, which leaves room for role-playing.
  - One way to find outcomes might be to run the simulation onwards from the end a few times, and see where it goes.
  - Small situations could belong to larger ones, so that a quarrel in a town is part of a war.
  - Acting it out while a game runs belongs in that game. The world generator only gives hints.
- **Climate profiles.** A setting that chooses how temperature is arranged: cold north and hot south (the default), cold poles and a hot equator, an ice world or a hot world.
- **Steering.** Scenario files that shape a history while it runs.
- **Gods and magic that act freely**, beyond special events, or a simulated history of the gods.
- **A full tabletop guide** made from a bundle.
- **More rulesets.**

## 5. How we work

- **Each pull request** says what changed, how to see it in the viewer and what I would like you to look at.
- **Changes to generated worlds are always pointed out.** The stored results are updated in the same pull request, with before and after images when the map or history looks different.
- **Tuning is separate from new features**, so you can judge each by itself.
- **The specification stays current.** If the work shows that part of it is wrong, the same pull request proposes the correction.
- **Your game's private setting stays out of this repository.** Its ruleset and deep history belong in the RPG project.
