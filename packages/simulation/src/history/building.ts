import type { Building, Ruleset } from "@world-generator/schemas";
import type { Random } from "../basics/random.ts";
import type { Season } from "./calendar.ts";
import { dateOf, type EventLog } from "./event-log.ts";
import type { Forests } from "./forests.ts";
import type { HistoryMap } from "./history-map.ts";
import type { Skills } from "./knowledge.ts";
import type { Network } from "./network.ts";
import type { System } from "./system.ts";
import { sizeOf, type Town, type Towns } from "./towns.ts";

/** Chance of building something each year, once a settlement can. */
const CHANCE = 0.15;
/** How likely a material that has to be bought is chosen, compared with plenty of a local one. */
const BOUGHT = 0.8;
/** Farthest that people bring a material from the land around them, in km of easy travel. */
const LOCAL = 25;

interface Material {
  id: string;
  /** Who supplied it, if it was bought. */
  from?: Town;
  weight: number;
}

/** Lets a settlement build something for a reason of its own. */
export interface Builder {
  /** Finds what it can be made of. The result builds it. There is none if that cannot be done. */
  prepare: (town: Town, kind: string) => ((season: Season, causes: string[]) => void) | undefined;
}

/** Lets settlements build things, and records what they are made of and where it came from. */
export function buildingSystem(
  map: HistoryMap,
  { buildings, resources, styles }: Ruleset,
  towns: Towns,
  skills: Skills,
  forests: Pick<Forests, "coverOf">,
  network: Network,
  log: EventLog,
  random: Random,
): System & Builder {
  const covers = resources.filter(({ id }) => map.covers.has(id));
  const isReady = ({ when, special }: Building, town: Town) => {
    const { trade, record } = town;
    const { people = 0, loads = 0, shipped = 0, mining = 0, roads = 0 } = when;
    if (special || sizeOf(town) < people || trade.loads < loads) return false;
    if (trade.shipped < shipped || trade.mining < mining) return false;
    return (
      roads === 0 || network.roads.meetingAt(network.roads.pointAt(record.x, record.y)) >= roads
    );
  };

  /** Everything with the right use that is nearby or can be bought. */
  const findMaterials = (use: string, town: Town, local: ReadonlyMap<string, number>) =>
    resources.flatMap((resource): Material[] => {
      const { id, uses } = resource;
      const skill = skills.canUse(resource, town.cell);
      if (!uses.includes(use) || skill === 0) return [];
      const found: Material[] = [];
      const share = local.get(id) ?? 0;
      if (share > 0) found.push({ id, weight: share * skill });
      const partners = [...(town.trade.bought.get(id) ?? [])].sort(([, a], [, b]) => b - a);
      if (partners[0]) found.push({ id, from: partners[0][0], weight: BOUGHT * skill });
      return found;
    });

  /** The largest share of a nearby cell that each resource covers, from 0 to 1. */
  const findLocal = () => {
    const local = new Map<Town, Map<string, number>>(towns.living.map((town) => [town, new Map()]));
    towns.market.forEach((town, cell) => {
      const own = town && local.get(town);
      if (!own || towns.effort[cell]! > LOCAL) return;
      for (const resource of covers) {
        const { id } = resource;
        own.set(id, Math.max(own.get(id) ?? 0, forests.coverOf(resource, cell)));
      }
    });
    return local;
  };

  type Local = ReturnType<typeof findLocal>;
  const prepare = (town: Town, building: Building, local: Local) => {
    const { record } = town;
    const materials = findMaterials(building.material, town, local.get(town)!);
    if (materials.length === 0) return undefined;
    return (season: Season, causes: string[] = []) => {
      const style = styles.find(({ id }) => id === town.culture.record.style)!;
      const { id: material, from } = random.pickWeighted(
        materials,
        ({ id, weight }) => weight * (style.materials[id] ?? 1),
      );
      const religion = building.sacred && town.religion.id;
      const event = log.add({
        type: "construction",
        date: dateOf(season),
        place: { x: record.x, y: record.y, region: record.region, settlement: town.id },
        participants: [
          { id: town.id, role: "settlement" },
          ...(from ? [{ id: from.id, role: "supplier" }] : []),
          ...(religion ? [{ id: religion, role: "religion" }] : []),
        ],
        causes,
        outcome: { built: building.id, material, style: style.id },
        significance: 0.05 + sizeOf(town) / 8000,
      });
      record.buildings.push({
        kind: building.id,
        built: event.date,
        construction: event.id,
        style: style.id,
        material,
        ...(religion && { religion }),
        ...(from && { from: from.id }),
      });
    };
  };

  return {
    name: "buildings",
    prepare: (town, kind) => {
      const building = buildings.find(({ id }) => id === kind)!;
      if (town.record.buildings.some((own) => own.kind === kind)) return undefined;
      return prepare(town, building, findLocal());
    },
    run: (season) => {
      // Building happens in summer.
      if (season.number !== 1) return;
      let local: Map<Town, Map<string, number>> | undefined;
      for (const town of towns.living) {
        for (const building of buildings) {
          const { record } = town;
          if (record.buildings.some(({ kind }) => kind === building.id)) continue;
          if (!isReady(building, town) || !random.chance(CHANCE)) continue;
          local ??= findLocal();
          const build = prepare(town, building, local);
          if (!build) continue;
          build(season);
          // One at a time.
          break;
        }
      }
    },
  };
}
