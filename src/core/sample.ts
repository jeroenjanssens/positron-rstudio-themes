// The sample the previews show: a Quarto document (sample.qmd) and a few
// commands in the console. Both apps tokenize it their own way, so each
// preview draws its app's tokens, from sample-tokens.json (made by
// `npm run sample` from the real apps; see scripts/sample.ts).

import data from "./sample-tokens.json";

/** A token as Positron's grammars give it: its TextMate scopes, outermost first */
export interface PositronToken {
  text: string;
  scopes: string[];
  /** The semantic token type a language server gives it, which wins over the scopes (see scripts/sample.ts) */
  semantic?: string;
}

/** A token as RStudio's Ace gives it, e.g. "identifier.support.function" */
export interface RStudioToken {
  text: string;
  ace: string;
}

/** The file name in both apps */
export const SAMPLE_FILE = "analysis.qmd";

/** The document, as text */
export const SAMPLE_SOURCE: string = data.source;
export const SAMPLE_LINES: string[] = SAMPLE_SOURCE.split("\n");

export const POSITRON_SAMPLE: PositronToken[][] = data.positron.lines;
export const RSTUDIO_SAMPLE: RStudioToken[][] = data.rstudio.lines;

/** The app versions the tokens come from */
export const SAMPLE_VERSIONS = { positron: data.positron.version, rstudio: data.rstudio.version };

/** Line (0-based) shown as the cursor line in previews: the R chunk's first line of code */
export const SAMPLE_ACTIVE_LINE = SAMPLE_LINES.findIndex((line) => line.startsWith("fast <-"));

/** The selection in previews: "fast" on the cursor line, with the cursor after it (0-based columns) */
export const SAMPLE_SELECTION = { line: SAMPLE_ACTIVE_LINE, from: 0, to: 4 };

/**
 * The other state the theme editor shows, for the current line's color:
 * the cursor on this empty line (0-based), with nothing selected. Positron
 * highlights the current line only without a selection; RStudio not by default.
 */
export const SAMPLE_CURRENT_LINE = SAMPLE_LINES.indexOf("");

/** The commands run in the console of both apps, for every theme; the last one fails */
export const CONSOLE_COMMANDS: string[] = data.consoleCommands;
/** The commands as Positron's R grammar tokenizes them */
export const POSITRON_CONSOLE: PositronToken[][] = data.positron.console;

/** The output of the second command; the third is an error */
export const CONSOLE_OUTPUT = ["   Min. 1st Qu.  Median    Mean 3rd Qu.    Max. ", "  10.40   15.43   19.20   20.09   22.80   33.90 "];

/**
 * The problem Positron's Python checker (Ruff) reports in the sample: `re`
 * isn't imported. 0-based line and columns.
 */
const reLine = SAMPLE_LINES.findIndex((line) => line.includes("re.sub("));
const reColumn = SAMPLE_LINES[reLine].indexOf("re.sub(");
export const SAMPLE_PROBLEMS = { count: 1, line: reLine, from: reColumn, to: reColumn + 2 };
