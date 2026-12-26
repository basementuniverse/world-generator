import { eventColours, type History, isRuin, populationIn, radiusOf } from "./history.ts";
import type { Overlay } from "./map.ts";

export const TOWN = "#8c2f1b";
export const RUIN = "#77797a";
/** Years for which an event can be seen on the map. */
const SEEN = 4;

/** Things are drawn a little larger when the map is zoomed in. */
function growth(metresPerPixel: number, whole: number): number {
  return Math.min(2.2, Math.sqrt(whole / metresPerPixel));
}

/** Draws settlements, ruins and recent events in one year. */
export function drawTowns(history: History, year: number, chosen: string | undefined): Overlay {
  const towns = history.settlements
    .map((settlement) => ({ settlement, people: populationIn(settlement, year) }))
    .filter(({ settlement, people }) => people > 0 || isRuin(settlement, year))
    // Ruins go below, and the smallest settlements on top, so that nothing hides them.
    .sort((a, b) => Number(a.people > 0) - Number(b.people > 0) || b.people - a.people);
  const recent = history.events.filter(
    ({ date }) => date.year <= year && date.year > year - SEEN && date.year > 0,
  );

  return (context, metresPerPixel, whole) => {
    const unit = metresPerPixel * growth(metresPerPixel, whole);
    const circle = (x: number, y: number, radius: number) => {
      context.beginPath();
      context.arc(x, y, radius, 0, 2 * Math.PI);
    };
    for (const { type, date, place, significance } of recent) {
      const age = (year - date.year) / SEEN;
      context.globalAlpha = (1 - age) * 0.8;
      context.strokeStyle = eventColours[type] ?? "#000000";
      context.lineWidth = 2.5 * unit;
      circle(place.x, place.y, (6 + (8 + 22 * significance) * age) * unit);
      context.stroke();
    }
    context.globalAlpha = 1;
    context.lineWidth = 1.2 * unit;
    context.strokeStyle = "white";
    for (const { settlement, people } of towns) {
      context.fillStyle = people > 0 ? TOWN : RUIN;
      const { x, y } = settlement;
      const radius = radiusOf(people) * unit;
      if (people > 0) circle(x, y, radius);
      else {
        // A small cross.
        const arm = radius * 0.45;
        context.beginPath();
        context.rect(x - radius, y - arm, radius * 2, arm * 2);
        context.rect(x - arm, y - radius, arm * 2, radius * 2);
      }
      if (people > 0) context.stroke();
      context.fill();
      if (settlement.id !== chosen) continue;
      context.save();
      context.strokeStyle = "#101418";
      context.lineWidth = 2 * unit;
      circle(x, y, radius + 3.5 * unit);
      context.stroke();
      context.restore();
    }
  };
}
