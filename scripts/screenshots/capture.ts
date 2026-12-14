// Screenshot Positron with every bundled theme.
//
//   npm run screenshots:capture [-- --only <label>] [--resume] [--no-build] [--keep] [--debug]
//
// Builds the VSIX, installs it (and Quarto) into a throwaway Positron profile,
// opens the previews' sample (src/core/sample.qmd) with R running, and saves one PNG per theme to screenshots/.
// Leave the window alone while it runs: it needs to stay focused. With --keep,
// Positron stays open afterwards (quit with Ctrl+C).

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { _electron, type ElectronApplication, type Page } from "playwright-core";
import { SAMPLE_FILE } from "../../src/core/sample.ts";
import { editorBackground, HEIGHT, OUT, pkg, ROOT, screenshotPath, type Theme, themes as allThemes, WIDTH } from "./config.ts";

const POSITRON = process.env.POSITRON_APP ?? "/Applications/Positron.app";
const ELECTRON = join(POSITRON, "Contents/MacOS/Positron");
const CLI = join(POSITRON, "Contents/Resources/app/bin/code");
const QUARTO = "quarto.quarto@1.140.0";
// A fixed path, because the console shows the working directory
const PROFILE = "/tmp/positron-screenshots";

const { values: opts } = parseArgs({
  options: {
    only: { type: "string" },
    resume: { type: "boolean", default: false },
    "no-build": { type: "boolean", default: false },
    keep: { type: "boolean", default: false },
    debug: { type: "boolean", default: false },
  },
});

const themes = allThemes.filter((t) => !opts.only || t.label.toLowerCase().includes(opts.only.toLowerCase()));
if (themes.length === 0) throw new Error(`No theme matches “${opts.only}”`);

// Commands without a default shortcut, bound to chords nobody uses.
const KEYS = {
  fourPane: "Control+Alt+Shift+F1",
  clearNotifications: "Control+Alt+Shift+F2",
  dnd: "Control+Alt+Shift+F3",
  clearConsole: "Control+Alt+Shift+F4",
  focusConsole: "Control+Alt+Shift+F5",
  focusEditor: "Control+Alt+Shift+F6",
  cursorTop: "Control+Alt+Shift+F7",
  cursorDown: "Control+Alt+Shift+F8",
  reveal: "Control+Alt+Shift+F9",
  closePanels: "Control+Alt+Shift+F10",
};
const CURSOR_LINE = 4; // 1-based line the cursor rests on (an empty line)
const EDITOR_HEIGHT = 545; // points, enough for all of the sample
const TOP_LINE = 1; // 1-based line shown at the top of the editor

const settings = (theme: string) => ({
  "workbench.colorTheme": theme,
  "quarto.cells.background.color": "useTheme",
  "workbench.startupEditor": "none",
  "workbench.tips.enabled": false,
  "workbench.enableExperiments": false,
  "workbench.editor.enablePreview": false,
  "workbench.activity.showAccounts": false,
  "window.restoreWindows": "none",
  "window.zoomLevel": 0,
  "telemetry.telemetryLevel": "off",
  "update.mode": "none",
  "extensions.autoCheckUpdates": false,
  "extensions.autoUpdate": false,
  "extensions.ignoreRecommendations": true,
  "security.workspace.trust.enabled": false,
  "git.enabled": false,
  "files.hotExit": "off",
  "files.exclude": { "**/.quarto": true },
  // These show live numbers
  "memoryUsage.enabled": false,
  "console.showResourceMonitor": false,
  "positron.r.diagnostics.enabled": false,
  "problems.decorations.enabled": false,
  // Nor for the Python in the sample (`re` isn't imported)
  "quarto.cells.diagnostics.enabled": false,
  "ruff.lint.enable": false,
  "python.pyrefly.disableTypeErrors": true,
  "editor.fontFamily": "Menlo, Monaco, 'Courier New', monospace",
  "editor.fontSize": 12,
  "editor.lineHeight": 18,
  "editor.cursorBlinking": "solid",
  "editor.hover.enabled": false,
  "editor.occurrencesHighlight": "off",
  "editor.selectionHighlight": false,
  "editor.matchBrackets": "never",
  "editor.lightbulb.enabled": "off",
  "editor.stickyScroll.enabled": false,
  "editor.inlayHints.enabled": "off",
  "editor.minimap.enabled": false,
  "editor.codeLens": false,
  "editor.quickSuggestions": { other: false, comments: false, strings: false },
  "editor.parameterHints.enabled": false,
});

const keybindings = [
  [KEYS.fourPane, "workbench.action.positronFourPaneDataScienceLayout"],
  [KEYS.clearNotifications, "notifications.clearAll"],
  [KEYS.dnd, "notifications.toggleDoNotDisturbMode"],
  [KEYS.clearConsole, "workbench.action.positronConsole.clearConsole"],
  [KEYS.focusConsole, "workbench.action.positronConsole.focusConsole"],
  [KEYS.focusEditor, "workbench.action.focusActiveEditorGroup"],
  [KEYS.cursorTop, "cursorTop"],
  [KEYS.cursorDown, "cursorMove", { to: "down", by: "line", value: CURSOR_LINE - 1 }],
  [KEYS.reveal, "revealLine", { lineNumber: TOP_LINE - 1, at: "top" }],
  [KEYS.closePanels, "workbench.action.closeQuickOpen"],
].map(([key, command, args]) => ({ key: (key as string).toLowerCase().replace("control", "ctrl"), command, ...(args ? { args } : {}) }));

// Drawn once, so the Plots pane has (deterministic) content.
const PLOT_CODE = 'plot(mpg ~ hp, data = mtcars, col = factor(cyl), pch = 19, main = "Fuel economy")';
// Run in a cleared console for every theme: Positron keeps the colors of
// earlier console input when the theme changes, so it has to be run anew.
const CONSOLE_CODE = [
  "fit <- lm(mpg ~ hp + factor(cyl), data = mtcars)",
  "round(coef(fit), 2)",
];
const CONSOLE_DONE = "factor(cyl)8"; // in the output of the last line

// ---- Setup ------------------------------------------------------------------

function sh(cmd: string, args: string[]) {
  execFileSync(cmd, args, { cwd: ROOT, stdio: ["ignore", "inherit", "inherit"] });
}

function prepareProfile(): { dir: string; workspace: string } {
  const vsix = join(ROOT, `${pkg.name}-${pkg.version}.vsix`);
  if (!opts["no-build"]) sh("npm", ["run", "package"]);
  if (!existsSync(vsix)) throw new Error(`Missing ${vsix}; run without --no-build`);

  const dir = PROFILE;
  rmSync(dir, { recursive: true, force: true });
  const user = join(dir, "user");
  const workspace = join(dir, "fuel-economy");
  mkdirSync(join(user, "User"), { recursive: true });
  mkdirSync(workspace, { recursive: true });
  writeFileSync(join(user, "User/settings.json"), JSON.stringify(settings(themes[0].label), null, 2));
  writeFileSync(join(user, "User/keybindings.json"), JSON.stringify(keybindings, null, 2));
  copyFileSync(join(ROOT, "src/core/sample.qmd"), join(workspace, SAMPLE_FILE));
  writeFileSync(join(workspace, "_quarto.yml"), "project:\n  type: default\n");
  writeFileSync(join(workspace, "README.md"), "# Fuel economy\n");

  const base = [`--user-data-dir=${user}`, `--extensions-dir=${join(dir, "extensions")}`];
  sh(CLI, [...base, "--install-extension", vsix, "--install-extension", QUARTO]);
  return { dir, workspace };
}

// ---- Driving Positron ------------------------------------------------------

async function launch(dir: string, workspace: string) {
  const app = await _electron.launch({
    executablePath: ELECTRON,
    cwd: dir, // some extensions write logs to the working directory
    args: [
      workspace,
      join(workspace, SAMPLE_FILE),
      `--user-data-dir=${join(dir, "user")}`,
      `--extensions-dir=${join(dir, "extensions")}`,
      "--skip-welcome",
      "--skip-release-notes",
      "--disable-workspace-trust",
      "--disable-updates",
      // Asks to sign in to GitHub, which badges the Accounts icon
      "--disable-extension=github.vscode-pull-request-github",
      // Lint the Python chunk, which shows up as a problem
      "--disable-extension=charliermarsh.ruff",
      "--disable-extension=meta.pyrefly",
    ],
  });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }, [width, height]) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setContentBounds({ x: 0, y: 0, width, height });
  }, [WIDTH, HEIGHT]);
  await page.locator(".monaco-workbench").waitFor({ timeout: 60_000 });
  const size = await page.evaluate(() => [innerWidth, innerHeight]);
  if (size[0] !== WIDTH || size[1] !== HEIGHT) {
    throw new Error(`The window is ${size.join("×")} instead of ${WIDTH}×${HEIGHT} points; is the screen big enough?`);
  }
  await focusWindow(app, page);
  // Quarto is active once it shows its version in the status bar
  await page.locator(".statusbar-item", { hasText: /^Quarto: / }).waitFor({ timeout: 60_000 });
  await page.locator(".monaco-editor .view-line", { hasText: "Fuel economy" }).first().waitFor();
  // R is ready once the console has an input line
  await page.locator(".console-instance .console-input .view-line").first().waitFor({ timeout: 60_000 });
  return { app, page };
}

async function focusWindow(app: ElectronApplication, page: Page) {
  for (let i = 0; i < 20; i++) {
    await app.evaluate(({ app, BrowserWindow }) => {
      app.focus({ steal: true });
      BrowserWindow.getAllWindows()[0].focus();
    });
    if (await page.evaluate(() => document.hasFocus())) return;
    await page.waitForTimeout(250);
  }
  throw new Error("Couldn't focus the Positron window");
}

/** Close notifications, quick picks and hovers. */
async function dismiss(page: Page) {
  await page.keyboard.press("Escape");
  await page.keyboard.press(KEYS.closePanels);
  await page.keyboard.press(KEYS.clearNotifications);
  await page.waitForTimeout(100);
}

/** Drag the sash between the editor and the console so the editor gets `editorHeight` points. */
async function resizePanel(page: Page, editorHeight: number) {
  const editor = await page.locator(".part.editor").boundingBox();
  if (!editor) throw new Error("No editor part");
  const x = editor.x + editor.width / 2;
  const y = editor.y + editor.height + 1;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, editor.y + editorHeight, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(500);
}

async function runInConsole(page: Page, lines: string[]) {
  await page.keyboard.press(KEYS.focusConsole);
  await page.keyboard.press(KEYS.clearConsole);
  for (const line of lines) {
    await page.keyboard.insertText(line);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
  }
}

async function prepareUi(page: Page) {
  await page.keyboard.press(KEYS.dnd);
  await page.keyboard.press(KEYS.fourPane);
  await page.waitForTimeout(1000);
  await dismiss(page);
  await resizePanel(page, EDITOR_HEIGHT);
  await runInConsole(page, [PLOT_CODE]);
  await page.locator(".positron-plots-container img, .plot-instance img").first().waitFor({ timeout: 30_000 });
  await page.mouse.move(WIDTH / 2, 3); // park the mouse on the title bar, away from hovers
  await page.waitForTimeout(2000);
  await dismiss(page);
}

/**
 * Redo what Positron doesn't repaint on a theme change: the console input's
 * colors and the cursor's mark in the editor's overview ruler.
 */
async function refresh(page: Page) {
  await runInConsole(page, CONSOLE_CODE);
  await page.locator(".console-instance", { hasText: CONSOLE_DONE }).waitFor();
  await page.locator('.top-action-bar-session-picker-face [data-testid="runtime-status-idle"]').waitFor();
  await page.keyboard.press(KEYS.focusEditor);
  await page.keyboard.press(KEYS.cursorTop);
  await page.keyboard.press(KEYS.cursorDown);
  await page.keyboard.press(KEYS.reveal);
}

async function debugDump(page: Page) {
  const info = await page.evaluate(() => ({
    badges: [...document.querySelectorAll(".activitybar .action-item")]
      .filter((el) => el.querySelector(".badge-content")?.textContent)
      .map((el) => `${el.getAttribute("aria-label") ?? el.textContent}: ${el.querySelector(".badge-content")!.textContent}`),
    notifications: [...document.querySelectorAll(".notification-list-item-message")].map((el) => el.textContent),
    editorLines: document.querySelectorAll(".part.editor .view-line").length,
  }));
  console.log(JSON.stringify(info, null, 2));
  await page.locator(".part.panel .action-label", { hasText: /^Problems$/i }).click();
  await page.waitForTimeout(1000);
  console.log("Problems:", await page.locator(".markers-panel").innerText());
  await page.locator(".part.panel .action-label", { hasText: /^Console$/i }).click();
}

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

async function applyTheme(page: Page, dir: string, theme: Theme) {
  writeFileSync(join(dir, "user/User/settings.json"), JSON.stringify(settings(theme.label), null, 2));
  const expected = rgb(editorBackground(theme));
  await page.waitForFunction(
    (bg) => {
      const el = document.querySelector(".part.editor .monaco-editor-background");
      return el && getComputedStyle(el).backgroundColor === bg;
    },
    expected,
    { timeout: 15_000 },
  );
}

/** Let the Quarto cell backgrounds, semantic tokens and panes repaint. */
async function settle(page: Page) {
  await page.waitForTimeout(800);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

// ---- Main ------------------------------------------------------------------

const { dir, workspace } = prepareProfile();
mkdirSync(OUT, { recursive: true });

// The first launch installs Positron's bootstrapped extensions; let it settle
// and start again so the real run begins from a quiet, fully installed state.
console.log("Warming up Positron...");
{
  const { app, page } = await launch(dir, workspace);
  await page.waitForTimeout(15_000);
  await app.close();
}

const { app, page } = await launch(dir, workspace);
try {
  await prepareUi(page);
  if (opts.debug) await debugDump(page);

  let n = 0;
  for (const theme of themes) {
    n++;
    const file = screenshotPath(theme);
    if (opts.resume && existsSync(file)) continue;
    await applyTheme(page, dir, theme);
    await refresh(page);
    await settle(page);
    await dismiss(page);
    await focusWindow(app, page);
    await page.screenshot({ path: file, animations: "disabled", caret: "initial" });
    console.log(`[${n}/${themes.length}] ${theme.label}`);
  }
} finally {
  if (opts.keep) console.log(`Kept Positron open with profile ${dir}`);
  else {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
console.log(`Screenshots in ${OUT}`);
