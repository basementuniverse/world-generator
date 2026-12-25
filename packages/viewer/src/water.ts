import type { Lake, River } from "@world-generator/schemas";
import type { Overlay } from "./map.ts";

const WATER = "rgb(48 98 146)";
/** Rivers with this much water, in cubic metres a second, are drawn 1 pixel wide. */
const ONE_PIXEL = 60;

/** Draws lakes and rivers. More rivers appear while zooming in. */
export function drawWater(rivers: readonly River[], lakes: readonly Lake[]): Overlay {
  const shores = new Path2D();
  for (const { outline } of lakes) {
    for (const ring of outline) {
      ring.forEach(({ x, y }, i) => (i === 0 ? shores.moveTo(x, y) : shores.lineTo(x, y)));
      shores.closePath();
    }
  }
  // Pieces of river with similar flow share a path, so that drawing stays quick.
  const paths = new Map<number, Path2D>();
  for (const { points } of rivers) {
    for (let i = 1; i < points.length; i++) {
      const { flow } = points[i - 1]!;
      const group = Math.round(Math.log2(Math.max(flow, 1e-3)) * 2);
      let path = paths.get(group);
      if (!path) paths.set(group, (path = new Path2D()));
      // Curves through the middle of each step hide the grid.
      const middle = (a: { x: number; y: number }, b: { x: number; y: number }) =>
        [(a.x + b.x) / 2, (a.y + b.y) / 2] as const;
      const from = points[i - 1]!;
      const to = points[i]!;
      const after = points[i + 1];
      if (i === 1) {
        path.moveTo(from.x, from.y);
        path.lineTo(...middle(from, to));
      }
      path.moveTo(...middle(from, to));
      if (after) path.quadraticCurveTo(to.x, to.y, ...middle(to, after));
      else path.lineTo(to.x, to.y);
    }
  }
  const flows = [...paths.keys()].map((group) => 2 ** (group / 2));
  const largest = Math.max(...flows, 0);

  return (context, metresPerPixel, whole) => {
    context.fillStyle = WATER;
    context.fill(shores, "evenodd");
    context.strokeStyle = WATER;
    context.lineCap = "round";
    // At first only the main rivers are drawn, whatever the size of the world.
    const zoom = whole / metresPerPixel;
    const least = Math.min(ONE_PIXEL, largest / 12) / (zoom * zoom);
    for (const [group, path] of paths) {
      const flow = 2 ** (group / 2);
      if (flow < least * 0.35) continue;
      const pixels =
        Math.min(1 + zoom * 0.4, 4) * Math.min(1, Math.max(0.6, Math.sqrt(flow / largest) * 1.6));
      context.lineWidth = Math.max(pixels * metresPerPixel, 4.5 * Math.sqrt(flow));
      context.stroke(path);
    }
  };
}
