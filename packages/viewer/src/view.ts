/** Which part of the world is on the screen. All sizes on the screen are in the same pixels. */
export interface View {
  /** The world position at the centre of the screen, in metres. */
  x: number;
  y: number;
  /** Metres shown by one pixel. */
  scale: number;
}

export interface Size {
  width: number;
  height: number;
}

/** The closest zoom shows one terrain sample across this many pixels. */
const CLOSEST = 16;

/** Shows the whole world. */
export function fitView(world: Size, screen: Size): View {
  return {
    x: world.width / 2,
    y: world.height / 2,
    scale: Math.max(world.width / screen.width, world.height / screen.height),
  };
}

export function toWorld(view: View, screen: Size, px: number, py: number) {
  return {
    x: view.x + (px - screen.width / 2) * view.scale,
    y: view.y + (py - screen.height / 2) * view.scale,
  };
}

export function moveBy(view: View, px: number, py: number): View {
  return { ...view, x: view.x - px * view.scale, y: view.y - py * view.scale };
}

/** Zooms in by `factor`, keeping the place under one point of the screen where it is. */
export function zoomAt(
  view: View,
  screen: Size,
  factor: number,
  px: number,
  py: number,
  limits: { closest: number; farthest: number },
): View {
  const scale = clamp(view.scale / factor, limits.closest, limits.farthest);
  const fixed = toWorld(view, screen, px, py);
  return {
    x: fixed.x - (px - screen.width / 2) * scale,
    y: fixed.y - (py - screen.height / 2) * scale,
    scale,
  };
}

export function zoomLimits(world: Size, screen: Size, spacing: number) {
  const farthest = fitView(world, screen).scale;
  return { closest: Math.min(farthest, spacing / CLOSEST), farthest };
}

/** Keeps the map on the screen: centred when it is smaller than the screen, and filling it otherwise. */
export function keepInside(view: View, world: Size, screen: Size): View {
  const along = (centre: number, length: number, pixels: number) => {
    const half = (pixels * view.scale) / 2;
    return half * 2 >= length ? length / 2 : clamp(centre, half, length - half);
  };
  return {
    x: along(view.x, world.width, screen.width),
    y: along(view.y, world.height, screen.height),
    scale: view.scale,
  };
}

/** The longest round distance that fits in the given number of pixels, such as 200 km. */
export function scaleBar(view: View, pixels: number): { metres: number; label: string } {
  const most = view.scale * pixels;
  const unit = 10 ** Math.floor(Math.log10(most));
  const metres = unit * (most >= unit * 5 ? 5 : most >= unit * 2 ? 2 : 1);
  return {
    metres,
    label: metres >= 1000 ? `${(metres / 1000).toLocaleString("en-GB")} km` : `${metres} m`,
  };
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}
