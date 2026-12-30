// Draws the land around a place as an image, from the lines and shapes of a bundle.

const round = (value) => Math.round(value * 10) / 10;

export const escape = (text) =>
  String(text).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

/** `reach` is how far the map shows in every direction, in metres. */
export function drawMap(world, centre, reach) {
  const size = 720;
  const scale = size / (2 * reach);
  const at = ({ x, y }) => [
    round((x - centre.x + reach) * scale),
    round((y - centre.y + reach) * scale),
  ];
  const isShown = ({ x, y }) => Math.max(Math.abs(x - centre.x), Math.abs(y - centre.y)) < reach;
  const path = (points) => `M${points.map((point) => at(point).join(" ")).join("L")}`;
  const shapes = (outline) => outline.map((points) => `${path(points)}Z`).join("");
  const draw = (kind, d) => d && `<path class="${kind}" d="${d}"/>`;

  const areas = world.list("land/areas.ndjson");
  const maps = world.list("maps/index.ndjson");
  const whole = maps.find(({ kind }) => kind === "world");
  const land = areas.filter(({ kind }) => kind === "continent" || kind === "island");
  const uplands = areas.filter(({ kind }) => kind === "mountain-range");
  const used = new Set(whole.roads.map(({ id }) => id));
  const roads = world.list("records/roads.ndjson").filter(({ id }) => used.has(id));
  const lines = (records) =>
    records
      .filter(({ points }) => points.some(isShown))
      .map(({ points }) => path(points))
      .join("");

  // The most important places get their names first, where these do not cover each other.
  const taken = [];
  const label = (point, text, kind) => {
    const [x, y] = at(point);
    const width = text.length * 7.2;
    for (const [left, top] of [
      [x + 9, y - 7],
      [x - 9 - width, y - 7],
      [x - width / 2, y - 24],
      [x - width / 2, y + 10],
    ]) {
      const box = [left, top, left + width, top + 15];
      const isOutside = box[0] < 4 || box[1] < 4 || box[2] > size - 4 || box[3] > size - 4;
      const isTaken = taken.some(
        ([a, b, c, d]) => box[0] < c && box[2] > a && box[1] < d && box[3] > b,
      );
      if (isOutside || isTaken) continue;
      taken.push(box);
      return `<text class="${kind}" x="${round(left)}" y="${round(top + 12)}">${escape(text)}</text>`;
    }
    return "";
  };

  const towns = whole.settlements.filter(isShown).sort((a, b) => b.importance - a.importance);
  const sites = whole.sites.filter(isShown).sort((a, b) => b.importance - a.importance);
  const marks = [...towns, ...sites].map((mark) => {
    const [x, y] = at(mark);
    taken.push([x - 6, y - 6, x + 6, y + 6]);
    return towns.includes(mark)
      ? `<circle class="town${mark.id === centre.id ? " here" : ""}" cx="${x}" cy="${y}" r="${round(3 + 4 * mark.importance)}"/>`
      : `<path class="site" d="M${x} ${y - 4}L${x + 4} ${y + 3}H${x - 4}Z"/>`;
  });
  const here = towns.find(({ id }) => id === centre.id);
  const labels = [here, ...towns.filter((town) => town !== here), ...sites.slice(0, 8)].map(
    (mark) => label(mark, world.nameOf(mark.id), towns.includes(mark) ? "town-name" : "site-name"),
  );
  const bar = 20_000 * scale;

  return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="Map of the land around ${escape(world.nameOf(centre.id))}">
<rect class="sea" width="${size}" height="${size}"/>
${draw("land", land.map(({ outline }) => shapes(outline)).join(""))}
${draw("upland", uplands.map(({ outline }) => shapes(outline)).join(""))}
${draw(
  "lake",
  world
    .list("land/lakes.ndjson")
    .map(({ outline }) => shapes(outline))
    .join(""),
)}
${draw("river", lines(world.list("land/rivers.ndjson")))}
${draw(
  "border",
  maps
    .filter(({ kind }) => kind === "realm")
    .map(({ outline }) => shapes(outline))
    .join(""),
)}
${draw("road", lines(roads))}
${marks.join("\n")}
${labels.join("\n")}
<path class="bar" d="M20 ${size - 20}h${round(bar)}"/><text class="site-name" x="20" y="${size - 28}">20 km</text>
</svg>`;
}
