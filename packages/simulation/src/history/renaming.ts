import type { Random } from "../basics/random.ts";
import type { Season } from "./calendar.ts";
import type { Culture, Cultures } from "./cultures.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { System } from "./system.ts";
import { sizeOf, type Town, type Towns } from "./towns.ts";

/** Chance that those who took up new ways, or whose new rulers have other ways, get a new name. */
const CHANCE = { culture: 0.45, rulers: 0.3 };
/** How likely it is for rulers whose language comes from the same one, so that they understand the name. */
const FAMILIAR = 0.3;

/**
 * Gives settlements new names, once each time that strangers have come to rule them or that their people
 * have taken up the ways of strangers. Most keep the name that the earlier inhabitants gave them. What
 * the names are is decided once the history is over.
 */
export function renamingSystem(
  cultures: Cultures,
  towns: Towns,
  log: EventLog,
  random: Random,
): System {
  /** Whose language the name of a settlement is in, if it is not that of its founders. */
  const named = new Map<Town, Culture>();
  const byId = new Map<string, Culture>();
  return {
    name: "renaming",
    run: (season: Season) => {
      // At the end of the year, after settlements have taken up new ways.
      if (season.number !== 3) return;
      for (const culture of cultures.all) byId.set(culture.id, culture);
      const date = dateOf(season);
      for (const town of towns.living) {
        const { x, y, region, owners, cultures: ways } = town.record;
        const before = named.get(town) ?? byId.get(ways[0]!.culture)!;
        const latest = { culture: ways.at(-1)!, rulers: owners.at(-1)! };
        const { realm } = town;
        const options = [
          { reason: "culture" as const, culture: town.culture },
          ...(realm ? [{ reason: "rulers" as const, culture: realm.capital.culture }] : []),
        ];
        for (const { reason, culture } of options) {
          const { from, event: cause } = latest[reason];
          if (from.year !== date.year || cause === town.record.founding) continue;
          if (culture === before) continue;
          const isFamiliar = culture.record.root === before.record.root;
          // Among themselves, they only say the old name in their own way.
          if (isFamiliar && reason === "culture") continue;
          // Those who care for glory leave their own names behind them.
          const { glory } = culture.record.values;
          const chance = CHANCE[reason] * (0.5 + glory) * (isFamiliar ? FAMILIAR : 1);
          if (!random.chance(chance)) continue;
          log.add({
            type: "renaming",
            date,
            place: { x, y, region, settlement: town.id },
            participants: [
              { id: town.id, role: "settlement" },
              { id: culture.id, role: "culture" },
              ...(reason === "rulers" ? [{ id: realm!.id, role: "realm" }] : []),
            ],
            peoples: [culture.record.people],
            causes: [cause],
            outcome: { reason },
            significance: 0.2 + sizeOf(town) / 5000,
          });
          named.set(town, culture);
          break;
        }
      }
    },
  };
}
