// Screenshot the real Positron with each theme in config.ts, in the same
// state as the website's preview, to compare them (see compose.ts).
//
//   npm run previews:positron [-- --no-build] [--current-line]
//
// With --current-line, in the theme editor's other state: the cursor on an
// empty line, nothing selected (into positron-current-line/).
// Uses a throwaway profile with the extension installed from a fresh .vsix.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { _electron, type Page } from "playwright-core";
import { SAMPLE_CURRENT_LINE, SAMPLE_FILE } from "../../src/core/sample.ts";
import { dumpLayout } from "./layout.ts";
import { packageTheme } from "../../src/core/vsix.ts";
import { POSITRON_PANEL_TOP } from "../../src/site/preview/positron.ts";
import { CONSOLE, CONSOLE_DONE, dirFor, EDITS, editedTheme, FILES, HEIGHT, OUT, QUARTO, ROOT, SELECTION, SIDEBAR, slug, themes, WIDTH } from "./config.ts";

const POSITRON = process.env.POSITRON_APP ?? "/Applications/Positron.app";
const DIR = "/tmp/previews-positron";
const { values: opts } = parseArgs({ options: { "no-build": { type: "boolean", default: false }, edits: { type: "string" }, all: { type: "boolean", default: false }, "current-line": { type: "boolean", default: false } } });
/** Where the screenshots go: for the theme editor's current-line state, a folder of their own */
const OUT_DIR = opts["current-line"] ? "positron-current-line" : dirFor("positron");

const KEYS = {
  focusConsole: "Control+Alt+Shift+F5",
  clearConsole: "Control+Alt+Shift+F4",
  focusEditor: "Control+Alt+Shift+F6",
  clearNotifications: "Control+Alt+Shift+F2",
};
const keybindings = [
  [KEYS.focusConsole, "workbench.action.positronConsole.focusConsole"],
  [KEYS.clearConsole, "workbench.action.positronConsole.clearConsole"],
  [KEYS.focusEditor, "workbench.action.focusActiveEditorGroup"],
  [KEYS.clearNotifications, "notifications.clearAll"],
].map(([key, command]) => ({ key: key.toLowerCase().replace("control", "ctrl"), command }));

// Positron's defaults, apart from what would differ between runs
const settings = (theme: string) => ({
  "workbench.colorTheme": theme,
  "workbench.startupEditor": "none",
  "workbench.tips.enabled": false,
  "workbench.enableExperiments": false,
  "window.restoreWindows": "none",
  "telemetry.telemetryLevel": "off",
  "update.mode": "none",
  "extensions.autoCheckUpdates": false,
  "extensions.ignoreRecommendations": true,
  "security.workspace.trust.enabled": false,
  "git.enabled": false,
  "editor.cursorBlinking": "solid",
  "editor.hover.enabled": false,
  "positron.r.diagnostics.enabled": false,
  // But Python's (Ruff) are on, as by default: it flags `re` (not imported) in the sample's Python cell
  // Code lenses ("Run Cell | Run Above") take lines of their own: the previews leave them out
  "editor.codeLens": false,
});

// ---- Profile ----------------------------------------------------------------

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const vsix = join(ROOT, `${pkg.name}-${pkg.version}.vsix`);
if (!opts["no-build"]) execFileSync("npm", ["run", "package"], { cwd: ROOT, stdio: "inherit" });
if (!existsSync(vsix)) throw new Error(`Missing ${vsix}; run without --no-build`);

rmSync(DIR, { recursive: true, force: true });
const work = join(DIR, "work");
for (const [name, content] of Object.entries(FILES)) {
  mkdirSync(dirname(join(work, name)), { recursive: true });
  writeFileSync(join(work, name), content);
}
mkdirSync(join(DIR, "user/User"), { recursive: true });
writeFileSync(join(DIR, "user/User/settings.json"), JSON.stringify(settings(themes[0].label), null, 2));
writeFileSync(join(DIR, "user/User/keybindings.json"), JSON.stringify(keybindings, null, 2));
const base = [`--user-data-dir=${join(DIR, "user")}`, `--extensions-dir=${join(DIR, "extensions")}`];
execFileSync(join(POSITRON, "Contents/Resources/app/bin/code"), [...base, "--install-extension", vsix, "--install-extension", QUARTO], { stdio: "ignore" });
// With --edits, each edited theme as an extension of its own, like the theme editor's download
const label = (t: (typeof themes)[number]) => (EDITS ? `${t.label} (edited)` : t.label);
const colorsOf = (t: (typeof themes)[number]) => (EDITS ? editedTheme(t) : JSON.parse(readFileSync(join(ROOT, t.path), "utf8"))).colors;
if (EDITS) {
  mkdirSync(join(DIR, "edited"), { recursive: true });
  for (const theme of themes) {
    const file = join(DIR, "edited", `${slug(theme)}.vsix`);
    writeFileSync(file, packageTheme(editedTheme(theme)).vsix);
    execFileSync(join(POSITRON, "Contents/Resources/app/bin/code"), [...base, "--install-extension", file], { stdio: "ignore" });
  }
}

// ---- Driving Positron --------------------------------------------------------

async function launch() {
  const app = await _electron.launch({
    executablePath: join(POSITRON, "Contents/MacOS/Positron"),
    cwd: DIR,
    args: [
      work,
      join(work, SAMPLE_FILE),
      ...base,
      "--skip-welcome",
      "--skip-release-notes",
      "--disable-workspace-trust",
      "--disable-updates",
      // Positron's Python language server colors names with semantic tokens: the
      // previews show the grammar's colors, like the screenshots (scripts/screenshots/)
      "--disable-extension=meta.pyrefly",
    ],
  });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setContentBounds({ x: 0, y: 0, width, height }), [WIDTH, HEIGHT]);
  await page.locator(".monaco-workbench").waitFor({ timeout: 60_000 });
  await page.locator(".console-instance .console-input .view-line").first().waitFor({ timeout: 90_000 });
  return { app, page };
}

async function runInConsole(page: Page) {
  await page.keyboard.press(KEYS.focusConsole);
  await page.keyboard.press(KEYS.clearConsole);
  for (const line of CONSOLE) {
    await page.keyboard.insertText(line);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
  }
  await page.locator(".console-instance", { hasText: CONSOLE_DONE }).waitFor();
}

async function select(page: Page) {
  await page.keyboard.press(KEYS.focusEditor);
  if (opts["current-line"]) {
    // Just the cursor, on the empty line
    await page.keyboard.press("Control+g");
    await page.keyboard.insertText(`${SAMPLE_CURRENT_LINE + 1}:1`);
    await page.keyboard.press("Enter");
    return;
  }
  await page.keyboard.press("Control+g");
  await page.keyboard.insertText(`${SELECTION.line}:${SELECTION.from}`);
  await page.keyboard.press("Enter");
  for (let i = SELECTION.from; i < SELECTION.to; i++) await page.keyboard.press("Shift+ArrowRight");
}

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

// The first launch installs Positron's bootstrapped extensions; start again
// from a quiet, fully installed state
{
  const { app, page } = await launch();
  await page.waitForTimeout(15_000);
  await app.close();
}

/** Drag the Explorer's edge so it's `width` points wide (the previews' layout) */
async function resizeSidebar(page: Page, width: number) {
  const sidebar = await page.locator(".part.sidebar").boundingBox();
  if (!sidebar) throw new Error("No side bar");
  const y = sidebar.y + sidebar.height / 2;
  await page.mouse.move(sidebar.x + sidebar.width, y);
  await page.mouse.down();
  await page.mouse.move(sidebar.x + width, y, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(500);
}

/** Drag the edge between the editor and the panel to `top` (the previews' layout) */
async function resizePanel(page: Page, top: number) {
  for (let i = 0; i < 3; i++) {
    const panel = await page.locator(".part.panel").boundingBox();
    if (!panel) throw new Error("No panel");
    if (Math.abs(panel.y - top) < 0.5) return;
    const x = panel.x + panel.width / 2;
    await page.mouse.move(x, panel.y - 1);
    await page.mouse.down();
    await page.mouse.move(x, top - 1, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(500);
  }
  throw new Error("Couldn't move the panel's edge");
}

const { app, page } = await launch();
try {
  await page.waitForTimeout(5000);
  await resizeSidebar(page, SIDEBAR);
  await resizePanel(page, POSITRON_PANEL_TOP);
  mkdirSync(join(OUT, OUT_DIR), { recursive: true });
  for (const theme of themes) {
    writeFileSync(join(DIR, "user/User/settings.json"), JSON.stringify(settings(label(theme)), null, 2));
    const background = rgb(colorsOf(theme)["editor.background"]);
    await page.waitForFunction(
      (bg) => {
        const el = document.querySelector(".part.editor .monaco-editor-background");
        return el && getComputedStyle(el).backgroundColor === bg;
      },
      background,
      { timeout: 15_000 },
    );
    // Positron keeps the colors of earlier console input, so run it anew
    await runInConsole(page);
    await select(page);
    await page.keyboard.press(KEYS.clearNotifications);
    await page.mouse.move(WIDTH / 2, 2);
    await page.waitForTimeout(1000);
    await page.screenshot({ path: join(OUT, OUT_DIR, `${slug(theme)}.png`), animations: "disabled", caret: "initial" });
    await dumpLayout(page, join(OUT, OUT_DIR, `${slug(theme)}.txt`));
    console.log(theme.label);
  }
} finally {
  await app.close();
}
