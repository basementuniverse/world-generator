import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { createId, formatJson, formatJsonLine, formatNdjson, sha256Hex } from "../src/index.ts";

test("hashes match Node's own version", () => {
  for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 7) % 256);
    expect(sha256Hex(bytes)).toBe(createHash("sha256").update(bytes).digest("hex"));
  }
  expect(sha256Hex("Ærøskøbing 🏰")).toBe(
    createHash("sha256").update("Ærøskøbing 🏰").digest("hex"),
  );
});

test("JSON has sorted keys and a fixed layout", () => {
  const value = { b: [1, { d: null, c: "é" }], a: -0, 10: true, 9: [], e: {}, missing: undefined };
  expect(formatJson(value)).toBe(
    '{\n  "10": true,\n  "9": [],\n  "a": 0,\n  "b": [\n    1,\n    {\n      "c": "é",\n      "d": null\n    }\n  ],\n  "e": {}\n}\n',
  );
  expect(formatJsonLine(value)).toBe('{"10":true,"9":[],"a":0,"b":[1,{"c":"é","d":null}],"e":{}}');
  expect(JSON.parse(formatJson(value))).toEqual(JSON.parse(JSON.stringify(value)));
  expect(formatNdjson([{ a: 1 }, 2])).toBe('{"a":1}\n2\n');
});

test("values that JSON would change are errors that say where they are", () => {
  expect(() => formatJson({ a: [NaN] })).toThrow("$.a[0]");
  expect(() => formatJson({ a: Infinity })).toThrow("$.a");
  expect(() => formatJson([undefined])).toThrow("$[0]");
  expect(() => formatJson(new Map())).toThrow("plain object");
});

test("ids depend only on what the thing is", () => {
  const id = createId("settlement", "world-1", { event: "event-1" });
  expect(id).toMatch(/^settlement-[0-9a-z]{11}$/);
  expect(createId("settlement", "world-1", { event: "event-1" })).toBe(id);
  expect(createId("settlement", "world-1", { event: "event-2" })).not.toBe(id);
  expect(createId("realm", "world-1", { event: "event-1" }).split("-")[1]).not.toBe(
    id.split("-")[1],
  );
  expect(createId("a", "bc")).not.toBe(createId("a", "b", "c"));
  expect(() => createId("Town", 1)).toThrow();
  expect(() => createId("town")).toThrow();
});
