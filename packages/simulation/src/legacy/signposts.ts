import type { Point, Road, Settlement } from "@world-generator/schemas";
import { distanceBetween, directionOf } from "./ground.ts";

type Way = Pick<Road, "quality"> & {
  road: string;
  towards: ReturnType<typeof directionOf>;
  to?: { settlement: string; distance: number };
};

/** One place on the roads, and those next to it. */
interface Stop {
  point: Point;
  next: { stop: Stop; road: Road }[];
  settlement?: string;
}

/** Finds which roads leave a settlement, and where each of them goes. */
export function createSignposts(
  roads: readonly Road[],
  settlements: readonly Settlement[],
): (settlement: Settlement) => Way[] {
  const used = roads.filter(({ abandoned }) => abandoned === undefined);
  const stops = new Map<string, Stop>();
  const stopAt = (point: Point): Stop => {
    const key = `${point.x} ${point.y}`;
    let stop = stops.get(key);
    if (!stop) stops.set(key, (stop = { point, next: [] }));
    return stop;
  };
  for (const road of used) {
    road.points.slice(1).forEach((point, i) => {
      const [a, b] = [stopAt(road.points[i]!), stopAt(point)];
      a.next.push({ stop: b, road });
      b.next.push({ stop: a, road });
    });
  }
  // Roads go through the middle of a cell, and a settlement can be anywhere in it.
  const [first, second] = used[0]?.points ?? [];
  const half =
    first && second ? Math.max(Math.abs(first.x - second.x), Math.abs(first.y - second.y)) / 2 : 0;
  const stopOf = new Map<string, Stop>();
  for (const { id, x, y } of settlements) {
    for (const stop of stops.values()) {
      if (Math.abs(stop.point.x - x) > half || Math.abs(stop.point.y - y) > half) continue;
      stop.settlement ??= id;
      stopOf.set(id, stop);
      break;
    }
  }

  /** The first settlement that somebody comes to who leaves `start` in this direction. */
  const follow = (start: Stop, begin: Stop): Way["to"] => {
    const far = new Map<Stop, number>([[begin, distanceBetween(start.point, begin.point)]]);
    const done = new Set<Stop>([start]);
    while (true) {
      let nearest: Stop | undefined;
      for (const [stop, distance] of far) {
        if (!done.has(stop) && (!nearest || distance < far.get(nearest)!)) nearest = stop;
      }
      if (!nearest) return undefined;
      const distance = far.get(nearest)!;
      if (nearest.settlement !== undefined) {
        return { settlement: nearest.settlement, distance: Math.round(distance) };
      }
      done.add(nearest);
      for (const { stop } of nearest.next) {
        const longer = distance + distanceBetween(nearest.point, stop.point);
        if (longer < (far.get(stop) ?? Infinity)) far.set(stop, longer);
      }
    }
  };

  return ({ id }) => {
    const start = stopOf.get(id);
    if (!start) return [];
    return start.next.map(({ stop, road }) => {
      const to = follow(start, stop);
      return {
        road: road.id,
        quality: road.quality,
        towards: directionOf(stop.point.x - start.point.x, stop.point.y - start.point.y),
        ...(to && { to }),
      };
    });
  };
}
