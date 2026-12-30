import type {
  Account,
  AncientSite,
  Brief,
  Claim,
  Culture,
  Organisation,
  Artifact,
  HistoryEvent,
  Hook,
  Person,
  Power,
  Realm,
  Religion,
  Ruleset,
  Settlement,
  Site,
  Story,
  Tale,
  Treaty,
  War,
} from "@world-generator/schemas";
import {
  describeDate,
  describeEvent,
  describeThen,
  fillTale,
  nameAncient,
  nameIn,
  describeOutcome,
  describeTraits,
  describeValues,
  cultureIn,
  describeAlignment,
  isFollowed,
  religionIn,
  describeWrong,
  describeReason,
  generalIn,
  eventColours,
  hasLair,
  isLegend,
  isThere,
  type History,
  capitalIn,
  isRealm,
  isRuin,
  capitalise,
  ownerIn,
  populationIn,
  rulerIn,
  toSentence,
  treatiesIn,
} from "./history.ts";

/** What a page can ask the rest of the viewer to do. */
export interface Actions {
  /** Opens the page of a settlement, realm or person. */
  open: (id: string) => void;
  openEvent: (event: HistoryEvent) => void;
}

const characters: Record<Settlement["character"][number], string> = {
  port: "a port",
  crossroads: "a crossroads",
  mining: "a mining settlement",
};

type Child = Node | string;

function create<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

function createLink(text: string, action: () => void): HTMLButtonElement {
  const button = create("button", "link", text);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}

/** One event, as an item in a list. */
export function createEventItem(
  event: HistoryEvent,
  history: History,
  { openEvent }: Actions,
): HTMLLIElement {
  const outcome = describeOutcome(event);
  const button = create(
    "button",
    "event",
    create("small", "", describeDate(event.date)),
    create("span", "", describeThen(event, history)),
    ...(outcome ? [create("small", "", outcome)] : []),
  );
  button.type = "button";
  button.style.setProperty("--colour", eventColours[event.type] ?? "");
  button.addEventListener("click", () => openEvent(event));
  return create("li", "", button);
}

/** Everything that is known about a settlement. */
export function createSettlementPage(
  settlement: Settlement,
  history: History,
  year: number,
  actions: Actions,
): Node[] {
  const { id, founded, abandoned, peak, previous, place, peoples } = settlement;
  const nameOf = (other: string, unnamed: string) => history.names.get(other) ?? unnamed;
  const people = populationIn(settlement, year);
  const state = isRuin(settlement, year)
    ? `A ruin since year ${abandoned!.year}`
    : people > 0
      ? `${people.toLocaleString("en-GB")} people in year ${Math.floor(year)}`
      : `Not founded until year ${founded.year}`;
  const rows: [string, Child][] = [["Founded", describeDate(founded)]];
  const founder = history.eventById
    .get(settlement.founding)
    ?.participants.find(({ role }) => role === "founder");
  if (founder) {
    rows.push([
      "Founder",
      createLink(nameOf(founder.id, "Unnamed"), () => actions.open(founder.id)),
    ]);
  }
  if (abandoned) rows.push(["Abandoned", describeDate(abandoned)]);
  rows.push(["Largest", `${peak.population.toLocaleString("en-GB")} people, year ${peak.year}`]);
  const region = history.names.get(settlement.region);
  if (region !== undefined) rows.push(["Region", region]);
  const owner = ownerIn(settlement, year);
  if (owner !== undefined) {
    const realm = history.realmById.get(owner)!;
    const isCapital = capitalIn(realm, year) === id;
    rows.push([
      isCapital ? "Capital of" : "Ruled by",
      createLink(nameOf(owner, "a realm"), () => actions.open(owner)),
    ]);
  }
  const culture = history.cultureById.get(cultureIn(settlement, year) ?? "");
  if (culture) {
    const { id: ways, style } = culture;
    const link = createLink(nameOf(ways, "unnamed"), () => actions.open(ways));
    rows.push(["Culture", create("span", "", link, `, who build this way: ${toWords(style)}`)]);
  }
  const religion = religionIn(settlement, year);
  if (religion !== undefined) {
    rows.push(["Religion", createLink(nameOf(religion, "unnamed"), () => actions.open(religion))]);
  }
  rows.push(...createNameRows(settlement, history, year, actions));
  const natural = place === undefined ? undefined : history.placeById.get(place);
  const purpose = settlement.purposes?.findLast(({ from }) => from.year <= year);
  if (purpose) {
    const event = history.eventById.get(purpose.event)!;
    const since = createLink(`since ${purpose.from.year}`, () => actions.openEvent(event));
    rows.push(["Purpose", create("span", "", `${toSentence(purpose.purpose)}, `, since)]);
  }
  if (natural) rows.push(["Built at", `a ${natural.kind.replaceAll("-", " ")}`]);
  const lived = Object.entries(peoples).filter(([, count]) => count > 0);
  if (lived.length > 0) {
    lived.sort(([, a], [, b]) => b - a);
    const list = lived.map(([name, count]) => `${count.toLocaleString("en-GB")} ${name}`);
    rows.push([`Year ${history.years}`, list.join(", ")]);
  }
  const list = <T>(items: readonly T[], show: (item: T) => Child[]) =>
    create("ul", "plain", ...items.map((item) => create("li", "", ...show(item))));
  const linkTo = (other: string) =>
    createLink(nameOf(other, "another settlement"), () => actions.open(other));
  // Worlds from before there was trade have none of these.
  const { character = [], buildings = [], trade = [] } = settlement as Partial<Settlement>;
  if (character.length > 0) {
    rows.push(["Known as", character.map((kind) => characters[kind]).join(" and ")]);
  }
  const built = buildings.filter((building) => building.built.year <= year);
  if (built.length > 0) {
    rows.push([
      "Buildings",
      list(built, ({ kind, built, material, from, damaged = [] }) => [
        `${kind.replaceAll("-", " ")} of ${material}, year ${built.year}`,
        ...(from === undefined ? [] : [", from ", linkTo(from)]),
        ...damaged
          .filter(({ date }) => date.year <= year)
          .map(({ date }) => `, damaged in ${date.year}`),
      ]),
    ]);
  }
  const mines = history.mines.filter(
    ({ settlements, opened }) => settlements.includes(id) && opened <= year,
  );
  if (mines.length > 0) {
    rows.push([
      "Mines",
      list(mines, ({ resource, opened, exhausted }) => [
        `${resource.replaceAll("-", " ")}, year ${opened}`,
        ...exhausted
          .filter(({ from }) => from.year <= year)
          .map(
            ({ from, to }) =>
              `, empty in ${from.year}${to && to.year <= year ? `, open again in ${to.year}` : ""}`,
          ),
      ]),
    ]);
  }
  for (const direction of ["bought", "sold"] as const) {
    const deals = trade
      .filter((deal) => deal.direction === direction)
      .sort((a, b) => b.loads - a.loads);
    if (deals.length === 0) continue;
    const goods = [...new Set(deals.map(({ good }) => good))];
    rows.push([
      direction === "bought" ? "Buys" : "Sells",
      list(goods, (good) => {
        const own = deals.filter((deal) => deal.good === good);
        const loads = own.reduce((sum, deal) => sum + deal.loads, 0);
        const partners = own
          .slice(0, 3)
          .flatMap((deal, i) => [...(i > 0 ? [", "] : []), linkTo(deal.with)]);
        const more = own.length > 3 ? ` and ${own.length - 3} more` : "";
        return [
          `${good.replaceAll("-", " ")}, ${loads.toLocaleString("en-GB")} ${loads === 1 ? "load" : "loads"} in year ${history.years} ${direction === "bought" ? "from" : "to"} `,
          ...partners,
          more,
        ];
      }),
    ]);
  }
  // Some were near a settlement that a later one was built on.
  const nearby = history.sites.filter((site) => site.settlement === id && isThere(site, year));
  if (nearby.length > 0) {
    rows.push([
      "Places nearby",
      list(nearby, (site) => [
        linkTo(site.id),
        `, ${site.kind.replaceAll("-", " ")}, year ${site.built.year}`,
      ]),
    ]);
  }
  const isTalk = ({ kind, copies }: Account) =>
    (kind === "rumour" || kind === "legend") &&
    copies.some(({ settlement, lost }) => settlement === id && !(lost && lost.year <= year));
  rows.push(...createToldRow(isTalk, history, year, actions));
  rows.push(...createStoryRow((story) => story.settlement === id, history, year, actions));
  const seated = history.organisations.filter(
    ({ seat, founded }) => seat === id && founded.year <= year,
  );
  if (seated.length > 0) {
    rows.push([
      "Organisations",
      list(seated, (own) => [linkTo(own.id), `, year ${own.founded.year}`]),
    ]);
  }
  if (previous !== undefined) {
    rows.push([
      "Built on",
      createLink(nameOf(previous, "an older ruin"), () => actions.open(previous)),
    ]);
  }
  const next = history.settlements.find((other) => other.previous === id);
  if (next) {
    rows.push([
      "Now below",
      createLink(nameOf(next.id, "a later settlement"), () => actions.open(next.id)),
    ]);
  }

  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  // Its own events, and those that led to them.
  const own = history.eventsOf.get(id) ?? [];
  const causes = own.flatMap((event) => event.causes.map((cause) => history.eventById.get(cause)!));
  const events = [...new Set([...own, ...causes])].sort(
    (a, b) => a.date.year - b.date.year || a.date.day - b.date.day,
  );
  return [
    create("h2", "", nameIn(history, id, year) ?? "Settlement"),
    create("p", "note", state),
    createChart(
      settlement.populations.map((saved) => [saved.year, saved.population]),
      peak.population,
      history.years,
      year,
      `People over time. The most was ${peak.population} in year ${peak.year}.`,
      abandoned?.year,
    ),
    facts,
    ...createEventList(events, history, actions),
  ];
}

function createEventList(
  events: readonly HistoryEvent[],
  history: History,
  actions: Actions,
): Node[] {
  return [
    create("h3", "", "What happened"),
    create("ol", "happened", ...events.map((event) => createEventItem(event, history, actions))),
  ];
}

/**
 * What led to an event, as a tree that goes back to where it all began. Something with many effects is
 * only followed where it first appears.
 */
function createCauses(event: HistoryEvent, history: History, actions: Actions): Node[] {
  const seen = new Set<string>();
  const follow = (from: HistoryEvent): Node[] => {
    const causes = from.causes.map((cause) => history.eventById.get(cause)!);
    if (causes.length === 0) return [];
    const items = causes.map((cause) => {
      const item = createEventItem(cause, history, actions);
      const isKnown = seen.has(cause.id);
      seen.add(cause.id);
      if (!isKnown) item.append(...follow(cause));
      return item;
    });
    return [create("ol", "causes", ...items)];
  };
  return follow(event);
}

/** Everything that is known about an event: who took part, what led to it, and what came of it. */
export function createEventPage(
  event: HistoryEvent,
  ruleset: Ruleset | undefined,
  history: History,
  actions: Actions,
): Node[] {
  const { id, date, place, participants } = event;
  const nameOf = (other: string) =>
    ruleset && (history.powerById.has(other) || history.ancientSiteById.has(other))
      ? capitalise(nameAncient(other, history, ruleset))
      : history.names.get(other);
  const rows: [string, Child][] = [["When", describeDate(date)]];
  const region = nameOf(place.region ?? "");
  if (region !== undefined) rows.push(["Where", region]);
  const roles = new Map<string, string[]>();
  for (const { id: other, role } of participants) {
    if (!hasPage(history, other)) continue;
    roles.set(role, [...(roles.get(role) ?? []), other]);
  }
  for (const [role, others] of roles) {
    const links = others.map((other) =>
      create(
        "li",
        "",
        createLink(nameOf(other) ?? "Unnamed", () => actions.open(other)),
      ),
    );
    rows.push([role === "power" ? "Gods" : toSentence(role), create("ul", "plain", ...links)]);
  }
  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  const causes = createCauses(event, history, actions);
  const effects = history.effectsOf.get(id) ?? [];
  const outcome = describeOutcome(event);
  return [
    create("h2", "", describeThen(event, history)),
    ...(outcome ? [create("p", "note", toSentence(outcome))] : []),
    ...(event.nudges.length > 0
      ? [
          create(
            "p",
            "note",
            `The simulation would not have done this by itself (${event.nudges.map(toSentence).join(", ")}).`,
          ),
        ]
      : []),
    facts,
    ...createSpecial(event, ruleset),
    ...(ruleset ? createTale(history.taleOf.get(id), ruleset, history) : []),
    create("h3", "", "Why?"),
    ...(causes.length > 0
      ? causes
      : [create("p", "note", "Nothing in the history led to it. It is where a story begins.")]),
    ...(effects.length > 0
      ? [
          create("h3", "", "What came of it"),
          create(
            "ol",
            "happened",
            ...effects.map((effect) => createEventItem(effect, history, actions)),
          ),
        ]
      : []),
  ];
}

/** What the ruleset says about a special event. */
function createSpecial({ type, outcome }: HistoryEvent, ruleset: Ruleset | undefined): Node[] {
  // Rulesets from before there were special events have no list of them.
  const kind = ruleset?.specialEvents?.find(({ id }) => id === outcome["special"]);
  if (type !== "special" || !kind) return [];
  const mark = kind.god ? "A special event, in which a god takes part." : "A special event.";
  return [create("p", "", kind.description), create("p", "note", mark)];
}

function describeUnity(unity: number): string {
  if (unity < 25) return "it could fall apart";
  if (unity < 45) return "loosely held together";
  return unity < 65 ? "it holds together well" : "its people stand as one";
}

/** Whether something has a page of its own. */
function hasPage(history: History, id: string): boolean {
  return [
    history.settlementById,
    history.realmById,
    history.cultureById,
    history.religionById,
    history.personById,
    history.warById,
    history.artifactById,
    history.siteById,
    history.organisationById,
    history.accountById,
    history.powerById,
    history.ancientSiteById,
  ].some((records) => records.has(id));
}

/** Everything that is known about a person. */
export function createPersonPage(
  person: Person,
  history: History,
  year: number,
  actions: Actions,
): Node[] {
  const { id, people, sex, born, died, parents, spouses, offices, traits, manner } = person;
  const nameOf = (other: string) => history.names.get(other) ?? "Unnamed";
  const linkTo = (other: string) => createLink(nameOf(other), () => actions.open(other));
  const list = (items: readonly Child[][]) =>
    create("ul", "plain", ...items.map((item) => create("li", "", ...item)));
  const age = (until: { year: number; day: number }) =>
    until.year - born.year - (until.day < born.day ? 1 : 0);
  const now = { year: Math.floor(year), day: 0 };
  const state =
    died && died.year <= year
      ? `Died in year ${died.year}, at the age of ${age(died)}`
      : born.year > year
        ? `Not born until year ${born.year}`
        : `${Math.max(0, age(now))} years old in year ${now.year}`;
  const kind = people.replaceAll("-", " ");
  const rows: [string, Child][] = [
    ["Born", describeDate(born)],
    ["People", `${kind}, ${sex}`],
    ...createCultureRow(person, history, actions),
    ...createReligionRow(person, history, actions),
  ];
  const { undying } = person;
  if (undying && undying.from.year <= year) {
    const event = history.eventById.get(undying.event)!;
    const when = createLink(describeDate(undying.from), () => actions.openEvent(event));
    rows.push(["Back from the dead", when]);
  }
  if (died) rows.push(["Died", describeDate(died)]);
  const tomb = person.burial?.site;
  if (tomb !== undefined) rows.push(["Buried", linkTo(tomb)]);
  const known = describeTraits(traits);
  if (known) rows.push(["Was", known]);
  for (const [name, way] of [
    ["As ruler", manner.ruling],
    ["In battle", manner.fighting],
  ] as const) {
    if (way !== undefined) rows.push([name, way.replaceAll("-", " ")]);
  }
  if (offices.length > 0) {
    const held = offices.map(({ office, realm, from, to }) => [
      office === "ruler" ? "Ruler of the " : "General of the ",
      linkTo(realm),
      `, ${from.year} to ${to?.year ?? history.years}`,
    ]);
    rows.push(["Offices", list(held)]);
  }
  if (parents.length > 0) rows.push(["Parents", list(parents.map((other) => [linkTo(other)]))]);
  if (spouses.length > 0) {
    const married = spouses.map(({ person: other, from }) => [
      linkTo(other),
      `, year ${from.year}`,
    ]);
    rows.push(["Married", list(married)]);
  }
  const children = [...history.personById.values()].filter((other) => other.parents.includes(id));
  if (children.length > 0) {
    children.sort((a, b) => a.born.year - b.born.year || a.born.day - b.born.day);
    const born = children.map((child) => [linkTo(child.id), `, born ${child.born.year}`]);
    rows.push(["Children", list(born)]);
  }
  const owned = history.artifacts.flatMap(({ id: artifact, owners }) =>
    owners
      .filter(({ person: owner }) => owner === id)
      .map(({ from, how }) => [linkTo(artifact), `, ${gained[how]} in ${from.year}`]),
  );
  if (owned.length > 0) rows.push(["Owned", list(owned)]);
  const made = history.artifacts.filter(({ maker }) => maker === id);
  if (made.length > 0) {
    rows.push(["Made", list(made.map((other) => [linkTo(other.id), `, year ${other.made.year}`]))]);
  }
  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  return [
    create("h2", "", nameOf(id)),
    create("p", "note", state),
    facts,
    ...createEventList(history.eventsOf.get(id) ?? [], history, actions),
  ];
}

/** Everything that is known about a site, such as a tomb. */
export function createSitePage(
  site: Site,
  history: History,
  year: number,
  actions: Actions,
): Node[] {
  const { id, kind, people, person, settlement, region, built, ended, material, features } = site;
  const { purpose, of, ground, lair, legend } = site;
  const linkTo = (other: string) =>
    createLink(history.names.get(other) ?? "unnamed", () => actions.open(other));
  const list = (items: readonly Child[][]) =>
    create("ul", "plain", ...items.map((item) => create("li", "", ...item)));
  const haunting = site.haunting && site.haunting.since.year <= year ? site.haunting : undefined;
  const hidden = history.stories
    .filter((own) => own.site === id && own.began.year <= year)
    .find((own) => !(own.ended && own.ended.year <= year))?.groups[0];
  const state =
    built.year > year
      ? `Not there until year ${built.year}`
      : ended && ended.year <= year
        ? `Gone since year ${ended.year}`
        : haunting
          ? `Haunted since year ${haunting.since.year}`
          : hasLair(site, year)
            ? `${toSentence(lair!.kind)} live here since year ${lair!.since.year}`
            : hidden
              ? `${toSentence(hidden.kind.replaceAll("-", " "))} hide here`
              : "Nothing stirs here";
  // Nobody builds a battlefield or a den.
  const isBuilt = site.style !== undefined || person !== undefined;
  const rows: [string, Child][] = [
    ["Kind", `${toSentence(kind)}, in the way of ${people.replaceAll("-", " ")}`],
    [isBuilt && purpose !== "ruin" ? "Built" : "Since", describeDate(built)],
  ];
  if (person !== undefined) rows.push(["Grave of", linkTo(person)]);
  if (of !== undefined && history.names.has(of)) {
    rows.push([purpose === "monument" || purpose === "shrine" ? "For" : "Of", linkTo(of)]);
  }
  if (legend && isLegend(site, year)) {
    const event = history.eventById.get(legend.event)!;
    rows.push([
      "Legend",
      create(
        "span",
        "",
        `Everybody has heard of it since year ${legend.since.year}: `,
        createLink(describeEvent(event, history.names), () => actions.open(event.id)),
      ),
    ]);
  }
  rows.push(
    ...createCultureRow(site, history, actions),
    ...createReligionRow(site, history, actions),
  );
  // Worlds from before there were cultures do not have it.
  if (site.style !== undefined) rows.push(["Style", toSentence(site.style)]);
  if (settlement !== undefined && settlement !== of) rows.push(["Near", linkTo(settlement)]);
  const area = history.names.get(region);
  if (area !== undefined) rows.push(["Region", area]);
  rows.push(["Height", `${Math.round(site.height).toLocaleString("en-GB")} m`]);
  // Worlds from before 0.35.0 do not have it.
  if ((ground as Site["ground"] | undefined) !== undefined) {
    const { slope, falls, faces, water } = ground;
    const fall = falls ? `, down to the ${falls}` : "";
    rows.push(["Slope", `${slope} m over 100 m${fall}`], ["Faces", toSentence(faces)]);
    if (water) {
      const { distance, towards } = water;
      const far = distance < 1000 ? `${distance} m` : `${(distance / 1000).toFixed(1)} km`;
      const where = towards ? `, ${far} to the ${towards}` : ", right here";
      const name = history.names.get(water.id ?? "");
      rows.push(["Nearest water", `${name ?? `A ${water.kind}`}${where}`]);
    }
  }
  if (isBuilt) {
    rows.push([
      "Material",
      create(
        "span",
        "",
        ...(material === undefined
          ? ["Earth and loose stone"]
          : [
              toSentence(material.resource),
              ...(material.from === undefined ? [] : [" from ", linkTo(material.from)]),
            ]),
      ),
    ]);
  }
  const ownFeatures = features.filter(({ added }) => !added || added.year <= year);
  rows.push([
    "Has",
    list(
      ownFeatures.map(({ kind, count, closed, trap, holds, added }) => [
        count > 1 ? `${toSentence(kind)} (${count})` : toSentence(kind),
        ...(added ? [` from year ${added.year}`] : []),
        ...(closed ? [`, closed by: ${closed.with.replaceAll("-", " ")}`] : []),
        ...(trap ? [`, with a trap: ${trap.does.replaceAll("-", " ")}`] : []),
        ...holds.flatMap((other, i) => [i === 0 ? ", with " : " and ", linkTo(other)]),
      ]),
    ),
  ]);
  const isAboutIt = ({ about, copies }: Account) =>
    about === id || copies.some((copy) => copy.site === id);
  rows.push(...createToldRow(isAboutIt, history, year, actions));
  rows.push(...createStoryRow((story) => story.site === id, history, year, actions, true));
  if (lair && lair.since.year <= year) {
    const until = lair.until && lair.until.year <= year ? ` until year ${lair.until.year}` : "";
    rows.push([
      "Lair of",
      `${lair.count} ${lair.kind.replaceAll("-", " ")}, from year ${lair.since.year}${until}`,
    ]);
  }
  if (haunting) {
    const { kind, weakness } = haunting;
    rows.push([
      "Haunted by",
      create("span", "", linkTo(haunting.person), `, a ${kind.replaceAll("-", " ")}`),
    ]);
    rows.push([
      "In life",
      `known for this way of fighting: ${weakness.fact.value.replaceAll("-", " ")}`,
    ]);
    rows.push(["Weakness", toSentence(weakness.kind)]);
    const clues = history.accounts.filter(
      ({ facts, written }) =>
        written.year <= year && facts.some(({ id: fact }) => fact === weakness.fact.id),
    );
    if (clues.length > 0) {
      rows.push([
        "Clue in",
        list(clues.map((book) => [linkTo(book.id), `, year ${book.written.year}`])),
      ]);
    }
  }
  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  return [
    create("h2", "", history.names.get(id) ?? toSentence(kind)),
    create("p", "note", state),
    facts,
    ...createEventList(eventsOfSite(site, history), history, actions),
  ];
}

/** What happened at a site. The event that made it can be an older one, such as a battle. */
function eventsOfSite({ id, building }: Site, { eventsOf, eventById }: History): HistoryEvent[] {
  const own = eventsOf.get(id) ?? [];
  const first = eventById.get(building);
  return first && !own.includes(first) ? [first, ...own] : [...own];
}

/** Everything that is known about an organisation. */
export function createOrganisationPage(
  organisation: Organisation,
  history: History,
  year: number,
  actions: Actions,
): Node[] {
  const { id, kind, people, seat, building, library, founded, ended, religion } = organisation;
  // Worlds from before there were religions do not have these.
  const { purpose, mother, parted, ranks = [] } = organisation as Partial<Organisation>;
  const linkTo = (other: string) =>
    createLink(history.names.get(other) ?? "unnamed", () => actions.open(other));
  const state =
    founded.year > year
      ? `Not founded until year ${founded.year}`
      : ended && ended.year <= year
        ? `Ended in year ${ended.year}${history.settlementById.get(seat)?.abandonment === organisation.ending ? ", with the settlement" : ""}`
        : `Has been here for ${Math.floor(year) - founded.year} years`;
  const rows: [string, Child][] = [
    ["Kind", `${toSentence(kind)}, in the way of ${people.replaceAll("-", " ")}`],
    ["Founded", describeDate(founded)],
    ["Seat", create("span", "", `The ${building.replaceAll("-", " ")} in `, linkTo(seat))],
  ];
  if (purpose !== undefined) rows.splice(1, 0, ["Purpose", purpose]);
  if (religion !== undefined) rows.push(...createReligionRow({ religion }, history, actions));
  if (mother !== undefined) rows.push(["Began from", linkTo(mother)]);
  if (parted !== undefined) rows.push(["Parted from", linkTo(parted)]);
  const held = ranks.filter(({ people }) => people > 0);
  if (held.length > 0) {
    const items = held.map(({ rank, people }) =>
      create("li", "", `${toSentence(rank)}: ${people.toLocaleString("en-GB")}`),
    );
    rows.push(["Ranks", create("ul", "plain", ...items)]);
  }
  if (library) {
    rows.push(["Library", library === "open" ? "Open to everybody" : "Only for members"]);
  }
  const books = history.accounts.filter(
    ({ written, copies }) =>
      written.year <= year && copies.some((copy) => copy.organisation === id),
  );
  if (books.length > 0) {
    const items = books.map((book) =>
      create("li", "", linkTo(book.id), `, year ${book.written.year}`),
    );
    rows.push(["Books", create("ul", "plain", ...items)]);
  }
  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  return [
    create("h2", "", history.names.get(id) ?? "Organisation"),
    create("p", "note", state),
    facts,
    ...createEventList(history.eventsOf.get(id) ?? [], history, actions),
  ];
}

/** What an account is called. What is on a wall or only told has no title. */
export function nameAccount({ id, kind, about }: Account, { names }: History): string {
  return names.get(id) ?? `${toSentence(kind)} about ${names.get(about) ?? "something"}`;
}

/** What people wrote and tell about something, for its page. */
function createToldRow(
  about: (account: Account) => boolean,
  history: History,
  year: number,
  actions: Actions,
): [string, Child][] {
  const told = history.accounts.filter(
    ({ written, ...own }) => written.year <= year && about({ written, ...own }),
  );
  if (told.length === 0) return [];
  const items = told.map((account) =>
    create(
      "li",
      "",
      createLink(nameAccount(account, history), () => actions.open(account.id)),
      `, year ${account.written.year}`,
    ),
  );
  return [["What people say", create("ul", "plain", ...items)]];
}

/** The local stories of a place, for its page, with the places and people that they add. */
function createStoryRow(
  isHere: (story: Story) => boolean,
  history: History,
  year: number,
  actions: Actions,
  isSite = false,
): [string, Child][] {
  const told = history.stories.filter((story) => isHere(story) && story.began.year <= year);
  if (told.length === 0) return [];
  const items = told.map(({ kind, beginning, began, ended, features, groups, site }) => {
    const event = history.eventById.get(beginning)!;
    const isOver = ended !== undefined && ended.year <= year;
    const what = String(event.outcome["what"]).replaceAll("-", " ");
    const kinds = features.map((own) => own.kind.replaceAll("-", " "));
    const places = [...new Set(kinds)].map((own) => {
      const count = kinds.filter((other) => other === own).length;
      return count > 1 ? `${own} (${count})` : own;
    });
    const who = groups.map(
      (group) =>
        `, ${group.count} ${group.kind.replaceAll("-", " ")}${group.wanted ? " who are wanted" : ""}`,
    );
    return create(
      "li",
      "",
      createLink(toSentence(kind), () => actions.openEvent(event)),
      `: ${what}, year ${began.year}${isOver ? ` to ${ended.year}` : ""}. ${toSentence(places.join(", "))}`,
      ...(isOver ? [] : who),
      ...(site === undefined || isSite
        ? []
        : [", in ", createLink(history.names.get(site) ?? "a mine", () => actions.open(site))]),
    );
  });
  return [["Local stories", create("ul", "plain", ...items)]];
}

/** Everything that is known about a book, an inscription or a rumour. */
export function createAccountPage(
  account: Account,
  history: History,
  year: number,
  actions: Actions,
): Node[] {
  const { kind, about, written, author, viewpoint, copies, facts: told, events } = account;
  // Worlds from before 0.36.0 do not have these.
  const { errors = [], omits = [], scenes = [] } = account as Partial<Account>;
  const linkTo = (other: string) =>
    createLink(history.names.get(other) ?? "unnamed", () => actions.open(other));
  const linkToEvent = (id: string) => {
    const event = history.eventById.get(id);
    return createLink(event ? describeEvent(event, history.names) : "something", () =>
      actions.open(id),
    );
  };
  const describe = (fact: Claim) => describeFact(fact, linkTo, linkToEvent);
  const list = (items: readonly Child[][]) =>
    create("ul", "plain", ...items.map((item) => create("li", "", ...item)));
  const isTold = kind === "rumour" || kind === "legend";
  const [done, doing] = isTold ? ["Told since", "Not told"] : ["Written in", "Not written"];
  const rows: [string, Child][] = [
    ["Kind", toSentence(kind)],
    ["About", linkTo(about)],
    ...(author === undefined ? [] : [["Written by", linkTo(author)] satisfies [string, Child]]),
    ...(viewpoint === undefined
      ? []
      : [["On the side of", linkTo(viewpoint)] satisfies [string, Child]]),
    [
      isTold ? "Told in" : author === undefined ? "Where" : "Copies",
      list(
        copies.map(({ organisation, settlement, site, lost }) => [
          linkTo(organisation ?? site ?? settlement!),
          lost && lost.year <= year ? `, ${isTold ? "until" : "lost in"} year ${lost.year}` : "",
        ]),
      ),
    ],
  ];
  if (told.length > 0) rows.push(["Says", list(told.map(describe))]);
  if (errors.length > 0) {
    rows.push([
      "Gets wrong",
      list(
        errors.map(({ truth, says, because }) => [
          ...describe(says),
          ` (${reasonsToErr[because]}). The truth: `,
          ...describe(truth),
        ]),
      ),
    ]);
  }
  if (omits.length > 0) {
    rows.push([
      "Leaves out",
      list(omits.map(({ fact, because }) => [...describe(fact), ` (${reasonsToErr[because]})`])),
    ]);
  }
  if (scenes.length > 0) {
    rows.push([
      "Shows",
      list(
        scenes.map(({ event, figures, things }) => [
          linkToEvent(event),
          ...figures.flatMap(({ id }, i) => [i === 0 ? ": " : ", ", linkTo(id)]),
          ...things.flatMap(({ kind, id }, i) => [
            i === 0 && figures.length === 0 ? ": " : ", ",
            kind === "army" ? "the army of " : kind === "settlement" ? "" : `the ${toWords(kind)} `,
            linkTo(id),
          ]),
        ]),
      ),
    ]);
  }
  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  return [
    create("h2", "", nameAccount(account, history)),
    create("p", "note", `${written.year > year ? `${doing} until` : done} year ${written.year}`),
    facts,
    create("h3", "", "What it is based on"),
    create(
      "ol",
      "happened",
      ...events.map((event) => createEventItem(history.eventById.get(event)!, history, actions)),
    ),
  ];
}

const reasonsToErr: Record<Account["omits"][number]["because"], string> = {
  loyalty: "out of loyalty",
  pride: "out of pride",
  fear: "out of fear",
  hearsay: "nobody checked",
};

const tensions: Record<Hook["kind"], string> = {
  haunting: "One of the dead does not rest",
  lair: "Somebody dangerous moved in",
  "lost-artifact": "Something precious was lost",
  "captured-artifact": "Something precious was taken",
  wanted: "Somebody is wanted",
  "hidden-faith": "Some believe in secret",
  quarrel: "A quarrel",
  grievance: "A wrong that is not forgotten",
  "foreign-rule": "A ruler nobody chose",
  "disputed-war": "Two books that disagree",
};

/** What is still unresolved about something at the end of the history, and where to learn more. */
export function createHooks(id: string, history: History, year: number, actions: Actions): Node[] {
  if (year < history.years) return [];
  const own = history.hooks.filter(
    ({ about, settlement, sides }) =>
      about === id || settlement === id || sides.some(({ who }) => who === id),
  );
  if (own.length === 0) return [];
  const linkTo = (other: string) =>
    createLink(history.names.get(other) ?? "unnamed", () => actions.open(other));
  const linkToEvent = (event: string) => createLink("an event", () => actions.open(event));
  /** A feature, a story or a grievance has neither a name nor a page. */
  const show = (other: string): Child => (history.names.has(other) ? linkTo(other) : "One of them");
  const items = own.map(({ kind, about, sides, needs, clues }) =>
    create(
      "li",
      "",
      create("strong", "", tensions[kind]),
      ...(history.names.has(about) && about !== id ? [": ", linkTo(about)] : []),
      create(
        "ul",
        "",
        ...sides.map(({ who, kind: group, wants }) =>
          create(
            "li",
            "",
            group ? toSentence(group) : show(who),
            ` ${wants.startsWith("to-") ? "wants" : "wants:"} ${wants.replaceAll("-", " ")}`,
          ),
        ),
        ...needs.map((fact) => {
          const places = clues.filter((clue) => clue.fact === fact.id);
          return create(
            "li",
            "",
            ...describeFact(fact, linkTo, linkToEvent),
            ". Known from ",
            ...places
              .slice(0, 3)
              .flatMap(({ account, settlement, site }, i): Child[] => [
                i > 0 ? ", " : "",
                account === undefined ? "people" : linkToAccount(account),
                " in ",
                linkTo(settlement ?? site!),
              ]),
          );
        }),
      ),
    ),
  );
  return [create("h3", "", "Unresolved"), create("ul", "plain", ...items)];

  function linkToAccount(account: string) {
    const known = history.accountById.get(account)!;
    return createLink(nameAccount(known, history), () => actions.open(account));
  }
}

/** The brief for a content generator, just as it is in the bundle. */
export function createBriefView(brief: Brief): HTMLElement {
  return create(
    "details",
    "brief",
    create("summary", "", `Brief for a content generator (${brief.kind.replace("-", " ")})`),
    create("pre", "", JSON.stringify(brief, undefined, 2)),
  );
}

/** One thing that an account says. */
function describeFact(
  { about, kind, value, with: other }: Claim,
  linkTo: (id: string) => HTMLElement,
  linkToEvent: (id: string) => HTMLElement,
): Child[] {
  const words = toWords(value);
  const it = linkTo(about);
  const number = Number(value).toLocaleString("en-GB");
  switch (kind) {
    case "reason":
      return [`Why the war began: ${words}`];
    case "winner":
      return [value === "nobody" ? "Nobody won" : `The ${words} won`];
    case "deaths":
      return [`${number} died in `, it];
    case "fighting":
      return ["How ", it, ` fought: ${words}`];
    case "deed":
      return ["What ", it, ` did: ${words}`];
    case "remembered":
      return value === "weapon"
        ? [it, " carried ", linkTo(other!)]
        : [it, value === "victory" ? " won: " : " lost: ", linkToEvent(other!)];
    case "mark":
      return ["What people know ", it, ` by: ${words}`];
    case "place":
      return [it, value === "buried" ? " is in the grave at " : " was lost at ", linkTo(other!)];
    case "hiding":
      return [`Somebody hides in a ${words} at `, it];
    case "quarrel":
      return ["What people in ", it, ` quarrel about: ${words}`];
    case "grievance":
      return ["What ", it, " holds against ", linkTo(other!), `: ${words}`];
    case "taken":
      return [linkTo(other!), " took ", it, " by force"];
    case "owner":
      return [linkTo(other!), " has ", it, `, which they ${words}`];
    case "haunted":
      return ["The dead ", linkTo(other!), ` walks at `, it, `, as a ${words}`];
    case "dwellers":
      return [`${toSentence(value)} live at `, it];
    case "count":
      return [`There are ${number} of them`];
    case "fall":
      return ["Why ", it, ` fell: ${words}`];
    case "people":
      return [`${number} people once lived in `, it];
    case "cause":
      return ["What ", it, ` died of: ${words}`];
    case "act":
      return ["What people thank or fear ", it, ` for: ${words}`];
    default:
      return [`${toSentence(kind)} of `, it, `: ${words}`];
  }
}

const gained: Record<Artifact["owners"][number]["how"], string> = {
  made: "made for them",
  inherited: "inherited",
  returned: "returned to them",
  captured: "captured",
};

/** Everything that is known about an artifact. */
export function createArtifactPage(
  artifact: Artifact,
  history: History,
  year: number,
  actions: Actions,
): Node[] {
  const { id, kind, people, made, maker, settlement, materials, owners, whereabouts } = artifact;
  const linkTo = (other: string) =>
    createLink(history.names.get(other) ?? "unnamed", () => actions.open(other));
  const { state, since, person, place } = whereabouts;
  const owner = owners.findLast(({ from }) => from.year <= year);
  const now: Child[] =
    owner === undefined
      ? [`Not made until year ${made.year}`]
      : state === "owned" || since.year > year
        ? ["Owned by ", linkTo(owner.person), ` in year ${Math.floor(year)}`]
        : state === "buried"
          ? ["Buried with ", linkTo(person!), ` since year ${since.year}`]
          : [`Lost since year ${since.year}`];
  const rows: [string, Child][] = [
    ["Kind", `${toSentence(kind)}, in the way of ${people.replaceAll("-", " ")}`],
    ["Made", describeDate(made)],
    ["Maker", linkTo(maker)],
    ...(artifact.mark
      ? [["Known by", toSentence(artifact.mark.kind)] satisfies [string, Child]]
      : []),
    ["Made in", linkTo(settlement)],
    ...createCultureRow(artifact, history, actions),
    [
      "Material",
      create(
        "ul",
        "plain",
        ...materials.map(({ resource, from }) =>
          create(
            "li",
            "",
            toSentence(resource),
            ...(from === undefined ? [] : [" from ", linkTo(from)]),
          ),
        ),
      ),
    ],
    [
      "Owners",
      create(
        "ul",
        "plain",
        ...owners.map(({ person: other, from, how }) =>
          create("li", "", linkTo(other), `, ${gained[how]} in ${from.year}`),
        ),
      ),
    ],
  ];
  const region = history.names.get(place?.region ?? "");
  if (place?.site !== undefined && since.year <= year) {
    rows.push(["Buried in", linkTo(place.site)]);
  } else if (region !== undefined && since.year <= year) {
    rows.push([state === "buried" ? "Buried in" : "Lost in", region]);
  }
  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  return [
    create("h2", "", history.names.get(id) ?? "Artifact"),
    create("p", "note", ...now),
    facts,
    ...createEventList(history.eventsOf.get(id) ?? [], history, actions),
  ];
}

function toWords(id: string): string {
  return id.replaceAll("-", " ");
}

/** A link to the culture of something, which worlds from before there were cultures do not have. */
function createCultureRow(
  { culture }: { culture: string },
  { names, cultureById }: History,
  actions: Actions,
): [string, Child][] {
  if (!cultureById.has(culture)) return [];
  return [["Culture", createLink(names.get(culture) ?? "unnamed", () => actions.open(culture))]];
}

/** The same for what someone believed. */
function createReligionRow(
  { religion }: { religion?: string },
  { names, religionById }: History,
  actions: Actions,
): [string, Child][] {
  if (religion === undefined || !religionById.has(religion)) return [];
  return [["Religion", createLink(names.get(religion) ?? "unnamed", () => actions.open(religion))]];
}

/** What is true about something from a deep history, and what people say about it. */
function createTale(tale: Tale | undefined, ruleset: Ruleset, history: History): Node[] {
  if (!tale) return [];
  const { truth, secret, myths } = tale;
  const write = (text: string) => fillTale(text, history, ruleset);
  return [
    create("h3", "", secret ? "The truth, which nobody knows" : "The truth"),
    create("p", "", write(truth)),
    ...(myths.length > 0
      ? [
          create("h3", "", "What people say"),
          create(
            "ul",
            "plain",
            ...myths.map(({ people, text }) =>
              create("li", "", `${toSentence(people)}: ${write(text)}`),
            ),
          ),
        ]
      : []),
  ];
}

/** The magic of a god or an ancient site, with the truth about it. */
function createMagicRow(id: string, ruleset: Ruleset, history: History): [string, Child][] {
  const own = history.magic.filter(
    ({ powers, sites }) => powers.includes(id) || sites.includes(id),
  );
  if (own.length === 0) return [];
  const items = own.map(({ id: source, source: name }) =>
    create(
      "li",
      "",
      `${toSentence(name)}: ${fillTale(history.taleOf.get(source)!.truth, history, ruleset)}`,
    ),
  );
  return [["Magic", create("ul", "plain", ...items)]];
}

/** Everything that is true about a god, which can be more than its followers know. */
export function createPowerPage(
  power: Power,
  ruleset: Ruleset,
  history: History,
  year: number,
  actions: Actions,
): Node[] {
  const { id, kind, alignment, interests = [], relations = [] } = power;
  const { title, domains } = ruleset.gods.find((god) => god.id === kind)!;
  const linkTo = (other: string) =>
    createLink(capitalise(nameAncient(other, history, ruleset)), () => actions.open(other));
  const list = (items: readonly Child[][]) =>
    create("ul", "plain", ...items.map((item) => create("li", "", ...item)));
  const religions = history.religions.filter(
    ({ power, began }) => power === id && began.year <= year,
  );
  const rows: [string, Child][] = [
    ["Known as", toSentence(title)],
    ["Stands for", domains.map(toWords).join(", ")],
    ["Is", describeAlignment(alignment, ruleset.alignment)],
  ];
  if (interests.length > 0) rows.push(["Wants", list(interests.map((own) => [own]))]);
  if (relations.length > 0) {
    rows.push([
      "Others",
      list(relations.map((own) => [`${toSentence(own.kind)}: `, linkTo(own.power)])),
    ]);
  }
  if (religions.length > 0)
    rows.push(["Religions", list(religions.map((own) => [linkTo(own.id)]))]);
  const sites = history.ancientSites.filter((site) => site.power === id);
  if (sites.length > 0) rows.push(["Ancient sites", list(sites.map((own) => [linkTo(own.id)]))]);
  rows.push(...createMagicRow(id, ruleset, history));
  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  const events = (history.eventsOf.get(id) ?? []).filter(({ type }) => type === "ancient");
  return [
    create("h2", "", capitalise(nameAncient(id, history, ruleset))),
    create(
      "p",
      "note",
      religions.some((own) => isFollowed(own, year)) ? "A god" : "A god that nobody worships",
    ),
    facts,
    ...createTale(history.taleOf.get(id), ruleset, history),
    ...(events.length > 0 ? createEventList(events, history, actions) : []),
  ];
}

/** Everything that is true about a place that is older than the history. */
export function createAncientSitePage(
  site: AncientSite,
  ruleset: Ruleset,
  history: History,
  year: number,
  actions: Actions,
): Node[] {
  const { id, kind, region, height, built, ruined, power, features, objects, found } = site;
  const linkTo = (other: string) =>
    createLink(capitalise(nameAncient(other, history, ruleset)), () => actions.open(other));
  const isKnown = found !== undefined && found.year <= year;
  const rows: [string, Child][] = [
    ["Kind", toSentence(kind)],
    ["Made", describeDate(built)],
  ];
  if (ruined) rows.push(["Fell", describeDate(ruined)]);
  const area = history.names.get(region);
  if (area !== undefined) rows.push(["Region", area]);
  rows.push(["Height", `${Math.round(height).toLocaleString("en-GB")} m`]);
  if (power !== undefined) rows.push(["Belongs to", linkTo(power)]);
  rows.push([
    "Has",
    create("ul", "plain", ...features.map((own) => create("li", "", toSentence(own)))),
  ]);
  rows.push(...createMagicRow(id, ruleset, history));
  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  return [
    create("h2", "", isKnown ? nameAncient(id, history, ruleset) : `Unknown ${toWords(kind)}`),
    create(
      "p",
      "note",
      isKnown ? `Found in year ${found.year}` : `Nobody knows of it in year ${Math.floor(year)}`,
    ),
    facts,
    ...createTale(history.taleOf.get(id), ruleset, history),
    ...objects.flatMap((object) => [
      create(
        "h2",
        "",
        `${toSentence(object.kind)}${object.material === undefined ? "" : ` of ${toWords(object.material)}`}`,
      ),
      ...createTale(history.taleOf.get(object.id), ruleset, history),
    ]),
    ...createEventList(history.eventsOf.get(id) ?? [], history, actions),
  ];
}

/** Everything that is known about a religion. */
export function createReligionPage(
  religion: Religion,
  { alignment: axes, gods, tenets: allTenets }: Ruleset,
  history: History,
  year: number,
  actions: Actions,
): Node[] {
  const {
    id,
    power: god,
    parents,
    founder,
    began,
    ended,
    holy,
    tenets,
    changes,
    alignment,
  } = religion;
  const nameOf = (other: string) => history.names.get(other) ?? "unnamed";
  const linkTo = (other: string) => createLink(nameOf(other), () => actions.open(other));
  const list = (items: readonly Child[][]) =>
    create("ul", "plain", ...items.map((item) => create("li", "", ...item)));
  const now = religion.sizes.findLast((size) => size.year <= year);
  const state = !isFollowed(religion, year)
    ? ended && ended.year <= year
      ? `Nobody has believed this since year ${ended.year}`
      : `Not known before year ${began.year}`
    : now
      ? `${now.people.toLocaleString("en-GB")} people believed this in year ${now.year}`
      : `Began in year ${began.year}`;
  const power = history.powerById.get(god)!;
  const kind = gods.find((own) => own.id === power.kind)!;
  const rows: [string, Child][] = [
    ["God", create("span", "", linkTo(god), `, ${kind.title}`)],
    ["Stands for", kind.domains.map(toWords).join(", ")],
    ["The god is", describeAlignment(power.alignment, axes)],
    ["Followers are", describeAlignment(alignment, axes)],
    ["Began", describeDate(began)],
  ];
  if (founder !== undefined) rows.push(["Founded by", linkTo(founder)]);
  if (holy !== undefined) rows.push(["Holy place", linkTo(holy)]);
  if (parents.length > 0) rows.push(["Parted from", list(parents.map((own) => [linkTo(own)]))]);
  if (changes.length > 0) rows.push(["What changed", changes.map(toWords).join(", ")]);
  if (ended) rows.push(["Ended", describeDate(ended)]);
  const later = history.religions.filter(
    (other) => other.parents.includes(id) && other.began.year <= year,
  );
  if (later.length > 0) {
    rows.push([
      "Parted from it",
      list(later.map((other) => [linkTo(other.id), `, year ${other.began.year}`])),
    ]);
  }
  rows.push([
    "Beliefs",
    list(tenets.map((own) => [allTenets.find((tenet) => tenet.id === own)!.description])),
  ]);
  const towns = history.settlements
    .filter((town) => populationIn(town, year) > 0 && religionIn(town, year) === id)
    .sort((a, b) => populationIn(b, year) - populationIn(a, year));
  if (towns.length > 0) rows.push(createTownsRow(towns, linkTo));
  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  const most = religion.sizes.reduce((best, size) => (size.people > best.people ? size : best), {
    year: began.year,
    people: 0,
  });
  // The pages of settlements say what they were founded with and what is built in them.
  const events = (history.eventsOf.get(id) ?? []).filter(
    ({ type }) => !["founding", "construction", "organisation-founding"].includes(type),
  );
  return [
    create("h2", "", nameOf(id)),
    create("p", "note", state),
    createChart(
      religion.sizes.map((size) => [size.year, size.people]),
      Math.max(1, most.people),
      history.years,
      year,
      `Followers over time. The most was ${most.people} in year ${most.year}.`,
      ended?.year,
    ),
    facts,
    ...createEventList(events, history, actions),
  ];
}

/** The largest settlements of a list, and how many more there are. */
function createTownsRow(
  towns: readonly Settlement[],
  linkTo: (id: string) => Node,
): [string, Child] {
  const shown = towns
    .slice(0, 12)
    .flatMap((town, i) => [...(i > 0 ? [", "] : []), linkTo(town.id)]);
  const more = towns.length > 12 ? ` and ${towns.length - 12} more` : "";
  return [
    towns.length === 1 ? "Settlement" : `${towns.length} settlements`,
    create("span", "", ...shown, more),
  ];
}

/** Everything that is known about a culture. */
export function createCulturePage(
  culture: Culture,
  { styles, customs: allCustoms, soundChanges = [] }: Ruleset,
  history: History,
  year: number,
  actions: Actions,
): Node[] {
  const { id, people, parents, began, ended, values, customs, style, fights, makes } = culture;
  const nameOf = (other: string) => history.names.get(other) ?? "unnamed";
  const linkTo = (other: string) => createLink(nameOf(other), () => actions.open(other));
  const list = (items: readonly Child[][]) =>
    create("ul", "plain", ...items.map((item) => create("li", "", ...item)));
  const now = culture.sizes.findLast((size) => size.year <= year);
  const state = !isFollowed(culture, year)
    ? ended && ended.year <= year
      ? `Nobody has followed these ways since year ${ended.year}`
      : `Not known before year ${began.year}`
    : now
      ? `${now.people.toLocaleString("en-GB")} people followed these ways in year ${now.year}`
      : `Began in year ${began.year}`;
  const rows: [string, Child][] = [
    ["People", toSentence(people)],
    ["Began", describeDate(began)],
  ];
  if (parents.length > 0) {
    rows.push([
      parents.length > 1 ? "Mixed from" : "Parted from",
      list(parents.map((parent) => [linkTo(parent)])),
    ]);
  }
  if (culture.changes.length > 0) {
    rows.push(["What changed", culture.changes.map(toWords).join(", ")]);
  }
  if (ended) rows.push(["Ended", describeDate(ended)]);
  const later = history.cultures.filter(
    (other) => other.parents.includes(id) && other.began.year <= year,
  );
  if (later.length > 0) {
    rows.push([
      "Later cultures",
      list(later.map((other) => [linkTo(other.id), `, year ${other.began.year}`])),
    ]);
  }
  const cares = describeValues(values);
  if (cares) rows.push(["Care about", cares]);
  const look = styles.find((own) => own.id === style);
  if (look) {
    const signs = [...look.shapes, ...look.ornaments].map(toWords).join(", ");
    rows.push(["Build", `${look.description} Signs of it: ${signs}.`]);
  }
  rows.push(...createLanguageRows(culture, soundChanges, history, linkTo));
  rows.push([
    "Customs",
    list(customs.map((own) => [allCustoms.find((custom) => custom.id === own)!.description])),
  ]);
  const usual = (habits: Record<string, number>, least: number) =>
    Object.entries(habits)
      .filter(([, share]) => share > least)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 3)
      .map(([habit]) => toWords(habit))
      .join(", ");
  const known = usual(fights, 1.1);
  if (known) rows.push(["In battle", known]);
  const crafts = usual(makes, 0);
  if (crafts) rows.push(["Make", crafts]);
  const towns = history.settlements
    .filter((town) => populationIn(town, year) > 0 && cultureIn(town, year) === id)
    .sort((a, b) => populationIn(b, year) - populationIn(a, year));
  if (towns.length > 0) rows.push(createTownsRow(towns, linkTo));
  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  const most = culture.sizes.reduce((best, size) => (size.people > best.people ? size : best), {
    year: began.year,
    people: 0,
  });
  // Every settlement was founded by some culture, which its own page says.
  const events = (history.eventsOf.get(id) ?? []).filter(({ type }) => type !== "founding");
  return [
    create("h2", "", nameOf(id)),
    create("p", "note", state),
    createChart(
      culture.sizes.map((size) => [size.year, size.people]),
      Math.max(1, most.people),
      history.years,
      year,
      `People over time. The most was ${most.people} in year ${most.year}.`,
      ended?.year,
    ),
    facts,
    ...createEventList(events, history, actions),
  ];
}

/** What a settlement was called, and by whom. Older worlds do not say. */
function createNameRows(
  { id, cultures = [], founded }: Settlement,
  history: History,
  year: number,
  actions: Actions,
): [string, Child][] {
  const rows: [string, Child][] = [];
  const named = history.namedById.get(id);
  if (!named?.language || founded.year > year) return rows;
  const all = [...(named.earlier ?? []), { name: named.name, language: named.language }];
  const index = all.findIndex((own) => !("until" in own) || own.until.year > year);
  const speakers = history.languageById.get(all[index]!.language)?.culture;
  const now = cultures.findLast(({ from }) => from.year <= year)?.culture;
  const linkTo = (culture: string) =>
    createLink(history.names.get(culture) ?? "unnamed", () => actions.open(culture));
  if (speakers !== undefined && speakers !== now) {
    rows.push(["Name", create("span", "", "in the language of ", linkTo(speakers))]);
  }
  const before = (named.earlier ?? []).slice(0, index);
  if (before.length > 0) {
    const items = before.map(({ name, until }) =>
      create("li", "", `${name}, until year ${until.year}`),
    );
    rows.push(["Earlier names", create("ul", "plain", ...items)]);
  }
  return rows;
}

/** How the people of a culture speak. Older worlds do not say. */
function createLanguageRows(
  { id }: Culture,
  soundChanges: Ruleset["soundChanges"],
  history: History,
  linkTo: (culture: string) => Node,
): [string, Child][] {
  const language = history.languageOf.get(id);
  if (!language) return [];
  const { parents, changes, stems, persons, samples, address, sayings } = language;
  const rows: [string, Child][] = [];
  const [first, second] = parents.map((parent) => history.languageById.get(parent)!.culture);
  if (first !== undefined) {
    const sounds = changes.map((change) => {
      const { from, to, where } = soundChanges.find((own) => own.id === change)!;
      const place = where === "anywhere" ? "" : ` at the ${where} of a word`;
      return to === "" ? `no longer say ${from}${place}` : `say ${to} for ${from}${place}`;
    });
    const loans = stems.filter(({ from }) => from !== undefined).length;
    rows.push([
      "Speak",
      create(
        "span",
        "",
        "as ",
        linkTo(first),
        " did",
        sounds.length > 0 ? `, but they ${sounds.join(", ")}` : "",
        ...(second !== undefined ? [`, with ${loans} words from `, linkTo(second)] : []),
      ),
    ]);
  }
  const some = (names: readonly string[]) => names.slice(0, 5).join(", ");
  rows.push(["Place names", some(samples.settlement)]);
  rows.push(["Given names", [some(persons.female), some(persons.male)].join(", ")]);
  const words = stems.slice(0, 5).map(({ form, meaning }) => `${form} (${meaning})`);
  rows.push(["Words", words.join(", ")]);
  const { stranger, friend, elder, ruler } = address;
  rows.push([
    "Say",
    `“${stranger}” to a stranger, “${friend}” to a friend, “${elder}” to someone old and “${ruler}” to a ruler`,
  ]);
  if (sayings.length > 0) {
    const items = sayings.map((text) => create("li", "", `“${text}”`));
    rows.push(["Sayings", create("ul", "plain", ...items)]);
  }
  return rows;
}

/** Everything that is known about a realm. */
export function createRealmPage(
  realm: Realm,
  { alignment: axes }: Ruleset,
  history: History,
  year: number,
  actions: Actions,
): Node[] {
  const { id, founded, ended, rulers, sizes, people, parent } = realm;
  const nameOf = (other: string | undefined, unnamed: string) =>
    history.names.get(other ?? "") ?? unnamed;
  const linkTo = (other: string) => createLink(nameOf(other, "unnamed"), () => actions.open(other));
  const state = isRealm(realm, year)
    ? `Ruled by ${nameOf(rulerIn(realm, year), "someone")} in year ${Math.floor(year)}`
    : ended && ended.year <= year
      ? `Ended in year ${ended.year}`
      : `Not founded until year ${founded.year}`;
  const rows: [string, Child][] = [
    ["Founded", describeDate(founded)],
    ["Founded by", people.replaceAll("-", " ")],
    ...createCultureRow(realm, history, actions),
  ];
  const seat = history.settlementById.get(capitalIn(realm, year) ?? "");
  const religion = seat && religionIn(seat, year);
  if (religion !== undefined) rows.push(...createReligionRow({ religion }, history, actions));
  // Worlds from before there were religions do not have it.
  if (realm.alignment) rows.push(["Known as", describeAlignment(realm.alignment, axes)]);
  if (parent !== undefined) rows.push(["Broke away from", linkTo(parent)]);
  if (ended) rows.push(["Ended", describeDate(ended)]);
  const capital = capitalIn(realm, year);
  if (capital !== undefined) rows.push(["Capital", linkTo(capital)]);
  const now = sizes.findLast((size) => size.year <= year);
  if (now && isRealm(realm, year)) {
    rows.push(["Land", `${now.area.toLocaleString("en-GB")} square km`]);
    rows.push(["People", now.people.toLocaleString("en-GB")]);
    if (now.unity !== undefined) rows.push(["Unity", `${now.unity}%, ${describeUnity(now.unity)}`]);
  }
  const towns = history.settlements
    .filter((town) => ownerIn(town, year) === id)
    .sort((a, b) => populationIn(b, year) - populationIn(a, year));
  if (towns.length > 0) rows.push(createTownsRow(towns, linkTo));
  const reigns = rulers.map(({ person, from, to }) =>
    create("li", "", linkTo(person), `, ${from.year} to ${to?.year ?? history.years}`),
  );
  const general = isRealm(realm, year) ? generalIn(history, id, year) : undefined;
  if (general !== undefined) rows.push(["Army led by", linkTo(general)]);
  const list = (items: readonly Child[][]) =>
    create("ul", "plain", ...items.map((item) => create("li", "", ...item)));
  const treaties = isRealm(realm, year) ? treatiesIn(history, id, year) : [];
  for (const [name, isKind] of [
    ["Allies", ({ kind }: Treaty) => kind === "alliance"],
    ["Pays tribute to", ({ kind, between }: Treaty) => kind === "tribute" && between[0] === id],
    ["Gets tribute from", ({ kind, between }: Treaty) => kind === "tribute" && between[1] === id],
  ] as const) {
    const others = treaties.filter(isKind).map(({ between, from }) => {
      return [linkTo(between.find((other) => other !== id)!), `, since ${from.year}`];
    });
    if (others.length > 0) rows.push([name, list(others)]);
  }
  const wars = history.wars
    .filter(({ attackers, defenders, began }) => {
      return (
        began.year <= year && [...attackers, ...defenders].some(({ realm: other }) => other === id)
      );
    })
    .map(({ id: war, began, ended }) => [
      linkTo(war),
      `, ${began.year} to ${ended ? ended.year : "now"}`,
    ]);
  if (wars.length > 0) rows.push(["Wars", list(wars)]);
  const wrongs = history.grievances.flatMap((grievance) => {
    const event = history.eventById.get(grievance.event)!;
    // How strongly they are still felt is only known for the last year.
    if (grievance.holder !== id || grievance.left === 0 || event.date.year > year) return [];
    const about = createLink(describeWrong(grievance), () => actions.openEvent(event));
    return [[linkTo(grievance.against), " for ", about, `, year ${event.date.year}`]];
  });
  if (wrongs.length > 0) rows.push(["Still blames", list(wrongs)]);
  rows.push(["Rulers", create("ul", "plain", ...reigns)]);
  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  const most = sizes.reduce((best, size) => (size.people > best.people ? size : best), {
    year: founded.year,
    people: 0,
  });
  const events = (history.eventsOf.get(id) ?? []).filter(({ type }) => type !== "founding");
  return [
    create("h2", "", nameOf(id, "Realm")),
    create("p", "note", state),
    createChart(
      sizes.map((size) => [size.year, size.people]),
      most.people,
      history.years,
      year,
      `People over time. The most was ${most.people} in year ${most.year}.`,
      ended?.year,
    ),
    facts,
    ...createEventList(events, history, actions),
  ];
}

/** Everything that is known about a war. */
export function createWarPage(war: War, history: History, actions: Actions): Node[] {
  const { id, attackers, defenders, began, beginning, ended, ending, winner, battles, lost } = war;
  const linkTo = (other: string) =>
    createLink(history.names.get(other) ?? "unnamed", () => actions.open(other));
  const side = (members: War["attackers"]) =>
    create("ul", "plain", ...members.map(({ realm }) => create("li", "", linkTo(realm))));
  const count = (value: number) => value.toLocaleString("en-GB");
  const state = !ended
    ? `It still goes on in year ${history.years}`
    : winner === "nobody"
      ? "Nobody won"
      : `Won by the ${winner}`;
  const rows: [string, Child][] = [
    ["Began", describeDate(began)],
    ...(ended ? [["Ended", describeDate(ended)] as [string, Child]] : []),
    ["About", describeReason(war)],
    ["Attackers", side(attackers)],
    ["Defenders", side(defenders)],
    ["Battles", count(battles)],
    ["Soldiers lost", `${count(lost.attackers)} and ${count(lost.defenders)}`],
  ];
  const facts = create("dl", "");
  for (const [name, value] of rows) facts.append(create("dt", "", name), create("dd", "", value));
  // What led to it, what happened in it, and what came of its battles.
  const own = history.eventsOf.get(id) ?? [];
  const ids = new Set([...own.map((event) => event.id), ...(ending === undefined ? [] : [ending])]);
  const causes = new Set(history.eventById.get(beginning)?.causes);
  const events = history.events.filter(
    (event) =>
      ids.has(event.id) || causes.has(event.id) || event.causes.some((cause) => ids.has(cause)),
  );
  return [
    create("h2", "", history.names.get(id) ?? "War"),
    create("p", "note", state),
    facts,
    ...createEventList(events, history, actions),
  ];
}

const WIDTH = 300;
const HEIGHT = 110;
const MARGIN = { left: 44, right: 8, top: 10, bottom: 18 };

/** A line of the people in something over the whole history. */
function createChart(
  saved: readonly (readonly [year: number, people: number])[],
  largest: number,
  years: number,
  year: number,
  label: string,
  /** The year in which it came to an end. */
  end: number | undefined,
): SVGSVGElement {
  const most = Math.max(largest, 1);
  const x = (at: number) =>
    MARGIN.left + (at / Math.max(1, years)) * (WIDTH - MARGIN.left - MARGIN.right);
  const y = (people: number) =>
    HEIGHT - MARGIN.bottom - (people / most) * (HEIGHT - MARGIN.top - MARGIN.bottom);
  const points = [...saved];
  if (end !== undefined) points.push([end, 0]);

  const chart = draw("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: "chart", role: "img" });
  chart.setAttribute("aria-label", label);
  const base = y(0);
  const line = (from: [number, number], to: [number, number], more: Record<string, string>) =>
    draw("line", {
      x1: from[0],
      y1: from[1],
      x2: to[0],
      y2: to[1],
      stroke: "currentColor",
      ...more,
    });
  const text = (content: string, at: [number, number], anchor: string) => {
    const element = draw("text", {
      x: at[0],
      y: at[1],
      "text-anchor": anchor,
      fill: "currentColor",
    });
    element.textContent = content;
    return element;
  };
  chart.append(
    line([x(0), base], [x(years), base], { "stroke-opacity": "0.5" }),
    line([x(year), MARGIN.top], [x(year), base], { "stroke-dasharray": "3 3" }),
    draw("polyline", {
      points: points.map(([at, people]) => `${x(at).toFixed(1)},${y(people).toFixed(1)}`).join(" "),
      fill: "none",
      stroke: "var(--accent)",
      "stroke-width": 2,
      "stroke-linejoin": "round",
    }),
    text(most.toLocaleString("en-GB"), [MARGIN.left - 5, y(most) + 4], "end"),
    text("0", [MARGIN.left - 5, base + 4], "end"),
    text("0", [x(0), HEIGHT - 4], "start"),
    text(`Year ${years}`, [x(years), HEIGHT - 4], "end"),
  );
  return chart;
}

function draw<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}
