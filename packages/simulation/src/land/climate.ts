import type { GridInfo, Settings } from "@world-generator/schemas";
import { cos, hypot, sin } from "../basics/math.ts";
import type { RandomStreams } from "../basics/random.ts";
import type { GridValues } from "../bundle/grid.ts";
import { Field } from "./field.ts";
import { Noise } from "./noise.ts";
import { distanceToSea } from "./sea-level.ts";

/** Values for some latitudes, from the equator to a pole. Those between are blended. */
type ByLatitude = readonly (readonly [latitude: number, value: number])[];

/** Average temperature at sea level in °C, close to the real world's. */
const TEMPERATURE: ByLatitude = [
  [0, 27],
  [20, 25],
  [30, 20.5],
  [40, 14],
  [50, 7],
  [60, 0],
  [70, -10],
  [80, -19],
  [90, -25],
];
/** Wind blowing to the east, in metres a second. Below 0, it blows to the west. */
const WIND_EAST: ByLatitude = [
  [0, -3],
  [15, -6],
  [30, -1],
  [38, 4],
  [50, 7],
  [62, 1],
  [75, -4],
  [90, 0],
];
/** Wind blowing toward the equator, in metres a second. */
const WIND_TO_EQUATOR: ByLatitude = [
  [0, 0],
  [15, 3],
  [30, 1],
  [45, -2.5],
  [60, -1],
  [75, 2],
  [90, 0],
];
/** Rain from moist air that is not forced upward, in millimetres a year. */
const RAIN: ByLatitude = [
  [0, 2400],
  [10, 1900],
  [20, 800],
  [28, 450],
  [36, 750],
  [48, 1250],
  [60, 900],
  [75, 400],
  [90, 200],
];

/** °C lost for each metre of height. */
const COOLING = 0.006;
/** Distance over sea in which dry air gains most of the moisture it can hold, in metres. */
const MOISTENING = 200_000;
/** Share of its moisture that air keeps however far it travels, as wet ground and plants return some. */
const RETURNED = 0.2;
/** Distance over flat land in which air loses most of its moisture, in metres. */
const DRYING = 700_000;
/** Climb that takes most of the moisture out of the air, in metres. */
const CLIMB = 2600;
/** Rain from air that climbs steadily by 1%, in millimetres a year. */
const CLIMB_RAIN = 1500;
/** Winds vary through the year. These are the angles from the usual direction, and their shares. */
const WIND_ANGLES = [
  { angle: 0, share: 0.5 },
  { angle: 0.8, share: 0.25 },
  { angle: -0.8, share: 0.25 },
] as const;

export interface LandMap {
  info: GridInfo;
  values: GridValues;
}

export interface Climate {
  temperature: LandMap;
  temperatureRange: LandMap;
  rainfall: LandMap;
  windEast: LandMap;
  windSouth: LandMap;
}

/** The random parts of the climate, opened once so that it can be worked out again as land changes. */
export interface ClimateNoise {
  bends: Noise;
  patches: Noise;
}

export function openClimateNoise(streams: RandomStreams): ClimateNoise {
  return {
    bends: new Noise(streams.open("land/wind")),
    patches: new Noise(streams.open("land/rain")),
  };
}

/** Works out the average weather from latitude, height, wind and distance from the sea. */
export function createClimate(
  settings: Settings,
  { bends, patches }: ClimateNoise,
  heightInfo: GridInfo,
  height: Float32Array,
): Climate {
  const { columns, rows, spacing } = heightInfo;
  const width = columns * spacing;
  const depth = rows * spacing;
  const { north, south } = settings.latitude;
  const latitudeAt = (y: number) => north + ((south - north) * y) / depth;

  // Air moves over a coarser map, which is enough for something so gradual.
  const step = Math.max(spacing, Math.min(5000, Math.max(width, depth) / 128));
  const ground = new Field(Math.ceil(width / step) + 1, Math.ceil(depth / step) + 1);
  const covered = new Uint8Array(ground.values.length);
  for (let i = 0; i < covered.length; i++) {
    const column = Math.min(columns - 1, Math.floor(((i % ground.columns) * step) / spacing));
    const row = Math.min(rows - 1, Math.floor((Math.floor(i / ground.columns) * step) / spacing));
    const metres = height[row * columns + column]!;
    covered[i] = metres < 0 ? 1 : 0;
    ground.values[i] = Math.max(0, metres);
  }
  const toSea = new Field(ground.columns, ground.rows);
  toSea.values.set(distanceToSea(covered, ground.columns, ground.rows));
  toSea.blur(2);
  // Air passes over small hills without losing much, so only wide slopes matter.
  ground.blur(2.5);

  const wind = createWind(ground, step, latitudeAt, bends);
  const rain = createRain(ground, covered, step, latitudeAt, wind);

  const temperature = new Int16Array(columns * rows);
  const temperatureRange = new Uint8Array(columns * rows);
  const rainfall = new Uint16Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) * spacing;
    const latitude = latitudeAt(y);
    const atSeaLevel = valueAt(TEMPERATURE, latitude);
    // Seasons differ more toward the poles, and far from the sea.
    const seasons = Math.min(1.4, Math.abs(latitude) / 45);
    for (let column = 0; column < columns; column++) {
      const x = (column + 0.5) * spacing;
      const i = row * columns + column;
      const fx = x / step;
      const fy = y / step;
      const inland = toSea.at(fx, fy) * step;
      temperature[i] = Math.round((atSeaLevel - Math.max(0, height[i]!) * COOLING) * 10);
      temperatureRange[i] = Math.round(2 + seasons * (7 + (24 * inland) / (inland + 200_000)));
      const uneven = 1 + patches.layered(x / 60_000, y / 60_000, 3) * 0.12;
      rainfall[i] = Math.round(Math.max(0, Math.min(9000, rain.at(fx, fy) * uneven)));
    }
  }

  const cells = { columns: settings.size.columns, rows: settings.size.rows };
  const windMap = (field: Field) =>
    Float32Array.from({ length: cells.columns * cells.rows }, (_, i) =>
      field.at(
        (((i % cells.columns) + 0.5) * settings.cellSize) / step,
        ((Math.floor(i / cells.columns) + 0.5) * settings.cellSize) / step,
      ),
    );
  const terrain = { columns, rows, spacing, origin: heightInfo.origin };
  const history = {
    ...cells,
    spacing: settings.cellSize,
    origin: { x: settings.cellSize / 2, y: settings.cellSize / 2 },
  };
  return {
    temperature: {
      info: {
        path: "land/temperature.bin",
        layer: "temperature",
        meaning: "Average temperature over the year, in tenths of a degree.",
        unit: "0.1 °C",
        numberType: "int16",
        ...terrain,
      },
      values: temperature,
    },
    temperatureRange: {
      info: {
        path: "land/temperature-range.bin",
        layer: "temperature-range",
        meaning: "How much warmer the middle of summer is than the middle of winter.",
        unit: "°C",
        numberType: "uint8",
        ...terrain,
      },
      values: temperatureRange,
    },
    rainfall: {
      info: {
        path: "land/rainfall.bin",
        layer: "rainfall",
        meaning: "Rain and melted snow in a year.",
        unit: "mm",
        numberType: "uint16",
        ...terrain,
      },
      values: rainfall,
    },
    windEast: {
      info: {
        path: "land/wind-east.bin",
        layer: "wind-east",
        meaning: "Usual speed at which the wind blows toward the east. Below 0, toward the west.",
        unit: "m/s",
        numberType: "float32",
        ...history,
      },
      values: windMap(wind.east),
    },
    windSouth: {
      info: {
        path: "land/wind-south.bin",
        layer: "wind-south",
        meaning: "Usual speed at which the wind blows toward the south. Below 0, toward the north.",
        unit: "m/s",
        numberType: "float32",
        ...history,
      },
      values: windMap(wind.south),
    },
  };
}

/** The most rain that could evaporate in a year, in millimetres. From Turc's formula. */
export function evaporationLimit(degrees: number): number {
  return Math.max(200, 300 + 25 * degrees + 0.05 * degrees * degrees * degrees);
}

interface Wind {
  east: Field;
  south: Field;
}

/** The usual wind: belts by latitude, with gentle bends, turned aside by high ground. */
function createWind(
  ground: Field,
  step: number,
  latitudeAt: (y: number) => number,
  bends: Noise,
): Wind {
  const { columns, rows } = ground;
  const east = new Field(columns, rows);
  const south = new Field(columns, rows);
  const smooth = new Field(columns, rows);
  smooth.values.set(ground.values);
  smooth.blur(4);
  for (let row = 0; row < rows; row++) {
    const latitude = latitudeAt(row * step);
    const baseEast = valueAt(WIND_EAST, latitude);
    const baseSouth = valueAt(WIND_TO_EQUATOR, latitude) * (latitude < 0 ? -1 : 1);
    for (let column = 0; column < columns; column++) {
      const bend = bends.layered((column * step) / 500_000, (row * step) / 500_000, 2) * 0.7;
      const turned = turn(baseEast, baseSouth, bend);
      // Slope of the ground, in metres of climb for each metre.
      const slopeX = (smooth.at(column + 1, row) - smooth.at(column - 1, row)) / (2 * step);
      const slopeY = (smooth.at(column, row + 1) - smooth.at(column, row - 1)) / (2 * step);
      const slope = hypot(slopeX, slopeY);
      const i = row * columns + column;
      east.values[i] = turned.x;
      south.values[i] = turned.y;
      if (slope > 0) {
        // Takes away part of the wind that blows straight uphill, so the rest follows the range.
        const uphill = (turned.x * slopeX + turned.y * slopeY) / slope;
        const lost = (Math.max(0, uphill) * Math.min(0.6, slope * 25)) / slope;
        east.values[i]! -= slopeX * lost;
        south.values[i]! -= slopeY * lost;
      }
    }
  }
  return { east, south };
}

/** Follows moist air inland from the sea, and adds up the rain that it drops on the way. */
function createRain(
  ground: Field,
  covered: Uint8Array,
  step: number,
  latitudeAt: (y: number) => number,
  wind: Wind,
): Field {
  const { columns, rows } = ground;
  const total = new Field(columns, rows);
  for (const { angle, share } of WIND_ANGLES) {
    // The share of the moisture that air could hold, from 0 to 1.
    const moisture = new Float64Array(columns * rows).fill(0.9);
    const climb = new Float64Array(columns * rows);
    const c = cos(angle);
    const s = sin(angle);
    const visit = (column: number, row: number) => {
      const i = row * columns + column;
      const east = wind.east.values[i]!;
      const south = wind.south.values[i]!;
      const x = east * c - south * s;
      const y = east * s + south * c;
      const across = Math.abs(x);
      const down = Math.abs(y);
      const speed = across + down;
      if (speed === 0) return;
      const fromX = column - Math.sign(x);
      const fromY = row - Math.sign(y);
      // Air from beyond the map comes over open sea.
      const isInside = fromX >= 0 && fromX < columns && fromY >= 0 && fromY < rows;
      if (!isInside) return;
      const besideX = row * columns + fromX;
      const besideY = fromY * columns + column;
      const mix = (values: Float64Array) =>
        (values[besideX]! * across + values[besideY]! * down) / speed;
      const distance = (step * hypot(x, y)) / speed;
      const rise = ground.values[i]! - mix(ground.values);
      climb[i] = Math.max(0, rise) / distance;
      let left = mix(moisture);
      // Written as shares of what is left, so that the result is always between 0 and 1.
      if (covered[i]) left = (left + distance / MOISTENING) / (1 + distance / MOISTENING);
      else {
        const loss = distance / DRYING + Math.max(0, rise) / CLIMB;
        left = (left + loss * RETURNED) / (1 + loss);
      }
      moisture[i] = left;
    };
    // Visiting in all four directions carries moisture right across the map, whatever the wind.
    for (let round = 0; round < 6; round++) {
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) visit(column, row);
      }
      for (let row = rows - 1; row >= 0; row--) {
        for (let column = columns - 1; column >= 0; column--) visit(column, row);
      }
      for (let row = 0; row < rows; row++) {
        for (let column = columns - 1; column >= 0; column--) visit(column, row);
      }
      for (let row = rows - 1; row >= 0; row--) {
        for (let column = 0; column < columns; column++) visit(column, row);
      }
    }
    for (let row = 0; row < rows; row++) {
      const usual = valueAt(RAIN, latitudeAt(row * step));
      for (let i = row * columns; i < (row + 1) * columns; i++) {
        const climbing = CLIMB_RAIN * Math.min(3, climb[i]! * 100);
        total.values[i]! += share * moisture[i]! * (usual + climbing);
      }
    }
  }
  return total.blur(1.5);
}

function turn(x: number, y: number, angle: number): { x: number; y: number } {
  const c = cos(angle);
  const s = sin(angle);
  return { x: x * c - y * s, y: x * s + y * c };
}

function valueAt(table: ByLatitude, latitude: number): number {
  const from = Math.abs(latitude);
  const next = table.findIndex(([at]) => at >= from);
  if (next <= 0) return table[0]![1];
  const [low, a] = table[next - 1]!;
  const [high, b] = table[next]!;
  return a + ((b - a) * (from - low)) / (high - low);
}
