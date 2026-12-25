import { LowestFirst, NEIGHBOURS } from "./drainage.ts";

/**
 * Shares out a map among starting places. Each sample goes to the start that is easiest to reach it
 * from, so borders form where travel is hard. `effort` gives the work of moving from one sample to
 * the next, for each sample of distance.
 */
export function spread(
  starts: readonly number[],
  count: number,
  columns: number,
  effort: (from: number, to: number) => number,
): { owner: Int32Array; distance: Float32Array } {
  const owner = new Int32Array(count).fill(-1);
  const distance = new Float32Array(count).fill(Infinity);
  const queue = new LowestFirst();
  starts.forEach((start, n) => {
    owner[start] = n;
    distance[start] = 0;
    queue.add(start, 0);
  });
  const done = new Uint8Array(count);
  while (!queue.isEmpty) {
    const i = queue.take();
    if (done[i]) continue;
    done[i] = 1;
    const column = i % columns;
    for (let n = 0; n < 8; n++) {
      const { across, down } = NEIGHBOURS[n]!;
      const next = i + down * columns + across;
      if (column + across < 0 || column + across >= columns || next < 0 || next >= count) continue;
      if (done[next]) continue;
      const total = Math.fround(distance[i]! + effort(i, next) * (n >= 4 ? Math.SQRT2 : 1));
      if (total >= distance[next]!) continue;
      distance[next] = total;
      owner[next] = owner[i]!;
      queue.add(next, total);
    }
  }
  return { owner, distance };
}

/**
 * Joins each group that covers less than `least` samples of `counted` to the neighbour that it has
 * the longest border with. Groups without neighbours stay as they are.
 */
export function joinSmall(
  groups: Int32Array,
  count: number,
  columns: number,
  counted: (i: number) => boolean,
  least: number,
): void {
  const sizes = new Float64Array(count);
  const borders = Array.from({ length: count }, () => new Map<number, number>());
  const addBorder = (a: number, b: number, length: number) =>
    borders[a]!.set(b, (borders[a]!.get(b) ?? 0) + length);
  for (let i = 0; i < groups.length; i++) {
    if (!counted(i)) continue;
    const own = groups[i]!;
    sizes[own]!++;
    for (const next of [(i + 1) % columns === 0 ? -1 : i + 1, i + columns]) {
      if (next < 0 || next >= groups.length || !counted(next) || groups[next] === own) continue;
      addBorder(own, groups[next]!, 1);
      addBorder(groups[next]!, own, 1);
    }
  }
  const joined = Int32Array.from({ length: count }, (_, i) => i);
  for (;;) {
    let small = -1;
    for (let n = 0; n < count; n++) {
      const isSmall = joined[n] === n && sizes[n]! < least && borders[n]!.size > 0;
      if (isSmall && (small < 0 || sizes[n]! < sizes[small]!)) small = n;
    }
    if (small < 0) break;
    let into = -1;
    for (const [other, length] of borders[small]!) {
      const longest = into < 0 ? 0 : borders[small]!.get(into)!;
      if (length > longest || (length === longest && other < into)) into = other;
    }
    for (const [other, length] of borders[small]!) {
      borders[other]!.delete(small);
      if (other === into) continue;
      addBorder(into, other, length);
      addBorder(other, into, length);
    }
    borders[small]!.clear();
    sizes[into]! += sizes[small]!;
    joined[small] = into;
  }
  const find = (n: number): number => (joined[n] === n ? n : find(joined[n]!));
  for (let i = 0; i < groups.length; i++) groups[i] = find(groups[i]!);
}

/** Numbers the connected parts of a map. Samples whose kind is negative are in none. */
export function findParts(
  kinds: Int32Array,
  columns: number,
  diagonal: boolean,
): { parts: Int32Array; sizes: number[] } {
  const parts = new Int32Array(kinds.length).fill(-1);
  const sizes: number[] = [];
  const queue = new Int32Array(kinds.length);
  const steps = NEIGHBOURS.slice(0, diagonal ? 8 : 4);
  for (let start = 0; start < kinds.length; start++) {
    if (kinds[start]! < 0 || parts[start]! >= 0) continue;
    const part = sizes.length;
    let found = 0;
    queue[found++] = start;
    parts[start] = part;
    for (let n = 0; n < found; n++) {
      const i = queue[n]!;
      const column = i % columns;
      for (const { across, down } of steps) {
        const next = i + down * columns + across;
        if (column + across < 0 || column + across >= columns) continue;
        if (next < 0 || next >= kinds.length) continue;
        if (parts[next]! >= 0 || kinds[next] !== kinds[start]) continue;
        parts[next] = part;
        queue[found++] = next;
      }
    }
    sizes.push(found);
  }
  return { parts, sizes };
}
