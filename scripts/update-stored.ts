// Updates the stored results after an intended change to generated worlds.
import { mkdir, writeFile } from "node:fs/promises";
import { createStoredBundle } from "./stored-world.ts";

const folder = new URL("../tests/stored/", import.meta.url);
await mkdir(folder, { recursive: true });
await writeFile(
  new URL("small-world.manifest.json", folder),
  createStoredBundle().get("manifest.json")!,
);
