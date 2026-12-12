import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { contrast, findColor, parseColor, toHex } from "../src/core/color.ts";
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

  it("resolves custom properties", () => {
    const [root, editor] = parseCss(`
      :root { --bg-rgb: 30, 30, 30; --bg: rgb(var(--bg-rgb)); }
      .ace_editor { background: var(--bg); color: var(--missing, #ccc); border-color: var(--missing); }
    `);
    expect(root.selectors).toEqual([":root"]);
    expect(editor.declarations.get("background")?.value).toBe("rgb(30, 30, 30)");
    expect(editor.declarations.get("color")?.value).toBe("#ccc");
    expect(editor.declarations.get("border-color")?.value).toBe("");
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

  it("maps R scopes to the theme's colors", () => {
    expect(color(["keyword"])).toBe("#ff8800");
    expect(color(["meta.function.definition", "keyword.other"])).toBe("#ff8800");
    expect(color(["keyword.operator"])).toBe("#88ccff");
    expect(color(["meta.bracket"])).toBe("#88ccff");
    expect(color(["meta.bracket", "variable.object"])).toBe("#e0e0e0");
    expect(color(["string.quoted.double"])).toBe("#a0e070");
    expect(color(["constant.numeric"])).toBe("#f0a0f0");
    expect(color(["comment.line"])).toBe("#889098");
    // Function calls like RStudio's "Highlight R function calls" mode
    expect(color(["meta.function-call", "entity.name.function"])).toBe("#ffee00");
    // pkg:: is identifier.support.class in that mode; this theme doesn't color it
    expect(color(["entity.name.namespace.r"])).toBe("#e0e0e0");
    // Parameters get the theme's variable color, which RStudio can't show
    expect(color(["meta.bracket", "variable.parameter"])).toBe("#ff00ff");
    expect(color(["meta.function.definition", "variable.parameter"])).toBe("#ff00ff");
    // Roxygen @param arguments are identifier.support.function in RStudio
    expect(color(["variable.parameter"])).toBe("#ffee00");
    expect(resolveStyle(theme, ["source.r", "keyword"]).fontStyle).toBe("bold");
    expect(resolveStyle(theme, ["source.r", "keyword.operator"]).fontStyle).toBe("");
    expect(resolveStyle(theme, ["source.r", "comment.line"]).fontStyle).toBe("italic");
  });

  it("keeps generic scopes for other languages", () => {
    const js = (scopes: string[]) => resolveStyle(theme, ["source.js", ...scopes]).foreground;
    expect(js(["support.function.dom.js"])).toBe("#ffee00");
    expect(js(["variable.parameter.js"])).toBe("#ff00ff");
    const python = (scopes: string[]) => resolveStyle(theme, ["source.python", ...scopes]).foreground;
    expect(python(["support.function.builtin.python"])).toBe("#ffee00");
    expect(python(["meta.function.parameters.python", "variable.parameter.function.language.python"])).toBe("#ff00ff");
    expect(python(["meta.function-call.python", "meta.function-call.generic.python"])).toBe("#ffee00");
    // Plain names stay plain, even though the theme colors .ace_variable
    expect(python([])).toBe("#e0e0e0");
  });

  it("uses RStudio's rainbow parentheses for bracket pairs", () => {
    expect([1, 2, 6].map((i) => theme.colors[`editorBracketHighlight.foreground${i}`])).toEqual(["#ed90a4", "#d3a263", "#94a9ec"]);
    // ...unless the theme defines its own
    const rainbow = convertRsTheme(THEME + ".ace_paren_color_0 { color: #123456 }").theme;
    expect(rainbow.colors["editorBracketHighlight.foreground1"]).toBe("#123456");
  });

  it("derives status, git, and symbol colors from the theme", () => {
    const c = theme.colors;
    // The console's red (readable enough on this background to keep as is)
    expect(c["editorError.foreground"]).toBe("#cc3333");
    expect(c["gitDecoration.deletedResourceForeground"]).toBe("#cc3333");
    // A console color that's too dark for the background is lightened
    const dim = convertRsTheme(THEME.replace(".xtermColor1 { color: #cc3333 !important; }", ".xtermColor1 { color: #400000 !important; }")).theme;
    expect(dim.colors["terminal.ansiRed"]).toBe("#400000");
    expect(contrast(parseColor(dim.colors["editorError.foreground"])!, parseColor(dim.colors["editor.background"])!)).toBeGreaterThanOrEqual(3);
    expect(contrast(parseColor(c["editorError.foreground"])!, parseColor(c["editor.background"])!)).toBeGreaterThanOrEqual(3);
    // Symbol icons in the syntax colors
    expect(c["symbolIcon.functionForeground"]).toBe("#ffee00");
    expect(c["symbolIcon.keywordForeground"]).toBe("#ff8800");
    expect(c["symbolIcon.stringForeground"]).toBe("#a0e070");
    expect(c["symbolIcon.variableForeground"]).toBe("#ff00ff");
  });

  it("maps semantic tokens to the theme's colors", () => {
    expect(theme.semanticHighlighting).toBe(true);
    expect(theme.semanticTokenColors.parameter.foreground).toBe("#ff00ff");
    expect(theme.semanticTokenColors.variable.foreground).toBe("#e0e0e0");
    expect(theme.semanticTokenColors.function.foreground).toBe("#ffee00");
    expect(theme.semanticTokenColors.keyword).toEqual({ foreground: "#ff8800", fontStyle: "bold" });
    expect(theme.semanticTokenColors.comment).toEqual({ foreground: "#889098", fontStyle: "italic" });
  });

  it("only emits valid hex colors", () => {
    for (const value of Object.values(theme.colors)) expect(value).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/);
    for (const rule of theme.tokenColors) {
      if (rule.settings.foreground) expect(rule.settings.foreground).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("supports :not() in token rules", () => {
    const css = ".ace_editor { background: #111; color: #eee } .ace_keyword:not(.ace_operator), .ace_storage { color: #c586c0 } .ace_paren:not(.ace_keyword, .ace_rparen) { color: #ff0000 }";
    expect(aceTokenForeground(css, "keyword")).toBe("#c586c0");
    expect(aceTokenForeground(css, "keyword.operator")).toBe("#eeeeee");
    expect(aceTokenForeground(css, "paren.lparen")).toBe("#ff0000");
    expect(aceTokenForeground(css, "paren.keyword.operator")).toBe("#eeeeee");
    const theme = convertRsTheme(css).theme;
    expect(resolveStyle(theme, ["source.r", "keyword"]).foreground).toBe("#c586c0");
    expect(resolveStyle(theme, ["source.r", "keyword.operator"]).foreground).toBe("#eeeeee");
  });

  it("keeps the color of a glow around nearly white text", () => {
    const css = ".ace_editor { background: #262335; color: #fff } .ace_keyword { color: #f4eee4; text-shadow: 0 0 2px #393a33, 0 0 8px #f39f0575 } .ace_string { color: #ff8b39; text-shadow: 0 0 8px #00ffff }";
    // Tinted towards the orange glow (but not the dark shadow)
    expect(aceTokenForeground(css, "keyword")).toBe("#f4ca80");
    // Colored text keeps its color
    expect(aceTokenForeground(css, "string")).toBe("#ff8b39");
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
