import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { expect, test } from "vitest";
import { formatSchema } from "../../../scripts/format-schema.ts";
import { createStoredBundle } from "../../../scripts/stored-world.ts";
import { publishedSchemas } from "../src/index.ts";

const read = (name: string) =>
  readFileSync(new URL(`../../../schemas/${name}`, import.meta.url), "utf8");

test("the published schemas are up to date (if not, run `npm run schemas`)", () => {
  for (const [name, schema] of Object.entries(publishedSchemas)) {
    expect(read(name), name).toBe(formatSchema(schema));
  }
});

test("another program can check a bundle with the published schemas", () => {
  const bundle = createStoredBundle();
  const ajv = new Ajv2020();
  for (const name of ["manifest", "ruleset"]) {
    const validate = ajv.compile(JSON.parse(read(`${name}.schema.json`)));
    const file = JSON.parse(new TextDecoder().decode(bundle.get(`${name}.json`)));
    expect(validate(file), JSON.stringify(validate.errors)).toBe(true);
    expect(validate({ ...file, [Object.keys(file)[0]!]: false })).toBe(false);
  }
});
