import type { Road, Settlement } from "@world-generator/schemas";
import { expect, test } from "vitest";
import { createSignposts } from "../src/legacy/signposts.ts";

const road = (id: string, points: [number, number][], abandoned?: number) =>
  ({
    id,
    quality: "road",
    points: points.map(([x, y]) => ({ x: x * 1000, y: y * 1000 })),
    ...(abandoned !== undefined && { abandoned }),
  }) as Road;
const town = (id: string, x: number, y: number) => ({ id, x: x * 1000, y: y * 1000 }) as Settlement;

test("each road from a settlement says where it goes first", () => {
  // a - fork - b - c, with d below the fork, and a road to nowhere above a
  const settlements = [town("a", 0.2, 0.1), town("b", 4, 0), town("c", 6, 0), town("d", 2, 3)];
  const roads = [
    road("west", [
      [0, 0],
      [1, 0],
      [2, 0],
    ]),
    road("east", [
      [2, 0],
      [3, 0],
      [4, 0],
      [5, 0],
      [6, 0],
    ]),
    road("south", [
      [2, 0],
      [2, 1],
      [2, 2],
      [2, 3],
    ]),
    road("dead-end", [
      [0, 0],
      [0, -1],
    ]),
    road(
      "old",
      [
        [0, 0],
        [0, 1],
        [0, 2],
      ],
      50,
    ),
  ];
  const roadsFrom = createSignposts(roads, settlements);
  expect(roadsFrom(settlements[0]!)).toEqual([
    // At the fork, b is nearer than d, and c is behind b.
    { road: "west", quality: "road", towards: "east", to: { settlement: "b", distance: 4000 } },
    { road: "dead-end", quality: "road", towards: "north" },
  ]);
  expect(roadsFrom(settlements[1]!).map(({ towards, to }) => [towards, to?.settlement])).toEqual([
    ["west", "a"],
    ["east", "c"],
  ]);
  expect(roadsFrom(town("elsewhere", 40, 40))).toEqual([]);
});

test("a history without roads has no signposts", () => {
  const alone = town("a", 0, 0);
  expect(createSignposts([], [alone])(alone)).toEqual([]);
});
