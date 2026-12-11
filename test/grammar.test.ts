// Tokenize the sample with Positron's actual R grammar and check that every
// bundled theme colors each token the way RStudio does.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as oniguruma from "vscode-oniguruma";
import * as textmate from "vscode-textmate";
import catalog from "../src/generated/catalog.json";
import { convertRsTheme, type ColorTheme } from "../src/core/convert.ts";
import { SAMPLE } from "../src/core/sample.ts";
import { resolveStyle } from "../src/core/textmate.ts";
import { aceStyle } from "./helpers.ts";

const GRAMMAR_URL =
  "https://raw.githubusercontent.com/posit-dev/positron/main/extensions/positron-r/syntaxes/r.tmGrammar.gen.json";
const CACHE = join(import.meta.dirname, ".cache");

async function loadGrammarJson(): Promise<string | undefined> {
  const path = join(CACHE, "r.tmGrammar.gen.json");
  try {
    return await readFile(path, "utf8");
  } catch {
    try {
      const res = await fetch(GRAMMAR_URL);
      if (!res.ok) return undefined;
      const text = await res.text();
      await mkdir(CACHE, { recursive: true });
      await writeFile(path, text);
      return text;
    } catch {
      return undefined;
    }
  }
}

async function tokenizeSample() {
  const json = await loadGrammarJson();
  if (!json) return undefined;
  const require = createRequire(import.meta.url);
  const wasm = await readFile(require.resolve("vscode-oniguruma/release/onig.wasm"));
  await oniguruma.loadWASM(wasm.buffer as ArrayBuffer);
  const registry = new textmate.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
      createOnigString: (s) => new oniguruma.OnigString(s),
    }),
    loadGrammar: async (scope) => (scope === "source.r" ? textmate.parseRawGrammar(json, "r.json") : null),
  });
  const grammar = (await registry.loadGrammar("source.r"))!;
  let state = textmate.INITIAL;
  return SAMPLE.map((line) => {
    const text = line.map((t) => t.text).join("");
    const result = grammar.tokenizeLine(text, state);
    state = result.ruleStack;
    // Map each sample token to the grammar's scopes at its first character
    let offset = 0;
    return line.map((token) => {
      // Use the scopes at the first non-space character
      const start = offset + Math.max(0, token.text.search(/\S/));
      offset += token.text.length;
      const tm = result.tokens.find((t) => t.startIndex <= start && start < t.endIndex)!;
      return { ...token, grammarScopes: tm.scopes };
    });
  });
}

const tokenized = await tokenizeSample();

describe.skipIf(!tokenized)("Positron's R grammar", () => {
  it("produces the scopes the sample assumes", () => {
    for (const line of tokenized!) {
      for (const token of line) {
        // Positron scopes commas like any operator, so a theme that styles
        // punctuation separately (iPlastic) can't be followed
        if (!token.text.trim() || token.text === ",") continue;
        // The sample's scopes are a simplified version of the real ones:
        // each one must appear in the real scope stack, in order
        const real = token.grammarScopes;
        let i = 0;
        for (const scope of token.scopes) {
          while (i < real.length && real[i] !== scope && !real[i].startsWith(scope + ".")) i++;
          expect(i, `${token.text}: ${token.scopes.join(" ")} vs ${real.join(" ")}`).toBeLessThan(real.length);
        }
      }
    }
  });

  const themes = catalog as { label: string; file: string }[];
  it.each(themes.map((t) => [t.label, t.file]))("%s colors R with the theme's colors", async (_, file) => {
    const css = await readFile(join(import.meta.dirname, "..", "vendor", file), "utf8");
    const theme: ColorTheme = convertRsTheme(css).theme;
    const mismatches: string[] = [];
    for (const line of tokenized!) {
      for (const token of line) {
        // Positron scopes commas like any operator, so a theme that styles
        // punctuation separately (iPlastic) can't be followed
        if (!token.text.trim() || token.text === ",") continue;
        const expected = aceStyle(css, token.ace);
        const actual = resolveStyle(theme, token.grammarScopes).foreground;
        if (expected !== actual) mismatches.push(`${JSON.stringify(token.text)} (${token.ace}): expected ${expected}, got ${actual}`);
      }
    }
    expect(mismatches).toEqual([]);
  });
});
