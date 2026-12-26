# Ideas

Ideas to explore later. Nothing here is designed yet. Where an idea has a proposed place in the [roadmap](roadmap.md), it says so.

## Special events library

_Recorded 25 December 2026._

Some of the best parts of fictional worlds might never appear in a simulated one, however detailed it is. For example:

- **A place whose purpose changes.** Minas Tirith became a fortress facing Minas Morgul, and was not always Gondor's capital. In the same way, towns in one region might stand on ruined fortresses, because a border that was often fought over once ran through it.
- **A great work built against a danger.** The Ghostgate and Ghostfence in Morrowind are a well-reasoned response to a threat.
- **Ancient ruins that nobody understands.** Dwemer ruins in the Elder Scrolls games were left by an advanced people from before recorded history, and still do strange things.
- **One people transformed by another.** The Dwemer deceived, betrayed and corrupted the Snow Elves, who became the Falmer.

**The idea:** a library of special events and special responses, written by an LLM before any world is generated. The simulation picks from it when the conditions are right. No LLM runs during generation, so the same seed still gives the same world.

**First, see what the simulation does by itself.** It may produce some of this without help.

### Suggestions, not agreed

- Keep the library in the ruleset. The same seed and ruleset then still give the same world.
- Write each entry as a pattern with roles, conditions and effects, not as a finished event. It would act through normal events that have causes.
- Build it in milestone 5, when milestone 4 has shown what a content generator can use.

### Events in which a god takes part

_Recorded 26 December 2026._

Small causes that we do not simulate can have large effects. Storylike advantages and handicaps would stand in for them, and also help to stop one realm from dominating. Some of them could involve the gods, religions and alignments described below.

- **Divine intervention.** A weak people that is devoted to one god gets a short but sufficient boost, and turns the tide of a war, as David did against Goliath.
- **The fallen hero who returns.** A realm is about to lose a war. As a last resort, its legendary hero dies in the name of a god, and comes back at once as a powerful undead ruler, the god's lieutenant in the world. The realm wins. Several hundred years later it still stands, but its people are subjugated, its land is destroyed, and a dark lord or lady rules it.

**What exists already:** a weaker army can win against the odds, by a surprise attack, a storm, sickness, a quarrel, a last stand or a careless enemy. There is nothing supernatural about it, and the event log records which one it was.

**What these need first:** religions, so that a people can be devoted to a god, and heroes whose fame lasts. The second one also needs undead rulers who do not age, and land that can be ruined.

**This would change the specification.** Decision Q5 says that gods do not act, and section 6.2 says that powers do not act during the simulation in version 1. If these events are agreed, both would say instead that powers act only through special events, which are rare, marked in the event log, and can be switched off in the ruleset.

## Alignment

_Recorded 26 December 2026._

**The idea:** an alignment chart like the one in Dungeons & Dragons, with good, neutral and evil on one axis, and lawful, neutral and chaotic on the other.

- Each god has a position or a range on the chart.
- The dominant religion of a group of people shapes the alignment of that group.
- Realms of similar alignment form alliances more easily. Those of conflicting alignment oppose each other for a long time.

### Suggestions, not agreed

- Give a realm the alignment of its people, and let its ruler's character pull away from it. A cruel ruler of a kind people is a story by itself.
- Let alignment change what realms think of each other, next to trade, marriage and old wrongs, instead of deciding it. A shared enemy can then still bring opposites together.
- Let a realm that changes its religion, or splits over it, gain and lose friends.
- Keep the chart in the ruleset, so that another setting can use other axes or none.
