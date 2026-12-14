// Compare colors of the real app and the website's preview: sample the same
// spots (backgrounds, borders, selection, ...) in both screenshots, for each
// theme in config.ts, and list the ones that differ.
//
//   npm run previews:colors [-- --app rstudio] [--all] [--edits edits.json]

import { join } from "node:path";
import sharp from "sharp";
import { dirFor, OUT, slug, themes } from "./config.ts";

// [name, x, y] in window points (1200 × 800), in empty spots
const L = 218; // left edge of Positron's editor and console
const POSITRON: [string, number, number][] = [
  ["title bar", 300, 16],
  ["title bar border", 300, 31.6],
  ["top action bar", 300, 49],
  ["top action bar border", 300, 65.6],
  ["search box", 650, 49],
  ["activity bar", 24, 655],
  ["activity bar, active marker", 0.6, 90],
  ["Explorer", 120, 400],
  ["Explorer section header", 150, 112],
  ["Explorer selected row", 180, 156],
  ["Outline header", 150, 745],
  ["side bar border", L - 0.4, 400],
  ["tab strip", 600, 84],
  ["active tab", L + 5, 92],
  ["tab strip top border", L + 300, 66.4],
  ["active tab top border", L + 60, 67.4],
  ["editor toolbar", 600, 116],
  ["breadcrumbs", 800, 141],
  ["gutter", L + 4, 330],
  ["editor", 800, 300],
  // At the top of the line, above the letters
  ["selection", L + 66 + 1.5 * 7.224, 352],
  ["other occurrence", L + 66 + 7.5 * 7.224, 370],
  ["code cell", 800, 320],
  ["cell options", 800, 340],
  ["panel border", 600, 596.4],
  ["panel", 700, 613],
  ["console", 700, 760],
  ["console error", 700, 700],
  ["console error bar", L + 1.5, 700],
  ["console scrollbar", 893, 740],
  ["Session pane", 1050, 300],
  ["Session border", 900.4, 300],
  ["Variables header", 1050, 112],
  ["Data header", 1100, 192],
  ["Plots", 1050, 600],
  ["status bar", 400, 789],
];

const CODE = 60.4; // left edge of RStudio's code
const RSTUDIO: [string, number, number][] = [
  ["main toolbar", 600, 12],
  ["main toolbar border", 600, 23.6],
  ["window, between panes", 648.5, 200],
  ["splitter, right", 900, 312.5],
  ["source pane border", 8.4, 300],
  ["source tab strip", 400, 42],
  ["source tab", 12, 52],
  ["source toolbar", 395, 66],
  ["source mode bar", 300, 88],
  ["gutter", 12, 330],
  ["editor", 400, 240],
  ["print margin", 637.2, 240],
  ["selection", CODE + 1.5 * 7.2, 289],
  ["chunk", 560, 300],
  ["status bar", 300, 614],
  ["console tab strip", 400, 641],
  ["inactive tab", 100, 650.5],
  ["console toolbar", 450, 665],
  ["console", 400, 775],
  ["console error", 400, 735],
  ["console error bar", 9.6, 720],
  ["console scrollbar", 636, 760],
  ["Environment tab", 656, 45],
  ["Environment toolbar", 1000, 65],
  ["Environment, 2nd toolbar", 950, 88],
  ["Environment list", 900, 250],
  ["Environment search box", 1150, 89],
  ["Data header", 900, 110],
  ["Files toolbar", 1050, 350],
  ["Files path bar", 1000, 372],
  ["Files header", 1180, 392],
  ["Files list", 1000, 600],
];
const app = process.argv.includes("--app") ? process.argv[process.argv.indexOf("--app") + 1] : "positron";
const SPOTS = app === "rstudio" ? RSTUDIO : POSITRON;

async function pixels(file: string) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return (x: number, y: number) => {
    const i = (Math.floor(y * 2) * info.width + Math.floor(x * 2)) * 3;
    return [data[i], data[i + 1], data[i + 2]];
  };
}
const hex = (c: number[]) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");

let mismatches = 0;
for (const theme of themes) {
  const real = await pixels(join(OUT, dirFor(app), `${slug(theme)}.png`));
  const mock = await pixels(join(OUT, dirFor(`mock-${app}`), `${slug(theme)}.png`));
  const off: string[] = [];
  for (const [name, x, y] of SPOTS) {
    const [a, b] = [real(x, y), mock(x, y)];
    const d = Math.max(...a.map((v, i) => Math.abs(v - b[i])));
    if (d > 8) off.push(`  ${name.padEnd(30)} real ${hex(a)}  preview ${hex(b)}  (off by ${d})`);
  }
  mismatches += off.length;
  console.log(`${theme.label}: ${SPOTS.length - off.length}/${SPOTS.length} match`);
  for (const line of off) console.log(line);
}
console.log(mismatches ? `${mismatches} spots differ` : "All spots match");
