# World generator specification

**Status:** version 1 of the design, 24 December 2026. Every question raised so far is answered. The [roadmap](roadmap.md) covers the order of work.

The world generator creates fantasy worlds by simulating their history. It makes the land, fills it with peoples, and runs centuries of settlement, trade, war and collapse. Its output is structured data about the world: what exists, where it is, how it came to be, and what must be true about it.

It does not make finished game content. Separate **content generators** read the data and produce town layouts, dungeons, books, characters and so on, in whatever form their game needs.

```
World generator   ->   world bundle   ->   content generators   ->   game
(this project)         (data)              (each game's own)
```

The first user is a 3D RPG, whose content generators will be part of its editor. The same bundle should also suit a 2D farming game or a tabletop campaign.

Section 1 records what is decided. Section 2 lists smaller choices that can still be overruled.

## 1. What is decided

| Topic | Decision |
| --- | --- |
| Role | The world generator outputs data. Content generators elsewhere make the content. The game generates nothing while it runs. |
| Q1 Scale | Data uses realistic distances and times. Content generators rescale it. A ratio of 20 is the first value to test. |
| Q2 Size | The RPG's world is a few thousand square kilometres in the game. Travel between realms should be a serious journey. |
| Q3 Places | No layouts. The data states what a place must contain, and content generators design it. |
| Q4 Ordinary people | Made by content generators, guided by population data, customs and naming data. |
| Q5 Supernatural | The first histories are mostly mundane, with a few supernatural elements. Gods act only in rare special events, which the event log marks and the ruleset can switch off. |
| Q6 Text | The generator writes no prose. It describes what a text must say. |
| Q7 Setting | Peoples and settings are data. The general shape is classic fantasy. |
| Q8 Control | You choose the starting settings. Steering a history while it runs may come later. |
| Q9 Repository | Public. `resources/` is ignored by git. |
| Q10 Names | The world generator names everything it keeps a record of, so all content agrees. It also exports naming data, so content generators can name everything else in a matching style. |
| Q11 Terrain | The world generator maps continents, regions and realms, with places, roads, trade routes and rivers. Walkable ground is made by a content generator in each game's editor. |
| Q12 Deep history | Supplied as starting data, not simulated. |
| Q13 Licence | MIT. |

## 2. Choices I made without asking

| # | Choice | Reason |
| --- | --- | --- |
| A1 | A history cell is 10 km by default, and is a setting. | It gives realistic space for realms and trade. Smaller cells suit a single island or valley. |
| A2 | The simulation advances one season at a time. | Harvests, winters and campaigning seasons then cause events. Yearly steps would be about four times cheaper but much blunter. |
| A3 | The calendar is a setting. The RPG's settings use its own 112-day year. | Dates and travel times then match the game without conversion. Other worlds can use a longer year. |
| A4 | Worlds are flat rectangles, surrounded by ocean by default. North to south covers a range of latitudes. | This is simple for games to use. An ocean border avoids an artificial edge. |
| A5 | Heights are realistic, limited to 5,000 m above or below the sea. | Climate then needs no special treatment. A game can shrink height separately from distance. |
| A6 | Coastlines and mountains do not change during history. Forests, soil, mines and roads do. | People can change the land, while geology stays simple. |
| A7 | Rivers come from calculating where water drains, not from dropping random rain. | Every river reaches a lake or the sea, and has a known flow at every point. |
| A8 | Realms are named records, but their borders emerge from spreading influence. | Rulers, treaties and names need something to belong to. |
| A9 | The history viewer runs in a web browser, using the same simulation code as the command line. | You can watch a world run live. |
| A10 | Underground settlements are recorded on the surface cell above them. | Dwarf holds work without a second map. |
| A11 | The repository includes a general fantasy ruleset. A game's private setting stays in that game's own project. | A public repository would reveal any secrets in a game's story. |
| A12 | There is no shared code package. This project publishes the bundle schemas, and each user copies the version it supports. | You said a package may not be necessary. |

## 3. Goals and limits

### 3.1 What it must achieve

1. **Everything has a reason.** Any town, ruin, road, artifact or grudge can be traced back to the events and geography that produced it.
2. **The history is interesting to read and watch** before any game uses it.
3. **It is repeatable.** The same seed, settings, ruleset and generator version always give the same world.
4. **It favours no particular game.** The bundle contains nothing specific to one engine, art style or type of game.
5. **It can be tuned.** Settings and world content are data, and the effects of a change can be measured.

### 3.2 Examples of success

The generator succeeds when it produces situations of this kind without any of them being scripted. The hero's tomb and the village quarrel should turn up in many worlds, and the survey counts them.

**The hero's tomb.** The bundle contains:

- a named hero who mattered in a real war in the event log
- a weapon the hero owned, with its own record of makers and owners
- a tomb at a definite place, containing that weapon
- a book held by an organisation the player could join, whose brief says it must describe the war and how the hero fought
- a haunting at the tomb, whose weakness is one of the facts the book must include

**The port and the oak.** This one only illustrates that everything has a reason (goal 1). It is good to see, but it is not a measure of success, and nothing is tuned to make it more common. The bundle contains:

- a port where a busy land route meets the sea
- a partner port across the water, whose realm separated peacefully from the first port's realm
- a building material in one port that does not occur nearby
- trade records showing where the material came from, and when

**The village quarrel.** The bundle contains:

- a village that must have two rival taverns, with the event that made them rivals
- a mine that must have a hidden section, where bandits are avoiding the city guard
- a reason the bandits are wanted, in the event log

### 3.3 Not included

- Town, castle, dungeon or building layouts
- Finished prose, dialogue or scripted quests
- Ordinary residents as individuals
- Artwork, models and sound
- The content generators, and any importer for a particular game
- Running the simulation inside a game

## 4. How it works

```
settings + ruleset + seed
        |
1. Land           height, climate, rivers, biomes, resources
        |
2. Deep history   optional: powers, ancient sites, origins of peoples
        |
3. History        settlements, trade, realms, notable people
        |            writes the event log
4. Legacy         ruins, artifacts, accounts, local stories, briefs
        |
world bundle  ->  viewer, content generators
```

Each stage reads the output of the earlier ones. The history stage never writes stories. The legacy stage reads the event log and derives them.

### 4.1 Scale

Everything in the bundle uses realistic units: metres, days, and numbers of people. The generator does not know how large the finished game world will be.

A content generator applies its game's scale. These figures use the RPG's starting ratio of 20:

| Preset | History cells | World in the bundle | In the game at 1:20 | Game area |
| --- | --- | --- | --- | --- |
| Small (development, tests) | 64 x 64 | 640 km per side | 32 km per side | 1,024 km² |
| **Standard** | 128 x 128 | 1,280 km per side | 64 km per side | 4,096 km² |
| Large | 256 x 256 | 2,560 km per side | 128 km per side | 16,384 km² |

- **Standard fits the size you described.** The areas above include sea.
- **Buildings and tombs are not scaled.** A room of 8 metres is 8 metres in the game too, because people have to fit in it. Only the land between them shrinks. Tombs are therefore at least 2 km apart in the bundle, which is still 100 metres at 1:20.
- **You can change the ratio later without generating a new world.** At 1:10, the same Standard world would be 128 km per side in the game.
- **The ratio of 20 matches the RPG's clock**, which runs 20 times faster than real time. A journey the history calls "two days on foot" then takes a walking player about two game days. A different ratio would break that match unless the clock changed too.
- **Travel time also depends on movement speed.** At a steady run of 5 m/s, crossing a 64 km world in a straight line takes about 3.6 hours. At a walk of 1.4 m/s it takes about 12.7 hours. A journey between neighbouring realms is much shorter than that, so if it feels too quick, slower travel or a ratio of 10 would lengthen it.
- **Height can use its own ratio.** Dividing by 10 fits the 5,000 m limit within the RPG's terrain range of 512 m either way.
- **Populations need reducing too.** A city of 20,000 people in the bundle may become a few hundred characters in a game. The content generator decides.

### 4.2 Map resolution

| Level | Default spacing | Used for |
| --- | --- | --- |
| History cell | 10 km | population, culture, control, resources |
| Terrain grid | 625 m | landforms, climate, route finding |
| Lines and shapes | exact positions | rivers, lakes, coastlines, roads |

At 1:20, the terrain grid has one sample about every 31 m in the game. A content generator adds finer ground, such as river beds, road surfaces and level land under towns.

There is no fixed limit on world size in the format. Large maps are split into tiles.

Section 9.3 describes how these combine into maps of continents, regions and realms.

### 4.3 Settings and ruleset

- **Settings** describe one world: seed, size, cell size, years of history, latitude range, amount of sea, calendar and similar values.
- **The ruleset** describes a kind of world, as in section 5. It can be shared between worlds and replaced by other projects.

Both are JSON files with published schemas, and both are recorded in the bundle.

## 5. The ruleset

| Part | What it defines |
| --- | --- |
| Peoples | Lifespan, fertility, how rulers are succeeded, preferred terrain and climate, temperament, physical traits, special abilities |
| Manners | Ways of ruling and fighting that a person can be known for, and what defeats those who fight like that |
| Starting cultures | One for each people: values, customs, building style, usual ways of fighting, favoured crafts, graves, language |
| Customs | What people do in their own way, by kind, and which value leads to it. A culture has one of each kind |
| Building styles | A method, such as cutting into rock or timber frames, the materials it prefers, and the shapes and ornaments that it can be recognised by |
| Rocks | The kinds of rock, and where each occurs |
| Biomes | Conditions in which each occurs, farming value, travel cost, how much of it trees cover |
| Resources and goods | Where each occurs, how it is extracted, its uses, whether it needs forest, how many years a deposit lasts |
| Disasters | Where and when each strikes, how often, how far it reaches, and what it does to people, buildings, harvests and trees |
| Diseases | How often each breaks out, how easily it travels with trade, how many die, and how long people who lived through it are safe |
| Artifacts | Kinds of thing that are made for important people and remembered, and what they are made of. Each culture says how often it makes each kind |
| Knowledge | Areas such as farming, metalworking, seafaring, writing and warfare, and what each level makes possible |
| Organisations | Guilds, orders, temples and similar: why they form, which building they need, whether they write books, their ranks, what members gain access to |
| Alignment | The axes on which gods, religions and realms have a place, such as good and evil, and which traits of a ruler pull a realm along them. There can be none |
| Gods | What each stands for, a range on each axis, and which values of a culture make people listen to its prophets |
| Tenets | What a religion can teach, by kind, and how each shifts its alignment or how well it bears others. A religion teaches one of each kind |
| Starting religions | One for each people: its god and its tenets |
| Languages | Sounds, name stems, name structures and how languages change over time |
| Places and features | Kinds of site and building, and what each can contain |
| Sites | Kinds of tomb, ruin, battlefield, monument, shrine, mine, old road and lair: why each comes about, how often, on which ground, and what each can contain. Each culture says which tombs it builds |
| Marks | What people know an artifact by, such as a red stone or the name of its maker, and which kinds of artifact can have it |
| Dwellers | Who moves into places that people have left: which places, how soon, how many, and how dangerous they are |
| Local stories | Patterns for small events within a settlement or mine: what leads to them, what can begin them, how long they last, and which places and people they add (section 8.2) |
| Occupations | What ordinary people do, how many of them, and where: the size, buildings and character that a settlement needs for it |
| Supernatural | Which kinds of legend, monster and haunting exist, and how rare they are |
| Deep history | Optional facts older than the simulation (section 6.2) |
| Nudges | Optional corrections to the simulation (section 7.7) |
| Special events | Rare things that the rest of the simulation would not do (section 7.9) |

A [guide](guides/ruleset.md) shows how to write one. Where a ruleset uses a word that the generator defines, such as a type of event, a wrong one is an error and not something that silently never happens.

A people is a species or race. A culture is a way of life. They are separate, so one culture can include several peoples, and one people can have many cultures.

The code must not mention any particular people, resource or biome. The included ruleset has six peoples: humans, dwarves, elves, orcs, goblins and halflings. The last four were added as data alone, once the simulation was balanced for the first two. To add a people, a ruleset needs:

- the people: the land that suits them, how long they live, how they choose rulers, what they are usually like, how fast they grow, and how many there are at the beginning
- one culture, one language and one religion to begin with, which can use customs, building styles, gods and tenets that others use too

Everyone shares the land, so a ruleset with more peoples should begin with fewer of each. If each of the six began with as many as the first two once did, there would be three times as many wars.

## 6. Before history begins

### 6.1 Stage 1: land

1. **Height.** Continents and mountain ranges come from a simple model of moving plates, with noise for variety, followed by erosion.
2. **Climate.** Temperature comes from latitude and height. Rainfall comes from prevailing winds and distance from the sea, with dry areas behind mountains.
3. **Water.** Drainage gives rivers and lakes. Rivers are stored as lines with width and flow at each point, and lakes as shapes with a surface height.
4. **Biomes and soil.** These come from height, temperature and rainfall.
5. **Resources.** Ores follow geology, timber species follow biome, and fertile soil follows rivers. Some resources must be rare and regional, or there is no reason to trade.
6. **Useful places.** The stage marks natural harbours, river mouths, confluences, fords, passes and defensible hills, because these shape later history.
7. **Geographic areas.** The stage divides the world into continents, islands, seas, mountain ranges, forests, river basins and similar regions, each with an outline.

**Requirements**

- **L1.** Every river ends in a lake or the sea and never flows uphill.
- **L2.** Every world has enough good land for each starting people, or generation stops with a clear message. The ruleset says which land is good for a people, and how many history cells of it they need. The land by itself can always be made, to see what is wrong with it.
- **L3.** The land stage can be run and viewed by itself.
- **L4.** Every point on land belongs to a continent or island and to a region, and every point at sea belongs to a sea.

### 6.2 Stage 2: deep history

This stage places facts that are older than the simulation. They come from a file that somebody writes before the run, and nothing here is simulated. The file is optional, and a world without it starts with ordinary peoples on empty land. A deep history can define:

- **Powers:** gods or similar beings, with interests, relationships and the real nature of each
- **Ancient events:** their order, and what each left behind
- **Ancient sites and objects:** kinds, number, and where they are likely to be
- **Arrivals:** where and when each people first appears, and what they remember of their origins
- **Magic:** its source, who can use it, and which places or materials it depends on

The file never says where on the map something is, only what kind of place it is in: how high, how warm, how far from the sea, which third of the world, and which biomes, rocks or natural places. The same file therefore fits any world. If a world has no such place, the site goes where most of the description is true.

Every fact has a **truth**, and can have **myths**, which are what a people says instead. Both can use the names of gods and ancient sites, which differ from world to world. In the file they stand in braces, such as `{maker}`. In the bundle, `legacy/tales.ndjson` has every truth and myth, with the id of the record that has the name in its place.

Peoples who came before year 0 already live in the land when the simulation begins. Those with a later year arrive in the middle of the history, and have to settle near those who came first. At least one people has to be there in year 0.

Nobody knows of an ancient site at first. The more people live nearby, the likelier it is that they find it, and whoever does gives it a name. If it belongs to a god, more prophets appear near it afterwards, and most of them speak for that god.

The repository has one example, `deep-histories/general-fantasy.json`, and a [guide](guides/deep-history.md) to writing another. Magic is recorded for content generators, but nothing in the simulation uses it. Briefs for ancient sites come with the other briefs in milestone 6.

Each fact can be marked **secret**. Nobody in the world knows a secret fact, although their myths may contain a distorted version. Content generators can see the mark and avoid revealing it to players.

Powers matter through the religions, sites and conflicts that surround them. They act during the simulation only in special events (section 7.9), such as a god who helps a devoted people that is about to lose a war. These are rare, the event log marks them, and the ruleset can switch them off.

## 7. Stage 3: history

### 7.1 What is simulated

**Cells** hold gradual change: population by people and culture, food, unrest, prosperity, forest, soil, remaining ore, and how strongly each realm influences the area. A cell changes according to its own state and its neighbours. To limit memory and time, a cell tracks at most four population groups, and smaller ones merge into the closest match.

**Named things** hold identity and memory:

| Kind | Examples of what is tracked |
| --- | --- |
| Geographic area | Kind, outline, the name that the first people near it gave it |
| Settlement | Founding, population, goods, construction, damage, past names, owner |
| Realm | Ruler, laws of succession, core land, relations, parent realm |
| Culture, language and religion | Values, parent, spread, sacred places |
| Organisation | Purpose, seat, ranks, religion, the ones that it grew out of, leaders, rivals |
| Notable person | Birth, death, family, traits, deeds, offices, possessions, burial |
| Route | Path, traffic by period, goods carried, road quality |
| Artifact | Maker, materials, purpose, every owner, present location |
| Site | Battlefield, mine, tomb, ruin, lair, monument, shrine, old road |

### 7.2 Notable people

A person gets a record when the history needs one: a founder, ruler, general, prophet, inventor, famous maker, rebel or villain. Close family are added when they matter to succession, marriage or a feud. Each has traits that influence their decisions, and a manner of fighting, ruling or creating that content generators can use.

A person who becomes important may gain a legend, which grows or fades after their death depending on who tells the story. Rare figures may become dark lords or similar threats, if the ruleset allows it.

### 7.3 Settlement and growth

Groups move toward good land and away from hunger and danger. A settlement forms where enough people gather, and grows with food, trade and safety. It can shrink, be destroyed or be abandoned, leaving a ruin. Later settlers may build on the same place.

Each settlement keeps a construction record: what kind of thing was built, when, in which style, from which material, and where the material came from. This gives a town generator the reasons for old centres, rebuilt districts and foreign oak.

**Cultures** begin with one for each people, and live in the people of each cell and in each settlement. Six values describe what a culture thinks is important: honour, glory, wealth, tradition, openness and freedom, each from 0 to 1.

- **They spread.** Migrants bring their ways with them. People slowly take up the ways of most of those around them, of the nearest settlement and of their ruler, sooner if they are open and later if they keep to tradition. A settlement that does so has an event.
- **They part.** A region that has long been under another ruler than the rest of its culture becomes a culture of its own. Its values drift, some customs change, and it can take up a building style that suits the materials around it.
- **They mix.** Two cultures that have long shared a region under one ruler can become one, with ways from both.
- **They end** when nobody follows them any more.

A culture never changes by itself, because a group whose ways change becomes a new one. So whatever a record says about a culture holds for as long as the culture lasts.

Cultures matter for the rest of the history. People under a ruler with other ways are ruled less firmly and break away sooner, and a love of freedom adds to that. Realms with a similar culture think better of each other. What a culture values shifts what its people are like, and it decides how they build, bury their dead and make artifacts, and which ways of fighting are common.

**Religions** also begin with one for each people, and spread in the same way as cultures. Rulers, trading partners and settlements count for more, and new religions attract more people for a while. A people that keeps to tradition, or whose religion bears no others, changes more slowly.

- **Prophets found them.** In a large settlement, somebody can begin to preach for another god, whose nature suits what the people there value. It happens more often after a famine, a disease, a disaster, a conquest or a persecution.
- **They part.** Where people have long lived under another ruler and with other ways than the heart of their religion, a reformer can lead them away. They keep the god, but teach something else.
- **They are persecuted.** An intolerant ruler can go after a settlement that believes something else. Either it gives in, or it resents its ruler for years.
- **They end** when nobody follows them any more.

Gods and religions have a place on the axes of alignment. The same god can be a little different in another world, because its place is chosen within the range in the ruleset. A realm is where its people's religions are, and the character of its ruler pulls it away from there, so a cruel ruler can have a kind people.

Realms think better of each other if they have the same religion or a similar alignment, and worse if these are far apart. This counts next to trade, marriage and old wrongs, so a shared enemy can still bring opposites together. Persecution and schisms leave grievances, and people under a ruler with another religion break away sooner.

**Organisations** follow from what was built. The ruleset says which building each kind needs, and it is founded when that building is. Each has a purpose and ranks. An organisation that serves a religion closes when its settlement takes up another one, which then opens its own in the same building. A record says which older one it grew out of.

**The land changes** too, because of nature and because of people:

- **Disasters** strike the land that the ruleset says, such as floods beside rivers and eruptions near young volcanic rock. They kill people, damage buildings, spoil harvests and burn trees. A disaster where almost nobody lives has its effect, but no event. Some strike more often where the forest is gone, and then the clearing is a cause.
- **Diseases** break out where many people live together, sooner after hunger and in ports. They travel from settlement to settlement with trade, one step each season. Those who lived through a disease are safe from it for a while, so the next outbreak is milder. Notable people can die of it, including rulers.
- **Forests** are cleared where people live and where timber is sold, and there is less timber from then on. They grow back over generations when the people have gone. A region that loses half of its trees has an event, and another one if they return.
- **Mines** run out, if the ruleset says how long a deposit lasts. A mine gives less when little is left. Now and then, people find more in an empty one. Each has a record of who dug there, when it was empty and how much is left.

A settlement can be abandoned because its mine is empty, or because of a disease or a disaster, and its record says so.

### 7.4 Trade

Settlements with a surplus supply those with a need, limited by travel cost. Traffic follows the cheapest path over land, river and sea. Use improves a path into a track and then a road, which attracts more traffic. Historical traffic is kept, so an abandoned road can still appear on the final map.

### 7.5 Realms, war and peace

A realm's influence spreads from its settlements and weakens with distance, difficult land and cultural difference. A border lies where influences balance. Realms can ally, trade, marry, demand tribute, fight, conquer, split, unite and collapse. After a war, a realm needs about 50 years until its people are as ready for another as before, so having many neighbours does not mean endless war. A small realm that has paid tribute for 40 years can quietly become part of the one that it pays.

The stronger side usually wins a battle, but not always. A surprise attack, a storm, sickness, a quarrel between allies, a last stand or a careless commander can let the weaker side win. The event log records which one it was, as a cause of the victory. A realm that is all but conquered can sometimes live on by paying tribute.

Each realm has a unity, from 0 to 100%. Winning a war raises it, above all against a strong enemy, and so does having fought to be free. Losing a war or the capital lowers it. In years when nothing happens it fades towards what the ruler can keep together. A united realm reaches farther, fights better, keeps its people content and can absorb those who pay it tribute. A realm that has lasted for more than 100 years slowly gains laws and officials, which make it more united and let it keep an eye on more settlements. That is how great realms arise. When their unity has faded, a large realm can collapse: it falls apart at once into several, and each settlement goes with the place nearest to it. Its last part keeps the name and can rise again.

Wars must have causes in the simulation, such as land, resources, succession, religion or an old grievance. Every conquest, betrayal and broken treaty leaves a grievance that can outlast the people involved.

### 7.6 Eras without fixed ages

There is no "iron age" switch. Developments appear when their conditions are met: steady food surplus allows towns, trade surplus allows roads and ports, and enough literate people allow books and written law. Knowledge spreads by contact, trade and migration, and can be lost, so regions can differ at the same time. The ruleset says what there is to know, where it is of use, how many people keep it alive, and what changes for those who know it.

The generator identifies eras afterwards, by finding periods that stand out. Each is one of these: people settle the land, their number grows, one realm is the great power, there are many wars, there is peace, people die of hunger and disease, or many realms balance each other. In a large world the troubles of one place are lost among all the others, so a time is compared with the rest of its own history. An era lasts at least 30 years, and they cover the whole history without a gap. Each lists its most important events. Because they are how someone would look back, the last eras can be different if the history is simulated for longer.

### 7.7 Nudges

A nudge is a named rule in the ruleset with a condition and a limited effect, such as making rebellion more likely when one realm has held most of the world for a long time. Each can be switched off. An event names the nudges without which it would not have happened, so we can tell whether the simulation works by itself.

A condition compares one measure with a limit for a number of years. The measures are the share of all people in realms who live in the largest one, the number of realms, and the wars that began in a year. The effect multiplies the chance of unrest in the largest realm, or of war everywhere. The general fantasy ruleset has three: people grow weary of a realm that holds more than 55% for 60 years, a realm that has been alone for 100 years is harder to hold together, and 50 years of peace make rulers bolder. Fewer than one event in a hundred needs them.

### 7.8 The event log

The log is the most important output. Everything in stage 4 comes from it.

```json
{
  "id": "event-1k9x4m2qz7a",
  "type": "battle",
  "scope": "world",
  "date": { "year": 412, "day": 61 },
  "place": { "x": 414720, "y": 220160, "site": "site-0c8w3n5rt1e" },
  "participants": [
    { "id": "realm-2f7h9k1mb4d", "role": "attacker" },
    { "id": "realm-6p3s8v0xj5g", "role": "defender" },
    { "id": "person-4t1y7w2ch9q", "role": "commander", "side": "defender" }
  ],
  "causes": ["event-0m5r8d3fk6u"],
  "outcome": { "victor": "defender", "losses": { "attacker": 2100, "defender": 800 } },
  "significance": 0.82,
  "nudges": []
}
```

**Requirements**

- **H1.** Every founding, death, birth of a notable person, change of ruler or owner, treaty, war, battle, disaster, discovery, creation and destruction is an event.
- **H2.** An event caused by earlier events lists them. A cause never has a later date than its effect.
- **H3.** The present state of every named thing agrees with its events. An automatic check replays the log and compares the two.
- **H4.** Gradual changes in cells are not events. They are saved as map snapshots at a set interval, every 10 years by default.
- **H5.** Minor events may be left out of the bundle, but never one that another record refers to. The same goes for people who died without having done anything and had no family of their own. A bundle of an earlier year can still have them, because they were alive then.
- **H6.** The world can be exported as it stood in any simulated year. You could set a game just after a collapse, for example. It knows nothing of what came later, but everything has the same name as in the finished world.

Year 0 is the start of the simulation, and day 0 is the spring equinox. Deep history uses negative years.

### 7.9 Special events

Some of the best parts of fictional worlds would hardly ever appear in a simulation. The ruleset has a library of them. Each is a pattern, not a finished event: who and what it happens to depends on the world. The same seed and ruleset still give the same world.

A pattern has these parts:

- **A scene:** one side of a war, a realm, a settlement, or an ancient site that people know of.
- **Conditions:** limits for things that the simulation can measure in that scene, such as how often a settlement was attacked or how strong one side of a war is. It can also need another special event that happened there before, so that patterns can form a story over centuries.
- **A god,** if one takes part, and where that god must be on the axes of alignment.
- **A chance** each year once all of this is so, and the fewest years between two of the same kind in one world.
- **Effects:** a realm is united or its armies are stronger for a time, a hero comes back from the dead to rule, a reign ends, the land bears less, an ancient site becomes a danger, or a settlement builds something and gets a new purpose.

The event log marks each as a `special` event with the name of its pattern. It has causes like any other, and what it leads to names it as a cause. Each pattern can be switched off, and an empty list switches off all of them.

The general fantasy ruleset has nine:

| Event | What happens |
| --- | --- |
| Divine help | A god helps devoted people who are about to lose a war against a much stronger enemy |
| Hero returns | All seems lost. A hero dies for a god who is not good, comes back at once, and takes the throne |
| Withered land | After generations under a ruler who does not die, the land bears less |
| Dark ruler undone | Somebody finds out how to end such a reign |
| Border fortress | A settlement that was attacked again and again becomes a fortress |
| Fortress outlived | The border has moved, and people live and trade between walls that were built for a war |
| Great gate | People build a gate against a danger nearby that they cannot defeat |
| Site wakes | Something in an ancient site begins to stir, and crops fail around it |
| Miracle | A god answers a prayer at an ancient site, and pilgrims come |

Someone who came back does not die of age, illness or wounds, but only lives as long as they rule: until their realm is conquered or falls, or a special event ends it.

Sites that wake and miracles need ancient sites, so they only happen in worlds with a deep history.

## 8. Stage 4: legacy

This stage turns the history into things a player might find, and describes them for content generators.

### 8.1 What it derives

| Output | Derived from |
| --- | --- |
| Ruins, battlefields, abandoned roads | Destroyed or deserted places, old battles, lost trade |
| Tombs, monuments, shrines | Deaths, victories, disasters and how people remembered them |
| Present location of artifacts | Creation, inheritance, theft, burial and loss |
| Accounts: books, inscriptions, murals, rumours, legends | Events, as seen by somebody with a place, time and loyalty |
| Lairs and hauntings | Abandoned places, violent or unresolved deaths |
| Grudges, debts and claims | Unsettled grievances between families, realms and organisations |
| Hooks | Unresolved tensions, missing artifacts, disputed land, people who hide |

**Sites.** A site is a place outside the settlements of today that somebody could visit. Each kind has a purpose, which every ruleset shares, and says what has to happen first:

| Purpose | Comes from | What it is about |
| --- | --- | --- |
| Tomb | The burial of a hero, or of someone with an artifact | The person |
| Ruin | A settlement that was abandoned or destroyed. It has every building that stood there | The settlement |
| Battlefield | A battle or siege with enough soldiers, or any in which an artifact was lost. The artifact is still there | The war |
| Monument | A victory, a heroic deed, an epidemic or a disaster, some years later | The war, person or settlement |
| Shrine | A prophecy, a miracle or a hard time, some years later | The god |
| Mine | A deposit that people dig for | The mine |
| Old road | A road or track that nobody uses any more | Nothing |
| Lair | A time that drives people into the wild, such as a famine or a lost war, or land that goes wild again | Nothing |

Every site says how the land around it lies: how steep it is, which way it falls, which way its entrance faces, and what the nearest water is, how far away and in which direction. Apart from ruins, mines and old roads, which are where they are, sites are at least 2 km apart. A ruin that people build on, or a road that they use again, stays in the records with the date when it was gone.

**Lairs.** Bandits, beasts and monsters move into ruins, battlefields, empty mines and old roads after some years, or make a lair of their own. A site says who came, when, how many they are and how dangerous one of them is. The event of their arrival has the event that emptied the place as its cause.

**Legends.** A few sites become legends, which everybody has heard of: an armed ghost, a monster, a fallen capital, a huge battle, or a place where a god acted. After one legend, the ruleset lets no other begin for some years, 25 in the included one, so a history of 300 years has about four.

**The dead who do not rest.** Someone who died by violence can haunt their tomb. They still fight as they did in life, so anybody who learns how they fought can work out their weakness. Most of their tombs also hold a named weapon, either their own or one made to be buried with them. The site records the weakness, and also the one fact that leads to it. That fact is what an account has to include.

**Accounts.** Whatever people wrote, painted or tell about the past is an account. There are six kinds:

| Kind | About | Where it is |
| --- | --- | --- |
| Book | A war | In the libraries of organisations |
| Life | Someone who haunts their tomb | The same |
| Inscription | Whoever or whatever a tomb, monument or shrine is for | On a feature of that site |
| Mural | The same, as up to three scenes. Each lists the figures and things in it | The same |
| Rumour | Who moved into an empty place, which of the dead walk, or where an artifact was lost | Told in the three nearest settlements |
| Legend | A site that everybody has heard of | Told in the eight nearest settlements |

**What accounts get wrong.** An account has `facts`, which are true, `errors`, which hold the truth together with what it says instead, and `omits`, which it leaves out. Each error and omission has a reason: loyalty, pride, fear or hearsay. A book leaves out the deeds of an enemy, or gives them to somebody on its own side. The losers say that nobody won. A grave hides a defeat, and a rumour turns nine bandits into twenty. One thing is never wrong in any account: how somebody fought. Whoever finds that fact can rely on it.

**Books about wars.** Within a few years after a war, chroniclers in one of its realms can write a book about it, more often on the winning side. Sometimes the other side answers with one of its own, so two books can disagree. A book says which events it is based on, whose side it takes, who has a copy, and which facts it must include: why the war began, who won, how many died, the heroic deeds, and how those who led it fought. It also sets each of them apart by what they are remembered for: a deed, a named weapon and what people know it by, or the largest battle that they won or lost. A fact has the same id wherever it appears, so a game can find every book that gives away the weakness of a haunting. A copy is lost when its settlement is.

**Lives of the dead.** When a haunting begins and no book that is left tells how that person fought, the nearest chroniclers write a book about their life. If every such book is lost later, somebody writes another. A haunting therefore always has a clue, as long as anybody writes at all. If nobody does, the tomb's brief lists no clues, and the game has to place one itself.

**Rumours.** A rumour begins within two years of what it is about, and ends when whoever moved in is gone. One about the dead says who walks where, but leaves out how to beat them, because nobody who tells it knows. When somebody of a local story hides, a few people nearby have heard where.

**Truth and accounts are kept apart.** The event log is always true. An account may be wrong, and the bundle records exactly how. A game can therefore let a player discover that two books disagree, and know which is right.

### 8.2 Local stories

World history is too coarse to include a feud between two taverns. After the simulation ends, this stage adds small events to settlements and sites. They grow from conditions the simulation already produced, such as poverty, crime, a recent war, a closed mine or a divided religion.

They use the same event format, with `"scope": "local"`. They may involve notable people, organisations and world events, but they never change the wider history.

`legacy/stories.ndjson` has a record for each story:

- **Why it began.** Every story has a world event as its cause, at most a few years older and in the same settlement or region. A failed harvest can lead to robbery, and a persecution to prayers in secret. The local event says what happened, such as an innkeeper who bought the last of the barley.
- **Features.** Places that have to exist because of it, such as two taverns, each with an id. Some are hidden. They stay when the story is over. In a mine they are added to the features of the site, with the date.
- **Relation.** How two of its features are related, such as a rivalry.
- **Groups.** People who belong to it, such as bandits: how many, how strong, in which feature, and who wants to catch them for which event. Whoever keeps an old religion in secret is wanted by nobody. They are gone when the story is over.

A story ends after some years, or when its settlement is abandoned or something worse moves into the mine. A settlement has each kind of story once at most, and the ruleset says how many years have to pass between two of the same kind.

The first ruleset has rival taverns, feuding families, a healer under suspicion, bandits in a hidden part of a mine, smugglers below a tavern, believers in secret, and deserters. The brief of a mine lists the bandits among its occupants while they are there. The brief of a settlement has the features and relations of its stories, and names those who hide only under `hidden`.

### 8.3 Hooks

A **hook** is something that is still unresolved at the end of the history, and that could become a quest. `legacy/hooks.ndjson` lists them. Each one says who is involved, what each side wants, where somebody could first hear of it, what they have to know to do something about it, and where they can learn that.

| Hook | What somebody has to know | Where to learn it |
| --- | --- | --- |
| One of the dead who haunts their tomb | How they fought in life | Books |
| Somebody dangerous in an empty place | Who lives there | Rumours and legends |
| An artifact that was lost | Where it was lost | Rumours and legends |
| An artifact that was captured | Who has it | Anybody in the capital of its new owner |
| Someone who is wanted | Where they hide | Rumours |
| People who believe in secret | Where they meet | Rumours |
| A quarrel in a settlement | What began it | Anybody there |
| A grievance between two realms, if it is still felt | What was done | Anybody in the capital of those who hold it |
| A settlement that was conquered within 60 years | Who took it | Anybody there |
| A war that both sides tell differently | What one of the books gets wrong | Whatever tells it right |

A tension becomes a hook only if every fact that it needs can still be found: in a copy that is not lost, in a place that people can reach. The generator does not decide how a hook ends, or which side is right.

### 8.4 Briefs

A **brief** is a set of instructions for one piece of content. It is how the generator says what must be true without designing the result. Every brief has:

- **subject:** the record it describes
- **must:** facts and features the content is required to include
- **may:** suggestions that can be ignored
- **hidden:** what the game needs to know but the content must not tell, such as how to beat whoever haunts a tomb. The game can show it in what happens
- **secret:** facts the content must not reveal
- **names:** the name of everything the brief refers to, by id
- **sources:** the events behind it

A brief repeats what its record says, and the names of what it refers to, so that a content generator rarely has to join files. Where it uses an id, that thing has a record, and often a brief too. A secret is a fact that the content must not tell, because a player has to find it out elsewhere. The tomb of someone who haunts it says how to beat them under `hidden`, lists every copy of the books that give a clue, and keeps the fact itself secret. The brief of that person keeps the same secret.

**Sites.** The brief of a site says what it is and what it is about, how the land lies, what condition it is in, who lives there now, and which events it remembers. Its features are listed as for tombs. A ruin lists every building that stood there.

**Accounts.** The brief of an account lists what it must say under `facts`, if it is true, and under `claims`, if it is not. The content must not show which is which. The game finds the errors and omissions under `hidden`, and the facts behind them are secret. The brief of a site lists its inscriptions and murals, and those have briefs of their own.

**Tombs.** A tomb's brief lists its features from the outside in. Each says how large it is, how many there are, and which feature it is reached from. It also says what closes the way into it and how to get past, and what sets off a trap and what the trap does. This is still not a layout. Whoever haunts it has a strength from 0 to 1, and the artifact they fight with if they have one. Their weakness is a condition (who has to do what, and when) and its effect (how much of their attack, defence, speed, senses or hostility they lose). The ruleset explains every weakness in a sentence.

**Settlements.** Every settlement where people live has two briefs with the same subject: one for whoever builds the place, and one for whoever fills it with people. A ruin has the brief of a site instead. The first lists what the settlement must have:

- its people, how many homes they live in, how rich it is compared with others, and who rules it
- the land around it, the roads that leave it, with the way each one goes and the next settlement on it, and the sites nearby
- its districts, each with the year in which it was needed and how many people it was built for. If fewer live there now, some homes are empty
- its features: every building that its history mentions and every place in a local story, each with an id and the event that says why it is there
- what is still going on between features, such as a rivalry

It has no layout. The suggestions say which district or feature each one could be near, and what mood a visitor could find. Those who hide in a hidden feature are under `hidden`.

**Communities.** The second brief is about ordinary people, whom the bundle never lists one by one. For each people it says how many households there are, how many children, grown-ups and old people, and at what age somebody counts as grown up or old. It also says how many people do each kind of work, which customs and values they have, what divides them, and which rumours and legends they tell. Both briefs of a settlement always agree with each other.

**Hooks.** The brief of a hook lists the sides and what each wants. If everybody knows what it is about, that is under `must`. If somebody has to find it out, what they need and every clue are under `hidden`, and the facts are secret. It suggests rumours and books that could make a player curious without giving anything away, including those that are wrong.

**Ancient sites.** These have a brief like other sites. It also lists the sources of magic that are strong there, and the tales about the place. Under `hidden`, it says which of those nobody knows the truth about, so the content can only tell the myths.

Strengths compare things within one world. A game decides how much health or damage they stand for.

Features have ids of their own, so events, accounts and other briefs can refer to a tavern before anybody has designed it.

This is part of a brief for a settlement:

```json
{
  "id": "brief-3h8n2v6yk0s",
  "kind": "settlement",
  "subject": "settlement-7c2k9x4mq1t",
  "must": {
    "population": 412,
    "households": 100,
    "districts": [{ "id": "district-4r8s1n6dv2k", "since": 640, "room": 430 }],
    "features": [
      {
        "id": "feature-5d1g7j3wp8r",
        "kind": "tavern",
        "founded": { "year": 731, "day": 90 },
        "event": "event-8u2e5a9ic7o",
        "size": "medium",
        "organisations": [],
        "story": "story-1k5m9b3xz7h"
      },
      {
        "id": "feature-9b4z0q6lt2f",
        "kind": "tavern",
        "founded": { "year": 731, "day": 90 },
        "event": "event-8u2e5a9ic7o",
        "size": "medium",
        "organisations": [],
        "story": "story-1k5m9b3xz7h"
      }
    ],
    "relations": [
      {
        "kind": "rivalry",
        "between": ["feature-5d1g7j3wp8r", "feature-9b4z0q6lt2f"],
        "event": "event-8u2e5a9ic7o"
      }
    ]
  },
  "may": {
    "mood": ["divided"],
    "placement": [{ "feature": "feature-9b4z0q6lt2f", "near": "feature-5d1g7j3wp8r" }]
  },
  "hidden": { "groups": [] },
  "secret": [],
  "sources": ["event-8u2e5a9ic7o"]
}
```

| Brief | For a generator of | Main contents |
| --- | --- | --- |
| Settlement | Towns, villages, castles | Population, wealth, growth by period, walls, districts, roads, materials, required features |
| Site | Dungeons, ruins, tombs, mines, lairs | Builder, purpose, age, condition, required areas such as a hidden section, occupants, contents |
| Account | Books, inscriptions, murals, rumours | Author, date, viewpoint, events covered, facts to include, errors and omissions, where copies are |
| Ancient site | Places older than the history | God, features, objects, sources of magic, tales |
| Community | Ordinary residents | Peoples, cultures, ages, occupations, wealth, customs, family patterns, tensions |
| Person | Notable characters | Life events, family, traits, appearance, abilities, beliefs, what they know |
| Artifact | Items | Maker, materials, style, purpose, past owners, reputation |
| Hook | Quests | The tension, who is involved, what each side wants, clues and where they are |

**Requirements**

- **G1.** Every legacy record and brief lists the events it came from.
- **G2.** The `must` facts across all briefs never contradict each other or the event log. `worldgen validate` compares each brief with its own record, and then all of them with each other:
  - Whatever two briefs both describe is the same in both, such as where a tomb is, who lies in it and what they died of.
  - What belongs together is in both briefs. If an artifact is in a tomb, the brief of the tomb has it, and if people somewhere tell a rumour, the brief of those people has it.
  - Every date is the date of its event, and every fact is true.
  - The only exceptions are the `claims` of an account, which are wrong on purpose. They are marked, and an account never also states the truth about the same thing. A hero can have several deeds, so a deed that somebody else did can be added to theirs.
- **G3.** Every clue needed by a hook is required by at least one reachable account or person.
- **G4.** Accounts state their differences from the truth as data.
- **G5.** A brief is complete enough to use by itself, by following the ids it contains. It never depends on another content generator running first.
- **G6.** The number of legendary items and sites is limited, so that they remain special. Legends are at least as many years apart as the ruleset says.

### 8.5 Languages and names

For each culture, the bundle has naming data: sounds, spelling patterns, stems with meanings, rules for people, families and places, and lists of sample names. The samples can train a Markov-chain name generator. Notes on dialect, such as forms of address, common sayings and borrowed words, help with writing dialogue.

Languages change with their cultures. The ruleset has a language for each starting culture, and a list of sound changes, such as "th" becoming "d". Every later culture has a language of its own:

- When a culture splits, the new language takes up a few sound changes. Each one can be heard in some words, but leaves most as they are.
- When two cultures mix, the new language grows out of the first, and borrows about a quarter as many stems and given names from the second. Loans say which language they come from.
- Sayings follow from the values of the culture, so two cultures with a common origin do not say all the same things.

Names of settlements change in three ways, and each change gives the event that brought it about:

- **Worn down.** People who speak a later form of the same language say the name in their own way, so Thornton becomes Dornton.
- **Renamed.** When strangers come to rule a settlement, or its people take up the ways of strangers, it sometimes gets a new name. This is a `renaming` event, and it never changes anything else in the history.
- **Restored.** Those who win a settlement back and rename it use the name that they knew.

In all other cases a name stays, so place names can show who lived there before. Regions, rivers, forests and other areas keep the name that they got when a people first came to the land.

Named records, such as realms, settlements, notable people and artifacts, also receive a final name, plus any earlier ones. Something that is named after a settlement, such as a realm or a war, has the name that the settlement had at the time. All names are kept separate from the records, so any of them can be replaced without touching the history.

## 9. The world bundle

The bundle is the contract between this project and everything that uses it. A [guide](guides/bundle.md) shows how to read one. It is a folder, which can also be zipped.

```
my-world/
  manifest.json          versions, seed, settings, calendar, file list
  ruleset.json           the exact ruleset used
  deep-history.json      the exact deep history used, if there was one
  land/                  height, climate, biome, resource and region maps, rivers, lakes, areas, useful places
  history/
    events.ndjson        one event per line
    snapshots/           maps of population, culture, control and forest over time
  records/               geographic areas, settlements, realms, cultures, religions, organisations,
                         people, treaties, wars, roads, routes, mines, artifacts, sites, powers,
                         ancient sites, magic
  legacy/                accounts, stories, grievances, tales, hooks, eras
  briefs/                one file per kind of brief
  languages/             naming and dialect data
  names/                 names of records, kept separate from the records
  maps/                  an index of continent, region and realm maps
```

**Requirements**

- **B1.** `manifest.json` has a `formatVersion`. A breaking change raises it, and we keep a sample bundle and a migration for each older version (section 9.4).
- **B2.** Every JSON file has a published JSON Schema.
- **B3.** Maps are plain little-endian binary arrays. The manifest gives each one's number type, size, spacing, origin and meaning.
- **B4.** Kinds of biome, feature, site and event are names defined by the ruleset. A content generator that does not recognise an optional kind can skip it. If the kind is under `must`, it should report the problem. The same goes for the lists of words that the format itself defines, such as the kinds of hook, unless they are complete by nature, such as the points of the compass.
- **B5.** The bundle contains no finished prose and nothing specific to one game.
- **B6.** Identical inputs give byte-identical files, so there is no creation time or machine detail. The comparison applies to the files before zipping.

### 9.1 Coordinates

Positions are in metres from the world's north-west corner. `x` increases to the east and `y` to the south. Height is a separate value, measured from sea level. Grid rows run from north to south.

### 9.2 Ids

An id is a kind followed by a short code, such as `settlement-7c2k9x4mq1t`. It uses only lower-case letters, digits and hyphens. The code is calculated from what the thing is, such as the seed, kind and founding event, never from its position in a list.

The same inputs always give the same ids. A newer generator version cannot promise this, because a small change to the simulation can alter all later history. The world id includes the seed, settings, ruleset and generator version, and a game should treat a different world id as a different world.

### 9.3 Maps

The bundle can produce a map of the whole world, or of any continent, region or realm. All of them use the same data, so they always agree. The index in `maps/` lists, for each one:

- its outline and extent
- the settlements, sites and natural features inside it, with positions and importance
- the roads, trade routes and rivers that pass through it, and where each enters and leaves
- neighbouring areas
- which parts of the terrain, climate, biome and resource maps cover it

Importance goes from 0 to 1, compared with the most important thing of its kind in the world, so a map can leave out the small ones. Realms that have ended have no map in the index, but a bundle for an earlier year has one if they existed then.

Roads and trade routes are separate. A road is something built on the ground. A trade route is a regular flow of goods, which may follow several roads, a river or a sea crossing. Both record when they were in use.

A map can also be produced for an earlier year, showing the settlements, routes and borders of that time. This gives a content generator what it needs for an old map found in a library.

**Requirements**

- **M1.** Every continent, region and realm has a map entry with the contents above.
- **M2.** The place where a road or river leaves one map is exactly where it enters the next.
- **M3.** A preview image is available for each map. `worldgen map` draws it from the bundle, for any year, so the bundle itself does not hold images.

### 9.4 Versions of the format

This is format version 1. From release 1.0.0 on, a program that reads it can rely on these rules. The generator has a version of its own, which changes much more often.

**These changes keep the version**, so a program has to accept them:

- a new file, or a new property. The schema says that it is optional, because older bundles do not have it
- a new word in a list that can become longer. The schemas give the known words as `examples`
- a new setting, or a new optional part of the ruleset or the deep history
- a different world from the same seed, because the generator has changed

**These changes raise it:**

- a file or property that is removed or renamed, or that means something else
- a property that was always there and can now be missing
- a new word in a list that is complete, which the schemas give as an `enum`

Rulesets and deep histories have two schemas each. In the files that people write, an unknown property or word is an error, because it is probably a mistake. Inside a bundle it is not, because it only means that the generator is newer. So whoever reads `ruleset.json` or `deep-history.json` from a bundle should use `bundle-ruleset.schema.json` and `bundle-deep-history.schema.json`.

A breaking change comes with a migration and a new sample in `tests/samples`. The tests convert the sample of every older version and check it, so an accidental breaking change fails. `worldgen migrate` converts a bundle, and the viewer does so when it opens one. It stays the same world with the same world id, but does not gain anything that its version of the generator did not make.

Format version 0 was used before the format was fixed. Only its last version, from generator 0.39.0, can be converted. Two names differ in version 1, because each had two meanings:

| File | Version 0 | Version 1 |
| --- | --- | --- |
| `records/religions.ndjson` | `god` | `power`, as in ancient sites. In briefs, `god` is the kind of god in the ruleset |
| `briefs/settlements.ndjson`, in `relations` | `since` | `event`, because `since` is a date everywhere else |
| `briefs/communities.ndjson`, in `tensions` | `since` | `event` |

## 10. Tools

### 10.1 Command line

| Command | Purpose |
| --- | --- |
| `worldgen generate` | Create a bundle from a seed, settings and ruleset |
| `worldgen land` | Create only the land, and describe it |
| `worldgen validate` | Check a bundle against its schemas and the requirements here |
| `worldgen migrate` | Bring a bundle of an older format version to the present one |
| `worldgen map` | Draw a map image of the world or one area, for any saved year |
| `worldgen survey` | Run many seeds and report how the histories compare |

### 10.2 History viewer

The viewer is how we judge whether a history is any good, so it matters from the beginning. It can open a bundle or run a new simulation live. It needs:

- a map with switchable layers: terrain, biome, population, culture, realms, trade, forests and resources
- play, pause, speed and a timeline to move to any saved year
- an event list that filters by type, place, participant, scope and significance
- a page for each named thing, with its brief and links to related things and events
- a "why?" view that follows causes backward from any event or record

It builds short factual labels from the data, such as "Battle of Harrowford, year 412". It does not edit worlds.

## 11. Technical rules

- **T1. TypeScript and Node.** The simulation is a library with no Node-only or browser-only code, so the command line and viewer share it.
- **T2. Random numbers.** Use a seeded generator (sfc32), with a separate named stream for each subsystem. A new random choice in trade then does not alter the random numbers used by terrain.
- **T3. Same result on every computer.** Output must not depend on the clock, `Math.random` or an undefined order. JavaScript allows functions such as `Math.sin`, `Math.exp` and `Math.pow` to vary slightly between implementations, so code that affects output uses our own versions. Basic arithmetic and `Math.sqrt` are safe.
- **T4. Automated checks.** Each change runs a small world and compares it with a stored result on Linux, Windows and macOS. An intended change to the output updates the stored result in the same pull request.
- **T5. Rules are testable alone.** Each simulation system, such as food, trade or war, can run on a small hand-made map.
- **T6. Schemas from types.** JSON Schemas are generated from the TypeScript definitions with TypeBox.

### 11.1 Speed targets

The targets were set at checkpoint A, lowered at the start of milestone 5, and raised for Standard worlds before version 1, when there were six peoples instead of two and much more to write down. All times are for one world on a cloud computer with four processors.

| World | History | Version 0.18.0 | Start of milestone 5 | Version 0.41.0 | Target |
| --- | --- | --- | --- | --- | --- |
| Small, 64 x 64 cells | 300 years | 13 seconds | 8 seconds | 14 seconds | under 15 seconds |
| Standard, 128 x 128 cells | 300 years | 29 seconds | 20 seconds | 32 seconds | under 40 seconds |
| Standard, 128 x 128 cells | 1,000 years | 5 minutes 43 seconds | 3 minutes 6 seconds | 5 minutes 41 seconds | under 6 minutes |

### 11.2 Is the history any good?

Automated checks cannot tell whether a history is interesting, but they can catch dull or broken ones. `worldgen survey` reports measures across many seeds, including:

- how many realms exist over time, and how long they last
- the largest share of the world held by one realm
- wars, collapses and foundings per century
- how many peoples, cultures and religions survive, and how many people follow the largest religion
- how common the commonest way of fighting is
- how many events have a recorded cause, and how long the chains are
- the share of events that needed a nudge, how many special events there were, and in how many of them a god took part
- how many worlds contain a hero's tomb, a village quarrel and other situations worth telling

These are the first acceptable ranges, set at checkpoint A for Small worlds with 300 years. A survey for them has at least 100 seeds, and the last five columns are for seeds 1 to 100. The first two of them had two peoples, and the others have six. "Usual" leaves out the lowest and the highest tenth of the worlds.

| Measure | Acceptable range | Version 0.18.0 | Version 0.31.0 | Version 0.33.0 | Version 0.34.0 | Version 0.41.0 |
| --- | --- | --- | --- | --- | --- | --- |
| Realms at the end | usual within 4 to 20 | 8 to 17 | 8 to 16 | 6 to 16 | 5 to 13 | 5 to 13 |
| Wars each century | usual within 2 to 20 | 6.3 to 16 | 5 to 14.7 | 8.3 to 18 | 5 to 10.3 | 5 to 10 |
| Settlements destroyed by war | usual within 0 to 6 | 0 to 2 | 0 to 2 | 0 to 3 | 0 to 2 | 0 to 2 |
| Longest chain of causes, in events | usual at least 10 | 19 to 39 | 20 to 47 | 21 to 50 | 18 to 44 | 18 to 44 |
| Share of all people in the largest realm | usual below 60% | 27 to 56% | 24 to 51% | 21 to 50% | 26 to 59% | 26 to 59% |
| Wars won by the attackers | middle between 50 and 75% | 64% | 64% | 57% | 55% | 55% |
| Years that a fallen realm lasted | middle at least 30 | 35 | 37 | 41 | 44 | 44 |
| Worlds with only one realm after 200 years | below 5% of worlds | 2% | 1% | 1% | 4% | 4% |

Seeds 101 to 200 were surveyed as well, because nothing had been tuned with them. They are within the ranges too, except that the largest realm has up to 61%. Eight Standard worlds with 300 years were within all of them.

A change to the simulation that leaves these ranges says so, and either corrects it or proposes a new range. You remain the judge of whether the histories are worth reading.

## 12. Scope of the first version

**The smallest useful world** is 64 x 64 cells, two peoples, three trade resources and 300 years, shown in the viewer. If its history is not interesting, more features will not fix it.

**Version 1** includes:

- the land stage, with maps of continents, regions and realms
- deep history from a written file
- the history stage as described in section 7, for Standard worlds
- the legacy stage, with local stories and every kind of brief in section 8.4
- naming and dialect data
- the bundle, its schemas, the command line and the viewer

**Possible later additions:**

- **setup from a prompt:** you describe a world and add any background notes, and an LLM writes the settings, ruleset and deep history files for you to check and edit. It runs before the simulation, which only reads the finished files, so the history stays repeatable.
- steering a history while it runs, saved as a scenario file so the result can be repeated
- a simulated history of the gods, and gods or magic that act during history
- a readable guide to the world for tabletop games, made from a bundle
- alternative rulesets, and more peoples

The [roadmap](roadmap.md) gives the order of work.
