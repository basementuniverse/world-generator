import Type from "typebox";

// Settings are written by people, so unknown properties are rejected: a misspelt setting should be
// reported, not ignored.
const strict = { additionalProperties: false };

const fields = {
  seed: Type.String({
    minLength: 1,
    maxLength: 200,
    description: "Any text. The same seed and settings always give the same world.",
  }),
  size: Type.Object(
    {
      columns: Type.Integer({ minimum: 8, maximum: 1024 }),
      rows: Type.Integer({ minimum: 8, maximum: 1024 }),
    },
    { ...strict, description: "Size of the world in history cells, west to east and north to south." },
  ),
  cellSize: Type.Integer({
    minimum: 100,
    maximum: 100_000,
    description: "Width of a history cell in metres.",
  }),
  terrainSpacing: Type.Integer({
    minimum: 10,
    maximum: 100_000,
    description: "Distance between terrain samples in metres. It must divide the cell size exactly.",
  }),
  seaShare: Type.Number({
    minimum: 0.2,
    maximum: 0.95,
    description: "Share of the world covered by sea, from 0.2 to 0.95.",
  }),
  latitude: Type.Object(
    {
      north: Type.Number({ minimum: -90, maximum: 90 }),
      south: Type.Number({ minimum: -90, maximum: 90 }),
    },
    {
      ...strict,
      description:
        "Latitudes of the north and south edges, in degrees, which decide the climate. Those south of the equator are below 0. They do not need to match the size of the world.",
    },
  ),
  calendar: Type.Object(
    {
      daysPerYear: Type.Integer({
        minimum: 4,
        multipleOf: 4,
        description: "Days in a year. It must divide into four equal seasons.",
      }),
    },
    { ...strict, description: "Day 0 of each year is the spring equinox." },
  ),
  years: Type.Integer({
    minimum: 1,
    maximum: 10_000,
    description: "Years of history to simulate.",
  }),
  snapshotYears: Type.Integer({
    minimum: 1,
    maximum: 1000,
    description: "Years between the maps that are saved during the history.",
  }),
};

/** Every setting, as recorded in a bundle. */
export const Settings = Type.Object(fields, strict);
export type Settings = Type.Static<typeof Settings>;

/** A settings file. Anything left out takes its default. */
export const SettingsFile = Type.Object(
  {
    seed: Type.Optional(fields.seed),
    size: Type.Optional(fields.size),
    cellSize: Type.Optional(fields.cellSize),
    terrainSpacing: Type.Optional(fields.terrainSpacing),
    seaShare: Type.Optional(fields.seaShare),
    latitude: Type.Optional(fields.latitude),
    calendar: Type.Optional(fields.calendar),
    years: Type.Optional(fields.years),
    snapshotYears: Type.Optional(fields.snapshotYears),
  },
  {
    ...strict,
    title: "World generator settings",
    description: "Describes one world. Anything left out takes its default value.",
  },
);
export type SettingsFile = Type.Static<typeof SettingsFile>;

/** World sizes in history cells. */
export const presets = {
  small: { columns: 64, rows: 64 },
  standard: { columns: 128, rows: 128 },
  large: { columns: 256, rows: 256 },
} as const satisfies Record<string, Settings["size"]>;
export type Preset = keyof typeof presets;

export const defaultSettings: Settings = {
  seed: "1",
  size: presets.standard,
  cellSize: 10_000,
  terrainSpacing: 625,
  seaShare: 0.6,
  latitude: { north: 65, south: 20 },
  calendar: { daysPerYear: 360 },
  years: 300,
  snapshotYears: 10,
};
