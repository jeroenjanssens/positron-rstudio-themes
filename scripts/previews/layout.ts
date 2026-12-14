// Dump the layout of a real app's window (see layout-dump.js). The previews on
// the website are built from these measurements.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright-core";

// As text, so tsx doesn't add helpers that don't exist in the page
const SCRIPT = readFileSync(join(import.meta.dirname, "layout-dump.js"), "utf8");

export async function dumpLayout(page: Page, file: string) {
  writeFileSync(file, (await page.evaluate(SCRIPT)) + "\n");
}
