#!/usr/bin/env node
import { run } from "./commands.ts";

try {
  process.exitCode = await run(process.argv.slice(2), console.log);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 2;
}
