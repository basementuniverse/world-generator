import { expect, test } from "vitest";
import { fitView, keepInside, moveBy, scaleBar, toWorld, zoomAt, zoomLimits } from "../src/view.ts";

const world = { width: 640_000, height: 320_000 };
const screen = { width: 800, height: 600 };
const limits = zoomLimits(world, screen, 625);

test("the whole world fits on the screen at first, and cannot be made smaller", () => {
  const view = fitView(world, screen);
  expect(toWorld(view, screen, 0, 300)).toEqual({ x: 0, y: 160_000 });
  expect(toWorld(view, screen, 800, 300)).toEqual({ x: 640_000, y: 160_000 });
  expect(zoomAt(view, screen, 0.5, 100, 100, limits)).toEqual(view);
});

test("zooming keeps the place under the pointer still", () => {
  const view = fitView(world, screen);
  const before = toWorld(view, screen, 200, 250);
  const after = toWorld(zoomAt(view, screen, 3, 200, 250, limits), screen, 200, 250);
  expect(after.x).toBeCloseTo(before.x);
  expect(after.y).toBeCloseTo(before.y);
  expect(zoomAt(view, screen, 1e9, 200, 250, limits).scale).toBe(limits.closest);
});

test("the map cannot be dragged off the screen", () => {
  const near = { x: 320_000, y: 160_000, scale: 100 };
  expect(keepInside(moveBy(near, 1e6, 1e6), world, screen)).toMatchObject({ x: 40_000, y: 30_000 });
  // The world is shorter than the screen here, so it stays in the middle.
  expect(keepInside(moveBy(fitView(world, screen), 0, 500), world, screen).y).toBe(160_000);
});

test("the scale bar shows a round distance that fits", () => {
  expect(scaleBar({ x: 0, y: 0, scale: 800 }, 140)).toEqual({ metres: 100_000, label: "100 km" });
  expect(scaleBar({ x: 0, y: 0, scale: 4 }, 140)).toEqual({ metres: 500, label: "500 m" });
  expect(scaleBar({ x: 0, y: 0, scale: 16_000 }, 140).label).toBe("2,000 km");
});
