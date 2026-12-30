import Type from "typebox";
import { asFoundInBundle, FilePath, Id, Point, Version } from "./common.ts";
import { Settings } from "./settings.ts";

/**
 * Raised by every breaking change to the bundle, together with a migration in
 * `packages/simulation/src/bundle/migrate.ts`. Section 9.4 of the specification says what counts.
 */
export const FORMAT_VERSION = 1;

/** Bytes used by each type of number a map can hold. */
export const numberTypes = {
  uint8: 1,
  int16: 2,
  uint16: 2,
  int32: 4,
  uint32: 4,
  float32: 4,
} as const;
export type NumberType = keyof typeof numberTypes;

// Objects written by the generator allow unknown properties, so adding one is not a breaking change.
// It has to be optional, because older bundles do not have it.

export const BundleFile = Type.Object({
  path: FilePath,
  bytes: Type.Integer({ minimum: 0 }),
  sha256: Type.String({ pattern: "^[0-9a-f]{64}$" }),
});
export type BundleFile = Type.Static<typeof BundleFile>;

export const GridInfo = Type.Object(
  {
    path: FilePath,
    layer: Type.String({ description: "What the map shows, such as `height`." }),
    meaning: Type.String({ description: "What each number means, for people to read." }),
    unit: Type.Optional(Type.String()),
    names: Type.Optional(
      Type.Array(Type.String(), {
        description:
          "For maps of kinds, such as biomes: what each number stands for, counted from 0. The ruleset defines the names.",
      }),
    ),
    numberType: Type.Enum(Object.keys(numberTypes) as NumberType[]),
    columns: Type.Integer({ minimum: 1 }),
    rows: Type.Integer({ minimum: 1 }),
    years: Type.Optional(
      Type.Array(Type.Integer(), {
        minItems: 1,
        description:
          "For maps saved during the history: the year of each. The file holds one whole map after another, in this order. Each shows the start of its year.",
      }),
    ),
    spacing: Type.Number({ exclusiveMinimum: 0, description: "Metres between samples." }),
    origin: Point,
  },
  {
    description:
      "A map stored as a plain little-endian array. Rows run from north to south, and each row from west to east. The origin is the position of the first sample.",
  },
);
export type GridInfo = Type.Static<typeof GridInfo>;

export const Manifest = Type.Object(
  {
    formatVersion: Type.Integer({ minimum: 0 }),
    generatorVersion: Version,
    worldId: Id,
    settings: asFoundInBundle(Settings),
    year: Type.Optional(
      Type.Integer({
        minimum: 1,
        description:
          "The bundle shows the world as it stood at the start of this year, and knows nothing of what came later. If it is left out, that is the end of the history.",
      }),
    ),
    files: Type.Array(BundleFile, {
      description: "Every file in the bundle except this one, sorted by path.",
    }),
    grids: Type.Array(GridInfo, { description: "How to read each map, sorted by path." }),
  },
  {
    title: "World bundle manifest",
    description: "The starting point for reading a world bundle.",
  },
);
export type Manifest = Type.Static<typeof Manifest>;
