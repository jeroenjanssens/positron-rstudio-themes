import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { findColor, parseColor, toHex } from "../src/core/color.ts";
import { aceTokenForeground, convertRsTheme } from "../src/core/convert.ts";
import { parseCss, parseSelector, readMetadata } from "../src/core/css.ts";
import { resolveStyle } from "../src/core/textmate.ts";
import { rawUrl } from "../src/core/url.ts";
import { packageTheme, slugify } from "../src/core/vsix.ts";
import { bundledLabel } from "../src/core/catalog.ts";

const hex = (s: string) => toHex(parseColor(s)!);

describe("colors", () => {
  it("parses CSS color syntaxes", () => {
    expect(hex("#abc")).toBe("#aabbcc");
    expect(hex("#AABBCC80")).toBe("#aabbcc80");
    expect(hex("rgb(255, 0, 10)")).toBe("#ff000a");
    expect(hex("rgba(0,0,0,0.5)")).toBe("#00000080");
    expect(hex("rgb(255 0 0 / 50%)")).toBe("#ff000080");
    expect(hex("hsl(120, 100%, 25%)")).toBe("#008000");
    expect(hex("CornflowerBlue")).toBe("#6495ed");
    expect(parseColor("inherit")).toBeUndefined();
  });

  it("finds colors in shorthand values", () => {
    expect(toHex(findColor("1px solid #ff0000")!)).toBe("#ff0000");
    expect(toHex(findColor("url(x.png) repeat-y rgba(1,2,3,0.5)")!)).toBe("#01020380");
    expect(findColor("none")).toBeUndefined();
  });
});

describe("CSS parser", () => {
  it("reads rs-theme metadata", () => {
    expect(readMetadata("/* rs-theme-name: My Theme */\n/* rs-theme-is-dark: TRUE */")).toEqual({
      "rs-theme-name": "My Theme",
      "rs-theme-is-dark": "TRUE",
    });
  });

  it("handles comments, !important, @media, and skips @keyframes", () => {
    const rules = parseCss(`
      /* .ace_fake { color: red } */
      .a, .b { color: red; color: blue !important; color: green; background: url("x;y") }
      @media (min-width: 1px) { .c { color: #fff } }
      @keyframes spin { from { opacity: 0 } to { opacity: 1 } }
      .d { }
    `);
    expect(rules.map((r) => r.selectors)).toEqual([[".a", ".b"], [".c"], [".d"]]);
    expect(rules[0].declarations.get("color")).toEqual({ value: "blue", important: true });
    expect(rules[0].declarations.get("background")?.value).toBe('url("x;y")');
  });

  it("parses selectors and specificity", () => {
    const s = parseSelector(".rstudio-themes-flat > .ace_marker-layer .ace_selection:hover")!;
    expect(s.compounds.map((c) => c.classes)).toEqual([["rstudio-themes-flat"], ["ace_marker-layer"], ["ace_selection"]]);
    expect(s.combinators).toEqual([">", " "]);
    expect(s.specificity).toEqual([0, 4, 0]);
    expect(parseSelector('#id div[role="x"]')!.specificity).toEqual([1, 1, 1]);
  });
});

const THEME = `
/* rs-theme-name: Test Theme */
/* rs-theme-is-dark: TRUE */
.ace_editor { background-color: #102030; color: #e0e0e0; }
.ace_gutter { background: #0c1824; color: #607080 }
.ace_marker-layer .ace_selection { background: rgba(255, 255, 255, 0.25) }
.ace_marker-layer .ace_active-line { background: #1a2a3a }
.ace_cursor { color: #ffcc00 }
.ace_keyword { color: #ff8800; font-weight: bold }
.ace_keyword.ace_operator { color: #88ccff; font-weight: normal }
.ace_paren { color: #ff0000 }
.ace_comment { color: rgba(255, 255, 255, 0.5); font-style: italic }
.ace_string { color: #a0e070 }
.ace_constant.ace_numeric { color: #f0a0f0 }
.ace_constant.ace_language { color: #f0a0f0 !important }
.ace_constant { color: #000000 }
.ace_support.ace_function { color: #ffee00 }
.ace_editor .ace_variable { color: #ff00ff }
.xtermColor1 { color: #cc3333 !important; }
`;

describe("convertRsTheme", () => {
  const result = convertRsTheme(THEME);
  const { theme } = result;
  const color = (scopes: string[]) => resolveStyle(theme, ["source.r", ...scopes]).foreground;

  it("reads the name, type, and editor colors", () => {
    expect(result.name).toBe("Test Theme");
    expect(result.isDark).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(theme.type).toBe("dark");
    expect(theme.colors["editor.background"]).toBe("#102030");
    expect(theme.colors["editor.foreground"]).toBe("#e0e0e0");
    expect(theme.colors["editorGutter.background"]).toBe("#0c1824");
    expect(theme.colors["editorLineNumber.foreground"]).toBe("#607080");
    expect(theme.colors["editor.selectionBackground"]).toBe("#ffffff40");
    expect(theme.colors["editor.lineHighlightBackground"]).toBe("#1a2a3a");
    expect(theme.colors["editorCursor.foreground"]).toBe("#ffcc00");
    expect(theme.colors["terminal.ansiRed"]).toBe("#cc3333");
  });

  it("cascades Ace rules like a browser", () => {
    // Two classes beat one
    expect(aceTokenForeground(THEME, "keyword.operator")).toBe("#88ccff");
    // ...unless the one-class rule is !important
    expect(aceTokenForeground(THEME, "constant.language")).toBe("#f0a0f0");
    // Brackets are "paren.keyword.operator" in RStudio
    expect(aceTokenForeground(THEME, "paren.keyword.operator")).toBe("#88ccff");
    // Translucent colors are composited over the background
    expect(aceTokenForeground(THEME, "comment")).toBe("#889098");
  });

  it("maps R scopes to RStudio's colors", () => {
    expect(color(["keyword"])).toBe("#ff8800");
    expect(color(["meta.function.definition", "keyword.other"])).toBe("#ff8800");
    expect(color(["keyword.operator"])).toBe("#88ccff");
    expect(color(["meta.bracket"])).toBe("#88ccff");
    expect(color(["meta.bracket", "variable.object"])).toBe("#e0e0e0");
    expect(color(["string.quoted.double"])).toBe("#a0e070");
    expect(color(["constant.numeric"])).toBe("#f0a0f0");
    expect(color(["comment.line"])).toBe("#889098");
    // RStudio doesn't highlight function calls or arguments by default,
    // even though the theme colors support.function and variable
    expect(color(["meta.function-call", "entity.name.function"])).toBe("#e0e0e0");
    expect(color(["meta.bracket", "variable.parameter"])).toBe("#e0e0e0");
    // Roxygen @param arguments are identifier.support.function in RStudio
    expect(color(["variable.parameter"])).toBe("#ffee00");
    expect(resolveStyle(theme, ["source.r", "keyword"]).fontStyle).toBe("bold");
    expect(resolveStyle(theme, ["source.r", "keyword.operator"]).fontStyle).toBe("");
    expect(resolveStyle(theme, ["source.r", "comment.line"]).fontStyle).toBe("italic");
  });

  it("keeps generic scopes for other languages", () => {
    const python = (scopes: string[]) => resolveStyle(theme, ["source.python", ...scopes]).foreground;
    expect(python(["support.function.builtin.python"])).toBe("#ffee00");
    expect(python(["variable.parameter.function.python"])).toBe("#ff00ff");
  });

  it("colors brackets like RStudio instead of rainbow colors", () => {
    expect(theme.colors["editorBracketHighlight.foreground1"]).toBe("#88ccff");
    expect(theme.colors["editorBracketHighlight.foreground6"]).toBe("#88ccff");
  });

  it("only emits valid hex colors", () => {
    for (const value of Object.values(theme.colors)) expect(value).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/);
    for (const rule of theme.tokenColors) {
      if (rule.settings.foreground) expect(rule.settings.foreground).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("copes with missing pieces", () => {
    const minimal = convertRsTheme(".ace_keyword { color: blue }");
    expect(minimal.name).toBe("Converted RStudio Theme");
    expect(minimal.isDark).toBe(false);
    expect(minimal.warnings).toHaveLength(2);
    const named = convertRsTheme(THEME, { name: "  Renamed " });
    expect(named.theme.name).toBe("Renamed");
    // Dark detection from the background when there is no metadata
    expect(convertRsTheme(".ace_editor { background: #111; color: #eee }").isDark).toBe(true);
  });
});

describe("packageTheme", () => {
  it("creates an installable VSIX", () => {
    const { theme } = convertRsTheme(THEME);
    const ext = packageTheme(theme, { version: "1.0.5", source: "test.rstheme" });
    expect(ext.id).toBe("positron-rstudio-themes.converted-test-theme");
    expect(ext.label).toBe("Test Theme");
    const files = unzipSync(ext.vsix);
    expect(Object.keys(files).sort()).toEqual([
      "[Content_Types].xml",
      "extension.vsixmanifest",
      "extension/package.json",
      "extension/themes/theme.json",
    ]);
    const manifest = JSON.parse(strFromU8(files["extension/package.json"]));
    expect(manifest.contributes.themes).toEqual([{ label: "Test Theme", uiTheme: "vs-dark", path: "./themes/theme.json" }]);
    expect(manifest.version).toBe("1.0.5");
    expect(strFromU8(files["extension.vsixmanifest"])).toContain('Id="converted-test-theme" Version="1.0.5" Publisher="positron-rstudio-themes"');
    expect(JSON.parse(strFromU8(files["extension/themes/theme.json"]))).toEqual(theme);
  });

  it("makes safe slugs", () => {
    expect(slugify("Rosé Pine {rsthemes}")).toBe("rose-pine");
    expect(slugify("Gruvbox dark, hard")).toBe("gruvbox-dark-hard");
    expect(slugify("💜")).toBe("theme");
  });
});

describe("helpers", () => {
  it("labels bundled themes", () => {
    expect(bundledLabel("Textmate (default)", "rstudio")).toBe("RStudio Textmate");
    expect(bundledLabel("One Dark {rsthemes}", "rsthemes")).toBe("rsthemes One Dark");
  });

  it("turns GitHub URLs into raw URLs", () => {
    expect(rawUrl("https://github.com/a/b/blob/main/x/t.rstheme")).toBe("https://raw.githubusercontent.com/a/b/main/x/t.rstheme");
    expect(rawUrl("https://gist.github.com/a/0123abc")).toBe("https://gist.githubusercontent.com/a/0123abc/raw");
    expect(rawUrl(" https://example.com/t.rstheme ")).toBe("https://example.com/t.rstheme");
  });
});
