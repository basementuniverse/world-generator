// Turns the data of a bundle into words. A bundle says what a text has to say, but never how, so every
// sentence in the notes comes from here.

/** Names of kinds are readable by themselves: `mountain-pass` is a mountain pass. */
export const toWords = (kind) => kind.replaceAll("-", " ");

export const toSentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** English puts "the" before some names, such as the Realm of Kogdal, which a bundle cannot know. */
export function withArticle(name, id) {
  const kind = id.slice(0, id.lastIndexOf("-"));
  const isTitle = /^[^ ]+( [^ ]+)* of /.test(name);
  return isTitle || ["war", "culture", "river", "sea"].includes(kind) ? `the ${name}` : name;
}

const numbers = ["no", "one", "two", "three", "four", "five", "six"];
/** Such as `three taverns`. The few kinds of place that this gets wrong are still understood. */
export const toCount = (number, kind) =>
  `${numbers[number] ?? number} ${toWords(kind)}${number === 1 || kind.endsWith("s") ? "" : "s"}`;

const join = (items) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

export { join as joinWords };

/** Strengths have no unit, because every game measures danger in its own way. */
export function describeDanger(strength) {
  const levels = ["a nuisance", "dangerous", "deadly", "a match for heroes"];
  return levels[Math.min(levels.length - 1, Math.floor(strength * levels.length))];
}

const wants = {
  safety: "wants to be safe",
  rest: "wants to rest at last",
  "to-stay": "will not leave",
  "its-return": "wants it back",
  "to-find-it": "wants to find it",
  "to-keep-it": "means to keep it",
  justice: "wants justice",
  "to-stay-hidden": "must not be found",
  "one-faith": "wants everybody to pray alike",
  "to-believe": "will not give up the old prayers",
  "to-win": "wants to win",
  land: "wants the land",
  amends: "wants amends",
  "to-forget": "would rather forget it",
  freedom: "wants to be free",
  "to-rule": "means to go on ruling",
  "to-be-believed": "wants its own story to be believed",
};
export const describeWish = (wish) => wants[wish] ?? `wants: ${toWords(wish)}`;

const headlines = {
  haunting: "The dead do not rest",
  lair: "Something moved in",
  "lost-artifact": "A treasure was lost",
  "captured-artifact": "A treasure was taken",
  wanted: "Somebody is wanted",
  "hidden-faith": "Prayers in secret",
  quarrel: "A quarrel",
  grievance: "An old wrong",
  "foreign-rule": "A ruler whom nobody chose",
  "disputed-war": "Two stories of one war",
};
export const describeHook = (kind) => headlines[kind] ?? toSentence(toWords(kind));

/**
 * A fact or a claim as a sentence. `name` gives what to call an id. Kinds of fact that are not known
 * here are left out, by giving nothing. `side` is the name of the side that a fact about a winner means.
 */
export function describeFact({ about, kind, value, with: other }, name, side) {
  const it = name(about);
  const words = toWords(value);
  switch (kind) {
    case "reason":
      return `${it} began over this: ${words}`;
    case "winner":
      return value === "nobody" ? `Nobody won ${it}` : `${side ?? `The ${words}`} won ${it}`;
    case "deaths":
      return `${Number(value).toLocaleString("en")} soldiers died in ${it}`;
    case "fighting":
      return `This is how ${it} fought: ${words}`;
    case "deed":
      return `People remember what ${it} did: ${words}`;
    case "remembered":
      return value === "weapon" ? `${it} carried ${name(other)}` : undefined;
    case "mark":
      return `${it} can be known by its mark: ${words}`;
    case "place":
      return `${it} ${value === "buried" ? "lies in the grave at" : "was lost at"} ${name(other)}`;
    case "hiding":
      return `Somebody hides at ${it}, in a ${words}`;
    case "quarrel":
      return undefined;
    case "grievance":
      return `${it} holds this against ${name(other)}: ${words}`;
    case "taken":
      return `${name(other)} took ${it} by force`;
    case "owner":
      return `${name(other)} has ${it}`;
    case "haunted":
      return `${name(other)} died, and still walks at ${it}`;
    case "dwellers":
      return `${toSentence(words)} live at ${it}`;
    case "count":
      return value === "1" ? "There is only one" : `There are ${value} of them`;
    case "fall":
      return words === "destroyed" ? `${it} was destroyed` : `${it} was left empty: ${words}`;
    case "people":
      return `${value} people once lived in ${it}`;
    case "cause":
      return `${it} died of ${words}`;
    case "act":
      return `People there remember ${it} for a ${words}`;
    default:
      return undefined;
  }
}

/** What happened, for the kinds of event that somebody would tell a stranger about. */
export function describeEvent({ type, participants, outcome, place }, name) {
  const who = (role) => {
    const found = participants.filter((own) => own.role === role).map(({ id }) => name(id));
    return found.length > 0 ? join(found) : undefined;
  };
  const here = place.settlement && name(place.settlement);
  const how = outcome.reason && toWords(String(outcome.reason));
  switch (type) {
    case "founding":
      return `${here} was founded`;
    case "arrival":
      return `The first people of ${who("culture")} came to the land`;
    case "realm-founding":
      return `${who("founder")} founded ${who("realm")}`;
    case "split":
      return `${who("realm")} broke away from ${who("parent")}`;
    case "collapse":
      return `${who("realm")} fell apart`;
    case "union":
      return `${who("realm")} became part of ${who("successor")}`;
    case "succession":
      return `${who("ruler")} came to rule ${who("realm")}`;
    case "war":
      return `${who("attacker")} attacked ${who("defender")}: ${who("war")} began`;
    case "peace":
      return `${who("war")} ended after ${outcome.deaths} deaths`;
    case "battle":
    case "siege":
      return `The ${outcome.winner} won a ${type}${here ? ` at ${here}` : ""} in ${who("war")}`;
    case "conquest":
      return `${who("realm")} took ${who("settlement")} from ${who("former-realm")}`;
    case "epidemic":
      return `${toSentence(toWords(outcome.kind))} killed ${outcome.deaths} people`;
    case "disaster":
      return `A ${toWords(outcome.kind)} struck, and ${outcome.deaths} people died`;
    case "famine":
      return `${outcome.deaths} people died of hunger`;
    case "heroic-deed":
      return `${who("hero")} did what is still told: ${toWords(outcome.deed)}`;
    case "haunting":
      return `${who("person")} was seen walking at ${who("site")}`;
    case "abandonment":
      return `${who("settlement")} was left empty: ${how}`;
    case "conversion":
      return `${who("settlement")} turned to ${who("religion")}`;
    case "persecution":
      return `${who("ruler")} persecuted those of another faith in ${who("settlement")}`;
    case "renaming":
      return `${here} was given a new name`;
    case "prophecy":
      return `Somebody began to preach ${who("religion") ?? "a new faith"}`;
    case "alliance":
      return `${join(participants.filter(({ role }) => role === "realm").map(({ id }) => name(id)))} became allies`;
    case "capital-move":
      return `${who("realm")} moved its capital to ${who("capital")}`;
    case "construction":
      return `A ${toWords(outcome.built)} was built`;
    default:
      return undefined;
  }
}
