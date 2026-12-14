// Make the hex logo, in the shape of the tidyverse's (dplyr, ggplot2): a
// regular hexagon with a point at the top and bottom, 240 × 278, with a
// border. Like the stripes image (images/theme-stripes.png), it has stripes,
// parallel to the bottom right edge, each in the most colorful surface of a
// theme in Positron (its editor, sidebar, tabs, or title, status, or activity
// bar), from the lightest at the top left to the darkest at the bottom right:
// light themes fill the top left half, dark themes the bottom right half. The
// stripes are 16 px wide in the PNG, too wide for all themes, so each half has
// the most colorful themes of its kind. The text has the same stripes, in each
// theme's most colorful syntax color that reads well on that surface (or the
// surface's own text color): every stripe looks like a bit of that theme.
//
//   npm run logo   (images/logo.svg, images/logo.png, and images/icon.png)
//
// The text is outlined (Source Sans 3 Bold, vendor/fonts/), so the logo
// looks the same whatever fonts a computer has.

import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import opentype from "opentype.js";
import sharp from "sharp";
import { contrast, flatten, luminance, parseColor, toHex, toOklab, type Rgba } from "../src/core/color.ts";

const ROOT = resolve(import.meta.dirname, "..");
const FONT = join(ROOT, "vendor/fonts/SourceSans3-Bold.ttf");
const SVG_OUT = join(ROOT, "images/logo.svg");
const PNG_OUT = join(ROOT, "images/logo.png");
/** The extension's icon and the website's favicon: the logo in a square, as
 *  extension galleries and browsers want */
const ICON_OUT = join(ROOT, "images/icon.png");
const ICON_SIZE = 256;
/** The PNG's scale: 2 × 240 × 278 */
const PNG_SCALE = 2;

const LINES = ["RStudio", "themes for", "Positron"];
/** The border, a dark gray that frames both the light and the dark half */
const BORDER = "#3d434b";
const BORDER_WIDTH = 8;
/** The surfaces a stripe can show, with the color of their text; the first is the fallback */
const SURFACES: [background: string, foreground: string][] = [
  ["editor.background", "editor.foreground"],
  ["sideBar.background", "sideBar.foreground"],
  ["editorGroupHeader.tabsBackground", "tab.activeForeground"],
  ["titleBar.activeBackground", "titleBar.activeForeground"],
  ["statusBar.background", "statusBar.foreground"],
  ["activityBar.background", "activityBar.foreground"],
];
/** How light (relative luminance) a light theme's surface must be, and how dark a dark theme's,
 *  so the two halves stay light and dark */
const LIGHT_SURFACE = 0.6;
const DARK_SURFACE = 0.2;
/** How many of a half's stripes are the most colorful themes; the others go from light to dark */
const COLORFUL = 1;
/** How far apart (in OKLab) two backgrounds must be to both get a stripe */
const DIFFERENT = 0.025;
/** A stripe's width, across it, in the PNG's pixels */
const STRIPE_PX = 16;
/** The text's stripes: each theme's most colorful syntax color, or the surface's plain text color */
const TEXT: "syntax" | "foreground" = "syntax";
/** How readable a syntax color must be on the surface to be the text's color */
const MIN_CONTRAST = 3;

/** A color as it shows: on the background, if it's see-through */
const solid = (value: string, background: Rgba) => {
  const c = parseColor(value);
  return c && flatten(c, background);
};
const colorfulness = (c: Rgba) => Math.hypot(...toOklab(c).slice(1));
/** The theme's most colorful token color that reads well on its background */
function syntaxColor(rules: { settings?: { foreground?: string } }[], background: Rgba) {
  const readable = rules
    .map((r) => r.settings?.foreground && solid(r.settings.foreground, background))
    .filter((c): c is Rgba => !!c && contrast(c, background) >= MIN_CONTRAST);
  if (!readable.length) return undefined;
  return toHex(readable.reduce((best, c) => (colorfulness(c) > colorfulness(best) ? c : best)));
}

// ---- The themes, from the lightest surface to the darkest (as in scripts/screenshots/compose.ts)

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const all = (pkg.contributes.themes as { label: string; path: string; uiTheme: string }[]).map((t) => {
  const json = JSON.parse(readFileSync(join(ROOT, t.path), "utf8"));
  const colors = json.colors as Record<string, string>;
  const light = t.uiTheme === "vs";
  const editor = parseColor(colors["editor.background"]);
  if (!editor) throw new Error(`Can't parse editor.background of ${t.label}`);
  // The most colorful surface that's clearly as light, or as dark, as the theme
  const surfaces = SURFACES.flatMap(([bg, fg]) => {
    const color = colors[bg] && solid(colors[bg], editor);
    if (!color || (light ? luminance(color) < LIGHT_SURFACE : luminance(color) > DARK_SURFACE)) {
      return bg === "editor.background" && color ? [{ surface: bg, color, foreground: colors[fg] }] : [];
    }
    return [{ surface: bg, color, foreground: colors[fg] ?? colors["editor.foreground"] }];
  });
  const { surface, color, foreground: surfaceForeground } = surfaces.reduce((best, s) => (colorfulness(s.color) > colorfulness(best.color) ? s : best));
  const foreground = toHex(solid(surfaceForeground, color)!);
  const lab = toOklab(color);
  return {
    label: t.label,
    light,
    surface,
    background: toHex(color),
    foreground,
    syntax: syntaxColor(json.tokenColors ?? [], color) ?? foreground,
    brightness: luminance(color),
    lab,
    chroma: colorfulness(color),
  };
});
all.sort((a, b) => Number(b.light) - Number(a.light) || b.brightness - a.brightness || a.label.localeCompare(b.label, "en"));

// ---- The hexagon: a point at the top and the bottom, its sides vertical

const R = 139; // center to corner
const W = Math.sqrt(3) * R; // 240.8
const H = 2 * R; // 278
const cx = W / 2;
const cy = H / 2;
const round = (v: number) => Math.round(v * 100) / 100;
/** The hexagon with this center-to-corner distance, as an SVG path */
const hexagon = (r: number) =>
  [-90, -30, 30, 90, 150, 210].map((deg, i) => {
    const a = (deg * Math.PI) / 180;
    return `${i ? "L" : "M"}${round(cx + r * Math.cos(a))},${round(cy + r * Math.sin(a))}`;
  }).join("") + "Z";
// The border is inside the logo's edge: the stroke's middle is half its width in
const edge = hexagon(R - BORDER_WIDTH / Math.sqrt(3));

// ---- The stripes: parallel to the bottom right edge, so they go across the
// direction (cos 60°, sin 60°), from the top left to the bottom right. The
// line through the center cuts the hexagon in two equal halves: light themes
// on one side, dark themes on the other.

const [nx, ny] = [Math.cos(Math.PI / 3), Math.sin(Math.PI / 3)];
/** How far along the stripes' direction a point is */
const along = (x: number, y: number) => x * nx + y * ny;
const band = STRIPE_PX / PNG_SCALE;
const middle = along(cx, cy);
const corners = [...edge.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => along(Number(m[1]), Number(m[2])));
/** How many stripes a half has: enough to reach its corner */
const count = Math.ceil((middle - Math.min(...corners)) / band); // the hexagon is symmetric
type Theme = (typeof all)[number];
const distance = (a: Theme, b: Theme) => Math.hypot(...a.lab.map((v, i) => v - b.lab[i]));
/** count themes of a kind: first the most colorful ones, each with a background
 *  that looks different from the ones before; then the ones that fill the
 *  biggest gaps in lightness. In order, from the lightest to the darkest. */
const pick = (light: boolean) => {
  const kind = all.filter((t) => t.light === light);
  const chosen: Theme[] = [];
  for (const t of [...kind].sort((a, b) => b.chroma - a.chroma || a.label.localeCompare(b.label, "en"))) {
    if (chosen.length >= Math.round(count * COLORFUL)) break;
    if (chosen.every((c) => distance(c, t) >= DIFFERENT)) chosen.push(t);
  }
  while (chosen.length < count) {
    const gap = (t: Theme) => Math.min(...chosen.map((c) => Math.abs(c.lab[0] - t.lab[0])));
    const rest = kind.filter((t) => !chosen.includes(t));
    chosen.push(rest.reduce((best, t) => (gap(t) > gap(best) ? t : best)));
  }
  return chosen.sort((a, b) => b.brightness - a.brightness || a.label.localeCompare(b.label, "en"));
};
const themes = [...pick(true), ...pick(false)];
/** Every theme's stripe, in one of its colors, as rectangles in the stripes'
 *  own coordinates; a little wider, so no gaps show between them */
const stripes = (color: (t: Theme) => string) =>
  `<g transform="matrix(${round(nx)} ${round(ny)} ${round(-ny)} ${round(nx)} 0 0)">` +
  themes.map((t, i) => {
    // The first and the last stripe go on past the logo's edge
    const a = i ? middle + (i - count) * band : -H;
    const b = i === themes.length - 1 ? 2 * H : middle + (i + 1 - count) * band + 0.4;
    return `<rect x="${round(a)}" y="${-H}" width="${round(b - a)}" height="${3 * H}" fill="${color(t)}"/>`;
  }).join("") + "</g>";

// ---- The text, outlined and centered, with the same space between the lines

const font = opentype.loadSync(FONT);
// The first and last line as wide as they fit in the hexagon; the middle one smaller
const width = (text: string, size: number) => font.getAdvanceWidth(text, size);
const big = (0.7 * W) / Math.max(width(LINES[0], 1), width(LINES[2], 1));
const sizes = [big, big * 0.62, big];
/** The space between one line's letters and the next's */
const GAP = big * 0.2;
// The lines at baseline 0, to measure how high and low their letters go
const boxes = LINES.map((line, i) => font.getPath(line, 0, 0, sizes[i]).getBoundingBox());
const blockHeight = boxes.reduce((sum, box) => sum + box.y2 - box.y1, 0) + GAP * (LINES.length - 1);
let top = cy - blockHeight / 2;
const text = LINES.map((line, i) => {
  const baseline = top - boxes[i].y1;
  top += boxes[i].y2 - boxes[i].y1 + GAP;
  return font.getPath(line, cx - width(line, sizes[i]) / 2, baseline, sizes[i]).toPathData(2);
}).join("");

const logo = `
<defs>
<clipPath id="hex"><path d="${edge}"/></clipPath>
<clipPath id="text"><path d="${text}"/></clipPath>
</defs>
<g clip-path="url(#hex)">
<g>${stripes((t) => t.background)}</g>
<g clip-path="url(#text)">${stripes((t) => t[TEXT])}</g>
</g>
<path d="${edge}" fill="none" stroke="${BORDER}" stroke-width="${BORDER_WIDTH}" stroke-linejoin="round"/>`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round(W)} ${H}" width="${round(W)}" height="${H}">
<title>RStudio Themes for Positron</title>
${logo}
</svg>
`;
// The same, in the middle of a square
const square = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${round((W - H) / 2)} 0 ${H} ${H}" width="${H}" height="${H}">${logo}</svg>`;

writeFileSync(SVG_OUT, svg);
await sharp(Buffer.from(svg), { density: 72 * PNG_SCALE }).png().toFile(PNG_OUT);
await sharp(Buffer.from(square), { density: (72 * ICON_SIZE) / H }).resize(ICON_SIZE, ICON_SIZE).png().toFile(ICON_OUT);
console.log(`Wrote ${SVG_OUT}, ${ICON_OUT}, and ${PNG_OUT} (${Math.round(W * PNG_SCALE)} × ${H * PNG_SCALE}): ${themes.length} stripes of ${STRIPE_PX} px, ${count} light and ${count} dark themes of the ${all.length}`);
for (const t of themes) console.log(`  ${t.background} ${t[TEXT]} ${t.label} (${t.surface})`);
