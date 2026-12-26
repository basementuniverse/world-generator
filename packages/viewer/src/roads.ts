import { type History, isInUse, trafficIn } from "./history.ts";
import type { Overlay } from "./map.ts";

export const ROAD = "#5d4030";
export const ROUTE = "#c2560c";

type Points = readonly { x: number; y: number }[];

function follow(path: Path2D, points: Points): void {
  points.forEach(({ x, y }, i) => {
    if (i === 0) path.moveTo(x, y);
    else if (i === points.length - 1) path.lineTo(x, y);
    else {
      // Curves through the middle of each step hide the grid.
      const next = points[i + 1]!;
      path.quadraticCurveTo(x, y, (x + next.x) / 2, (y + next.y) / 2);
    }
  });
}

/** Draws the tracks and roads of one year. Tracks are thin, and roads are thicker. */
export function drawRoads({ roads }: History, year: number): Overlay {
  const paths = { track: new Path2D(), road: new Path2D() };
  for (const road of roads) if (isInUse(road, year)) follow(paths[road.quality], road.points);
  return (context, metresPerPixel, whole) => {
    const unit = metresPerPixel * Math.min(2, Math.sqrt(whole / metresPerPixel));
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "rgb(255 255 255 / 55%)";
    context.lineWidth = 2.6 * unit;
    context.stroke(paths.road);
    context.strokeStyle = ROAD;
    context.lineWidth = 1.4 * unit;
    context.stroke(paths.road);
    context.lineWidth = 0.7 * unit;
    context.stroke(paths.track);
  };
}

/** Draws trade routes by land and sea. Those that carry more are wider. */
export function drawRoutes({ routes }: History, year: number, period: number): Overlay {
  const paths = new Map<number, Path2D>();
  for (const route of routes) {
    const loads = trafficIn(route, year, period);
    if (loads === 0) continue;
    const group = Math.round(Math.log2(loads));
    let path = paths.get(group);
    if (!path) paths.set(group, (path = new Path2D()));
    follow(path, route.points);
  }
  return (context, metresPerPixel, whole) => {
    const unit = metresPerPixel * Math.min(2, Math.sqrt(whole / metresPerPixel));
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = ROUTE;
    context.globalAlpha = 0.75;
    for (const [group, path] of paths) {
      context.lineWidth = (0.6 + Math.sqrt(2 ** group) * 0.16) * unit;
      context.stroke(path);
    }
    context.globalAlpha = 1;
  };
}
