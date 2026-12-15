// Lay out all bundled themes in 2D for the website's "Explore" map: UMAP on
// the themes' color feature vectors (see src/core/explore.ts), then a few
// rounds of nudging so the pies don't overlap. Writes src/generated/explore.json.
// Run after build-themes.

import { readFile, writeFile } from "node:fs/promises";
import { UMAP } from "umap-js";
import type { CatalogEntry } from "../src/core/catalog.ts";
import type { ColorTheme } from "../src/core/convert.ts";
import { distance, featureVector, pieColors, themePalette, type ExploreEntry } from "../src/core/explore.ts";
import { themeTraits } from "../src/core/traits.ts";

/** Size of the map in SVG units, and of the pies in it */
const WIDTH = 720;
const HEIGHT = 560;
const RADIUS = 14;
const GAP = 3;

/** Small seeded PRNG (mulberry32), so the layout is the same on every build */
function seeded(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const catalog: CatalogEntry[] = JSON.parse(await readFile("src/generated/catalog.json", "utf8"));
const themes = await Promise.all(
  catalog.map(async (entry) => {
    const theme: ColorTheme = JSON.parse(await readFile(entry.path, "utf8"));
    const palette = themePalette(theme);
    return { entry, palette, v: featureVector(palette) };
  }),
);

// Dark and light themes are far apart in color, so one embedding would
// leave a big empty gap between them and squeeze each group. Instead, lay out
// each group with its own UMAP, in its own part of the map (dark on the left,
// light on the right), sized by the number of themes.
const margin = RADIUS + 4;
const TOP = 30; // room for the group labels
const points = themes.map(() => ({ x: 0, y: 0, minX: 0, maxX: 0 }));
const regions: { label: string; x: number; width: number }[] = [];
let left = 0;
for (const dark of [true, false]) {
  const members = themes.map((t, i) => [t, i] as const).filter(([t]) => t.entry.dark === dark);
  const width = (WIDTH * members.length) / themes.length;
  regions.push({ label: dark ? "Dark themes" : "Light themes", x: Math.round(left + width / 2), width: Math.round(width) });
  const umap = new UMAP({ nComponents: 2, nNeighbors: Math.min(10, members.length - 1), minDist: 0.4, nEpochs: 600, random: seeded(20261212) });
  const embedding = umap.fit(members.map(([t]) => t.v));
  const xs = embedding.map((p) => p[0]);
  const ys = embedding.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  embedding.forEach(([x, y], k) => {
    points[members[k][1]] = {
      // Keep each pie in its own group's part of the map
      minX: left + margin,
      maxX: left + width - margin,
      x: left + margin + ((x - minX) / (maxX - minX)) * (width - 2 * margin),
      y: TOP + margin + ((y - minY) / (maxY - minY)) * (HEIGHT - TOP - 2 * margin),
    };
  });
  left += width;
}

// Push overlapping pies apart, a little at a time, so neighbors stay neighbors
const minDistance = 2 * RADIUS + GAP;
for (let round = 0; round < 400; round++) {
  let moved = false;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const dx = points[j].x - points[i].x;
      const dy = points[j].y - points[i].y;
      const d = Math.hypot(dx, dy) || 0.01;
      if (d >= minDistance) continue;
      const push = (minDistance - d) / 2 / d;
      points[i].x -= dx * push;
      points[i].y -= dy * push;
      points[j].x += dx * push;
      points[j].y += dy * push;
      moved = true;
    }
  }
  for (const p of points) {
    p.x = Math.min(p.maxX, Math.max(p.minX, p.x));
    p.y = Math.min(HEIGHT - margin, Math.max(TOP + margin, p.y));
  }
  if (!moved) break;
}

const entries: ExploreEntry[] = themes.map(({ entry, palette, v }, i) => ({
  label: entry.label,
  file: entry.file,
  path: entry.path,
  source: entry.source,
  dark: entry.dark,
  x: Math.round(points[i].x * 10) / 10,
  y: Math.round(points[i].y * 10) / 10,
  background: palette.background,
  slices: pieColors(palette),
  v: v.map((x) => Math.round(x * 1000) / 1000),
  traits: themeTraits(palette),
}));

await writeFile("src/generated/explore.json", JSON.stringify({ width: WIDTH, height: HEIGHT, radius: RADIUS, regions, themes: entries }));

// How well does the map keep neighbors? Share of each theme's 5 nearest
// themes by color that are also among its 10 nearest on the map
let kept = 0;
for (const a of entries) {
  const byColor = entries.filter((b) => b !== a).sort((b, c) => distance(a.v, b.v) - distance(a.v, c.v)).slice(0, 5);
  const onMap = new Set(
    entries
      .filter((b) => b !== a)
      .sort((b, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(a.x - c.x, a.y - c.y))
      .slice(0, 10),
  );
  kept += byColor.filter((b) => onMap.has(b)).length;
}
console.log(`Laid out ${entries.length} themes; ${Math.round((100 * kept) / (entries.length * 5))}% of color neighbors are map neighbors`);
