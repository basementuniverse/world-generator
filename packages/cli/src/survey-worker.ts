// Makes one world after another, away from the others.
import { parentPort } from "node:worker_threads";
import type { Settings } from "@world-generator/schemas";
import {
  generateWorld,
  measureWorld,
  NotEnoughLandError,
  validateBundle,
  type WorldMeasures,
} from "@world-generator/simulation";

export interface SurveyTask {
  settings: Settings;
  ruleset: unknown;
}

export type SurveyResult = { seed: string; seconds: number } & (
  | { measures: WorldMeasures }
  /** It has too little land for its peoples, or something is wrong. */
  | { unusable: string }
  | { error: string }
);

parentPort!.on("message", ({ settings, ruleset }: SurveyTask) => {
  parentPort!.postMessage(survey(settings, ruleset));
});

function survey(settings: Settings, ruleset: unknown): SurveyResult {
  const { seed } = settings;
  const start = performance.now();
  const secondsSince = () => Math.round((performance.now() - start) / 100) / 10;
  try {
    const bundle = generateWorld(settings, ruleset);
    const seconds = secondsSince();
    const { manifest, problems } = validateBundle(bundle);
    if (!manifest || problems.length > 0) {
      const [first] = problems;
      return { seed, seconds, error: `${first?.path} ${first?.message}` };
    }
    return { seed, seconds, measures: measureWorld(bundle, manifest) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      seed,
      seconds: secondsSince(),
      ...(error instanceof NotEnoughLandError ? { unusable: message } : { error: message }),
    };
  }
}
