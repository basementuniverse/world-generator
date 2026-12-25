// Writes the published JSON Schemas from the TypeScript definitions.
import { mkdir, writeFile } from "node:fs/promises";
import { publishedSchemas } from "../packages/schemas/src/index.ts";
import { formatSchema } from "./format-schema.ts";

const folder = new URL("../schemas/", import.meta.url);
await mkdir(folder, { recursive: true });
for (const [name, schema] of Object.entries(publishedSchemas)) {
  await writeFile(new URL(name, folder), formatSchema(schema));
}
