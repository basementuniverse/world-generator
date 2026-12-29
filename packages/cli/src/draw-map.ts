import type { MapEntry, Point, Realm, Ruleset } from "@world-generator/schemas";
import { type MapSource, peopleIn, pickYear, type SavedMap } from "@world-generator/simulation";
import { encodePng } from "./png.ts";

/** Pixels along the longest side of the drawing. */
const SIZE = 1200;
/** Land shown around an area, as a share of its size. */
const MARGIN = 0.06;
const SEA = { shallow: [150, 186, 204], deep: [84, 118, 150], depth: 3000 } as const;
const COLOURS = {
  water: "#30628f",
  road: "#5d4030",
  route: "#c2560c",
  town: "#8c2f1b",
  tomb: "#3d3a4a",
  haunted: "#7b3fd0",
  site: "#6b5a52",
  battlefield: "#8c1c1c",
  lair: "#b3262e",
  ink: "#1d2226",
  border: "#5b2333",
};

export interface Atlas {
  source: MapSource;
  height: SavedMap;
  biome: SavedMap;
  ruleset: Ruleset;
  names: ReadonlyMap<string, string>;
}

type Box = Record<"left" | "right" | "top" | "bottom", number>;

/** Draws one map as an SVG image, for people to look at. */
export function drawMap(atlas: Atlas, entry: MapEntry, year: number): string {
  const { source, names } = atlas;
  const view = frame(entry, source.region.info);
  const scale = SIZE / Math.max(view.width, view.height);
  const width = Math.round(view.width * scale);
  const height = Math.round(view.height * scale);
  const place = ({ x, y }: Point) => ({ x: (x - view.x) * scale, y: (y - view.y) * scale });
  const isSeen = ({ x, y }: { x: number; y: number }) => x > 0 && y > 0 && x < width && y < height;
  const path = (points: readonly Point[], isClosed = false) =>
    `M${points
      .map(place)
      .map(({ x, y }) => `${round(x)} ${round(y)}`)
      .join("L")}${isClosed ? "Z" : ""}`;

  const parts = [
    `<image href="data:image/png;base64,${paintLand(atlas, view).toString("base64")}" width="${width}" height="${height}" preserveAspectRatio="none"/>`,
  ];

  const lakes = source.lakes.map(({ outline }) => outline.map((ring) => path(ring, true)).join(""));
  parts.push(`<path d="${lakes.join("")}" fill="${COLOURS.water}" fill-rule="evenodd"/>`);
  // On a map of a large area, small rivers would hide the rest.
  const flows = source.rivers.map(({ points }) => points[points.length - 1]!.flow);
  const least = entry.kind === "world" || entry.kind === "continent" ? Math.max(...flows) / 40 : 0;
  for (const { points } of source.rivers) {
    const { flow } = points[points.length - 1]!;
    if (flow < least) continue;
    const wide = Math.max(0.8, Math.min(3.5, Math.sqrt(flow) / 12));
    parts.push(line(path(points), COLOURS.water, wide));
  }

  const control = pickYear(source.control, year);
  parts.push(...drawBorders(control, view, scale));
  const routes = new Map(source.routes.map((route) => [route.id, route]));
  for (const { id } of entry.routes) {
    const { points } = routes.get(id)!;
    parts.push(line(path(points), COLOURS.route, 1.4, ' stroke-dasharray="5 4" opacity="0.8"'));
  }
  const roads = new Map(source.roads.map((road) => [road.id, road]));
  for (const { id } of entry.roads) {
    const { points, quality } = roads.get(id)!;
    parts.push(line(path(points), COLOURS.road, quality === "road" ? 2 : 1));
  }

  // What is outside the area is faded, so that its shape stands out.
  if (entry.of !== undefined) {
    const around = `M0 0H${width}V${height}H0Z`;
    const shape = entry.outline.map((ring) => path(ring, true)).join("");
    parts.push(
      `<path d="${around}${shape}" fill="#f4f1ea" fill-opacity="0.62" fill-rule="evenodd"/>`,
      `<path d="${shape}" fill="none" stroke="${COLOURS.ink}" stroke-width="2" stroke-linejoin="round"/>`,
    );
  }

  const used: Box[] = [];
  const labels: string[] = [];
  /** Writes a name beside something, where there is room for it. */
  const label = (text: string, { x, y }: Point, gap: number, size: number, style = "") => {
    const long = text.length * size * 0.56;
    const middle = y + size * 0.35;
    const spots = [
      { left: x + gap, base: middle },
      { left: x - gap - long, base: middle },
      { left: x - long / 2, base: y + gap + size },
      { left: x - long / 2, base: y - gap },
    ];
    for (const { left, base } of spots) {
      const box = { left, right: left + long, top: base - size, bottom: base + size * 0.25 };
      if (box.left < 2 || box.right > width - 2 || box.top < 2 || box.bottom > height - 2) continue;
      if (used.some((other) => overlaps(box, other))) continue;
      used.push(box);
      labels.push(
        `<text x="${round(left)}" y="${round(base)}" font-size="${size}"${style}>${escape(text)}</text>`,
      );
      return;
    }
  };

  const capitals = new Set(
    source.realms
      .filter(({ ended }) => !ended || ended.year > year)
      .map(({ capitals }) => capitalIn(capitals, year)),
  );
  const towns = new Map(source.settlements.map((town) => [town.id, town]));
  const living = [...entry.settlements].sort((a, b) => b.importance - a.importance);
  const marks: string[] = [];
  const dots = living.map((town) => {
    const spot = place(town);
    const radius = 2.5 + Math.sqrt(peopleIn(towns.get(town.id)!, year)) * 0.09;
    used.push(around(spot, radius));
    return { id: town.id, spot, radius };
  });
  // The smallest are drawn last, so that nothing hides them.
  for (const { id, spot, radius } of dots) {
    marks.push(circle(spot, radius, COLOURS.town));
    if (capitals.has(id)) marks.push(circle(spot, radius * 0.4, "white", false));
  }
  const records = new Map(source.sites.map((site) => [site.id, site]));
  const sites = [...entry.sites].sort((a, b) => b.importance - a.importance);
  for (const site of [...sites].reverse()) {
    const { haunting, purpose, lair } = records.get(site.id)!;
    if (purpose !== "tomb") {
      const isLair = lair !== undefined && lair.since.year <= year;
      const colour =
        purpose === "battlefield" ? COLOURS.battlefield : isLair ? COLOURS.lair : COLOURS.site;
      marks.push(diamond(place(site), 4, colour));
      continue;
    }
    const isHaunted = haunting !== undefined && haunting.since.year <= year;
    marks.push(arch(place(site), isHaunted ? 5 : 3.5, isHaunted ? COLOURS.haunted : COLOURS.tomb));
  }
  for (const { id, spot, radius } of dots) label(names.get(id) ?? "", spot, radius + 3, 13);
  // On a map of the world, there are too many sites to name.
  if (entry.kind === "region" || entry.kind === "realm") {
    for (const site of sites)
      label(names.get(site.id) ?? "", place(site), 8, 11, ' font-style="italic"');
  }
  const wide = entry.kind === "world" || entry.kind === "continent";
  for (const { id, kind, ...feature } of entry.features) {
    const spot = place(feature);
    const isNamed = wide ? kind === "region" : ["mountain-range", "lake", "forest"].includes(kind);
    const name = names.get(id);
    if (!isNamed || name === undefined || !isSeen(spot)) continue;
    label(name, { x: spot.x - name.length * 4, y: spot.y }, 0, 14, ' class="land"');
  }

  const title = entry.of === undefined ? "The world" : (names.get(entry.of) ?? "Unnamed");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height + 48}" width="${width}" height="${height + 48}">
<title>${escape(title)}, year ${year}</title>
<style>text{font-family:Georgia,serif;fill:${COLOURS.ink};stroke:#fff;stroke-opacity:.8;stroke-width:3px;stroke-linejoin:round;paint-order:stroke}.land{letter-spacing:.06em;fill:#3f4a3a;font-style:italic}.plain{stroke:none}</style>
<rect width="${width}" height="${height + 48}" fill="#f4f1ea"/>
<svg width="${width}" height="${height}">
${[...parts, ...marks, ...labels].join("\n")}
</svg>
<text class="plain" x="12" y="${height + 31}" font-size="22">${escape(title)}, year ${year}</text>
${drawScale(scale, width, height)}
</svg>
`;
}

/** The part of the world that a map shows, in whole samples of the terrain. */
function frame({ of, extent }: MapEntry, info: SavedMap["info"]): MapEntry["extent"] {
  const { columns, rows, spacing } = info;
  const margin = of === undefined ? 0 : Math.max(extent.width, extent.height) * MARGIN;
  const west = Math.max(0, Math.floor((extent.x - margin) / spacing));
  const north = Math.max(0, Math.floor((extent.y - margin) / spacing));
  const east = Math.min(columns, Math.ceil((extent.x + extent.width + margin) / spacing));
  const south = Math.min(rows, Math.ceil((extent.y + extent.height + margin) / spacing));
  return {
    x: west * spacing,
    y: north * spacing,
    width: (east - west) * spacing,
    height: (south - north) * spacing,
  };
}

/** The colours of the biomes, lit from the north-west, and the depth of the sea. */
function paintLand({ height, biome, ruleset }: Atlas, view: MapEntry["extent"]): Buffer {
  const { columns, rows, spacing } = height.info;
  const colourOf = new Map(ruleset.biomes.map(({ id, colour }) => [id, readColour(colour)]));
  const colours = biome.info.names!.map((name) => colourOf.get(name) ?? [200, 200, 190]);
  const across = view.width / spacing;
  const down = view.height / spacing;
  const pixels = new Uint8Array(across * down * 3);
  for (let row = 0; row < down; row++) {
    for (let column = 0; column < across; column++) {
      const c = column + view.x / spacing;
      const r = row + view.y / spacing;
      const own = height.values[r * columns + c]!;
      const at = (row * across + column) * 3;
      if (own < 0) {
        const share = Math.min(1, -own / SEA.depth);
        for (let i = 0; i < 3; i++) {
          pixels[at + i] = SEA.shallow[i]! + (SEA.deep[i]! - SEA.shallow[i]!) * share;
        }
        continue;
      }
      const next =
        height.values[Math.min(rows - 1, r + 1) * columns + Math.min(columns - 1, c + 1)]!;
      const light = 1 + Math.max(-0.35, Math.min(0.35, ((next - own) / spacing) * 4));
      const colour = colours[biome.values[r * columns + c]!]!;
      // Paler than in the ruleset, so that everything on top can be read.
      for (let i = 0; i < 3; i++) {
        pixels[at + i] = Math.min(255, (colour[i]! * 0.6 + 235 * 0.4) * light);
      }
    }
  }
  return encodePng(across, down, pixels);
}

/** The borders between realms, along the edges of the history cells. */
function drawBorders(
  { info, values }: SavedMap,
  view: MapEntry["extent"],
  scale: number,
): string[] {
  const { columns, spacing } = info;
  let path = "";
  const add = (x: number, y: number, direction: "h" | "v") => {
    path += `M${round((x * spacing - view.x) * scale)} ${round((y * spacing - view.y) * scale)}${direction}${round(spacing * scale)}`;
  };
  values.forEach((own, i) => {
    const column = i % columns;
    const row = Math.floor(i / columns);
    if (column + 1 < columns && values[i + 1] !== own) add(column + 1, row, "v");
    if (i + columns < values.length && values[i + columns] !== own) add(column, row + 1, "h");
  });
  return path === "" ? [] : [line(path, COLOURS.border, 1.6, ' stroke-dasharray="7 3 1.5 3"')];
}

function drawScale(scale: number, width: number, height: number): string {
  const lengths = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
  const km = lengths.findLast((length) => length * 1000 * scale <= width / 4) ?? 1;
  const long = round(km * 1000 * scale);
  const left = round(width - long - 12);
  return `<path d="M${left} ${height + 22}v8h${long}v-8" fill="none" stroke="${COLOURS.ink}" stroke-width="1.5"/>
<text class="plain" x="${left - 8}" y="${height + 31}" font-size="14" text-anchor="end">${km} km</text>`;
}

function line(path: string, colour: string, width: number, more = ""): string {
  return `<path d="${path}" fill="none" stroke="${colour}" stroke-width="${round(width)}" stroke-linejoin="round" stroke-linecap="round"${more}/>`;
}

function circle({ x, y }: Point, radius: number, colour: string, hasEdge = true): string {
  const edge = hasEdge ? ' stroke="white" stroke-width="1.2"' : "";
  return `<circle cx="${round(x)}" cy="${round(y)}" r="${round(radius)}" fill="${colour}"${edge}/>`;
}

/** A site that is not a tomb. */
function diamond({ x, y }: Point, size: number, colour: string): string {
  return `<path d="M${round(x)} ${round(y - size)}l${size} ${size}l${-size} ${size}l${-size} ${-size}z" fill="${colour}" stroke="white"/>`;
}

/** A small tomb. */
function arch({ x, y }: Point, size: number, colour: string): string {
  return `<path d="M${round(x - size)} ${round(y + size)}v${-size}a${size} ${size} 0 0 1 ${2 * size} 0v${size}z" fill="${colour}" stroke="white"/>`;
}

function around({ x, y }: Point, radius: number): Box {
  return { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius };
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function capitalIn(capitals: Realm["capitals"], year: number): string | undefined {
  return capitals.findLast(({ from }) => from.year <= year)?.settlement;
}

function readColour(colour: string): number[] {
  return [1, 3, 5].map((start) => parseInt(colour.slice(start, start + 2), 16));
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
}
