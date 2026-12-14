// Screenshot the real RStudio with each theme in config.ts, in the same state
// as the website's preview, to compare them (see compose.ts).
//
//   npm run previews:rstudio
//
// RStudio allows only one instance, so quit RStudio first; this script won't
// start while it runs. It uses a separate, throwaway configuration (your own
// settings, themes, and sessions aren't touched), and stops only the RStudio
// it started.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { SAMPLE_FILE } from "../../src/core/sample.ts";
import { RSTUDIO_SPLIT } from "../../src/site/preview/rstudio.ts";
import { launchRStudio, run, SOURCE_EDITOR } from "./rstudio-app.ts";
import { dumpLayout } from "./layout.ts";
import { CONSOLE, CONSOLE_DONE, FILES, HEIGHT, OUT, ROOT, SELECTION, slug, themes, vendorPath, WIDTH } from "./config.ts";

const STRUCTURE = readFileSync(join(import.meta.dirname, "structure-dump.js"), "utf8");
const ICONS = readFileSync(join(import.meta.dirname, "icon-dump.js"), "utf8");
/** RStudio's icons, for the preview: one set for light themes and one for dark */
const ICON_DIR = join(ROOT, "src/site/preview/rstudio-icons");
const icons: Partial<Record<"light" | "dark", Icon[]>> = {};

interface Icon {
  x: number;
  y: number;
  w: number;
  h: number;
  position: string;
  size: string;
  repeat: string;
  opacity: number;
  filter: string;
  data?: string;
  file?: string;
}

/** Save the icons as files, one per distinct image, and a list of where they go */
function saveIcons() {
  rmSync(ICON_DIR, { recursive: true, force: true });
  mkdirSync(ICON_DIR, { recursive: true });
  for (const set of Object.values(icons)) {
    for (const icon of set!) {
      const [, type, base64] = icon.data!.match(/^data:image\/([a-z+]+);base64,(.*)$/)!;
      const file = `${createHash("sha1").update(base64).digest("hex").slice(0, 10)}.${type === "svg+xml" ? "svg" : type}`;
      writeFileSync(join(ICON_DIR, file), Buffer.from(base64, "base64"));
      delete icon.data;
      icon.file = file;
    }
  }
  // Light first, whichever was measured first, so the file only changes when the icons do
  writeFileSync(join(ROOT, "src/site/preview/rstudio-icons.json"), JSON.stringify({ light: icons.light, dark: icons.dark }, null, 1) + "\n");
}
const DIR = "/tmp/previews-rstudio";
const PORT = 9333;

async function select(page: Page) {
  await page.keyboard.press("Control+1"); // focus the editor
  await page.waitForTimeout(300);
  // Through Ace, which RStudio's editor is: its keyboard shortcuts differ by platform
  const { line, from, to } = SELECTION;
  await page.evaluate(`(() => {
    const editor = ${SOURCE_EDITOR};
    editor.selection.setSelectionRange({ start: { row: ${line - 1}, column: ${from - 1} }, end: { row: ${line - 1}, column: ${to - 1} } });
    editor.focus();
  })()`);
}

const { browser, page, stop } = await launchRStudio({ dir: DIR, port: PORT, files: FILES, open: SAMPLE_FILE });
try {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: false });
  await page.evaluate(() => window.dispatchEvent(new Event("resize")));
  await page.waitForTimeout(3000);
  await setSplit(page);

  mkdirSync(join(OUT, "rstudio"), { recursive: true });
  for (const theme of themes) {
    if (theme.source !== "rstudio") await run(page, `invisible(.rs.api.addTheme("${vendorPath(theme)}", force = TRUE))`);
    await run(page, `.rs.api.applyTheme("${theme.rsName}")`);
    await page.waitForTimeout(2500);
    await page.keyboard.press("Control+l"); // clear the console
    for (const line of CONSOLE) await run(page, line);
    await page.locator("#rstudio_console_output", { hasText: CONSOLE_DONE }).waitFor();
    await select(page);
    await page.mouse.move(WIDTH / 2, 2);
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(OUT, "rstudio", `${slug(theme)}.png`), caret: "initial" });
    await dumpLayout(page, join(OUT, "rstudio", `${slug(theme)}.txt`));
    if (theme === themes[0]) writeFileSync(join(OUT, "rstudio", "structure.txt"), (await page.evaluate(STRUCTURE)) + "\n");
    const mode = theme.dark ? "dark" : "light";
    if (!icons[mode] && theme.source === "rstudio") icons[mode] = JSON.parse(await page.evaluate(ICONS));
    console.log(theme.label);
  }
  if (icons.light && icons.dark) saveIcons();
} finally {
  await browser.close().catch(() => {});
  await stop();
}

/**
 * Put the splitter between the editor and the console where the preview has
 * it (see RSTUDIO_SPLIT): RStudio picks the split itself at startup,
 * and it isn't the same every time.
 */
async function setSplit(page: Page) {
  const SPLIT = RSTUDIO_SPLIT + 3.5; // the middle of the splitter
  // A drag can end a few points from where the mouse went, and short drags
  // don't move it at all: aim off by the last miss, from a bit away
  let miss = 0;
  for (let i = 0; i < 4; i++) {
    const boxes = await page.locator(".gwt-SplitLayoutPanel-VDragger").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    const left = boxes.find((b) => b.x < 100 && b.width > 0 && b.height > 0);
    if (!left) throw new Error("No splitter between the editor and the console");
    const y = left.y + left.height / 2;
    if (process.env.DEBUG) console.log("splitter at", y, JSON.stringify(left));
    if (Math.abs(y - SPLIT) < 0.5) return;
    const x = left.x + left.width / 2;
    const target = SPLIT - miss;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + (target < y ? 40 : -40), { steps: 4 });
    await page.mouse.move(x, target, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(1000);
    const after = (await page.locator(".gwt-SplitLayoutPanel-VDragger").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))).find((b) => b.x < 100 && b.width > 0 && b.height > 0)!;
    miss += after.y + after.height / 2 - target;
  }
  throw new Error("Couldn't move the splitter between the editor and the console");
}

