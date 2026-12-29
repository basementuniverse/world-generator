import type { Persons } from "./persons.ts";
import { dateOf } from "./event-log.ts";
import type { Troubles } from "./famine.ts";
import type { Realm, Realms } from "./realms.ts";
import type { System } from "./system.ts";

/** How united a realm is that nothing happens to, under a poor and under a good ruler. */
const USUAL = { least: 0.15, most: 0.5, hungry: 0.15 };
/** Share of the difference from what is usual that goes each year. */
const FADES = 0.018;
/** What a war does to those who win and lose it, if both were as strong. */
const WAR = { won: 0.5, lost: 0.25, capital: 0.25 };
/** How united a realm is that begins by itself, and one whose people fought to be rid of another. */
export const NEW = { free: 0.4, rebels: 0.6 };

/** Lets realms forget what once held them together. */
export function unitySystem(realms: Realms, persons: Persons, troubles: Troubles): System {
  return {
    name: "unity",
    run: (season) => {
      if (season.number !== 0) return;
      for (const realm of realms.living) {
        const { ruler, capital } = realm;
        const skill = persons.isAdult(ruler, dateOf(season)) ? ruler.traits.stewardship : 0;
        const isHungry = troubles.famineAt(capital.cell, season.year) !== undefined;
        const usual =
          USUAL.least + (USUAL.most - USUAL.least) * skill - (isHungry ? USUAL.hungry : 0);
        realm.unity += (usual - realm.unity) * FADES;
      }
    },
  };
}

/** Those who win a war together stay together, above all if the enemy was strong. */
export function shareVictory(won: Realm, lost: Realm): void {
  const worth = Math.min(1.2, Math.max(0.08, lost.strength / Math.max(1, won.strength)));
  won.unity += (1 - won.unity) * WAR.won * worth;
  lost.unity -= lost.unity * WAR.lost;
}

export function loseCapital(realm: Realm): void {
  realm.unity -= realm.unity * WAR.capital;
}

/** A number that goes from one to the other with the unity of a realm. Only great unity makes a great difference. */
export function byUnity({ unity }: Realm, [divided, united]: readonly [number, number]): number {
  return divided + (united - divided) * unity * unity;
}
