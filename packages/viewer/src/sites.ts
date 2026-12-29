import type { Site, SitePurpose } from "@world-generator/schemas";
import { type History, hasLair, isLegend, isThere } from "./history.ts";
import type { Overlay } from "./map.ts";

export const TOMB = "#3d3a4a";
export const HAUNTED = "#7b3fd0";
export const LAIR = "#b3262e";
export const LEGEND = "#ffd54a";
export const ANCIENT = "#c8860d";
export const UNKNOWN = "#e9d9b0";

/** The colour of each kind of site. Ruins are drawn with the settlements. */
export const PURPOSES: Record<Exclude<SitePurpose, "ruin">, { colour: string; label: string }> = {
  tomb: { colour: TOMB, label: "Tombs" },
  battlefield: { colour: "#8c1c1c", label: "Battlefields" },
  monument: { colour: "#f2efe6", label: "Monuments" },
  shrine: { colour: "#2f7f86", label: "Shrines" },
  mine: { colour: "#6b5a52", label: "Mines" },
  "old-road": { colour: "#a88a5c", label: "Old roads" },
  lair: { colour: LAIR, label: "Lairs in the wild" },
};

type Trace = (context: CanvasRenderingContext2D, x: number, y: number, width: number) => void;

const polygon =
  (...corners: [number, number][]): Trace =>
  (context, x, y, width) => {
    corners.forEach(([across, down], i) => {
      if (i === 0) context.moveTo(x + across * width, y + down * width);
      else context.lineTo(x + across * width, y + down * width);
    });
    context.closePath();
  };

const cross = [
  [0, -0.5],
  [0.7, -1.2],
  [1.2, -0.7],
  [0.5, 0],
  [1.2, 0.7],
  [0.7, 1.2],
  [0, 0.5],
  [-0.7, 1.2],
  [-1.2, 0.7],
  [-0.5, 0],
  [-1.2, -0.7],
  [-0.7, -1.2],
] satisfies [number, number][];

const SHAPES: Record<keyof typeof PURPOSES, Trace> = {
  tomb: (context, x, y, width) => {
    context.arc(x, y, width, Math.PI, 0);
    context.lineTo(x + width, y + width);
    context.lineTo(x - width, y + width);
    context.closePath();
  },
  battlefield: polygon(...cross),
  monument: polygon([0, -1.6], [0.6, -1], [0.6, 1.2], [-0.6, 1.2], [-0.6, -1]),
  shrine: polygon([0, -1.3], [1.3, 1], [-1.3, 1]),
  mine: polygon([-1.2, -1], [1.2, -1], [0, 1.2]),
  "old-road": polygon([-1.5, -0.4], [1.5, -0.4], [1.5, 0.4], [-1.5, 0.4]),
  lair: (context, x, y, width) => context.arc(x, y, width, 0, Math.PI * 2),
};

/**
 * Draws the sites of one year, each kind with a shape of its own, and ancient sites, as diamonds. Those
 * that are haunted, that something lives in, that everybody has heard of, or that people have found
 * stand out.
 */
export function drawSites(
  { sites, ancientSites }: History,
  year: number,
  chosen: string | undefined,
): Overlay {
  const shown = sites
    .filter((site) => isThere(site, year))
    .map((site) => {
      const { id, x, y, purpose, haunting } = site;
      const isHaunted = haunting !== undefined && haunting.since.year <= year;
      const hasDwellers = hasLair(site, year);
      // Worlds from before 0.35.0 have only tombs, and do not say so.
      const own = (purpose as Site["purpose"] | undefined) ?? "tomb";
      return { id, x, y, own, isHaunted, hasDwellers, isKnown: isLegend(site, year) };
    })
    .filter(({ own, isKnown, hasDwellers }) => own !== "ruin" || isKnown || hasDwellers)
    .sort((a, b) => rank(a) - rank(b));
  return (context, metresPerPixel, whole) => {
    const unit = metresPerPixel * Math.min(2.2, Math.sqrt(whole / metresPerPixel));
    for (const { id, x, y, found } of ancientSites) {
      const width = 4 * unit;
      context.beginPath();
      polygon([0, -1], [1, 0], [0, 1], [-1, 0])(context, x, y, width);
      context.fillStyle = found && found.year <= year ? ANCIENT : UNKNOWN;
      context.strokeStyle = id === chosen ? "#101418" : "#5a4520";
      context.lineWidth = (id === chosen ? 2.4 : 1) * unit;
      context.stroke();
      context.fill();
    }
    for (const { id, x, y, own, isHaunted, hasDwellers, isKnown } of shown) {
      const width = (isHaunted ? 3.2 : 2.4) * unit;
      if (isKnown) {
        context.beginPath();
        context.arc(x, y, 6 * unit, 0, Math.PI * 2);
        context.strokeStyle = LEGEND;
        context.lineWidth = 1.6 * unit;
        context.stroke();
      }
      if (own !== "ruin") {
        context.beginPath();
        SHAPES[own](context, x, y, width);
        context.fillStyle = isHaunted ? HAUNTED : PURPOSES[own].colour;
        context.strokeStyle = id === chosen ? "#101418" : own === "monument" ? "#4a4438" : "white";
        context.lineWidth = (id === chosen ? 2.4 : 1) * unit;
        context.stroke();
        context.fill();
      }
      if (hasDwellers && own !== "lair") {
        // A dot beside it says that something lives there.
        context.beginPath();
        context.arc(x + 3.4 * unit, y - 3 * unit, 1.5 * unit, 0, Math.PI * 2);
        context.fillStyle = LAIR;
        context.strokeStyle = "white";
        context.lineWidth = 0.7 * unit;
        context.stroke();
        context.fill();
      }
    }
  };
}

/** What matters most is drawn last, so that nothing hides it. */
function rank({ isHaunted, isKnown }: { isHaunted: boolean; isKnown: boolean }): number {
  return Number(isHaunted) + 2 * Number(isKnown);
}
