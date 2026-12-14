// Compare where the RStudio preview puts each text with where RStudio does
// (its layout dump from rstudio.ts), and list the ones that are off.
//
//   npm run previews:check [-- <theme slug> <.rstheme file in vendor/> <light|dark>]
//   npm run previews:check -- --app positron [<theme slug>]
//   npm run previews:check -- --all      (every RStudio theme; a summary per theme)
//
// T=<points> sets how far off counts (default 1.5).

import * as esbuild from "esbuild";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { ALL, slug, themes } from "./config.ts";

const T = Number(process.env.T ?? 1.5);
const positron = process.argv.includes("--app") && process.argv[process.argv.indexOf("--app") + 1] === "positron";
const args = process.argv.slice(2).filter((a, i, all) => a !== "--app" && all[i - 1] !== "--app" && a !== "--all");
const theme = args[0] ?? (positron ? "rstudio-cobalt" : "rstudio-textmate-default");
const file = args[1] ?? "rstudio/textmate.rstheme";
const dark = args[2] === "dark";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
const out = positron ? undefined : await esbuild.build({ stdin: { contents: `export { rstudioDocument } from "./src/site/preview/rstudio.ts";`, resolveDir: process.cwd(), loader: "ts" }, bundle: true, format: "esm", write: false, platform: "node" });
const { rstudioDocument } = out ? await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")) : {};
/** The RStudio preview's layout dump for a theme. */
async function rstudioMock(file: string, dark: boolean): Promise<string> {
  // The icons don't matter here
  await page.setContent(rstudioDocument(readFileSync(`vendor/${file}`, "utf8"), dark, "file:///nonexistent/"));
  return (await page.evaluate(readFileSync("scripts/previews/layout-dump.js", "utf8"))) as string;
}
let mock = "";
if (ALL && !positron) {
  let fine = 0;
  for (const t of themes) {
    const lines = compare(readFileSync(`screenshots/previews/rstudio/${slug(t)}.txt`, "utf8"), await rstudioMock(t.file, t.dark));
    if (lines.length) console.log(`${t.label}: ${lines.length} off\n${lines.map((l) => "  " + l).join("\n")}`);
    else fine++;
  }
  console.log(`all texts in place: ${fine}/${themes.length}`);
} else if (positron) {
  const out = await esbuild.build({ stdin: { contents: `import { positronPreview } from "./src/site/preview/positron.ts"; (window as any).render = (t: any) => document.body.append(positronPreview(t));`, resolveDir: process.cwd(), loader: "ts" }, bundle: true, format: "iife", write: false });
  await page.setContent(`<!doctype html><style>body { margin: 0 }</style>`);
  await page.addScriptTag({ content: out.outputFiles[0].text });
  await page.evaluate(`render(${readFileSync(`themes/${theme}.json`, "utf8")})`);
  mock = (await page.evaluate(readFileSync("scripts/previews/layout-dump.js", "utf8"))) as string;
} else {
  mock = await rstudioMock(file, dark);
}
await browser.close();
if (mock) for (const line of compare(readFileSync(`screenshots/previews/${positron ? "positron" : "rstudio"}/${theme}.txt`, "utf8"), mock)) console.log(line);

function texts(dump: string) {
  const map = new Map<string, { rect: number[]; font: string }[]>();
  for (const line of dump.split("\n")) {
    const m = line.match(/\[([-\d.,]+)\].*?"(.+?)" font=(\S+ \S+)/);
    if (!m) continue;
    // Positron uppercases some labels with CSS
    const text = positron ? m[2].toUpperCase() : m[2];
    const list = map.get(text) ?? [];
    list.push({ rect: m[1].split(",").map(Number), font: m[3] });
    map.set(text, list);
  }
  return map;
}

/** The texts that are missing from, or off in, the preview's dump. */
function compare(realDump: string, mockDump: string): string[] {
  const ours = texts(mockDump);
  const lines: string[] = [];
  for (const [text, list] of texts(realDump)) {
    // The line height in the font doesn't move the text (the box's height shows it)
    const size = (font: string) => font.replace(/\/.*/, "");
    for (const r of list) {
      // 1×1 boxes are placeholders and labels for screen readers, not text you see
      if (r.rect[2] <= 1 && r.rect[3] <= 1) continue;
      // The closest one with the same text: some texts are there more than once
      const o = (ours.get(text) ?? []).reduce<{ rect: number[]; font: string } | undefined>(
        (best, c) => (!best || Math.hypot(c.rect[0] - r.rect[0], c.rect[1] - r.rect[1]) < Math.hypot(best.rect[0] - r.rect[0], best.rect[1] - r.rect[1]) ? c : best),
        undefined,
      );
      if (!o) {
        lines.push(`MISSING  "${text.slice(0, 40)}" at ${r.rect.join(",")}`);
        continue;
      }
      const d = r.rect.map((v, i) => Math.round((o.rect[i] - v) * 10) / 10);
      // Where the text starts; the boxes' sizes differ when RStudio measures a table cell and the preview a label in it
      if (Math.abs(d[0]) > T || Math.abs(d[1]) > T || size(o.font) !== size(r.font)) lines.push(`"${text.slice(0, 30)}" real [${r.rect.join(",")}] ${r.font}  diff [${d.join(",")}] ${size(o.font) !== size(r.font) ? "font " + o.font : ""}`);
    }
  }
  return lines;
}
