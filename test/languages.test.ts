// Tokenize Python, SQL, JavaScript, JSON, and Quarto with the grammars Positron uses
// (VS Code's) and check the colors every bundled theme gives them: RStudio's
// colors, plus the theme's colors for what VS Code can highlight and RStudio
// can't (definitions, calls, parameters, self/this).

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as onig from "vscode-oniguruma";
import * as tm from "vscode-textmate";
import catalog from "../src/generated/catalog.json";
import { convertRsTheme } from "../src/core/convert.ts";
import { resolveStyle } from "../src/core/textmate.ts";
import { aceStyle } from "./helpers.ts";

const VSCODE = "https://raw.githubusercontent.com/microsoft/vscode/main/extensions";
const GRAMMARS: Record<string, string> = {
  "source.python": `${VSCODE}/python/syntaxes/MagicPython.tmLanguage.json`,
  "source.sql": `${VSCODE}/sql/syntaxes/sql.tmLanguage.json`,
  "source.js": `${VSCODE}/javascript/syntaxes/JavaScript.tmLanguage.json`,
  "source.json": `${VSCODE}/json/syntaxes/JSON.tmLanguage.json`,
  "source.yaml": `${VSCODE}/yaml/syntaxes/yaml.tmLanguage.json`,
  "source.yaml.1.2": `${VSCODE}/yaml/syntaxes/yaml-1.2.tmLanguage.json`,
  "source.yaml.embedded": `${VSCODE}/yaml/syntaxes/yaml-embedded.tmLanguage.json`,
  "source.r": "https://raw.githubusercontent.com/posit-dev/positron/main/extensions/positron-r/syntaxes/r.tmGrammar.gen.json",
  // Positron uses the Quarto extension for .qmd and .Rmd files
  "text.html.quarto": "https://raw.githubusercontent.com/quarto-dev/quarto/main/apps/vscode/syntaxes/quarto.tmLanguage",
};

// Differences that come from the grammar, not the theme
const KNOWN = new Set([
  "source.sql (", // parentheses have no scope
  "source.sql )",
  "source.sql name", // a keyword in VS Code's SQL grammar
  "source.sql NULL", // same scope as ON, which RStudio colors as a keyword
  "source.js from", // a keyword in VS Code's grammar, an identifier in Ace's
  "text.html.quarto ,", // Positron scopes commas like any R operator (see grammar.test.ts)
]);

async function grammarJson(url: string): Promise<string | undefined> {
  const file = join(import.meta.dirname, ".cache", url.split("/").at(-1)!);
  try {
    return await readFile(file, "utf8");
  } catch {
    try {
      const res = await fetch(url);
      if (!res.ok) return undefined;
      const text = await res.text();
      await mkdir(join(import.meta.dirname, ".cache"), { recursive: true });
      await writeFile(file, text);
      return text;
    } catch {
      return undefined;
    }
  }
}

// [text, Ace type RStudio uses]
const PY: [string, string][][] = [
  [["import", "keyword"], [" ", "text"], ["pandas", "identifier"], [" ", "text"], ["as", "keyword"], [" ", "text"], ["pd", "identifier"]],
  [["# load data", "comment"]],
  [["def", "keyword"], [" ", "text"], ["describe", "entity.name.function|identifier.support.function"], ["(", "paren.keyword.operator"], ["x", "variable.parameter|identifier"], [",", "text"], [" ", "text"], ["skip", "variable.parameter|identifier"], ["=", "keyword.operator"], ["True", "constant.language"], [")", "paren.keyword.operator"], [":", "text"]],
  [["    ", "text"], ["if", "keyword"], [" ", "text"], ["x", "identifier"], [" ", "text"], ["is", "keyword"], [" ", "text"], ["None", "constant.language"], [":", "text"]],
  [["        ", "text"], ["return", "keyword"], [" ", "text"], ["len", "support.function"], ["(", "paren.keyword.operator"], ["x", "identifier"], [")", "paren.keyword.operator"], [" ", "text"], ["*", "keyword.operator"], [" ", "text"], ["2.5", "constant.numeric"]],
  [["    ", "text"], ["print", "support.function"], ["(", "paren.keyword.operator"], ["\"mean: \"", "string"], [",", "text"], [" ", "text"], ["x", "identifier"], [".", "text"], ["mean", "identifier.support.function"], ["(", "paren.keyword.operator"], [")", "paren.keyword.operator"], [")", "paren.keyword.operator"]],
  // Code inside f-string braces keeps its colors (unlike RStudio, which
  // colors the whole f-string as a string); the rest stays string-colored
  [["msg", "identifier"], [" ", "text"], ["=", "keyword.operator"], [" ", "text"], ["f", "string"], ['"n: ', "string"], ["{", "string"], ["len", "support.function"], ["(", "paren.keyword.operator"], ["x", "identifier"], [")", "paren.keyword.operator"], [":.2f", "string"], ["}", "string"], [" and ", "string"], ["{", "string"], ["x", "identifier"], ["}", "string"], ['"', "string"]],
  [["label", "identifier"], [" ", "text"], ["=", "keyword.operator"], [" ", "text"], ['"', "string"], ["%s", "string"], [" rows, ", "string"], ["{x}", "string"], ['"', "string"]],
  [["df", "identifier"], [" ", "text"], ["=", "keyword.operator"], [" ", "text"], ["pd", "identifier"], [".", "text"], ["read_csv", "identifier.support.function"], ["(", "paren.keyword.operator"], ["'data.csv'", "string"], [")", "paren.keyword.operator"]],
];
const SQL: [string, string][][] = [
  [["-- top cars", "comment"]],
  [["SELECT", "keyword"], [" ", "text"], ["cyl", "identifier"], [",", "text"], [" ", "text"], ["COUNT", "support.function"], ["(", "paren.lparen"], ["*", "keyword.operator"], [")", "paren.rparen"], [" ", "text"], ["AS", "keyword"], [" ", "text"], ["n", "identifier"]],
  [["FROM", "keyword"], [" ", "text"], ["mtcars", "identifier"]],
  [["WHERE", "keyword"], [" ", "text"], ["mpg", "identifier"], [" ", "text"], [">", "keyword.operator"], [" ", "text"], ["25", "constant.numeric"], [" ", "text"], ["AND", "keyword"], [" ", "text"], ["name", "identifier"], [" ", "text"], ["<>", "keyword.operator"], [" ", "text"], ["'Fiat'", "string"], [" ", "text"], ["OR", "keyword"], [" ", "text"], ["am", "identifier"], [" ", "text"], ["IS", "keyword"], [" ", "text"], ["NULL", "constant.language"]],
  [["CREATE", "keyword"], [" ", "text"], ["TABLE", "keyword"], [" ", "text"], ["t", "identifier"], [" ", "text"], ["(", "paren.lparen"], ["id", "identifier"], [" ", "text"], ["INTEGER", "storage.type"], [")", "paren.rparen"]],
];

// RStudio uses Ace's JavaScript and JSON modes
const JS: [string, string][][] = [
  [["// Fetch the data", "comment"]],
  [["import", "keyword"], [" ", "text"], ["{", "paren.lparen"], [" ", "text"], ["csv", "identifier"], [" ", "text"], ["}", "paren.rparen"], [" ", "text"], ["from", "identifier"], [" ", "text"], ['"d3"', "string"], [";", "punctuation.operator"]],
  [["const", "storage.type"], [" ", "text"], ["url", "identifier"], [" ", "text"], ["=", "keyword.operator"], [" ", "text"], ["`", "string.quasi.start"], ["data/", "string.quasi"], ["${", "paren.quasi.start"], ["name", "identifier"], ["}", "paren.quasi.end"], [".csv", "string.quasi"], ["`", "string.quasi.end"], [";", "punctuation.operator"]],
  [["function", "storage.type"], [" ", "text"], ["load", "entity.name.function|identifier.support.function"], ["(", "paren.lparen"], ["path", "variable.parameter|identifier"], [",", "punctuation.operator"], [" ", "text"], ["limit", "variable.parameter|identifier"], [")", "paren.rparen"], [" ", "text"], ["{", "paren.lparen"]],
  [["  ", "text"], ["if", "keyword"], [" ", "text"], ["(", "paren.lparen"], ["this", "variable.language|identifier"], [".", "punctuation.operator"], ["cache", "identifier"], [" ", "text"], ["===", "keyword.operator"], [" ", "text"], ["null", "constant.language"], [")", "paren.rparen"], [" ", "text"], ["return", "keyword"], [" ", "text"], ["false", "constant.language.boolean"], [";", "punctuation.operator"]],
  [["  ", "text"], ["console", "identifier"], [".", "punctuation.operator"], ["log", "identifier.support.function"], ["(", "paren.lparen"], ["path", "identifier"], [".", "punctuation.operator"], ["length", "support.constant"], [",", "punctuation.operator"], [" ", "text"], ["Math", "identifier"], [".", "punctuation.operator"], ["max", "identifier.support.function"], ["(", "paren.lparen"], ["limit", "identifier"], [",", "punctuation.operator"], [" ", "text"], ["2", "constant.numeric"], [")", "paren.rparen"], [")", "paren.rparen"], [";", "punctuation.operator"]],
  [["}", "paren.rparen"]],
];
const JSON_SAMPLE: [string, string][][] = [
  [["{", "paren.lparen"], ['"name"', "variable"], [":", "text"], [" ", "text"], ['"mtcars"', "string"], [",", "text"], [" ", "text"], ['"rows"', "variable"], [":", "text"], [" ", "text"], ["32", "constant.numeric"], [",", "text"], [" ", "text"], ['"ok"', "variable"], [":", "text"], [" ", "text"], ["true", "constant.language.boolean"], [",", "text"], [" ", "text"], ['"tags"', "variable"], [":", "text"], [" ", "text"], ["[", "paren.lparen"], ['"cars"', "string"], ["]", "paren.rparen"], ["}", "paren.rparen"]],
];

// A Quarto document. Markdown follows RStudio's R Markdown mode, YAML its YAML
// mode, and code in chunks gets the same colors as in .R and .py files
const QMD: [string, string][][] = [
  [["---", "text"]],
  [["title", "meta.tag"], [":", "keyword.operator"], [" ", "text"], ['"Fuel economy"', "string"]],
  [["toc", "meta.tag"], [":", "keyword.operator"], [" ", "text"], ["true", "constant.language.boolean"]],
  [["fig-width", "meta.tag"], [":", "keyword.operator"], [" ", "text"], ["8", "constant.numeric"]],
  [["# options", "comment"]],
  [["---", "text"]],
  [],
  // As RStudio tokenizes a heading: the ## and the words apart, italic as italic
  [["## ", "markup.heading.2"], ["Cars with ", "heading"], ["*good*", "constant.language.boolean.text"]],
  [],
  [["Some ", "text"], ["**bold**", "constant.numeric.text"], [" and ", "text"], ["_italic_", "constant.language.boolean.text"], [" text with ", "text"], ["`inline code`", "support.function"], [".", "text"]],
  [["See ", "text"], ["[", "text"], ["the docs", "constant"], ["]", "text"], ["(", "text"], ["https://quarto.org", "markup.href"], [")", "text"]],
  [],
  [["- ", "markup.list"], ["an item", "text"]],
  [["> a quote", "string.blockquote"]],
  [],
  [["```", "support.function.codebegin"], ["{", "text"], ["r", "support.function.codebegin"], ["}", "text"]],
  [["#| ", "comment"], ["label", "meta.tag"], [":", "keyword.operator"], [" ", "text"], ["fig-mpg", "string"]],
  [["library", "keyword"], ["(", "paren.keyword.operator"], ["ggplot2", "identifier"], [")", "paren.keyword.operator"]],
  [["ggplot", "identifier.support.function"], ["(", "paren.keyword.operator"], ["mtcars", "identifier"], [",", "punctuation.keyword.operator"], [" ", "text"], ["aes", "identifier.support.function"], ["(", "paren.keyword.operator"], ["x", "variable.parameter|identifier"], [" ", "text"], ["=", "keyword.operator"], [" ", "text"], ["mpg", "identifier"], [")", "paren.keyword.operator"], [")", "paren.keyword.operator"], [" ", "text"], ["+", "keyword.operator"], [" ", "text"], ["dplyr", "identifier.support.class"], ["::", "keyword.operator"], ["n", "identifier.support.function"], ["(", "paren.keyword.operator"], [")", "paren.keyword.operator"], [" ", "text"], ["# total", "comment"]],
  [["```", "support.function.codebegin"]],
  [],
  [["```", "support.function.codebegin"], ["{", "text"], ["python", "support.function.codebegin"], ["}", "text"]],
  [["def", "keyword"], [" ", "text"], ["f", "entity.name.function|identifier.support.function"], ["(", "paren.keyword.operator"], ["x", "variable.parameter|identifier"], [")", "paren.keyword.operator"], [":", "text"], [" ", "text"], ["return", "keyword"], [" ", "text"], ["len", "support.function"], ["(", "paren.keyword.operator"], ["x", "identifier"], [")", "paren.keyword.operator"]],
  [["```", "support.function.codebegin"]],
];

const json = Object.fromEntries(await Promise.all(Object.entries(GRAMMARS).map(async ([s, p]) => [s, await grammarJson(p)])));
const available = Object.values(json).every(Boolean);

describe.skipIf(!available)("Python and SQL", async () => {
  const require = createRequire(import.meta.url);
  await onig.loadWASM((await readFile(require.resolve("vscode-oniguruma/release/onig.wasm"))).buffer as ArrayBuffer);
  const registry = new tm.Registry({
    onigLib: Promise.resolve({ createOnigScanner: (p) => new onig.OnigScanner(p), createOnigString: (s) => new onig.OnigString(s) }),
    loadGrammar: async (scope) => (json[scope] ? tm.parseRawGrammar(json[scope]!, GRAMMARS[scope].split("/").at(-1)) : null),
  });
  const tokenized: { scope: string; text: string; ace: string; scopes: string[] }[] = [];
  for (const [scope, lines] of [["source.python", PY], ["source.sql", SQL], ["source.js", JS], ["source.json", JSON_SAMPLE], ["text.html.quarto", QMD]] as const) {
    const grammar = (await registry.loadGrammar(scope))!;
    let state = tm.INITIAL;
    for (const line of lines) {
      const result = grammar.tokenizeLine(line.map((t) => t[0]).join(""), state);
      state = result.ruleStack;
      let offset = 0;
      for (const [text, ace] of line) {
        const start = offset;
        offset += text.length;
        if (!text.trim() || ace === "text" || KNOWN.has(`${scope} ${text}`)) continue;
        const token = result.tokens.find((t) => t.startIndex <= start && start < t.endIndex)!;
        tokenized.push({ scope, text, ace, scopes: token.scopes });
      }
    }
  }

  it.each((catalog as { label: string; file: string }[]).map((t) => [t.label, t.file]))("%s", async (_, file) => {
    const css = await readFile(join(import.meta.dirname, "..", "vendor", file), "utf8");
    const theme = convertRsTheme(css).theme;
    const mismatches = tokenized
      .map((t) => ({ ...t, expected: aceStyle(css, t.ace), actual: resolveStyle(theme, t.scopes).foreground }))
      .filter((t) => t.expected !== t.actual)
      .map((t) => `${t.scope} ${JSON.stringify(t.text)} (${t.ace}): expected ${t.expected}, got ${t.actual}`);
    expect(mismatches).toEqual([]);
  });
});
