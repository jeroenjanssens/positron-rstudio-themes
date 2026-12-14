// Tokenize the previews' sample (src/core/sample.qmd) the way the real apps do,
// into src/core/sample-tokens.json, which the previews draw:
//
// - Positron: TextMate scopes, from the grammars in the installed Positron and
//   its Quarto extension (Quarto, Markdown, YAML, R, Python, JavaScript, HTML)
// - RStudio: Ace token types, from RStudio itself, with the document open
//
//   npm run sample                    (macOS; needs Positron, the Quarto extension, and RStudio)
//   npm run sample -- --positron-only (keeps the RStudio tokens as they are)
//
// Run it after changing the sample, or after updating either app.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join, resolve } from "node:path";
import onig from "vscode-oniguruma";
import tm from "vscode-textmate";
import { launchRStudio, RSTUDIO, SOURCE_EDITOR } from "./previews/rstudio-app.ts";

const oniguruma = onig as typeof import("vscode-oniguruma");
const textmate = tm as typeof import("vscode-textmate");

const ROOT = resolve(import.meta.dirname, "..");
const SOURCE = join(ROOT, "src/core/sample.qmd");
const OUT = join(ROOT, "src/core/sample-tokens.json");
const POSITRON = process.env.POSITRON_APP ?? "/Applications/Positron.app";
const EXTENSIONS = join(POSITRON, "Contents/Resources/app/extensions");
/**
 * The Quarto extension: the one the previews' captures use (in their profile,
 * see previews/positron.ts), else the newest in your Positron
 */
function quartoDir(): string | undefined {
  for (const root of ["/tmp/previews-positron/extensions", join(process.env.HOME!, ".positron/extensions")]) {
    if (!existsSync(root)) continue;
    const versions = readdirSync(root)
      .filter((d) => /^quarto\.quarto-\d/.test(d))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (versions.length) return join(root, versions.at(-1)!);
  }
  return undefined;
}
const QUARTO_DIR = quartoDir();
const QUARTO = QUARTO_DIR ? basename(QUARTO_DIR).replace(/-universal$/, "") : "quarto";

/** The commands in the console, run in both apps for every theme; the last one fails */
const CONSOLE = ["cars <- mtcars", "summary(cars$mpg)", "describe(cars$hp)"];

const source = readFileSync(SOURCE, "utf8").replace(/\n$/, "");
const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : undefined;

// ---- Positron ---------------------------------------------------------------------

/** Grammar files by scope name, from Positron's extensions and Quarto's */
function grammarFiles(): Record<string, string> {
  if (!QUARTO_DIR) throw new Error("Install the Quarto extension in Positron first");
  const files: Record<string, string> = {};
  for (const dir of [...readdirSync(EXTENSIONS).map((d) => join(EXTENSIONS, d)), QUARTO_DIR]) {
    const pkg = join(dir, "package.json");
    if (!existsSync(pkg)) continue;
    for (const g of JSON.parse(readFileSync(pkg, "utf8")).contributes?.grammars ?? []) {
      if (g.scopeName && g.path && !files[g.scopeName]) files[g.scopeName] = join(dir, g.path);
    }
  }
  // Positron's own R grammar, not VS Code's
  files["source.r"] = join(EXTENSIONS, "positron-r/syntaxes/r.tmGrammar.gen.json");
  return files;
}

async function positronTokens() {
  const files = grammarFiles();
  const require = createRequire(import.meta.url);
  await oniguruma.loadWASM(readFileSync(require.resolve("vscode-oniguruma/release/onig.wasm")).buffer as ArrayBuffer);
  const registry = new textmate.Registry({
    onigLib: Promise.resolve({ createOnigScanner: (p) => new oniguruma.OnigScanner(p), createOnigString: (s) => new oniguruma.OnigString(s) }),
    loadGrammar: async (scope) => (files[scope] ? textmate.parseRawGrammar(readFileSync(files[scope], "utf8"), files[scope]) : null),
  });
  const tokenize = async (scope: string, lines: string[]) => {
    const grammar = (await registry.loadGrammar(scope))!;
    let state = textmate.INITIAL;
    return lines.map((line) => {
      const result = grammar.tokenizeLine(line, state);
      state = result.ruleStack;
      return result.tokens.map((t) => ({ text: line.slice(t.startIndex, t.endIndex), scopes: t.scopes }));
    });
  };
  const product = JSON.parse(readFileSync(join(POSITRON, "Contents/Resources/app/product.json"), "utf8"));
  return {
    version: `Positron ${product.positronVersion} (${product.positronBuildNumber}), ${QUARTO}`,
    lines: await tokenize("text.html.quarto", source.split("\n")),
    console: await tokenize("source.r", CONSOLE),
  };
}

// ---- RStudio ---------------------------------------------------------------------

async function rstudioTokens() {
  const app = await launchRStudio({ dir: "/tmp/sample-rstudio", port: 9335, files: { "analysis.qmd": source + "\n" }, open: "analysis.qmd" });
  try {
    const { page } = app;
    // Wait for the document's mode, then let Ace tokenize every line
    await page.waitForFunction(`(() => { try { return /quarto|rmarkdown/i.test(${SOURCE_EDITOR}.session.getMode().$id); } catch { return false; } })()`, undefined, { timeout: 60_000 });
    await page.waitForTimeout(2000);
    const lines = (await page.evaluate(`(() => {
      const session = ${SOURCE_EDITOR}.session;
      const lines = [];
      for (let row = 0; row < session.getLength(); row++) lines.push(session.getTokens(row).map((t) => ({ text: t.value, ace: t.type })));
      return lines;
    })()`)) as { text: string; ace: string }[][];
    const text = lines.map((l) => l.map((t) => t.text).join("")).join("\n");
    if (text.replace(/\n+$/, "") !== source) throw new Error("RStudio's tokens don't add up to the sample");
    const version = execFileSync("plutil", ["-extract", "CFBundleShortVersionString", "raw", join(RSTUDIO, "Contents/Info.plist")], { encoding: "utf8" }).trim();
    return { version: `RStudio ${version}`, lines: lines.slice(0, source.split("\n").length) };
  } finally {
    await app.browser.close().catch(() => {});
    await app.stop();
  }
}

// ---- Both ----------------------------------------------------------------------------

const positron = await positronTokens();
const rstudio = process.argv.includes("--positron-only") ? previous?.rstudio : await rstudioTokens();
if (!rstudio) throw new Error("No RStudio tokens yet: run without --positron-only");
writeFileSync(OUT, JSON.stringify({ source, consoleCommands: CONSOLE, positron, rstudio }) + "\n");
console.log(`Wrote ${OUT}: ${positron.version}; ${rstudio.version}`);
