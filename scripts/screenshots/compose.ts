// Combine the screenshots from capture.ts into one image in which every theme
// gets its own region, ordered from the lightest editor background to the
// darkest. Each region is cut from the same place in that theme's screenshot,
// so together they still form one Positron window.
//
//   npm run screenshots:compose [-- --layout diagonal|bands|tiles] [--out <file>]
//
// bands:    horizontal bands of 5 pt, top to bottom
// diagonal: stripes at 30°, like the logo's (scripts/logo.ts), from the top
//           left to the bottom right (the default)
// tiles:    a 19 × 10 grid, filled diagonally from the top left (181 is prime,
//           so some themes get two tiles)

import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { luminance, parseColor } from "../../src/core/color.ts";
import { BAND, COMPOSITE, editorBackground, HEIGHT, screenshotPath, type Theme, themes } from "./config.ts";

const LAYOUTS = ["bands", "diagonal", "tiles"] as const;
type Layout = (typeof LAYOUTS)[number];

const { values: opts } = parseArgs({
  options: {
    layout: { type: "string", default: "diagonal" },
    out: { type: "string", default: COMPOSITE },
  },
});
const layout = opts.layout as Layout;
if (!LAYOUTS.includes(layout)) throw new Error(`--layout must be one of ${LAYOUTS.join(", ")}`);

const missing = themes.filter((t) => !existsSync(screenshotPath(t)));
if (missing.length) {
  throw new Error(`Missing ${missing.length} screenshots, e.g. ${screenshotPath(missing[0])}; run npm run screenshots:capture`);
}

const brightness = (t: Theme) => {
  const color = parseColor(editorBackground(t));
  if (!color) throw new Error(`Can't parse editor.background of ${t.label}`);
  return luminance(color);
};
const sorted = themes
  .map((t) => ({ theme: t, brightness: brightness(t) }))
  .sort((a, b) => b.brightness - a.brightness || a.theme.label.localeCompare(b.theme.label, "en"))
  .map(({ theme }) => theme);
const n = sorted.length;

const meta = await sharp(screenshotPath(sorted[0])).metadata();
const width = meta.width!;
const height = meta.height!;
const scale = height / HEIGHT;

/** For every pixel, the index (into `sorted`) of the theme it comes from. */
function regions(): Uint16Array {
  const map = new Uint16Array(width * height);
  if (layout === "bands") {
    const band = BAND * scale;
    if (!Number.isInteger(band) || band * n !== height) {
      throw new Error(`Screenshots are ${height} px high, not ${n} bands of ${BAND} pt`);
    }
    for (let y = 0; y < height; y++) map.fill(Math.floor(y / band), y * width, (y + 1) * width);
  } else if (layout === "diagonal") {
    // Stripes go across the direction (cos 60°, sin 60°), so they slope 30°,
    // parallel to the logo's bottom right edge
    const [nx, ny] = [Math.cos(Math.PI / 3), Math.sin(Math.PI / 3)];
    const end = width * nx + height * ny;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) map[y * width + x] = Math.min(n - 1, Math.floor(((x * nx + y * ny) / end) * n));
    }
  } else {
    const cols = 19;
    const rows = 10;
    // Number the tiles along the diagonals, then spread the themes over them
    const cells = Array.from({ length: cols * rows }, (_, i) => ({ c: i % cols, r: Math.floor(i / cols) }));
    cells.sort((a, b) => a.c + a.r - (b.c + b.r) || a.r - b.r);
    const tileTheme = new Map(cells.map(({ c, r }, k) => [r * cols + c, Math.floor((k * n) / cells.length)]));
    for (let y = 0; y < height; y++) {
      const r = Math.floor((y * rows) / height);
      for (let x = 0; x < width; x++) map[y * width + x] = tileTheme.get(r * cols + Math.floor((x * cols) / width))!;
    }
  }
  return map;
}

const map = regions();
const out = Buffer.alloc(width * height * 4);
for (const [i, theme] of sorted.entries()) {
  const { data, info } = await sharp(screenshotPath(theme)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== width || info.height !== height) {
    throw new Error(`${screenshotPath(theme)} is ${info.width}×${info.height}, not ${width}×${height}`);
  }
  for (let p = 0; p < map.length; p++) if (map[p] === i) data.copy(out, p * 4, p * 4, p * 4 + 4);
}

await sharp(out, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9 }).toFile(opts.out);
console.log(`Wrote ${opts.out} (${layout}, ${width}×${height}): ${sorted[0].label} to ${sorted.at(-1)!.label}`);
