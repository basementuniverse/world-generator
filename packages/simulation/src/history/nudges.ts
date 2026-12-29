import type { Nudge, Ruleset } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import type { Realm, Realms } from "./realms.ts";
import type { Relations } from "./relations.ts";
import type { System } from "./system.ts";

type Subject = Nudge["effect"]["on"];

/** Rules that push the simulation back when it has been stuck for a long time. */
export interface Nudges extends System {
  /**
   * Whether something happens, with the nudges without which it would not have. It always takes one
   * random number, so a nudge changes nothing before it matters.
   */
  chance: (
    random: Random,
    probability: number,
    on: Subject,
    realm: Realm,
  ) => { nudges: string[] } | undefined;
}

export function nudgeSystem(
  { nudges }: Ruleset,
  realms: Realms,
  relations: Pick<Relations, "allWars">,
): Nudges {
  const rules = nudges.filter(({ off }) => !off);
  /** The year since which the condition of each has been met. */
  const since = new Map<Nudge, number>();
  let active: Nudge[] = [];
  let largest: Realm | undefined;
  let wars = 0;

  const measure = (): Record<Nudge["when"]["measure"], number> => {
    const { living } = realms;
    const all = living.reduce((sum, { strength }) => sum + strength, 0);
    [largest] = [...living].sort((a, b) => b.strength - a.strength);
    const begun = relations.allWars.length - wars;
    wars = relations.allWars.length;
    return {
      "largest-share": all > 0 ? (largest!.strength / all) * 100 : 0,
      realms: living.length,
      wars: begun,
    };
  };

  return {
    name: "nudges",
    run: ({ number, year }) => {
      if (number !== 0) return;
      const now = measure();
      active = rules.filter((rule) => {
        const { measure, above = -Infinity, below = Infinity, years } = rule.when;
        if (now[measure] <= above || now[measure] >= below) {
          since.delete(rule);
          return false;
        }
        if (!since.has(rule)) since.set(rule, year);
        return year - since.get(rule)! >= years;
      });
    },
    chance: (random, probability, on, realm) => {
      const luck = random.float();
      if (luck < probability) return { nudges: [] };
      const pushing = active.filter(
        ({ effect }) => effect.on === on && (on === "war" || realm === largest),
      );
      const times = pushing.reduce((product, { effect }) => product * effect.times, 1);
      return luck < probability * times ? { nudges: pushing.map(({ id }) => id) } : undefined;
    },
  };
}
