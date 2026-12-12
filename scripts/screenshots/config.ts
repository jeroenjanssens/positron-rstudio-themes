// Shared by capture.ts and compose.ts.

import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "../..");
export const OUT = join(ROOT, "screenshots");
export const COMPOSITE = join(ROOT, "images/theme-stripes.png");

export interface Theme {
  label: string;
  path: string;
}

export const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
export const themes: Theme[] = pkg.contributes.themes;

/** Height of one theme's band in the composite, in points (2 px each on Retina). */
export const BAND = 5;
/** Window content size in points: one band per theme, top to bottom. */
export const WIDTH = 1600;
export const HEIGHT = themes.length * BAND;

export const screenshotPath = (t: Theme) => join(OUT, basename(t.path, ".json") + ".png");

export const editorBackground = (t: Theme): string =>
  JSON.parse(readFileSync(join(ROOT, t.path), "utf8")).colors["editor.background"];
