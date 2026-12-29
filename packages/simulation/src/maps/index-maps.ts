import type {
  Crossing,
  GridInfo,
  MapEntry,
  Point,
  Road,
  Settlement,
  Site,
  TradeLeg,
} from "@world-generator/schemas";
import { createId } from "../basics/ids.ts";
import { type Ring, traceOutlines } from "../land/outline.ts";
import { areaAt, type Division, followLine } from "./crossings.ts";
import { type MapSource, pickYear } from "./map-source.ts";

/** How important a site is. */
const SITES = {
  legend: 1,
  haunted: 0.9,
  withArtifact: 0.7,
  tomb: 0.4,
  lair: 0.4,
  battlefield: 0.35,
  shrine: 0.35,
  monument: 0.3,
  mine: 0.3,
  "old-road": 0.2,
};

/** One thing that a map can show, and where it is among all of them. */
interface Shown {
  kind: Exclude<MapEntry["kind"], "world">;
  /** The number of the area in the division, which is the line of its record. */
  number: number;
  id: string;
  outline: Ring[];
}

/** Lists what is on the maps of the world and of every continent, region and realm at the start of a year. */
export function indexMaps(seed: string, source: MapSource, year: number): MapEntry[] {
  const { areas, rivers, lakes, places, settlements, sites, realms, grids } = source;
  const roads = source.roads.filter((road) => isUsed(road, year));
  const control = pickYear(source.control, year);
  const routes = source.routes.filter((route) => isActive(route, control.year));
  const divisions = {
    continent: source.landmass,
    region: source.region,
    realm: control,
  } satisfies Record<Shown["kind"], Division>;

  const living = settlements.filter((town) => isLiving(town, year));
  const ruins = settlements.filter(({ abandoned }) => abandoned && abandoned.year < year);
  const largest = Math.max(1, ...living.map((town) => peopleIn(town, year)));
  const greatest = Math.max(1, ...ruins.map(peakOf));
  const widest = new Map<string, number>();
  for (const { kind, area } of areas) widest.set(kind, Math.max(widest.get(kind) ?? 0, area));
  const deepest = Math.max(1, ...lakes.map(({ area }) => area));
  const content = {
    settlements: living.map((town) => mark(town, peopleIn(town, year) / largest)),
    sites: sites
      .filter(({ built, ended }) => built.year < year && !(ended && ended.year < year))
      .map((site) => mark(site, weigh(site, year, ruins, greatest))),
    features: [
      ...areas.map(({ id, kind, centre, area }) => ({
        kind,
        ...mark({ id, ...centre }, Math.sqrt(area / widest.get(kind)!)),
      })),
      ...lakes.map(({ id, area, outline }) => {
        const { x, y, width, height } = measure(outline);
        const middle = { x: x + width / 2, y: y + height / 2 };
        return { kind: "lake", ...mark({ id, ...middle }, Math.sqrt(area / deepest)) };
      }),
      ...places.map((place) => ({ kind: place.kind as string, ...mark(place, place.value) })),
      ...ruins.map((town) => ({ kind: "ruin", ...mark(town, peakOf(town) / greatest) })),
    ],
  };
  const lines = { rivers, roads, routes };

  const { width, height } = sizeOf(source.region.info);
  const whole: Ring = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
  const all = <T extends { id: string }>(items: readonly T[]) =>
    items.map(({ id }) => ({ id, crossings: [] }));
  const result: MapEntry[] = [
    {
      id: createId("map", seed, { of: "world" }),
      kind: "world",
      extent: { x: 0, y: 0, width, height },
      outline: [whole],
      ...content,
      rivers: all(rivers),
      roads: all(roads),
      routes: all(routes),
      neighbours: [],
      grids: findWindows(grids, { x: 0, y: 0, width, height }),
    },
  ];

  const held = traceControl(control, realms.length);
  const shown: Shown[] = [
    ...areas.flatMap(({ id, kind, outline }, i) =>
      kind === "continent" || kind === "region"
        ? [{ kind: kind as Shown["kind"], number: i + 1, id, outline }]
        : [],
    ),
    ...realms.flatMap(({ id }, i) => {
      const outline = held[i]!;
      return outline.length > 0 ? [{ kind: "realm" as const, number: i + 1, id, outline }] : [];
    }),
  ].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));

  for (const kind of ORDER) {
    const division = divisions[kind];
    const idOf = (number: number) =>
      number === 0 ? undefined : (kind === "realm" ? realms : areas)[number - 1]!.id;
    const neighbours = findNeighbours(division);
    const extents = findExtents(division);
    const paths = {
      rivers: followAll(division, lines.rivers),
      roads: followAll(division, lines.roads),
      routes: followAll(division, lines.routes),
    };
    for (const { number, id, outline } of shown.filter((own) => own.kind === kind)) {
      const extent = extents.get(number)!;
      const isInside = ({ id: other, x, y }: Point & { id: string }) =>
        other !== id && areaAt(division, x, y) === number;
      const crossing = (name: keyof typeof paths) =>
        paths[name]
          .filter(({ areas: passed }) => passed.has(number))
          .map(({ id: line, borders }) => ({
            id: line,
            crossings: borders.flatMap(({ x, y, from, to }): Crossing[] => {
              if (from !== number && to !== number) return [];
              const other = idOf(from === number ? to : from);
              return [{ x, y, enters: to === number, ...(other !== undefined && { other }) }];
            }),
          }));
      result.push({
        id: createId("map", seed, { of: id }),
        kind,
        of: id,
        extent,
        outline,
        settlements: content.settlements.filter(isInside),
        sites: content.sites.filter(isInside),
        features: content.features.filter(isInside),
        rivers: crossing("rivers"),
        roads: crossing("roads"),
        routes: crossing("routes"),
        neighbours: [...(neighbours.get(number) ?? [])]
          .sort((a, b) => a - b)
          .flatMap((other) => idOf(other) ?? []),
        grids: findWindows(grids, extent),
      });
    }
  }
  return result;
}

const ORDER = ["continent", "region", "realm"] as const;

export function isUsed({ built, abandoned }: Road, year: number): boolean {
  return built < year && (abandoned === undefined || abandoned >= year);
}

/** Whether a trade route carried anything in the time before a saved year. */
export function isActive({ traffic }: TradeLeg, savedYear: number): boolean {
  return traffic.some((saved) => saved.year === savedYear);
}

export function isLiving({ founded, abandoned }: Settlement, year: number): boolean {
  return founded.year < year && !(abandoned && abandoned.year < year);
}

/** People in a settlement in the last saved year before a year, or in it. */
export function peopleIn({ populations }: Settlement, year: number): number {
  return (populations.findLast((saved) => saved.year <= year) ?? populations[0]!).population;
}

function peakOf({ populations }: Settlement): number {
  return Math.max(...populations.map(({ population }) => population));
}

function weigh(
  { haunting, features, legend, purpose, person, of }: Site,
  year: number,
  ruins: readonly Settlement[],
  greatest: number,
): number {
  if (legend && legend.since.year < year) return SITES.legend;
  if (haunting && haunting.since.year < year) return SITES.haunted;
  if (features.some(({ holds }) => holds.some((held) => held !== person))) {
    return SITES.withArtifact;
  }
  if (purpose !== "ruin") return SITES[purpose];
  const town = ruins.find(({ id }) => id === of);
  return town ? peakOf(town) / greatest / 2 : 0;
}

function mark({ id, x, y }: Point & { id: string }, importance: number) {
  return { id, x, y, importance: Math.round(Math.min(1, importance) * 1000) / 1000 };
}

function followAll(division: Division, lines: readonly { id: string; points: readonly Point[] }[]) {
  return lines.map(({ id, points }) => ({ id, ...followLine(division, points) }));
}

/** The smallest rectangle around each area, from its samples. An outline can leave out small steps. */
function findExtents({ info, values }: Division): Map<number, MapEntry["extent"]> {
  const { columns, spacing } = info;
  const boxes = new Map<number, { west: number; east: number; north: number; south: number }>();
  values.forEach((number, i) => {
    const column = i % columns;
    const row = Math.floor(i / columns);
    const box = boxes.get(number);
    if (!box) boxes.set(number, { west: column, east: column, north: row, south: row });
    else {
      box.west = Math.min(box.west, column);
      box.east = Math.max(box.east, column);
      // Rows only go up.
      box.south = row;
    }
  });
  return new Map(
    [...boxes].map(([number, { west, east, north, south }]) => [
      number,
      {
        x: west * spacing,
        y: north * spacing,
        width: (east - west + 1) * spacing,
        height: (south - north + 1) * spacing,
      },
    ]),
  );
}

/** The smallest rectangle around an outline. */
function measure(outline: readonly Ring[]): MapEntry["extent"] {
  let west = Infinity;
  let east = -Infinity;
  let north = Infinity;
  let south = -Infinity;
  for (const ring of outline) {
    for (const { x, y } of ring) {
      west = Math.min(west, x);
      east = Math.max(east, x);
      north = Math.min(north, y);
      south = Math.max(south, y);
    }
  }
  return { x: west, y: north, width: east - west, height: south - north };
}

function sizeOf({ columns, rows, spacing }: GridInfo) {
  return { width: columns * spacing, height: rows * spacing };
}

/** The numbers of the areas that share an edge. 0, which is no area, is left out. */
function findNeighbours({ info, values }: Division): Map<number, Set<number>> {
  const { columns } = info;
  const result = new Map<number, Set<number>>();
  const add = (a: number, b: number) => {
    const known = result.get(a);
    if (known) known.add(b);
    else result.set(a, new Set([b]));
  };
  const join = (a: number, b: number | undefined) => {
    if (a === 0 || b === undefined || b === 0 || a === b) return;
    add(a, b);
    add(b, a);
  };
  for (let i = 0; i < values.length; i++) {
    if ((i + 1) % columns !== 0) join(values[i]!, values[i + 1]);
    join(values[i]!, values[i + columns]);
  }
  return result;
}

function traceControl({ info, values }: Division, count: number): Ring[][] {
  const groups = Int32Array.from(values, (value) => value - 1);
  return traceOutlines(groups, count, info.columns, info.spacing, true);
}

/** Which part of each map file covers a rectangle. */
function findWindows(
  grids: readonly GridInfo[],
  { x, y, width, height }: MapEntry["extent"],
): MapEntry["grids"] {
  const groups = new Map<string, GridInfo[]>();
  for (const grid of grids) {
    const shape = `${grid.columns} ${grid.rows} ${grid.spacing}`;
    const known = groups.get(shape);
    if (known) known.push(grid);
    else groups.set(shape, [grid]);
  }
  return [...groups.values()].map((group) => {
    const { spacing, columns, rows } = group[0]!;
    const column = Math.floor(x / spacing);
    const row = Math.floor(y / spacing);
    return {
      paths: group.map(({ path }) => path).sort((a, b) => (a < b ? -1 : 1)),
      column,
      row,
      columns: Math.min(columns, Math.ceil((x + width) / spacing)) - column,
      rows: Math.min(rows, Math.ceil((y + height) / spacing)) - row,
    };
  });
}
