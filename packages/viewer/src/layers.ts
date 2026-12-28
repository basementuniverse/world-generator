import {
  type Area,
  type Deposit,
  type GridInfo,
  type Place,
  placeKinds,
  type Ruleset,
} from "@world-generator/schemas";
import { countGood, GOOD_LAND, type GridValues } from "@world-generator/simulation";

export interface Grid {
  info: GridInfo;
  values: GridValues;
}

/** The maps in a bundle, by layer name. */
export type Grids = ReadonlyMap<string, Grid>;

export interface World {
  grids: Grids;
  ruleset: Ruleset | undefined;
  deposits: readonly Deposit[];
  areas: readonly Area[];
  places: readonly Place[];
  /** The names of the realms, in the order of their numbers on the map. */
  realms: readonly string[];
  /** The same for the cultures. */
  cultures: readonly string[];
  religions: readonly string[];
}

export type Legend = readonly { colour: string; label: string }[];

export interface Layer {
  id: string;
  label: string;
  /** The heading that it is listed under. */
  group: "History" | "Knowledge" | "Land" | "Geography" | "Climate" | "Resources" | "Peoples";
  /** Whether it shows one year of the history. */
  changes?: boolean;
  /** Names of the maps it needs. It is offered only for worlds that have them all. */
  needs: readonly string[];
  legend: Legend | ((world: World) => Legend);
  paint(world: World): HTMLCanvasElement;
}

type Colour = readonly [number, number, number];
type Stops = readonly (readonly [number, Colour])[];

/** Colours by height in metres. Heights between two stops blend them. */
const sea: Stops = [
  [-4000, [22, 48, 82]],
  [-1000, [44, 88, 130]],
  [-150, [84, 138, 172]],
  [0, [140, 184, 200]],
];
const land: Stops = [
  [0, [132, 158, 104]],
  [400, [168, 178, 122]],
  [1200, [186, 164, 118]],
  [2400, [146, 122, 102]],
  [3600, [240, 238, 234]],
];

const LOWEST = -5000;
const HIGHEST = 5000;
/** The colour for each metre of height, so that drawing millions of samples is quick. */
const blended = createTable((metres) => blend(metres < 0 ? sea : land, metres));

const bands: readonly { from: number; label: string; colour: Colour }[] = [
  { from: LOWEST, label: "Deep sea", colour: [34, 68, 106] },
  { from: -200, label: "Shallow sea, to 200 m", colour: [118, 166, 190] },
  { from: 0, label: "0 to 200 m", colour: [96, 140, 92] },
  { from: 200, label: "200 to 500 m", colour: [160, 180, 112] },
  { from: 500, label: "500 to 1,000 m", colour: [222, 204, 132] },
  { from: 1000, label: "1,000 to 2,000 m", colour: [200, 146, 92] },
  { from: 2000, label: "2,000 to 3,000 m", colour: [146, 92, 72] },
  { from: 3000, label: "Above 3,000 m", colour: [244, 242, 238] },
];
const banded = createTable((metres) => bands.findLast(({ from }) => metres >= from)!.colour);

const SEA_FADE: Colour = [206, 214, 220];

/** Colours by tenths of a degree. */
const temperatures: Stops = [
  [-200, [92, 74, 142]],
  [-100, [76, 114, 176]],
  [0, [150, 194, 218]],
  [80, [214, 228, 190]],
  [160, [244, 208, 122]],
  [240, [220, 124, 70]],
  [300, [158, 46, 46]],
];
/** Colours by millimetres a year. */
const rainfalls: Stops = [
  [0, [226, 200, 146]],
  [250, [238, 226, 176]],
  [500, [198, 214, 150]],
  [1000, [116, 178, 130]],
  [2000, [44, 122, 142]],
  [3500, [36, 58, 112]],
];

/** Colours by how well crops grow. */
const soils: Stops = [
  [0, [214, 205, 190]],
  [20, [222, 205, 146]],
  [50, [160, 180, 84]],
  [100, [42, 104, 48]],
];
const amounts: Stops = [
  [0, [240, 236, 226]],
  [100, [140, 60, 30]],
];

/** Colours by people for each square km. */
const densities: Stops = [
  [0, [240, 236, 226]],
  [0.2, [250, 222, 158]],
  [1, [240, 172, 92]],
  [3, [214, 104, 62]],
  [8, [146, 40, 62]],
  [20, [68, 14, 58]],
];
const hungers: Stops = [
  [0, [236, 234, 224]],
  [5, [240, 190, 120]],
  [15, [206, 84, 50]],
  [40, [90, 14, 20]],
];
const EMPTY: Colour = [240, 236, 226];

/** Where people live, and who they are. */
function populationLayers(ruleset: Ruleset): Layer[] {
  const peoples = ruleset.peoples ?? [];
  const names = peoples.map(({ id }) => `population-${id}`);
  const usual = { group: "History" as const, changes: true, needs: ["height", ...names] };
  if (peoples.length === 0) return [];
  /** People for each square km in every cell, by people. */
  const read = (grids: Grids) => {
    const { info } = grids.get(names[0]!)!;
    const area = (info.spacing * info.spacing) / 1e6;
    return { info, counts: names.map((name) => grids.get(name)!.values), area };
  };
  return [
    {
      ...usual,
      id: "peoples",
      label: "Peoples",
      legend: ({ grids }) =>
        peoples.map(({ id, colour }, p) => ({
          colour,
          label: `${toWords(id)}: ${count(read(grids).counts[p]!)}`,
        })),
      paint: ({ grids }) => {
        const { info, counts, area } = read(grids);
        const colours = peoples.map(({ colour }) => readColour(colour));
        return paintCells(grids, info, (cell) => {
          const total = counts.reduce((sum, values) => sum + values[cell]!, 0) / area;
          if (total === 0) return EMPTY;
          // Even a few people can be seen, and more of them have a stronger colour.
          const strength = 0.25 + 0.75 * Math.min(1, Math.sqrt(total / 8));
          return EMPTY.map((empty, c) => {
            const mixed = counts.reduce(
              (sum, values, p) => sum + (colours[p]![c]! * values[cell]!) / (total * area),
              0,
            );
            return empty + (mixed - empty) * strength;
          }) as unknown as Colour;
        });
      },
    },
    {
      ...usual,
      id: "population",
      label: "Population",
      legend: densities.map(([density, colour]) => ({
        colour: css(colour),
        label: density === 0 ? "Nobody" : `${density} for each square km`,
      })),
      paint: ({ grids }) => {
        const { info, counts, area } = read(grids);
        return paintCells(grids, info, (cell) =>
          blend(densities, counts.reduce((sum, values) => sum + values[cell]!, 0) / area),
        );
      },
    },
    {
      ...usual,
      id: "hunger",
      label: "Hunger",
      needs: [...usual.needs, "hunger"],
      legend: hungers.map(([percent, colour]) => ({
        colour: css(colour),
        label: percent === 0 ? "None" : `${percent}% of food was missing in the last year`,
      })),
      paint: ({ grids }) => {
        const { info, values } = grids.get("hunger")!;
        return paintCells(grids, info, (cell) => blend(hungers, values[cell]!));
      },
    },
  ];
}

const UNRULED: Colour = [233, 229, 218];

/** The colour of a realm, by its number on the map. */
export function realmColour(number: number): Colour {
  return manyColours(number + 2);
}

/** Who holds the land. */
const realmLayer: Layer = {
  id: "realms",
  label: "Realms",
  group: "History",
  changes: true,
  needs: ["height", "control"],
  legend: ({ grids, realms }) => {
    const { info, values } = grids.get("control")!;
    const cells = new Map<number, number>();
    for (const value of values) cells.set(value, (cells.get(value) ?? 0) + 1);
    cells.delete(0);
    const area = (info.spacing * info.spacing) / 1e6;
    return [
      ...[...cells]
        .sort(([, a], [, b]) => b - a)
        .map(([realm, count]) => ({
          colour: css(realmColour(realm)),
          label: `${realms[realm - 1] ?? "Unnamed"}: ${(count * area).toLocaleString("en-GB")} square km`,
        })),
      { colour: css(UNRULED), label: "No realm" },
    ];
  },
  paint: ({ grids }) => {
    const { info, values } = grids.get("control")!;
    return paintCells(grids, info, (cell) => {
      const realm = values[cell]!;
      if (realm === 0) return UNRULED;
      const { columns } = info;
      const isBorder = [cell - 1, cell + 1, cell - columns, cell + columns].some(
        (other) => values[other] !== undefined && values[other] !== 0 && values[other] !== realm,
      );
      const colour = realmColour(realm);
      return isBorder ? (colour.map((value) => value * 0.82) as unknown as Colour) : colour;
    });
  },
};

/** What people can follow, as the maps call it. */
type Followed = "culture" | "religion";

/** The culture or religion that most people in each cell follow, as a number that counts from 1. */
export function findFollowed(
  grids: Grids,
  kind: Followed,
  peoples: readonly string[],
): Uint16Array {
  const all = peoples.map((id) => grids.get(`${kind}-${id}`)!.values);
  const counts = peoples.map((id) => grids.get(`population-${id}`)!.values);
  return Uint16Array.from(all[0] ?? [], (_, cell) => {
    const own = new Map<number, number>();
    all.forEach((values, p) => {
      const line = values[cell]!;
      if (line > 0) own.set(line, (own.get(line) ?? 0) + counts[p]![cell]!);
    });
    return [...own].reduce((best, other) => (other[1] > best[1] ? other : best), [0, 0])[0]!;
  });
}

/** Whose ways people follow, or what they believe. */
function followedLayer(kind: Followed, { peoples = [] }: Partial<Ruleset>): Layer {
  const ids = peoples.map(({ id }) => id);
  return {
    id: `${kind}s`,
    label: kind === "culture" ? "Cultures" : "Religions",
    group: "History",
    changes: true,
    needs: ["height", ...ids.flatMap((id) => [`${kind}-${id}`, `population-${id}`])],
    legend: ({ grids, ...world }) => {
      const people = new Map<number, number>();
      for (const id of ids) {
        const counts = grids.get(`population-${id}`)!.values;
        grids.get(`${kind}-${id}`)!.values.forEach((line, cell) => {
          if (line > 0) people.set(line, (people.get(line) ?? 0) + counts[cell]!);
        });
      }
      return [
        ...[...people]
          .sort(([, a], [, b]) => b - a)
          .map(([line, count]) => ({
            colour: css(realmColour(line)),
            label: `${world[`${kind}s`][line - 1] ?? "Unnamed"}: ${Math.round(count).toLocaleString("en-GB")} outside settlements`,
          })),
        { colour: css(EMPTY), label: "Nobody lives here" },
      ];
    },
    paint: ({ grids }) => {
      const found = findFollowed(grids, kind, ids);
      const { info } = grids.get(`${kind}-${ids[0]!}`)!;
      return paintCells(grids, info, (cell) =>
        found[cell] === 0 ? EMPTY : realmColour(found[cell]!),
      );
    },
  };
}

/** How many of the people in each place know something. */
function knowledgeLayers(ruleset: Ruleset): Layer[] {
  const names = (ruleset.peoples ?? []).map(({ id }) => `population-${id}`);
  return (ruleset.knowledge ?? []).map(({ id, colour }): Layer => {
    const layer = `knowledge-${id}`;
    const full = readColour(colour);
    const shades: Stops = [
      [0, [222, 217, 204]],
      [100, full],
    ];
    return {
      id: layer,
      label: toWords(id),
      group: "Knowledge",
      changes: true,
      needs: ["height", layer, ...names],
      legend: [
        ...[100, 50, 0].map((percent) => ({
          colour: css(blend(shades, percent)),
          label: percent === 0 ? "Nobody knows it" : `${percent}% of people know it`,
        })),
        { colour: css(EMPTY), label: "Nobody lives here" },
      ],
      paint: ({ grids }) => {
        const { info, values } = grids.get(layer)!;
        const counts = names.map((name) => grids.get(name)!.values);
        return paintCells(grids, info, (cell) =>
          counts.some((people) => people[cell]! > 0) ? blend(shades, values[cell]!) : EMPTY,
        );
      },
    };
  });
}

function count(values: GridValues): string {
  let sum = 0;
  for (const value of values) sum += value;
  return Math.round(sum).toLocaleString("en-GB");
}

const forests: Stops = [
  [0, [243, 238, 222]],
  [30, [184, 204, 150]],
  [65, [102, 150, 94]],
  [100, [30, 84, 52]],
];

const harvests: Stops = [
  [40, [140, 81, 10]],
  [75, [223, 194, 125]],
  [100, [245, 243, 236]],
  [125, [128, 205, 193]],
  [160, [1, 102, 94]],
];

/**
 * Takes one year from the maps that were saved again and again. Others stay as they are. Maps of
 * people change gradually between two saved years, and others show the last one.
 */
export function gridsAt(grids: Grids, year: number): Grids {
  return new Map(
    Array.from(grids, ([name, { info, values }]) => {
      if (!info.years) return [name, { info, values }];
      const { years, ...single } = info;
      const cells = info.columns * info.rows;
      const read = (n: number) => values.subarray(n * cells, (n + 1) * cells) as GridValues;
      const last = Math.max(
        0,
        years.findLastIndex((saved) => saved <= year),
      );
      const from = read(last);
      const share = (year - years[last]!) / ((years[last + 1] ?? Infinity) - years[last]!);
      if (!name.startsWith("population-") || share <= 0)
        return [name, { info: single, values: from }];
      const to = read(last + 1);
      const between = Float32Array.from(from, (value, i) => value + (to[i]! - value) * share);
      return [name, { info: single, values: between }];
    }),
  );
}

/** The layers that this world has the maps for. */
export function layersOf(world: World): Layer[] {
  const { ruleset } = world;
  const all = ruleset
    ? [
        realmLayer,
        ...((ruleset.peoples ?? []).length > 0 ? [followedLayer("culture", ruleset)] : []),
        ...((ruleset.religions ?? []).length > 0 ? [followedLayer("religion", ruleset)] : []),
        ...populationLayers(ruleset),
        ...knowledgeLayers(ruleset),
        ...fixedLayers,
        ...rulesetLayers(ruleset, world.deposits),
        ...geographyLayers(world, ruleset),
        ...homeLayers(world, ruleset),
      ]
    : fixedLayers;
  return all.filter(({ needs }) => needs.every((name) => world.grids.has(name)));
}

/** Where each people could live, which is known before any of them arrive. */
function homeLayers({ grids }: World, { peoples = [] }: Partial<Ruleset>): Layer[] {
  return peoples.map(({ id, colour, home }) => {
    const none: Colour = [240, 236, 226];
    const best = readColour(colour);
    const between = (share: number) =>
      blend(
        [
          [0, none],
          [1, best],
        ],
        share,
      );
    const stops: Stops = [
      [0, none],
      // A clear step shows where good land begins.
      [GOOD_LAND - 1, between(0.3)],
      [GOOD_LAND, between(0.65)],
      [100, best],
    ];
    const good = countGood(grids.get(`home-${id}`)?.values ?? []);
    return {
      id: `home-${id}`,
      group: "Peoples",
      label: `Land for ${toWords(id).toLowerCase()}`,
      needs: ["height", `home-${id}`],
      legend: [
        { colour: css(none), label: "They cannot live here" },
        { colour: css(between(0.3)), label: "Poor land" },
        { colour: css(best), label: `Good land: ${good} cells (they need ${home.least})` },
      ],
      paint: ({ grids }) => paintScale(grids, `home-${id}`, stops),
    };
  });
}

const placeColours: Record<Place["kind"], string> = {
  harbour: "#1f5fa8",
  "river-mouth": "#35b0c9",
  confluence: "#7b56c4",
  ford: "#d98c1f",
  pass: "#b3262e",
  hill: "#33752f",
};

function geographyLayers({ areas, places }: World, ruleset: Ruleset): Layer[] {
  const count = (list: readonly { kind: string }[], kind: string) =>
    list.filter((item) => item.kind === kind).length;
  // A stretch of land takes the colour of the first biome that can be part of it.
  const colours = new Map([["mountain-range", "#8a6a55"]]);
  for (const { area, colour } of ruleset.biomes) {
    if (area !== undefined && !colours.has(area)) colours.set(area, colour);
  }
  const natural = areas.filter(({ kind }) => colours.has(kind));
  const basins = areas.filter(({ kind }) => kind === "river-basin");
  const basinColour = new Map(basins.map(({ id }, i) => [id, css(manyColours(i))]));
  const usual = { group: "Geography" as const, needs: ["height", "region", "landmass"] };
  return [
    {
      ...usual,
      id: "regions",
      label: "Regions and seas",
      legend: ["continent", "island", "region", "sea"].map((kind) => ({
        colour: css(kind === "sea" ? seaColour(1) : manyColours(kind.length)),
        label: `${toWords(kind)}s: ${count(areas, kind)}`,
      })),
      paint: ({ grids }) => paintRegions(grids),
    },
    {
      ...usual,
      id: "natural",
      label: "Mountains, forests and similar",
      legend: [...colours].map(([kind, colour]) => ({
        colour,
        label: `${toWords(kind)} (${count(areas, kind)})`,
      })),
      paint: ({ grids }) =>
        paintAreas(grids.get("height")!, natural, ({ kind }) => colours.get(kind)!),
    },
    {
      ...usual,
      id: "basins",
      label: "River basins",
      legend: [],
      paint: ({ grids }) =>
        paintAreas(grids.get("height")!, basins, ({ id }) => basinColour.get(id)!),
    },
    {
      ...usual,
      id: "places",
      label: "Useful places",
      legend: placeKinds.map((kind) => ({
        colour: placeColours[kind],
        label: `${toWords(kind)} (${count(places, kind)})`,
      })),
      paint: ({ grids }) =>
        paintDots(
          grids.get("height")!,
          places.map(({ x, y, kind, value }) => ({
            x,
            y,
            colour: placeColours[kind],
            size: 0.4 + value * 0.6,
          })),
        ),
    },
  ];
}

function rulesetLayers(ruleset: Ruleset, deposits: readonly Deposit[]): Layer[] {
  const kinds = (
    layer: string,
    label: string,
    items: readonly { id: string; colour: string }[],
  ) => ({
    id: layer,
    group: "Land" as const,
    label,
    needs: [layer],
    legend: items.map(({ id, colour }) => ({ colour, label: toWords(id) })),
    paint: ({ grids }: World) => paintKinds(grids, layer, items),
  });
  const mined = ruleset.resources.filter(({ kind }) => kind === "deposit");
  return [
    kinds("biome", "Biomes", ruleset.biomes),
    kinds("rock", "Rock", ruleset.rocks),
    {
      id: "deposits",
      group: "Resources",
      label: "Deposits",
      needs: ["height"],
      legend: mined.map(({ id, colour }) => ({
        colour,
        label: `${toWords(id)} (${deposits.filter(({ resource }) => resource === id).length})`,
      })),
      paint: ({ grids }) =>
        paintDots(
          grids.get("height")!,
          deposits.map(({ resource, x, y, amount }) => ({
            x,
            y,
            colour: mined.find(({ id }) => id === resource)?.colour ?? "#000000",
            size: 0.55 + Math.sqrt(amount) * 0.45,
          })),
        ),
    },
    ...ruleset.resources
      .filter(({ kind }) => kind === "cover")
      .map(({ id, uses }): Layer => ({
        id: `resource-${id}`,
        group: "Resources",
        label: toWords(id),
        needs: ["height", `resource-${id}`],
        legend: [
          { colour: css(blend(amounts, 0)), label: "None" },
          { colour: css(blend(amounts, 100)), label: `Plenty. Used for ${uses.join(", ")}` },
        ],
        paint: ({ grids }) => paintScale(grids, `resource-${id}`, amounts, true),
      })),
  ];
}

/** Turns a name in a ruleset, such as `boreal-forest`, into words. */
export function toWords(name: string): string {
  const words = name.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const fixedLayers: readonly Layer[] = [
  {
    id: "harvest",
    group: "History",
    label: "Harvests",
    changes: true,
    needs: ["height", "harvest"],
    legend: harvests.map(([percent, colour]) => ({
      colour: css(colour),
      label: percent === 100 ? "Usual harvest" : `${percent}% of the usual harvest`,
    })),
    paint: ({ grids }) => {
      const { info, values } = grids.get("harvest")!;
      return paintCells(grids, info, (cell) => blend(harvests, values[cell]!));
    },
  },
  {
    id: "forest",
    group: "History",
    label: "Forests",
    changes: true,
    needs: ["height", "forest"],
    legend: [0, 30, 65, 100].map((percent) => ({
      colour: css(blend(forests, percent)),
      label: percent === 0 ? "No trees" : `${percent}% under trees`,
    })),
    paint: ({ grids }) => {
      const { info, values } = grids.get("forest")!;
      return paintCells(grids, info, (cell) => blend(forests, values[cell]!));
    },
  },
  {
    id: "terrain",
    group: "Land",
    label: "Terrain",
    needs: ["height"],
    legend: [
      { colour: css(blend(sea, -3000)), label: "Deep sea" },
      { colour: css(blend(sea, -100)), label: "Shallow sea" },
      { colour: css(blend(land, 100)), label: "Low land" },
      { colour: css(blend(land, 1200)), label: "High land" },
      { colour: css(blend(land, 2400)), label: "Mountains" },
      { colour: css(blend(land, 3600)), label: "Highest peaks" },
    ],
    paint: ({ grids }) => paintHeight(grids.get("height")!, blended, true),
  },
  {
    id: "height",
    group: "Land",
    label: "Height bands",
    needs: ["height"],
    legend: bands.map(({ colour, label }) => ({ colour: css(colour), label })),
    paint: ({ grids }) => paintHeight(grids.get("height")!, banded, false),
  },
  {
    id: "soil",
    group: "Land",
    label: "Soil",
    needs: ["height", "soil"],
    legend: [
      { colour: css(blend(soils, 0)), label: "Nothing grows" },
      { colour: css(blend(soils, 20)), label: "Poor" },
      { colour: css(blend(soils, 50)), label: "Fair" },
      { colour: css(blend(soils, 100)), label: "Rich" },
    ],
    paint: ({ grids }) => paintScale(grids, "soil", soils),
  },
  {
    id: "temperature",
    group: "Climate",
    label: "Temperature",
    needs: ["height", "temperature"],
    legend: [-20, -10, 0, 8, 16, 24, 30].map((degrees) => ({
      colour: css(blend(temperatures, degrees * 10)),
      label: `${degrees} °C`.replace("-", "−"),
    })),
    paint: ({ grids }) => paintScale(grids, "temperature", temperatures),
  },
  {
    id: "rainfall",
    group: "Climate",
    label: "Rainfall",
    needs: ["height", "rainfall"],
    legend: rainfalls.map(([mm, colour]) => ({
      colour: css(colour),
      label: `${mm.toLocaleString("en-GB")} mm a year`,
    })),
    paint: ({ grids }) => paintScale(grids, "rainfall", rainfalls),
  },
  {
    id: "wind",
    group: "Climate",
    label: "Wind",
    needs: ["height", "wind-east", "wind-south"],
    legend: [],
    paint: ({ grids }) => paintWind(grids),
  },
];

/** Colours a height map. With `shaded`, land is lit from the north-west. */
function paintHeight(
  { info, values }: Grid,
  colours: Uint8Array,
  shaded: boolean,
): HTMLCanvasElement {
  const { columns, rows, spacing } = info;
  const image = new ImageData(columns, rows);
  for (let row = 0; row < rows; row++) {
    const below = Math.min(row + 1, rows - 1) * columns;
    for (let column = 0; column < columns; column++) {
      const i = row * columns + column;
      const value = values[i]!;
      let light = 1;
      if (shaded && value >= 0) {
        const rise = values[below + Math.min(column + 1, columns - 1)]! - value;
        light += Math.max(-0.4, Math.min(0.4, (rise / spacing) * 4));
      }
      const metres = Math.floor(Math.max(LOWEST, Math.min(HIGHEST, value))) - LOWEST;
      for (let c = 0; c < 3; c++) image.data[i * 4 + c] = colours[metres * 3 + c]! * light;
      image.data[i * 4 + 3] = 255;
    }
  }
  return toCanvas(image);
}

/** Colours a map with evenly spaced steps between its stops. The sea is faded, so coasts are clear. */
function paintScale(
  grids: Grids,
  name: string,
  stops: Stops,
  /** Whether to show values at sea as strongly as on land, unless there is nothing there. */
  showSea = false,
): HTMLCanvasElement {
  const { info, values } = grids.get(name)!;
  const { info: terrain, values: height } = grids.get("height")!;
  const lowest = stops[0]![0];
  const size = (stops[stops.length - 1]![0] - lowest) / 255;
  const colours = Array.from({ length: 256 }, (_, i) => blend(stops, lowest + i * size));
  const image = new ImageData(terrain.columns, terrain.rows);
  // Some maps have one value for many samples of terrain.
  const each = info.spacing / terrain.spacing;
  for (let i = 0; i < height.length; i++) {
    const row = Math.floor(Math.floor(i / terrain.columns) / each);
    const value = values[row * info.columns + Math.floor((i % terrain.columns) / each)]!;
    const at = Math.round((value - lowest) / size);
    const colour = colours[Math.max(0, Math.min(255, at))]!;
    const isFaded = height[i]! < 0 && !(showSea && value > 0);
    for (let c = 0; c < 3; c++) {
      image.data[i * 4 + c] = isFaded ? colour[c]! * 0.3 + SEA_FADE[c]! * 0.7 : colour[c]!;
    }
    image.data[i * 4 + 3] = 255;
  }
  return toCanvas(image);
}

/** The sea, and light and shade for the land, to draw over history cells. Made once for each world. */
const covers = new WeakMap<GridValues, HTMLCanvasElement>();

function coverOf({ info, values }: Grid): HTMLCanvasElement {
  let cover = covers.get(values);
  if (cover) return cover;
  const { columns, rows, spacing } = info;
  const image = new ImageData(columns, rows);
  for (let i = 0; i < values.length; i++) {
    const height = values[i]!;
    if (height < 0) {
      const colour = blend(sea, height);
      for (let c = 0; c < 3; c++) image.data[i * 4 + c] = colour[c]! * 0.6 + SEA_FADE[c]! * 0.4;
      image.data[i * 4 + 3] = 255;
      continue;
    }
    // The edge of the map is always sea, so land has a sample to its south-east.
    const rise = ((values[i + columns + 1]! - height) / spacing) * 4;
    const light = rise > 0 ? 255 : 0;
    for (let c = 0; c < 3; c++) image.data[i * 4 + c] = light;
    image.data[i * 4 + 3] = Math.min(0.35, Math.abs(rise)) * 255;
  }
  cover = toCanvas(image);
  covers.set(values, cover);
  return cover;
}

/** Colours the land by history cell. It is quick enough to show one year after another. */
function paintCells(
  grids: Grids,
  { columns, rows }: GridInfo,
  colourOf: (cell: number) => Colour,
): HTMLCanvasElement {
  const image = new ImageData(columns, rows);
  for (let cell = 0; cell < columns * rows; cell++) {
    image.data.set(colourOf(cell), cell * 4);
    image.data[cell * 4 + 3] = 255;
  }
  const cover = coverOf(grids.get("height")!);
  const canvas = document.createElement("canvas");
  canvas.width = cover.width;
  canvas.height = cover.height;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingEnabled = false;
  context.drawImage(toCanvas(image), 0, 0, canvas.width, canvas.height);
  context.drawImage(cover, 0, 0);
  return canvas;
}

/** Reads a colour such as `#4a7c3f`. */
function readColour(colour: string): Colour {
  return [1, 3, 5].map((start) =>
    parseInt(colour.slice(start, start + 2), 16),
  ) as unknown as Colour;
}

/** Colours a map of kinds, such as biomes, with the colours in the ruleset. */
function paintKinds(
  grids: Grids,
  name: string,
  items: readonly { id: string; colour: string }[],
): HTMLCanvasElement {
  const { info, values } = grids.get(name)!;
  const height = grids.get("height")!.values;
  const colours = info.names!.map((name) => {
    const colour = items.find(({ id }) => id === name)?.colour ?? "#000000";
    return readColour(colour);
  });
  const image = new ImageData(info.columns, info.rows);
  for (let i = 0; i < values.length; i++) {
    const colour = colours[values[i]!]!;
    // The sea has biomes of its own, but the rock below it is only a background.
    const isFaded = height[i]! < 0 && name !== "biome";
    for (let c = 0; c < 3; c++) {
      image.data[i * 4 + c] = isFaded ? colour[c]! * 0.3 + SEA_FADE[c]! * 0.7 : colour[c]!;
    }
    image.data[i * 4 + 3] = 255;
  }
  return toCanvas(image);
}

/** A pale map of the terrain, to draw other things on. */
function paintBackground(height: Grid): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = paintHeight(height, blended, true);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "rgb(255 255 255 / 40%)";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return [canvas, context];
}

interface Dot {
  x: number;
  y: number;
  colour: string;
  /** How large to draw it, where 1 is usual. */
  size: number;
}

/** Draws a dot at each position, over the terrain. */
function paintDots(height: Grid, dots: readonly Dot[]): HTMLCanvasElement {
  const [canvas, context] = paintBackground(height);
  const unit = Math.max(canvas.width, canvas.height) / 1000;
  const { spacing } = height.info;
  context.lineWidth = unit * 1.5;
  context.strokeStyle = "white";
  for (const { x, y, colour, size } of dots) {
    context.fillStyle = colour;
    context.beginPath();
    context.arc(x / spacing, y / spacing, unit * 8 * size, 0, 2 * Math.PI);
    context.fill();
    context.stroke();
  }
  return canvas;
}

/** Fills the outlines of areas, over the terrain. */
function paintAreas(
  height: Grid,
  areas: readonly Area[],
  colourOf: (area: Area) => string,
): HTMLCanvasElement {
  const [canvas, context] = paintBackground(height);
  const { spacing } = height.info;
  context.scale(1 / spacing, 1 / spacing);
  context.lineWidth = (Math.max(canvas.width, canvas.height) / 500) * spacing;
  context.lineJoin = "round";
  for (const area of areas) {
    const path = new Path2D();
    for (const ring of area.outline) {
      ring.forEach(({ x, y }, i) => (i === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
      path.closePath();
    }
    context.fillStyle = context.strokeStyle = colourOf(area);
    context.globalAlpha = 0.6;
    context.fill(path, "evenodd");
    context.globalAlpha = 1;
    context.stroke(path);
  }
  return canvas;
}

/** Gives every region and sea a colour, with a line where they meet. */
function paintRegions(grids: Grids): HTMLCanvasElement {
  const { info, values: region } = grids.get("region")!;
  const landmass = grids.get("landmass")!.values;
  const { columns, rows } = info;
  const image = new ImageData(columns, rows);
  const colours = new Map<number, Colour>();
  for (let i = 0; i < region.length; i++) {
    const isSea = region[i] === 0;
    const own = isSea ? landmass[i]! : region[i]!;
    let colour = colours.get(own);
    if (!colour) colours.set(own, (colour = isSea ? seaColour(own) : manyColours(own)));
    // Coastlines need no line, because the colours of land and sea differ enough.
    const isBorder = [i % columns < columns - 1 ? i + 1 : i, i + columns].some((next) => {
      if (next >= region.length || (region[next] === 0) !== isSea) return false;
      return (isSea ? landmass[next] : region[next]) !== own;
    });
    for (let c = 0; c < 3; c++) image.data[i * 4 + c] = colour[c]! * (isBorder ? 0.6 : 1);
    image.data[i * 4 + 3] = 255;
  }
  return toCanvas(image);
}

/** Gives numbers that are close together very different colours. */
function manyColours(number: number): Colour {
  const turn = (number * 0.618034) % 1;
  const light = 0.8 + ((number * 7) % 5) * 0.045;
  return [0, 1 / 3, 2 / 3].map(
    (shift) => (185 + 55 * Math.cos(2 * Math.PI * (turn + shift))) * light,
  ) as unknown as Colour;
}

function seaColour(number: number): Colour {
  const light = ((number * 0.618034) % 1) * 36;
  return [92 + light, 134 + light, 168 + light];
}

/** Draws arrows that point the way the wind blows. Longer arrows are stronger winds. */
function paintWind(grids: Grids): HTMLCanvasElement {
  const canvas = paintHeight(grids.get("height")!, blended, false);
  const context = canvas.getContext("2d")!;
  const { info, values: east } = grids.get("wind-east")!;
  const south = grids.get("wind-south")!.values;
  const every = Math.max(1, Math.round(Math.max(info.columns, info.rows) / 32));
  const pixels = (canvas.width / info.columns) * every;
  context.fillStyle = "rgb(255 255 255 / 45%)";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = "rgb(20 30 40)";
  context.lineWidth = pixels / 14;
  context.lineCap = "round";
  context.beginPath();
  for (let row = every >> 1; row < info.rows; row += every) {
    for (let column = every >> 1; column < info.columns; column += every) {
      const i = row * info.columns + column;
      const x = ((column + 0.5) / every) * pixels;
      const y = ((row + 0.5) / every) * pixels;
      const speed = Math.hypot(east[i]!, south[i]!);
      const length = pixels * Math.min(0.85, 0.15 + speed * 0.1);
      const angle = Math.atan2(south[i]!, east[i]!);
      const tip = [x + (Math.cos(angle) * length) / 2, y + (Math.sin(angle) * length) / 2] as const;
      context.moveTo(x - (Math.cos(angle) * length) / 2, y - (Math.sin(angle) * length) / 2);
      context.lineTo(...tip);
      for (const side of [-2.6, 2.6]) {
        context.moveTo(...tip);
        context.lineTo(
          tip[0] + Math.cos(angle + side) * length * 0.35,
          tip[1] + Math.sin(angle + side) * length * 0.35,
        );
      }
    }
  }
  context.stroke();
  return canvas;
}

function toCanvas(image: ImageData): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext("2d")!.putImageData(image, 0, 0);
  return canvas;
}

function createTable(colourAt: (metres: number) => Colour): Uint8Array {
  const table = new Uint8Array((HIGHEST - LOWEST + 1) * 3);
  for (let i = 0; i * 3 < table.length; i++) table.set(colourAt(i + LOWEST), i * 3);
  return table;
}

function blend(stops: Stops, value: number): Colour {
  const above = stops.findIndex(([height]) => height >= value);
  if (above === 0) return stops[0]![1];
  if (above < 0) return stops[stops.length - 1]![1];
  const [low, from] = stops[above - 1]!;
  const [high, to] = stops[above]!;
  const t = (value - low) / (high - low);
  return [0, 1, 2].map((i) => from[i]! + (to[i]! - from[i]!) * t) as unknown as Colour;
}

function css([red, green, blue]: Colour): string {
  return `rgb(${red} ${green} ${blue})`;
}
