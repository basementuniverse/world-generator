import {
  capitalIn,
  eventColours,
  type History,
  isRealm,
  isRuin,
  nameIn,
  populationIn,
  radiusOf,
} from "./history.ts";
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
  const capitals = new Set(
    history.realms.filter((realm) => isRealm(realm, year)).map((realm) => capitalIn(realm, year)),
  );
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
    /** Where there is already something, so that names do not cover it. */
    const used: Box[] = towns
      .filter(({ people }) => people > 0)
      .map(({ settlement: { x, y }, people }) => {
        const radius = radiusOf(people) * unit;
        return { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius };
      });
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
      if (people > 0 && capitals.has(settlement.id)) {
        // A white spot marks a capital.
        context.fillStyle = "white";
        circle(x, y, radius * 0.4);
        context.fill();
      }
      if (settlement.id !== chosen) continue;
      context.save();
      context.strokeStyle = "#101418";
      context.lineWidth = 2 * unit;
      circle(x, y, radius + 3.5 * unit);
      context.stroke();
      context.restore();
    }

    // The largest settlements are named first, and others where there is room.
    const height = 12 * metresPerPixel;
    context.font = `600 ${height}px system-ui, sans-serif`;
    context.textBaseline = "middle";
    context.lineJoin = "round";
    context.lineWidth = 3 * metresPerPixel;
    context.strokeStyle = "rgb(255 255 255 / 85%)";
    context.fillStyle = "#1d2226";
    const least = 250 / (whole / metresPerPixel) ** 2;
    for (const { settlement, people } of [...towns].sort((a, b) => b.people - a.people)) {
      const { id, x, y } = settlement;
      const name = nameIn(history, id, year);
      if (name === undefined || (id !== chosen && people < least)) continue;
      const gap = radiusOf(people) * unit + 3 * metresPerPixel;
      const width = context.measureText(name).width;
      // To the right of it if possible, or else to the left, below or above.
      const box = [
        { left: x + gap, middle: y },
        { left: x - gap - width, middle: y },
        { left: x - width / 2, middle: y + gap + height / 2 },
        { left: x - width / 2, middle: y - gap - height / 2 },
      ]
        .map(({ left, middle }) => ({
          left,
          right: left + width,
          top: middle - height / 2,
          bottom: middle + height / 2,
        }))
        .find((box) => id === chosen || !used.some((other) => overlaps(box, other)));
      if (!box) continue;
      used.push(box);
      const { left } = box;
      const middle = (box.top + box.bottom) / 2;
      context.strokeText(name, left, middle);
      context.fillText(name, left, middle);
    }
  };
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}
