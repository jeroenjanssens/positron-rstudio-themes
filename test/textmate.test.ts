// The previews resolve token styles with src/core/textmate.ts; check that it
// gives what VS Code's own engine (vscode-textmate) gives, for every included
// theme, every token of the sample, and scope stacks for every selector.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as tm from "vscode-textmate";
import catalog from "../src/generated/catalog.json";
import type { ColorTheme, TokenColor } from "../src/core/convert.ts";
import { POSITRON_CONSOLE, POSITRON_SAMPLE } from "../src/core/sample.ts";
import { resolveStyle } from "../src/core/textmate.ts";

interface ScopeStack {
  scopeName: string;
  parent: ScopeStack | null;
}
type EngineTheme = { match(s: ScopeStack): { fontStyle: number; foregroundId: number } | null; getColorMap(): string[]; getDefaults(): { fontStyle: number; foregroundId: number } };

/** A token's style as vscode-textmate builds it: one scope at a time, each scope's rule setting what it sets */
function engine(rules: TokenColor[]) {
  const registry = new tm.Registry({
    onigLib: Promise.resolve({ createOnigScanner: () => ({}) as never, createOnigString: () => ({}) as never }),
    loadGrammar: async () => null,
  });
  registry.setTheme({ settings: rules } as never);
  // Not part of the public API, but it's exactly what VS Code uses
  const theme = (registry as unknown as { _syncRegistry: { _theme: EngineTheme } })._syncRegistry._theme;
  const colors = theme.getColorMap();
  const names = (style: number) => (style < 0 ? undefined : [["italic", 1], ["bold", 2], ["underline", 4], ["strikethrough", 8]].filter(([, bit]) => style & (bit as number)).map(([n]) => n));
  return (scopes: string[]) => {
    const defaults = theme.getDefaults();
    let foreground = defaults.foregroundId;
    let fontStyle = defaults.fontStyle;
    let stack: ScopeStack | null = null;
    for (const scopeName of scopes) {
      stack = { scopeName, parent: stack };
      const style = theme.match(stack);
      if (!style) continue;
      if (style.foregroundId) foreground = style.foregroundId;
      if (style.fontStyle >= 0) fontStyle = style.fontStyle;
    }
    return { foreground: foreground ? colors[foreground].toLowerCase() : undefined, fontStyle: names(fontStyle) };
  };
}

const ours = (theme: Pick<ColorTheme, "tokenColors">, scopes: string[]) => {
  const style = resolveStyle(theme, scopes);
  return { foreground: style.foreground?.toLowerCase(), fontStyle: style.fontStyle === undefined ? undefined : style.fontStyle.split(/\s+/).filter(Boolean) };
};

/** Scope stacks that exercise every selector of a theme, in many contexts */
function stacksFor(rules: TokenColor[]): string[][] {
  const stacks: string[][] = [...POSITRON_SAMPLE.flat(), ...POSITRON_CONSOLE.flat()].map((t) => t.scopes);
  for (const rule of rules) {
    if (rule.scope === undefined) continue;
    for (const selector of Array.isArray(rule.scope) ? rule.scope : rule.scope.split(",")) {
      const parts = selector.trim().split(/\s+/);
      for (const v of [parts, parts.map((p) => `${p}.x`), [...parts, "meta.other.x"], [...parts.slice(0, -1), "meta.wrapper.x", parts.at(-1)!], ["text.html.quarto", "markup.fenced_code.block.markdown", ...parts]]) stacks.push(v);
    }
  }
  return stacks;
}

describe("token styles", () => {
  it.each((catalog as { label: string; path: string }[]).map((t) => [t.label, t.path]))("resolve like VS Code: %s", (_, path) => {
    const theme: ColorTheme = JSON.parse(readFileSync(join(import.meta.dirname, "..", path), "utf8"));
    // VS Code adds the editor's foreground as the default
    const rules = [{ settings: { foreground: theme.colors["editor.foreground"] } }, ...theme.tokenColors];
    const vs = engine(rules);
    const mismatches: string[] = [];
    for (const scopes of stacksFor(theme.tokenColors)) {
      const [a, b] = [ours({ tokenColors: rules }, scopes), vs(scopes)];
      // The engine has no font style for "none"; ours says ""
      const same = a.foreground === b.foreground && (a.fontStyle ?? []).join(" ") === (b.fontStyle ?? []).join(" ");
      if (!same && mismatches.length < 10) mismatches.push(`${scopes.join(" ")}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
    }
    expect(mismatches).toEqual([]);
  });
});
