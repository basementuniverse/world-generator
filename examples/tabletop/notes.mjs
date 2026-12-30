// Writes notes for a tabletop campaign about one settlement and the land around it, as a page to read
// or print. It reads nothing but a world bundle.
//
//   node examples/tabletop/notes.mjs <folder> [--settlement <name>] [--players] [--out <file>]
import { writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { openBundle } from "./bundle.mjs";
import { drawMap, escape } from "./map.mjs";
import { style } from "./style.mjs";
import {
  describeDanger,
  describeEvent,
  describeFact,
  describeHook,
  describeWish,
  joinWords,
  toSentence,
  toCount,
  toWords,
  withArticle,
} from "./words.mjs";

/** How far the notes reach, in metres. */
const REACH = 60_000;
/** Metres that a party travels in a day on foot. */
const DAY = 30_000;

const { positionals, values: options } = parseArgs({
  allowPositionals: true,
  options: {
    settlement: { type: "string" },
    players: { type: "boolean", default: false },
    out: { type: "string" },
  },
});
if (positionals.length !== 1) {
  console.error(
    "Give the folder of a world: node examples/tabletop/notes.mjs <folder> [--settlement <name>] [--players] [--out <file>]",
  );
  process.exit(2);
}

const world = openBundle(positionals[0]);
const { now, ruleset } = world;
const town = chooseTown(options.settlement);
const { must, may, hidden } = town;
const community = world.briefOf("communities", town.subject);
const hooks = world.list("briefs/hooks.ndjson");

/** What the record of an id is called in a sentence. Not everything has a name. */
function call(id) {
  const name = world.nameOf(id);
  if (name) return id.startsWith("account-") ? `“${name}”` : withArticle(name, id);
  const feature = must.features.find((own) => own.id === id);
  if (feature) return `the ${toWords(feature.kind)}`;
  return id.startsWith("power-") ? godOf(world.find("records/powers.ndjson", id).kind) : "they";
}

const godOf = (kind) => ruleset.gods.find(({ id }) => id === kind).title;
const explain = (list, id) =>
  ruleset[list].find((own) => own.id === id)?.description ?? `${toSentence(toWords(id))}.`;
const ago = (year) => (now - year < 1 ? "this year" : `${count(now - year, "year")} ago`);
const count = (number, thing) =>
  `${number.toLocaleString("en")} ${thing}${number === 1 ? "" : "s"}`;
const kilometres = (metres) => (metres < 1000 ? "under 1 km" : `${Math.round(metres / 1000)} km`);

const tag = (name, content, kind) =>
  content ? `<${name}${kind ? ` class="${kind}"` : ""}>${content}</${name}>` : "";
const text = (words, kind) => tag("p", words && escape(words), kind);
const bullets = (items, kind) =>
  tag(
    "ul",
    items
      .filter(Boolean)
      .map((item) => `<li>${escape(item)}</li>`)
      .join(""),
    kind,
  );
const section = (title, ...parts) => {
  const content = parts.filter(Boolean).join("\n");
  return content && `<section>\n<h2>${escape(title)}</h2>\n${content}\n</section>`;
};
/** What only the game master should read. */
const secretly = (content) =>
  options.players || !content ? "" : `<div class="secret">${content}</div>`;

function chooseTown(name) {
  const towns = world.list("briefs/settlements.ndjson");
  if (name !== undefined) {
    const found = towns.find(
      ({ subject }) => world.nameOf(subject).toLowerCase() === name.toLowerCase(),
    );
    if (!found) {
      console.error(`Nobody lives in a place called ${name}.`);
      process.exit(2);
    }
    return found;
  }
  // A good place to begin a campaign is one where a lot is going on.
  const going = new Map();
  for (const { must } of world.list("briefs/hooks.ndjson")) {
    going.set(must.settlement, (going.get(must.settlement) ?? 0) + 1);
  }
  const score = ({ subject, must }) => (going.get(subject) ?? 0) + must.sites.length / 10;
  return towns.reduce((best, own) => (score(own) > score(best) ? own : best));
}

/** Everything that an account says, right or wrong, as somebody would tell it. */
const tell = ({ must }) => [...must.facts, ...must.claims].map(say).filter(Boolean);

/** A fact as a sentence. The two sides of a war have names only in its record. */
function say(fact) {
  const war = fact.kind === "winner" && world.find("records/wars.ndjson", fact.about);
  const [leader] = war?.[fact.value] ?? [];
  return describeFact(fact, call, leader && call(leader.realm));
}

function describeError({ truth }) {
  const right = say(truth);
  return right && `In truth: ${right}.`;
}

function glance() {
  const peoples = community.must.families.map(({ people, count }) => `${count} ${toWords(people)}`);
  const known = must.character.length > 0 ? must.character : ["farming"];
  const rows = [
    ["People", `${must.population.toLocaleString("en")}: ${joinWords(peoples)}`],
    ["Lives from", joinWords(known.map((kind) => (kind === "port" ? "ships" : toWords(kind))))],
    ["Ruled by", must.realm ? `${call(must.realm)}${must.capital ? ", from here" : ""}` : "itself"],
    ["Prays to", `${toSentence(godOf(community.must.god))} (${call(must.religion)})`],
    ["Founded", `${ago(must.founded.year)}, in year ${must.founded.year}`],
    ["Land", `${toWords(must.biome)}, ${Math.round(must.height)} m above the sea`],
    must.ground.water && [
      "Water",
      `${call(must.ground.water.id)}, ${kilometres(must.ground.water.distance)}${must.ground.water.towards ? ` to the ${must.ground.water.towards}` : ""}`,
    ],
    ["Sells", joinWords(must.sells.map(({ good }) => toWords(good))) || "nothing"],
    ["Buys", joinWords(must.buys.map(({ good }) => toWords(good))) || "nothing"],
    may.mood.length > 0 && ["Feels", joinWords(may.mood.map(toWords))],
  ];
  return tag(
    "dl",
    rows
      .filter(Boolean)
      .map(([name, value]) => `<dt>${name}</dt><dd>${escape(value)}</dd>`)
      .join(""),
  );
}

/** Things that are unresolved, here or within the reach of the notes. */
function goings() {
  const near = hooks
    .map((hook) => ({ hook, place: world.briefOf("settlements", hook.must.settlement) }))
    .filter(({ place }) => distanceTo(place.must) < REACH)
    .sort((a, b) => distanceTo(a.place.must) - distanceTo(b.place.must));
  return near.map(({ hook, place }) => describeSituation(hook, place)).join("\n");
}

function describeSituation({ must: hook, may, hidden }, place) {
  const isKnown = hook.facts.length > 0;
  const heard = may.heard.map((id) => world.briefOf("accounts", id));
  if (options.players && !isKnown && heard.length === 0) return "";
  const site = world.briefOf("sites", hook.about);
  const story = world.find("legacy/stories.ndjson", hook.about);
  const sides = hook.sides.map(({ who, kind, wants }, i) => {
    // The two sides of a quarrel can be of the same kind, such as two taverns.
    const twin = hook.sides.some(
      (other, j) => j !== i && callSide(other) === callSide({ who, kind }),
    );
    const name = twin
      ? `${["One", "The other"][i]} ${callSide({ who, kind }).replace("the ", "")}`
      : callSide({ who, kind });
    return `${toSentence(name)} ${describeWish(wants)}.`;
  });
  function callSide({ who, kind }) {
    if (kind) return `the ${toWords(kind)}`;
    const feature = place.must.features.find(({ id }) => id === who);
    if (feature) return `the ${toWords(feature.kind)}`;
    return who === hook.about && site ? "whoever lives there" : call(who);
  }
  const isAboutPlace = !site && !world.nameOf(hook.about);
  const title = `${describeHook(hook.kind)}: ${
    hook.kind === "grievance"
      ? hook.sides.map(({ who }) => world.nameOf(who)).join(" and ")
      : world.nameOf(isAboutPlace ? hook.settlement : hook.about)
  }`;
  const where =
    place.subject === town.subject
      ? "Here"
      : `${call(place.subject)}, ${kilometres(distanceTo(place.must))} to the ${towards(place.must)}`;

  const beginning = story && explainStory(story);
  const known = [...hook.facts.map(say), isKnown && beginning].filter(Boolean);
  const truth = [
    ...(isKnown ? [] : [beginning, ...hidden.needs.map(say)]),
    ...(site?.hidden.occupants ?? []).map(({ weakness }) => explain("weaknesses", weakness.kind)),
    hook.strength !== undefined && `This is ${describeDanger(hook.strength)}.`,
  ].filter(Boolean);
  const clues = hidden.clues.map(({ account, organisation, settlement, site }) => {
    const from = settlement ? call(settlement) : call(site);
    if (!account) return `anybody in ${from}`;
    const { kind } = world.briefOf("accounts", account).must;
    return organisation
      ? `${call(account)}, kept by ${call(organisation)}`
      : `the ${kind} told in ${from}`;
  });
  return `<article>
<h3>${escape(title)}</h3>
${text(`${where}. Since year ${hook.since.year}, ${ago(hook.since.year)}.`, "where")}
${bullets(sides)}
${bullets(known.map(close))}
${heard.map((account) => text(`People say: ${tell(account).map(close).join(" ")}`)).join("")}
${secretly(
  bullets(truth.map(close)) +
    (!isKnown ? text(`Learn it from: ${[...new Set(clues)].join("; ")}.`) : ""),
)}
</article>`;
}

/** The sentence in the ruleset that says how a local story began. */
function explainStory({ kind, beginning }) {
  const { what } = world.find("history/events.ndjson", beginning).outcome;
  return ruleset.stories.find(({ id }) => id === kind)?.what.find(({ id }) => id === what)
    ?.description;
}

const close = (sentence) => (/[.!?]$/.test(sentence) ? sentence : `${toSentence(sentence)}.`);

function inTown() {
  const seen = must.features.filter((feature) => !feature.hidden);
  const kinds = new Map();
  for (const feature of seen)
    kinds.set(feature.kind, [...(kinds.get(feature.kind) ?? []), feature]);
  const places = [...kinds].map(([kind, own]) => {
    const [first] = own;
    const made = first.style && `${toWords(first.style)}, ${toWords(first.material)}`;
    const users = own.flatMap(({ organisations }) => organisations.map(call));
    const notes = [made, users.length > 0 && `used by ${joinWords(users)}`].filter(Boolean);
    const name = own.length > 1 ? toCount(own.length, kind) : toWords(kind);
    return `${toSentence(name)}, ${own.length > 1 ? "the first " : ""}since year ${first.founded.year}${notes.length > 0 ? ` (${notes.join("; ")})` : ""}`;
  });
  const secrets = [
    ...must.features
      .filter((feature) => feature.hidden)
      .map(
        ({ kind, reached }) =>
          `Hidden: a ${toWords(kind)}${reached ? `, reached from ${call(reached)}` : ""}`,
      ),
    ...hidden.groups.map(
      ({ kind, count, feature, strength }) =>
        `${count} ${toWords(kind)} hide in ${call(feature)}. They are ${describeDanger(strength)}.`,
    ),
  ];
  const orders = community.must.organisations.map((id) => {
    const { purpose, library, ranks } = world.find("records/organisations.ndjson", id);
    const books = {
      open: " Anybody can read its books.",
      members: " Only members read its books.",
    };
    const [leader] = ranks;
    return `${toSentence(call(id))}: ${purpose}${books[library] ?? ""} Led by the ${toWords(leader.rank)}.`;
  });
  return [
    bullets(places),
    secretly(bullets(secrets.map(close))),
    tag("h3", orders.length > 0 && "Who you can join"),
    bullets(orders),
    tag("h3", "How people behave"),
    bullets(community.must.customs.map((id) => explain("customs", id))),
  ].join("\n");
}

function people() {
  const notable = community.must.notable.map((id) => {
    const { must: person } = world.briefOf("people", id);
    const offices = person.offices
      .filter(({ to }) => !to)
      .map(({ office, realm }) => `${office} of ${call(realm)}`);
    const traits = Object.entries(person.traits)
      .filter(([, value]) => Math.abs(value - 0.5) > 0.2)
      .map(([trait, value]) => `${value > 0.5 ? "much" : "little"} ${toWords(trait)}`);
    const manner = Object.values(person.manner).map((own) => `known as a ${toWords(own)}`);
    return `<li><strong>${escape(call(id))}</strong>, ${escape(
      [`${person.age}`, ...offices].join(", "),
    )}. ${escape(close(toSentence([...traits, ...manner.filter(() => person.manner.ruling)].join(", ")) || "Hard to read"))}</li>`;
  });
  const work = [...community.must.occupations]
    .sort((a, b) => b.count - a.count)
    .map(({ occupation, count }) => `${toWords(occupation)} ${count}`);
  return [tag("ul", notable.join("")), text(`Ordinary people: ${work.join(", ")}.`)].join("\n");
}

/** A table to roll on, as long as there are rumours. */
function rumours() {
  const told = community.must.told.map((id) => world.briefOf("accounts", id));
  const rows = told.map((account, i) => {
    const errors = account.hidden.errors.map(describeError).filter(Boolean);
    return `<tr><td>${i + 1}</td><td>${text(tell(account).map(close).join(" "))}${secretly(text(errors.join(" ")))}</td></tr>`;
  });
  return tag("table", rows.join("\n"));
}

function places() {
  const rows = must.sites.map(({ site, distance, towards }) => {
    const { must: brief } = world.briefOf("sites", site);
    const what = [
      toWords(brief.kind),
      brief.person ? `of ${call(brief.person)}, who died of ${toWords(brief.cause)}` : "",
      brief.ended ? "(gone now)" : "",
    ];
    const living = brief.occupants.map(({ kind, count, person, strength, wields }) =>
      person
        ? `${call(person)} walks here${wields ? ` with ${call(wields)}` : ""}, ${describeDanger(strength)}`
        : `${count} ${toWords(kind)}, ${describeDanger(strength)}`,
    );
    return `<tr><td><strong>${escape(call(site))}</strong></td><td>${kilometres(distance)} ${towards}</td><td>${text(close(toSentence(what.filter(Boolean).join(" "))))}${secretly(text(living.map(close).join(" ")))}</td></tr>`;
  });
  return tag("table", rows.join("\n"));
}

function distanceTo({ x, y }) {
  return Math.hypot(x - must.x, y - must.y);
}

function towards({ x, y }) {
  const sides = [
    "east",
    "south-east",
    "south",
    "south-west",
    "west",
    "north-west",
    "north",
    "north-east",
  ];
  const turn = Math.atan2(y - must.y, x - must.x) / (Math.PI / 4);
  return sides[(Math.round(turn) + 8) % 8];
}

function neighbours() {
  const rows = world
    .list("briefs/settlements.ndjson")
    .filter((own) => own !== town && distanceTo(own.must) < REACH)
    .sort((a, b) => distanceTo(a.must) - distanceTo(b.must))
    .slice(0, 12)
    .map(({ subject, must: other }) => {
      const road = must.roads.find(({ to }) => to?.settlement === subject);
      const distance = road?.to.distance ?? distanceTo(other);
      const days = Math.max(0.5, Math.round((distance / DAY) * 2) / 2);
      const way = road
        ? `by the ${road.quality} that leaves to the ${road.towards}`
        : "with no direct road";
      const ruler =
        other.realm === must.realm ? "the same realm" : other.realm ? call(other.realm) : "nobody";
      return `<tr><td><strong>${escape(call(subject))}</strong></td><td>${kilometres(distance)} ${towards(other)}, ${days} ${days > 1 ? "days" : "day"} ${way}</td><td>${escape(`${other.population.toLocaleString("en")} people, ruled by ${ruler}`)}</td></tr>`;
    });
  return tag("table", rows.join("\n"));
}

function history() {
  const told = world
    .list("history/events.ndjson")
    .filter(({ scope }) => scope === "world")
    .map((event) => ({ ...event, words: describeEvent(event, call) }))
    .filter(({ words }) => words)
    .sort((a, b) => b.significance - a.significance);
  const isPartOf = (id) => (event) => event.participants.some((own) => own.id === id);
  const here = told.filter(
    (event) => event.place.settlement === town.subject || isPartOf(town.subject)(event),
  );
  const chosen = new Set([...here.slice(0, 8), ...told.filter(isPartOf(must.realm)).slice(0, 10)]);
  const inOrder = [...chosen].sort((a, b) => a.date.year - b.date.year || a.date.day - b.date.day);
  return tag(
    "table",
    inOrder
      .map(({ date, words }) => `<tr><td>${date.year}</td><td>${escape(close(words))}</td></tr>`)
      .join("\n"),
  );
}

/** Names for whoever the players talk to. The bundle has names for those who are not in it, too. */
function names() {
  const language = world.find("languages/languages.ndjson", must.culture, "culture");
  const { persons, samples, address, sayings } = language;
  const some = (list) => list.slice(0, 12).join(", ");
  return [
    text(`Women: ${some(persons.female)}.`),
    text(`Men: ${some(persons.male)}.`),
    text(`Families: ${some(samples.family)}.`),
    text(
      `They call a stranger “${address.stranger}”, a friend “${address.friend}” and their ruler “${address.ruler}”.`,
    ),
    bullets(sayings.map((saying) => `“${saying}”`)),
  ].join("\n");
}

const name = world.nameOf(town.subject);
const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(name)}: campaign notes</title>
<style>${style}</style>
</head>
<body>
<header>
<h1>${escape(name)}</h1>
${text(`${options.players ? "What the players know" : "Notes for the game master"}, in year ${now}. ${toSentence(call(must.region))}${must.realm ? `, ${call(must.realm)}` : ""}.`)}
${secretly(text("Boxes like this one hold what only you should know."))}
</header>
<div class="top">
<figure>${drawMap(world, { ...must, id: town.subject }, REACH)}</figure>
${glance()}
</div>
${section("What is going on", goings())}
${section("What people tell", rumours())}
${section("In the settlement", inTown())}
${section("People", people())}
${section("Places nearby", places())}
${section("Other settlements", neighbours())}
${section("What happened before", history())}
${section("Names and speech", names())}
<footer>${text(`World ${world.manifest.worldId}, seed ${world.manifest.settings.seed}. Made from the bundle in ${basename(resolve(positionals[0]))}.`)}</footer>
</body>
</html>
`;

const out = options.out ?? `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.html`;
writeFileSync(out, page);
console.log(`Wrote notes about ${name} to ${out}`);
