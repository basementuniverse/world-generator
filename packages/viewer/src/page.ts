import type { HistoryEvent, Settlement } from "@world-generator/schemas";
import {
  describeDate,
  describeEvent,
  describeOutcome,
  eventColours,
  type History,
  isRuin,
  populationIn,
} from "./history.ts";

/** What a page can ask the rest of the viewer to do. */
export interface Actions {
  openSettlement: (id: string) => void;
  openEvent: (event: HistoryEvent) => void;
}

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
  { names }: History,
  { openEvent }: Actions,
): HTMLLIElement {
  const outcome = describeOutcome(event);
  const button = create(
    "button",
    "event",
    create("small", "", describeDate(event.date)),
    create("span", "", describeEvent(event, names)),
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
  if (abandoned) rows.push(["Abandoned", describeDate(abandoned)]);
  rows.push(["Largest", `${peak.population.toLocaleString("en-GB")} people, year ${peak.year}`]);
  const region = history.names.get(settlement.region);
  if (region !== undefined) rows.push(["Region", region]);
  const natural = place === undefined ? undefined : history.placeById.get(place);
  if (natural) rows.push(["Built at", `a ${natural.kind.replaceAll("-", " ")}`]);
  const lived = Object.entries(peoples).filter(([, count]) => count > 0);
  if (lived.length > 0) {
    lived.sort(([, a], [, b]) => b - a);
    const list = lived.map(([name, count]) => `${count.toLocaleString("en-GB")} ${name}`);
    rows.push([`Year ${history.years}`, list.join(", ")]);
  }
  if (previous !== undefined) {
    rows.push([
      "Built on",
      createLink(nameOf(previous, "an older ruin"), () => actions.openSettlement(previous)),
    ]);
  }
  const next = history.settlements.find((other) => other.previous === id);
  if (next) {
    rows.push([
      "Now below",
      createLink(nameOf(next.id, "a later settlement"), () => actions.openSettlement(next.id)),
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
    create("h2", "", nameOf(id, "Settlement")),
    create("p", "note", state),
    createChart(settlement, history.years, year),
    facts,
    create("h3", "", "What happened"),
    create("ol", "happened", ...events.map((event) => createEventItem(event, history, actions))),
  ];
}

const WIDTH = 300;
const HEIGHT = 110;
const MARGIN = { left: 34, right: 8, top: 10, bottom: 18 };

/** A line of the people in a settlement over the whole history. */
function createChart(settlement: Settlement, years: number, year: number): SVGSVGElement {
  const { populations, abandoned, peak } = settlement;
  const most = Math.max(peak.population, 1);
  const x = (at: number) =>
    MARGIN.left + (at / Math.max(1, years)) * (WIDTH - MARGIN.left - MARGIN.right);
  const y = (people: number) =>
    HEIGHT - MARGIN.bottom - (people / most) * (HEIGHT - MARGIN.top - MARGIN.bottom);
  const points = populations.map((saved) => [saved.year, saved.population] as const);
  if (abandoned) points.push([abandoned.year, 0]);

  const chart = draw("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: "chart", role: "img" });
  chart.setAttribute(
    "aria-label",
    `People over time. The most was ${peak.population} in year ${peak.year}.`,
  );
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
