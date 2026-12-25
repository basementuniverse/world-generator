import type { TSchema } from "typebox";
import { formatJson } from "../packages/simulation/src/index.ts";

export function formatSchema(schema: TSchema): string {
  return formatJson({ $schema: "https://json-schema.org/draft/2020-12/schema", ...schema });
}
