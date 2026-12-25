import type { GridInfo } from "@world-generator/schemas";
import type { GridValues } from "@world-generator/simulation";

type Colour = readonly [number, number, number];

/** Colours by height in metres. Heights between two stops blend them. */
const sea: readonly (readonly [number, Colour])[] = [
  [-4000, [22, 48, 82]],
  [-1000, [44, 88, 130]],
  [-150, [84, 138, 172]],
  [0, [140, 184, 200]],
];
const land: readonly (readonly [number, Colour])[] = [
  [0, [132, 158, 104]],
  [500, [168, 178, 122]],
  [1200, [186, 164, 118]],
  [2200, [146, 122, 102]],
  [3000, [240, 238, 234]],
];

const MAX_PIXELS = 1024;

/** Draws a height map, lit from the north-west, on a canvas of at most 1024 pixels a side. */
export function drawHeight(canvas: HTMLCanvasElement, grid: GridInfo, height: GridValues): void {
  const step = Math.max(1, Math.ceil(Math.max(grid.columns, grid.rows) / MAX_PIXELS));
  canvas.width = Math.ceil(grid.columns / step);
  canvas.height = Math.ceil(grid.rows / step);
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(canvas.width, canvas.height);

  const at = (column: number, row: number) =>
    height[Math.min(row, grid.rows - 1) * grid.columns + Math.min(column, grid.columns - 1)]!;

  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const value = at(x * step, y * step);
      const colour = blend(value < 0 ? sea : land, value);
      let light = 1;
      if (value >= 0) {
        const rise = at((x + 1) * step, (y + 1) * step) - value;
        light += Math.max(-0.35, Math.min(0.35, (rise / (grid.spacing * step)) * 6));
      }
      const p = (y * canvas.width + x) * 4;
      for (let i = 0; i < 3; i++) image.data[p + i] = colour[i]! * light;
      image.data[p + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
}

function blend(stops: readonly (readonly [number, Colour])[], value: number): Colour {
  const above = stops.findIndex(([height]) => height >= value);
  if (above === 0) return stops[0]![1];
  if (above < 0) return stops[stops.length - 1]![1];
  const [low, from] = stops[above - 1]!;
  const [high, to] = stops[above]!;
  const t = (value - low) / (high - low);
  return [0, 1, 2].map((i) => from[i]! + (to[i]! - from[i]!) * t) as unknown as Colour;
}
