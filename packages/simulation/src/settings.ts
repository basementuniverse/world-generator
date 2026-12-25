import { defaultSettings, Settings, SettingsFile } from "@world-generator/schemas";
import { assertMatches } from "./bundle/check.ts";

/** Checks a settings file and fills in the defaults. Throws an error that says what is wrong. */
export function resolveSettings(file: unknown): Settings {
  assertMatches(SettingsFile, file, "The settings");
  const settings: Settings = { ...defaultSettings, ...file };
  assertUsable(settings);
  return settings;
}

/** Checks the rules that a schema cannot express. */
export function assertUsable(settings: Settings): void {
  assertMatches(Settings, settings, "The settings");
  if (settings.cellSize % settings.terrainSpacing !== 0) {
    throw new Error(
      `terrainSpacing (${settings.terrainSpacing}) must divide cellSize (${settings.cellSize}) exactly`,
    );
  }
  const { north, south } = settings.latitude;
  if (north <= south) {
    throw new Error(`latitude.north (${north}) must be greater than latitude.south (${south})`);
  }
  const { columns, rows } = terrainSize(settings);
  if (columns * rows > 0x4000000) {
    throw new Error(
      `These settings need a terrain map of ${columns} x ${rows} samples, which is too large. ` +
        `Use a smaller size or a larger terrainSpacing.`,
    );
  }
}

/** The size of terrain maps, in samples. */
export function terrainSize(settings: Settings): { columns: number; rows: number } {
  const samplesPerCell = settings.cellSize / settings.terrainSpacing;
  return {
    columns: settings.size.columns * samplesPerCell,
    rows: settings.size.rows * samplesPerCell,
  };
}
