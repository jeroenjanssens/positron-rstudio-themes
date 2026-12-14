// Start the real RStudio in a separate, throwaway configuration and drive it
// through its DevTools protocol. Used by rstudio.ts (screenshots) and
// scripts/sample.ts (the sample's tokens).
//
// RStudio allows only one instance, so this refuses to start while RStudio
// runs. Your own settings, themes, and sessions aren't touched, and stop()
// stops only the RStudio that was started here.

import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";

export const RSTUDIO = process.env.RSTUDIO_APP ?? "/Applications/RStudio.app";

/** RStudio's preferences for the previews: as default as can be, but with R function calls highlighted */
const PREFS = {
  highlight_r_function_calls: true,
  show_help_tooltip_on_idle: false,
  restore_last_project: false,
  load_workspace: "never",
  save_workspace: "never",
  check_for_updates: false,
  // A blinking cursor would be visible in some screenshots and not in others
  blinking_cursor: false,
};

export interface RStudioApp {
  browser: Browser;
  page: Page;
  /** The workspace folder, with the files */
  work: string;
  /** Stop this RStudio, and only this one */
  stop: () => Promise<void>;
}

function running(pattern: string): boolean {
  try {
    return execFileSync("pgrep", ["-f", pattern], { encoding: "utf8" }).trim() !== "";
  } catch {
    return false; // pgrep exits with 1 when nothing matches
  }
}

/** Start RStudio with these files in a fresh workspace (in `dir`), opening `open` */
export async function launchRStudio(options: { dir: string; port: number; files: Record<string, string>; open: string }): Promise<RStudioApp> {
  const { dir, port, files, open } = options;
  if (running(`${RSTUDIO}/Contents/MacOS/RStudio`)) throw new Error("RStudio is running; quit it first (it allows only one instance)");

  rmSync(dir, { recursive: true, force: true });
  const work = join(dir, "work");
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(work, name)), { recursive: true });
    writeFileSync(join(work, name), content);
  }
  mkdirSync(join(dir, "config"), { recursive: true });
  writeFileSync(join(dir, "config/rstudio-prefs.json"), JSON.stringify({ ...PREFS, initial_working_directory: work }));

  const app = spawn(join(RSTUDIO, "Contents/MacOS/RStudio"), [`--remote-debugging-port=${port}`, `--user-data-dir=${join(dir, "electron")}`, join(work, open)], {
    env: { ...process.env, RSTUDIO_CONFIG_HOME: join(dir, "config"), RSTUDIO_DATA_HOME: join(dir, "data") },
    stdio: "ignore",
  });
  console.log(`Started RStudio (pid ${app.pid})`);
  const stop = async () => {
    app.kill();
    for (let i = 0; i < 20 && app.exitCode === null && app.signalCode === null; i++) await new Promise((r) => setTimeout(r, 500));
    if (app.exitCode === null && app.signalCode === null) app.kill("SIGKILL");
  };

  try {
    for (let i = 0; i < 60; i++) {
      try {
        const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
        const page = browser.contexts()[0]?.pages().find((p) => /127\.0\.0\.1|localhost/.test(p.url()));
        if (page) {
          await page.locator(".ace_editor").first().waitFor({ timeout: 60_000 });
          await page.locator("#rstudio_console_input").waitFor({ timeout: 60_000 });
          return { browser, page, work, stop };
        }
        await browser.close();
      } catch {
        // Not up yet
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("Couldn't connect to RStudio");
  } catch (error) {
    await stop();
    throw error;
  }
}

/** Run R code in RStudio's console */
export async function run(page: Page, code: string) {
  await page.keyboard.press("Control+2"); // focus the console
  await page.waitForTimeout(200);
  await page.keyboard.insertText(code);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
}

/** The source editor's Ace editor, in the page (for page.evaluate) */
export const SOURCE_EDITOR = `document.querySelector("#rstudio_source_text_editor").env.editor`;
