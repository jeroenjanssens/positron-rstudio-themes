// Check where the previews draw their icons: for each icon of the real app
// (from Positron's layout dump, or RStudio's measured icons), find the drawn
// glyph (the pixels that differ from the background) in both screenshots, and
// list the icons whose glyph is in another place or has another size.
//
//   npm run previews:icons [-- <theme slug>] [--app rstudio]
//   npm run previews:icons -- --app rstudio --all   (a summary for every theme)
//
// For RStudio, the icons are the ones it measured (rstudio-icons.json, every
// icon), plus the theme's own images from its layout dump (themes like Elm move
// them).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { ALL, OUT, slug, themes } from "./config.ts";

const app = process.argv.includes("--app") ? process.argv[process.argv.indexOf("--app") + 1] : "positron";
const theme = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--app") ?? "rstudio-cobalt";
const MEASURED = JSON.parse(readFileSync(join(import.meta.dirname, "../../src/site/preview/rstudio-icons.json"), "utf8")) as Record<"light" | "dark", { x: number; y: number; w: number; h: number; file: string }[]>;
const MAX_OFF = Number(process.env.T ?? 1);

async function image(file: string) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = (x: number, y: number) => {
    const i = (y * info.width + x) * 3;
    return [data[i], data[i + 1], data[i + 2]];
  };
  /** The bounding box of the glyph in a box (in points), or undefined if it's empty */
  return (x: number, y: number, w: number, h: number) => {
    const [x0, y0, x1, y1] = [Math.round(x * 2), Math.round(y * 2), Math.round((x + w) * 2), Math.round((y + h) * 2)];
    // The background: the most common color just around the box (icons like
    // separators fill theirs)
    const counts = new Map<string, number>();
    const count = (xx: number, yy: number) => {
      if (xx < 0 || yy < 0 || xx >= info.width || yy >= info.height) return;
      const key = px(xx, yy).join();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    };
    for (let xx = x0 - 2; xx < x1 + 2; xx++) for (const yy of [y0 - 2, y0 - 1, y1, y1 + 1]) count(xx, yy);
    for (let yy = y0; yy < y1; yy++) for (const xx of [x0 - 2, x0 - 1, x1, x1 + 1]) count(xx, yy);
    const bg = [...counts].sort((a, b) => b[1] - a[1])[0][0].split(",").map(Number);
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const c = px(xx, yy);
        if (Math.max(...c.map((v, i) => Math.abs(v - bg[i]))) < 48) continue;
        [minX, minY, maxX, maxY] = [Math.min(minX, xx), Math.min(minY, yy), Math.max(maxX, xx), Math.max(maxY, yy)];
      }
    }
    if (minX === Infinity) return undefined;
    return { x: minX / 2, y: minY / 2, w: (maxX - minX + 1) / 2, h: (maxY - minY + 1) / 2 };
  };
}

/** The icons that are off in a theme's preview, one line each */
async function check(theme: string, dark: boolean): Promise<{ lines: string[]; count: number }> {
  const real = await image(join(OUT, app, `${theme}.png`));
  const mock = await image(join(OUT, `mock-${app}`, `${theme}.png`));
  const own = (pattern: RegExp, min: number) =>
    readFileSync(join(OUT, app, `${theme}.txt`), "utf8")
      .split("\n")
      .map((line) => line.match(pattern))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => ({ name: m[1], rect: m.slice(2, 6).map(Number) }))
      .filter((i) => i.rect[2] >= min && i.rect[3] >= min && i.rect[2] <= 64 && i.rect[3] <= 64);
  let icons: { name: string; rect: number[] }[];
  if (app === "rstudio") {
    const dumped = own(/^\s*(img\S*|\S+(?= .*bgimg=url\())(?!.*visibility) \[([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\]/, 4).filter((i) => !/ace_/.test(i.name));
    const measured = MEASURED[dark ? "dark" : "light"].map((i) => ({ name: i.file.replace(/\.\w+$/, ""), rect: [i.x, i.y, i.w, i.h] }));
    // The dump's, and the measured ones it doesn't have
    const near = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) < 3 && Math.abs(a[1] - b[1]) < 3;
    icons = [...dumped, ...measured.filter((m) => !dumped.some((d) => near(d.rect, m.rect)))];
  } else {
    icons = own(/\.codicon-([\w-]+).*?\[([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\]/, 8);
  }
  const lines: string[] = [];
  for (const { name, rect } of icons) {
    const [x, y, w, h] = rect;
    const a = real(x, y, w, h);
    const b = mock(x, y, w, h);
    if (!a) continue;
    if (!b) {
      lines.push(`${name.padEnd(36)} at ${rect.join(",")}: missing in the preview`);
      continue;
    }
    const d = [b.x + b.w / 2 - (a.x + a.w / 2), b.y + b.h / 2 - (a.y + a.h / 2), b.w - a.w, b.h - a.h].map((v) => Math.round(v * 2) / 2);
    if (d.some((v) => Math.abs(v) > MAX_OFF)) lines.push(`${name.padEnd(36)} at ${rect.join(",")}: center off by ${d[0]},${d[1]}, size by ${d[2]},${d[3]} (real ${a.w}×${a.h})`);
  }
  return { lines, count: icons.length };
}

if (ALL) {
  let fine = 0;
  for (const t of themes) {
    const { lines, count } = await check(slug(t), t.dark);
    if (lines.length) console.log(`${t.label}: ${lines.length} of ${count} off\n${lines.map((l) => "  " + l).join("\n")}`);
    else fine++;
  }
  console.log(`all icons in place: ${fine}/${themes.length}`);
} else {
  const { lines, count } = await check(theme, JSON.parse(readFileSync(join(import.meta.dirname, "../../themes", `${theme}.json`), "utf8")).type === "dark");
  for (const line of lines) console.log(line);
  console.log(`${count} icons, ${lines.length} off by more than ${MAX_OFF} point${MAX_OFF === 1 ? "" : "s"}`);
}
