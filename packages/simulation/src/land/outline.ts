export type Ring = { x: number; y: number }[];

/** Follows the edges of a group of samples. Each edge runs with the group on its right. */
export function traceOutline(samples: readonly number[], columns: number, spacing: number): Ring[] {
  const inside = new Set(samples);
  const edges = new Edges(columns);
  for (const i of samples) {
    if (!inside.has(i - columns)) edges.addNorth(i);
    if (!inside.has(i + 1)) edges.addEast(i);
    if (!inside.has(i + columns)) edges.addSouth(i);
    if (!inside.has(i - 1)) edges.addWest(i);
  }
  return edges.join(spacing);
}

/**
 * Follows the edges of many groups at once. `groups` has the group of each sample, from 0 to
 * `count` - 1, or -1 for samples in none. Small steps in the edges are left out, unless it is exact.
 */
export function traceOutlines(
  groups: Int32Array,
  count: number,
  columns: number,
  spacing: number,
  isExact = false,
): Ring[][] {
  const rows = groups.length / columns;
  const edges = Array.from({ length: count }, () => new Edges(columns));
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const i = row * columns + column;
      const own = groups[i]!;
      if (own < 0) continue;
      if (row === 0 || groups[i - columns] !== own) edges[own]!.addNorth(i);
      if (column === columns - 1 || groups[i + 1] !== own) edges[own]!.addEast(i);
      if (row === rows - 1 || groups[i + columns] !== own) edges[own]!.addSouth(i);
      if (column === 0 || groups[i - 1] !== own) edges[own]!.addWest(i);
    }
  }
  const rings = edges.map((own) => own.join(spacing));
  return isExact ? rings : rings.map((own) => own.map((ring) => simplify(ring, spacing)));
}

/** The edges of a group of samples, by where they start. */
class Edges {
  // Corners are numbered like samples, with one more in each row.
  readonly #columns: number;
  readonly #across: number;
  readonly #edges = new Map<number, number[]>();

  constructor(columns: number) {
    this.#columns = columns;
    this.#across = columns + 1;
  }

  addNorth(i: number): void {
    this.#add(this.#corner(i), this.#corner(i) + 1);
  }
  addEast(i: number): void {
    this.#add(this.#corner(i) + 1, this.#corner(i) + 1 + this.#across);
  }
  addSouth(i: number): void {
    this.#add(this.#corner(i) + 1 + this.#across, this.#corner(i) + this.#across);
  }
  addWest(i: number): void {
    this.#add(this.#corner(i) + this.#across, this.#corner(i));
  }

  /** Joins the edges into closed rings. This uses them up. */
  join(spacing: number): Ring[] {
    const outline: Ring[] = [];
    for (const start of this.#edges.keys()) {
      while (this.#edges.get(start)!.length > 0) {
        const ring: number[] = [];
        let at = start;
        do {
          const next = this.#edges.get(at)!.pop()!;
          ring.push(at);
          at = next;
        } while (at !== start);
        outline.push(straighten(ring, this.#across, spacing));
      }
    }
    return outline;
  }

  /** The corner to the north-west of a sample. */
  #corner(i: number): number {
    return i + Math.floor(i / this.#columns);
  }

  #add(from: number, to: number): void {
    const others = this.#edges.get(from);
    if (others) others.push(to);
    else this.#edges.set(from, [to]);
  }
}

/** Leaves out the corners along a straight edge. */
function straighten(ring: number[], across: number, spacing: number): Ring {
  const points = ring.map((corner) => ({
    x: (corner % across) * spacing,
    y: Math.floor(corner / across) * spacing,
  }));
  return points.filter((point, i) => {
    const before = points[(i + points.length - 1) % points.length]!;
    const after = points[(i + 1) % points.length]!;
    return !(
      (before.x === point.x && point.x === after.x) ||
      (before.y === point.y && point.y === after.y)
    );
  });
}

/** Leaves out points that are closer than `tolerance` to the line without them. */
export function simplify(ring: Ring, tolerance: number): Ring {
  // Small shapes would lose too much of their area.
  if (ring.length < 12) return ring;
  // Start with the first point and the one farthest from it, which split the ring into two lines.
  let far = 0;
  let distance = 0;
  ring.forEach(({ x, y }, i) => {
    const own = (x - ring[0]!.x) * (x - ring[0]!.x) + (y - ring[0]!.y) * (y - ring[0]!.y);
    if (own > distance) {
      distance = own;
      far = i;
    }
  });
  const kept = new Set([0, far]);
  const parts: [number, number][] = [
    [0, far],
    [far, ring.length],
  ];
  while (parts.length > 0) {
    const [from, to] = parts.pop()!;
    const a = ring[from]!;
    const b = ring[to % ring.length]!;
    const length = Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y));
    let worst = tolerance;
    let at = -1;
    for (let i = from + 1; i < to; i++) {
      const { x, y } = ring[i]!;
      const off = Math.abs((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / length;
      if (off > worst) {
        worst = off;
        at = i;
      }
    }
    if (at < 0) continue;
    kept.add(at);
    parts.push([from, at], [at, to]);
  }
  return kept.size < 3 ? ring : ring.filter((_, i) => kept.has(i));
}
