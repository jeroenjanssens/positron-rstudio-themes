// The sample's tokens come from the real apps (src/core/sample-tokens.json,
// made by scripts/sample.ts): Positron's grammars and RStudio's Ace. Check that
// every bundled theme colors the sample's R code in Positron the way RStudio
// colors the same text.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import catalog from "../src/generated/catalog.json";
import { aceTypeForScopes, convertRsTheme, type ColorTheme } from "../src/core/convert.ts";
import { POSITRON_SAMPLE, RSTUDIO_SAMPLE, SAMPLE_LINES } from "../src/core/sample.ts";
import { resolveStyle } from "../src/core/textmate.ts";
import { aceStyle } from "./helpers.ts";

/** The R cell's tokens in Positron, each with the Ace type RStudio gives the same text */
const rTokens = POSITRON_SAMPLE.flatMap((line, row) => {
  let col = 0;
  return line.flatMap((token) => {
    const start = col + Math.max(0, token.text.search(/\S/));
    col += token.text.length;
    if (!token.scopes.includes("meta.embedded.block.r") || !token.text.trim()) return [];
    // The chunk options (`#|`) are YAML to both apps, but RStudio colors them as a doc comment
    if (SAMPLE_LINES[row].startsWith("#|")) return [];
    let at = 0;
    const ace = RSTUDIO_SAMPLE[row].find((t) => (at += t.text.length) > start)!.ace;
    return [{ ...token, ace, row }];
  });
});

describe("the sample", () => {
  it("has the same text for both apps", () => {
    const text = (lines: { text: string }[][]) => lines.map((l) => l.map((t) => t.text).join(""));
    expect(text(POSITRON_SAMPLE)).toEqual(SAMPLE_LINES);
    expect(text(RSTUDIO_SAMPLE)).toEqual(SAMPLE_LINES);
  });

  it("has R code", () => expect(rTokens.length).toBeGreaterThan(20));
});

describe("Positron's colors for R code", () => {
  const themes = catalog as { label: string; file: string }[];
  it.each(themes.map((t) => [t.label, t.file]))("%s colors R like RStudio", async (_, file) => {
    const css = await readFile(join(import.meta.dirname, "..", "vendor", file), "utf8");
    const theme: ColorTheme = convertRsTheme(css).theme;
    const mismatches: string[] = [];
    for (const token of rTokens) {
      // Positron scopes commas like any operator, so a theme that styles
      // punctuation separately (iPlastic) can't be followed
      if (token.text.trim() === ",") continue;
      // RStudio can't color parameters (main =, log =), Positron does, with the theme's color for them
      const mapped = aceTypeForScopes(token.scopes);
      const expected = mapped.startsWith("variable.parameter") ? aceStyle(css, mapped) : aceStyle(css, token.ace);
      const actual = resolveStyle(theme, token.scopes).foreground;
      if (expected !== actual) mismatches.push(`line ${token.row + 1} ${JSON.stringify(token.text)} (${token.ace}): expected ${expected}, got ${actual}`);
    }
    expect(mismatches).toEqual([]);
  });
});
