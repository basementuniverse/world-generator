import type { History } from "./history.ts";
import type { Overlay } from "./map.ts";

export const TOMB = "#3d3a4a";
export const HAUNTED = "#7b3fd0";
export const ANCIENT = "#c8860d";
export const UNKNOWN = "#e9d9b0";

/**
 * Draws the tombs of one year, as small arches, and ancient sites, as diamonds. Those that are haunted
 * or that people have found stand out.
 */
export function drawSites(
  { sites, ancientSites }: History,
  year: number,
  chosen: string | undefined,
): Overlay {
  const shown = sites
    .filter(({ built }) => built.year <= year)
    .map(({ id, x, y, haunting }) => {
      const isHaunted = haunting !== undefined && haunting.since.year <= year;
      return { id, x, y, isHaunted };
    })
    .sort((a, b) => Number(a.isHaunted) - Number(b.isHaunted));
  return (context, metresPerPixel, whole) => {
    const unit = metresPerPixel * Math.min(2.2, Math.sqrt(whole / metresPerPixel));
    for (const { id, x, y, found } of ancientSites) {
      const width = 4 * unit;
      context.beginPath();
      context.moveTo(x, y - width);
      context.lineTo(x + width, y);
      context.lineTo(x, y + width);
      context.lineTo(x - width, y);
      context.closePath();
      context.fillStyle = found && found.year <= year ? ANCIENT : UNKNOWN;
      context.strokeStyle = id === chosen ? "#101418" : "#5a4520";
      context.lineWidth = (id === chosen ? 2.4 : 1) * unit;
      context.stroke();
      context.fill();
    }
    for (const { id, x, y, isHaunted } of shown) {
      const width = (isHaunted ? 3.2 : 2.4) * unit;
      context.beginPath();
      context.arc(x, y, width, Math.PI, 0);
      context.lineTo(x + width, y + width);
      context.lineTo(x - width, y + width);
      context.closePath();
      context.fillStyle = isHaunted ? HAUNTED : TOMB;
      context.strokeStyle = id === chosen ? "#101418" : "white";
      context.lineWidth = (id === chosen ? 2.4 : 1) * unit;
      context.stroke();
      context.fill();
    }
  };
}
