// Screenshot the website's previews at full size, for each theme in
// config.ts, to compare them with the real apps (see compose.ts).
//
//   npm run previews:mocks [-- --current-line]
//
// With --current-line, Positron's preview in the theme editor's other state
// (into mock-positron-current-line/; compare with previews:positron -- --current-line).

import * as esbuild from "esbuild";
import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright-core";
import { encodeEdits } from "../../src/core/edits.ts";
import { dirFor, EDITS, HEIGHT, OUT, ROOT, slug, themes, WIDTH } from "./config.ts";

const bundle = await esbuild.build({ entryPoints: [join(import.meta.dirname, "harness.ts")], bundle: true, format: "esm", target: "es2022", write: false });
const CODICONS = join(ROOT, "node_modules/@vscode/codicons/dist");
const page = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/codicon.css">
<style>html, body { margin: 0; background: #888; }</style><script type="module" src="/harness.js"></script>`;
const TYPES: Record<string, string> = { ".json": "application/json", ".css": "text/css", ".ttf": "font/ttf", ".js": "text/javascript", ".rstheme": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".gif": "image/gif" };

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url!, "http://x").pathname);
  try {
    if (path === "/") return res.writeHead(200, { "content-type": "text/html" }).end(page);
    if (path === "/harness.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(bundle.outputFiles[0].text);
    const file = path.startsWith("/codicon.")
      ? join(CODICONS, path)
      : path.startsWith("/assets/rstudio-icons/")
        ? join(ROOT, "src/site/preview/rstudio-icons", path.slice("/assets/rstudio-icons/".length))
        : join(ROOT, normalize(path));
    if (!file.startsWith(ROOT)) throw new Error("outside");
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  } catch {
    res.writeHead(404).end();
  }
}).listen(0);
const port = (server.address() as { port: number }).port;

const executablePath = process.env.CHROME;
// Headless Chrome hides scrollbars, which the previews have (styled like the apps')
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), ignoreDefaultArgs: ["--hide-scrollbars"] });
const tab = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 2 });
tab.on("pageerror", (e) => console.error(e));
const only = process.argv[2]?.startsWith("--") ? undefined : process.argv[2];
const edits = EDITS ? `&e=${encodeEdits(EDITS)}` : "";
const currentLine = process.argv.includes("--current-line");
for (const app of currentLine ? ["positron"] : ["positron", "rstudio"]) {
  if (only && only !== app) continue;
  const dir = currentLine ? "mock-positron-current-line" : dirFor(`mock-${app}`);
  mkdirSync(join(OUT, dir), { recursive: true });
  for (const theme of themes) {
    await tab.goto(`http://localhost:${port}/?app=${app}&theme=${theme.path}&file=${encodeURIComponent(theme.file)}${edits}${currentLine ? "&state=current-line" : ""}`);
    await tab.waitForSelector("body[data-ready]");
    await tab.screenshot({ path: join(OUT, dir, `${slug(theme)}.png`) });
  }
  console.log(`${app}: ${themes.length} themes`);
}
await browser.close();
server.close();
