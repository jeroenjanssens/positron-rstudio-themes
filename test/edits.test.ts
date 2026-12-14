import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import catalog from "../src/generated/catalog.json";
import { aceTokenForeground, convertRsTheme, type ColorTheme } from "../src/core/convert.ts";
import { decodeEdits, editJsonTheme, editsCss, editsSettings, editTheme, encodeEdits, partFor, partForAce, partKeys, PARTS, themeTypePart, type ThemeEdits } from "../src/core/edits.ts";
import { resolveStyle } from "../src/core/textmate.ts";

const css = (file: string) => readFileSync(join(import.meta.dirname, "../vendor", file), "utf8");
const SAMPLE = ["rstudio/cobalt.rstheme", "rstudio/textmate.rstheme", "rsthemes/one-dark.rstheme", "rsthemes/nord-snow-storm.rstheme", "community/catppuccin/catppuccin-mocha.rstheme", "community/synthwave85/Synthwave85.rstheme"];
const codeParts = PARTS.filter((p) => p.token);
const chromeParts = PARTS.filter((p) => !p.token);
const styleOf = (theme: ColorTheme, scopes: string[]) => resolveStyle(theme, scopes);

describe("theme edits", () => {
  it("change nothing without edits, for every theme", () => {
    expect(editsCss({})).toBe("");
    for (const entry of catalog) {
      const source = css(entry.file);
      expect(editTheme(source, { name: entry.label }).theme, entry.label).toEqual(convertRsTheme(source, { name: entry.label }).theme);
    }
  });

  describe.each(SAMPLE)("%s", (file) => {
    const source = css(file);
    const base = editTheme(source, {}).theme;

    it.each(codeParts.map((p) => [p.id, p] as const))("code part %s changes its tokens and no others", (_, part) => {
      const theme = editTheme(source, { parts: { [part.id]: { color: "#ff00ee", bold: true, italic: true } } }).theme;
      const style = styleOf(theme, part.token!.scopes);
      expect(style.foreground).toBe("#ff00ee");
      expect(style.fontStyle).toContain("bold");
      expect(style.fontStyle).toContain("italic");
      for (const other of codeParts) {
        if (other === part) continue;
        expect(styleOf(theme, other.token!.scopes), `${other.id} after editing ${part.id}`).toEqual(styleOf(base, other.token!.scopes));
      }
    });

    it("turns bold, italic, and underline off too", () => {
      const on = editTheme(source, { parts: { keyword: { bold: true, italic: true, underline: true } } }).theme;
      expect(styleOf(on, ["source.r", "keyword"]).fontStyle).toBe("italic bold underline");
      const off = editTheme(source, { parts: { keyword: { bold: false, italic: false, underline: false } } }).theme;
      expect(styleOf(off, ["source.r", "keyword"]).fontStyle ?? "").toBe("");
    });

    it.each(chromeParts.map((p) => [p.id, p] as const))("interface part %s changes its color", (_, part) => {
      const theme = editTheme(source, { parts: { [part.id]: { color: "#ff00ee" } } }).theme;
      expect(theme.colors[part.key].slice(0, 7)).toBe("#ff00ee");
    });

    it("lets single color keys win over parts", () => {
      const theme = editTheme(source, { parts: { toolbar: { color: "#ff00ee" } }, keys: { "statusBar.background": "#123456" } }).theme;
      expect(theme.colors["titleBar.activeBackground"]).toBe("#ff00ee");
      expect(theme.colors["statusBar.background"]).toBe("#123456");
    });

    it("knows which keys each part changes", () => {
      const keys = partKeys(source);
      expect(keys.get("accent")).toContain("focusBorder");
      expect(keys.get("toolbar")).toContain("statusBar.background");
      expect(keys.get("ansi1")).toContain("terminal.ansiRed");
    });

    it("gives settings that turn the theme into the edited one", () => {
      const edits: ThemeEdits = {
        parts: { keyword: { color: "#ff00ee", bold: true }, string: { italic: true }, toolbar: { color: "#204060" }, accent: { color: "#e0a030" } },
        keys: { "statusBar.background": "#123456" },
      };
      const label = "Some theme";
      const settings = editsSettings(source, edits, label) as Record<string, Record<string, Record<string, unknown>>>;
      // Apply them like VS Code: the customizations' rules after the theme's, its colors over the theme's
      const theme = convertRsTheme(source, { name: label }).theme;
      const customized: ColorTheme = {
        ...theme,
        colors: { ...theme.colors, ...(settings["workbench.colorCustomizations"]?.[`[${label}]`] as Record<string, string>) },
        tokenColors: [...theme.tokenColors, ...((settings["editor.tokenColorCustomizations"]?.[`[${label}]`] as { textMateRules: ColorTheme["tokenColors"] })?.textMateRules ?? [])],
      };
      const edited = editTheme(source, { ...edits, name: label }).theme;
      expect(customized.colors).toEqual(edited.colors);
      for (const part of codeParts) expect(styleOf(customized, part.token!.scopes), part.id).toEqual(styleOf(edited, part.token!.scopes));
    });
  });

  describe("of a Positron theme", () => {
    // A converted theme stands in for any Positron theme; the derived keys come from another one
    const base = convertRsTheme(css("rstudio/cobalt.rstheme")).theme;
    const derived = partKeys(css("rstudio/textmate.rstheme"));

    it("change nothing without edits", () => {
      expect(editJsonTheme(base, {}, derived)).toEqual(base);
    });

    it.each(codeParts.map((p) => [p.id, p] as const))("color code part %s", (_, part) => {
      const theme = editJsonTheme(base, { parts: { [part.id]: { color: "#ff00ee", bold: true } } }, derived);
      const style = styleOf(theme, part.token!.scopes);
      expect(style.foreground?.toLowerCase()).toBe("#ff00ee");
      expect(style.fontStyle).toContain("bold");
    });

    it("color interface parts and the keys that had the same color", () => {
      const theme = editJsonTheme(base, { parts: { toolbar: { color: "#ff00ee" } } }, derived);
      expect(theme.colors["titleBar.activeBackground"]).toBe("#ff00ee");
      for (const key of derived.get("toolbar")!) {
        if (base.colors[key] === base.colors["titleBar.activeBackground"]) expect(theme.colors[key], key).toBe("#ff00ee");
        else expect(theme.colors[key], key).toBe(base.colors[key]);
      }
    });

    it("color semantic tokens too", () => {
      const theme = editJsonTheme(base, { parts: { parameter: { color: "#ff00ee" } } }, derived);
      expect(theme.semanticTokenColors.parameter.foreground).toBe("#ff00ee");
    });
  });

  describe("chunk fences", () => {
    // Elm colors fences itself; RStudio gives them the types support.function.codebegin and .codeend
    const source = css("rsthemes/elm-dark.rstheme");
    const fences = [
      ["text.html.markdown", "markup.fenced_code.block.markdown", "punctuation.definition.markdown"],
      ["text.html.quarto", "markup.fenced_code.block.markdown", "fenced_code.block.language.markdown"],
    ];

    it("aren't function calls", () => {
      expect(partForAce("support.function.codebegin").id).toBe("fence");
      expect(partForAce("support.function.codeend").id).toBe("fence");
      expect(partForAce("support.function").id).toBe("call");
      const base = editTheme(source, {}).theme;
      const theme = editTheme(source, { parts: { call: { color: "#ff00ee" } } }).theme;
      for (const scopes of fences) expect(styleOf(theme, scopes)).toEqual(styleOf(base, scopes));
      for (const type of ["support.function.codebegin", "support.function.codeend"]) expect(aceTokenForeground(source + editsCss({ parts: { call: { color: "#ff00ee" } } }), type)).toBe(aceTokenForeground(source, type));
    });

    it("change both kinds of fence, in both apps", () => {
      const edits = { parts: { fence: { color: "#ff00ee" } } };
      const theme = editTheme(source, edits).theme;
      for (const scopes of fences) expect(styleOf(theme, scopes).foreground).toBe("#ff00ee");
      for (const type of ["support.function.codebegin", "support.function.codeend"]) expect(aceTokenForeground(source + editsCss(edits), type)).toBe("#ff00ee");
    });
  });

  it("has parts for a theme's own token types", () => {
    const part = themeTypePart("support");
    expect(partFor("ace:support")).toEqual(part);
    // Cobalt styles .ace_support, which colors Python's regular expression escapes
    const theme = editTheme(css("rstudio/cobalt.rstheme"), { parts: { "ace:support": { color: "#ff00ee" } } }).theme;
    expect(styleOf(theme, ["source.python", "string.regexp.quoted.single.python", "support.other.escape.special.regexp"]).foreground).toBe("#ff00ee");
  });

  it("encode and decode for URLs", () => {
    const edits: ThemeEdits = { name: "Mine", parts: { keyword: { color: "#ff00ee", bold: true } }, keys: { "tab.activeBorderTop": "#123456" } };
    const text = encodeEdits(edits);
    expect(text).toMatch(/^[\w-]+$/);
    expect(decodeEdits(text)).toEqual(edits);
    expect(decodeEdits("not valid")).toBeUndefined();
  });
});
