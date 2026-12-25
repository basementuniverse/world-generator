import { cos, sin } from "../basics/math.ts";
import type { Random } from "../basics/random.ts";
import { Field } from "./field.ts";
import type { Noise } from "./noise.ts";

/** Distances here are in plate widths, so that plates shape a small island and a large world alike. */
export interface Plate {
  x: number;
  y: number;
  /** Thick crust that stands above the sea, rather than ocean floor. */
  continental: boolean;
  /** Direction and speed of movement. The speed is from 0.3 to 1. */
  moveX: number;
  moveY: number;
}

/** What the plates do to the land. Every field has `FIELD_DETAIL` samples to a plate width. */
export interface PlateFields {
  /** 1 on continents and 0 on ocean floor, with wide slopes between them. */
  crust: Field;
  /** Mountain ranges, from 0 to about 1. */
  uplift: Field;
  /** The wide area of raised ground around mountain ranges, from 0 to about 1. */
  upland: Field;
  /** Where plates move apart, from 0 to about 1. */
  rift: Field;
  /** Deep trenches, where ocean floor is pushed below another plate, from 0 to about 1. */
  trench: Field;
}

export const FIELD_DETAIL = 48;

/** Spreads plates over the world and gives about `landShare` of its area to continents. */
export function createPlates(
  width: number,
  height: number,
  landShare: number,
  random: Random,
): Plate[] {
  const count = Math.max(5, Math.round(width * height));
  const points: { x: number; y: number }[] = [];
  while (points.length < count) {
    // The best of a few random positions is the one farthest from all the others.
    let best = { x: 0, y: 0 };
    let farthest = -1;
    for (let attempt = 0; attempt < 6; attempt++) {
      const point = { x: random.range(0, width), y: random.range(0, height) };
      let nearest = Infinity;
      for (const { x, y } of points) {
        nearest = Math.min(nearest, (x - point.x) * (x - point.x) + (y - point.y) * (y - point.y));
      }
      if (nearest > farthest) {
        farthest = nearest;
        best = point;
      }
    }
    points.push(best);
  }

  // Plates near the edge are a little more likely to be ocean, because the edge is always sea. A
  // stronger preference would gather nearly all land into one continent.
  const inland = ({ x, y }: { x: number; y: number }) =>
    Math.min(x / width, y / height, 1 - x / width, 1 - y / height);
  const order = points
    .map((point) => ({ point, rank: inland(point) + random.range(0, 1.5) }))
    .sort((a, b) => b.rank - a.rank)
    .map(({ point }) => point);
  const continents = new Set(order.slice(0, Math.max(1, Math.round(count * landShare * 1.1))));

  return points.map((point) => {
    const angle = random.range(0, 2 * Math.PI);
    const speed = random.range(0.3, 1);
    return {
      ...point,
      continental: continents.has(point),
      moveX: cos(angle) * speed,
      moveY: sin(angle) * speed,
    };
  });
}

/** Works out where plates meet, and what their movement does there. */
export function createPlateFields(
  width: number,
  height: number,
  plates: readonly Plate[],
  shape: Noise,
): PlateFields {
  const columns = Math.ceil(width * FIELD_DETAIL) + 1;
  const rows = Math.ceil(height * FIELD_DETAIL) + 1;
  const newField = () => new Field(columns, rows);
  const owner = assignPlates(columns, rows, plates, shape);

  const crust = newField();
  owner.forEach((plate, i) => (crust.values[i] = plates[plate]!.continental ? 1 : 0));

  const uplift = newField();
  const wideUplift = newField();
  const rift = newField();
  const trench = newField();

  const meet = (column: number, row: number, first: number, second: number) => {
    const a = plates[first]!;
    const b = plates[second]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const nx = dx / distance;
    const ny = dy / distance;
    // How fast they approach each other. Slanted boundaries cross more samples, so each counts less.
    const approach =
      ((a.moveX - b.moveX) * nx + (a.moveY - b.moveY) * ny) / (Math.abs(nx) + Math.abs(ny));
    /** Marks a point some way from the boundary, toward the second plate. */
    const mark = (field: Field, offset: number, amount: number) =>
      field.add(column + nx * offset * FIELD_DETAIL, row + ny * offset * FIELD_DETAIL, amount);

    if (approach < 0) {
      mark(rift, 0, -approach);
    } else if (a.continental && b.continental) {
      // Neither sinks, so both crumple into a wide range.
      mark(uplift, 0, approach);
      mark(wideUplift, 0, approach * 1.6);
    } else {
      // Ocean floor sinks under the other plate, which rises some way behind its edge.
      const side = b.continental || (!a.continental && first > second) ? 1 : -1;
      const strength = a.continental || b.continental ? 0.9 : 0.5;
      mark(uplift, side * 0.13, approach * strength);
      mark(wideUplift, side * 0.17, approach * strength);
      mark(trench, side * -0.04, approach);
    }
  };
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const i = row * columns + column;
      const here = owner[i]!;
      if (column + 1 < columns && owner[i + 1] !== here) meet(column, row, here, owner[i + 1]!);
      if (row + 1 < rows && owner[i + columns] !== here) {
        meet(column, row, here, owner[i + columns]!);
      }
    }
  }

  return {
    crust: crust.blur(0.16 * FIELD_DETAIL),
    uplift: spread(uplift, 0.07),
    upland: spread(wideUplift, 0.2),
    rift: spread(rift, 0.07),
    trench: spread(trench, 0.05),
  };
}

/** Blurs marks along a line so that a line of marks of 1 gives a crest of about 1, and never more. */
function spread(field: Field, distance: number): Field {
  const samples = distance * FIELD_DETAIL;
  field.blur(samples);
  const scale = samples * Math.sqrt(2 * Math.PI);
  field.values.forEach((value, i) => {
    const amount = value * scale;
    field.values[i] = (amount * 1.4) / (1 + amount);
  });
  return field;
}

/** Gives each sample to the nearest plate, after bending the map so that boundaries are not straight. */
function assignPlates(
  columns: number,
  rows: number,
  plates: readonly Plate[],
  shape: Noise,
): Uint16Array {
  const owner = new Uint16Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = column / FIELD_DETAIL;
      const y = row / FIELD_DETAIL;
      const bentX = x + shape.layered(x * 1.5 + 50, y * 1.5, 4) * 0.3;
      const bentY = y + shape.layered(x * 1.5, y * 1.5 + 90, 4) * 0.3;
      let nearest = Infinity;
      for (let i = 0; i < plates.length; i++) {
        const dx = plates[i]!.x - bentX;
        const dy = plates[i]!.y - bentY;
        const distance = dx * dx + dy * dy;
        if (distance < nearest) {
          nearest = distance;
          owner[row * columns + column] = i;
        }
      }
    }
  }
  return owner;
}
