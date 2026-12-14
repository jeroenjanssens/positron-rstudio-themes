// Shared by the scripts that compare the website's previews with the real
// RStudio and Positron: the themes to compare, the window size, and the state
// both apps are put in (which the previews show too).
//
//   npm run previews:rstudio    screenshots of RStudio (quit RStudio first)
//   npm run previews:positron   screenshots of Positron
//   npm run previews:mocks      screenshots of the website's previews
//   npm run previews:compose    side by side, in screenshots/previews/compare/
//   npm run previews:colors     colors that differ between Positron and its preview
//
// Add `-- --all` for all included themes instead of a few.

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { CatalogEntry } from "../../src/core/catalog.ts";
import { CONSOLE_COMMANDS, SAMPLE_FILE, SAMPLE_SELECTION, SAMPLE_SOURCE } from "../../src/core/sample.ts";
import type { ColorTheme } from "../../src/core/convert.ts";
import { editTheme, type ThemeEdits } from "../../src/core/edits.ts";

export const ROOT = resolve(import.meta.dirname, "../..");
export const OUT = join(ROOT, "screenshots/previews");
/** Window content size in points, of the real apps and the previews */
export const WIDTH = 1200;
export const HEIGHT = 800;

const catalog: CatalogEntry[] = JSON.parse(readFileSync(join(ROOT, "src/generated/catalog.json"), "utf8"));

/** Light and dark, built into RStudio, from rsthemes (which style RStudio's UI), and from the community */
const LABELS = [
  "RStudio Textmate",
  "RStudio Cobalt",
  "RStudio Solarized Light",
  "RStudio Tomorrow Night",
  "rsthemes One Dark",
  "rsthemes Nord Snow Storm",
  "Catppuccin Mocha (RStudio)",
  "Synthwave85",
];

/** With --all, every included theme */
export const ALL = process.argv.includes("--all");

export const themes: CatalogEntry[] = ALL
  ? catalog
  : LABELS.map((label) => {
      const entry = catalog.find((t) => t.label === label);
      if (!entry) throw new Error(`No theme ${label}`);
      return entry;
    });

/**
 * With --edits <file.json> (theme editor edits, see src/core/edits.ts), the
 * scripts compare each theme with those edits instead: the real Positron with
 * the edited theme installed, and the website's preview of it.
 */
const editsArg = process.argv.indexOf("--edits");
export const EDITS: ThemeEdits | undefined = editsArg >= 0 ? JSON.parse(readFileSync(process.argv[editsArg + 1], "utf8")) : undefined;
/** Where the screenshots of an app go: e.g. "positron", or "positron-edited" */
export const dirFor = (app: string) => (EDITS ? `${app}-edited` : app);
/** The theme with the edits, named "<label> (edited)" */
export const editedTheme = (t: CatalogEntry): ColorTheme => editTheme(readFileSync(vendorPath(t), "utf8"), { ...EDITS, name: `${t.label} (edited)` }).theme;

export const slug = (t: CatalogEntry) => t.path.replace(/^themes\//, "").replace(/\.json$/, "");
export const vendorPath = (t: CatalogEntry) => join(ROOT, "vendor", t.file);

/** The files in the workspace, with the sample that the previews show (analysis.qmd) */
export const FILES: Record<string, string> = {
  [SAMPLE_FILE]: SAMPLE_SOURCE + "\n",
  "README.md": "# Analysis\n",
  "report.qmd": "---\ntitle: Report\n---\n",
  "data/.keep": "",
};

/** Run in the console of both apps, in a cleared console, for every theme (the same as in the previews) */
export const CONSOLE = CONSOLE_COMMANDS;
/** Text in the output of the last command, to know it's done */
export const CONSOLE_DONE = "could not find function";

/** The Quarto extension, for the sample in Positron (the same as scripts/screenshots/capture.ts) */
export const QUARTO = "quarto.quarto@1.140.0";

/** Width of Positron's Explorer in the previews: the narrowest it goes (the default is 300), for a wider editor */
export const SIDEBAR = 170;

/** The selection in the editor (1-based line and columns), as in the previews */
export const SELECTION = { line: SAMPLE_SELECTION.line + 1, from: SAMPLE_SELECTION.from + 1, to: SAMPLE_SELECTION.to + 1 };
