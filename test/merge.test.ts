// Merging token color rules must not change how any token looks. For every
// bundled theme, resolve many scope stacks with VS Code's own theme engine
// (vscode-textmate), once with the original rules and once with the merged
// rules, and compare.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as tm from "vscode-textmate";
import catalog from "../src/generated/catalog.json";
import { convertRsTheme, mergeTokenColors, type TokenColor } from "../src/core/convert.ts";
import { POSITRON_SAMPLE } from "../src/core/sample.ts";

interface ScopeStack {
  scopeName: string;
  parent: ScopeStack | null;
}

/** Resolve scope stacks with vscode-textmate's theme matching. */
function matcher(rules: TokenColor[]) {
  const registry = new tm.Registry({
    onigLib: Promise.resolve({ createOnigScanner: () => ({}) as never, createOnigString: () => ({}) as never }),
    loadGrammar: async () => null,
  });
  registry.setTheme({ settings: rules } as never);
  // Not part of the public API, but it's exactly what VS Code uses
  const theme = (registry as unknown as { _syncRegistry: { _theme: { match(s: ScopeStack): { fontStyle: number; foregroundId: number } | null; getColorMap(): string[] } } })._syncRegistry._theme;
  const colors = theme.getColorMap();
  return (scopes: string[]) => {
    let stack: ScopeStack | null = null;
    for (const scopeName of scopes) stack = { scopeName, parent: stack };
    const style = theme.match(stack!);
    return style ? `${colors[style.foregroundId] ?? ""} ${style.fontStyle}` : "default";
  };
}

const ROOTS = [
  "source.r", "meta.embedded.block.r", "source.python", "meta.embedded.block.python", "source.js", "source.ts",
  "source.sql", "source.json", "source.yaml", "meta.embedded.block.frontmatter", "text.html.quarto", "text.html.markdown",
  "source.cpp",
];

/** Scope stacks that exercise every selector, in many contexts. */
function stacksFor(rules: TokenColor[]): string[][] {
  const stacks: string[][] = POSITRON_SAMPLE.flat().map((t) => t.scopes);
  for (const rule of rules) {
    if (rule.scope === undefined) continue;
    for (const selector of Array.isArray(rule.scope) ? rule.scope : rule.scope.split(",")) {
      const parts = selector.trim().split(/\s+/);
      const variants = [parts, parts.map((p) => `${p}.x`), [...parts, "meta.other.x"], [...parts.slice(0, -1), "meta.wrapper.x", parts.at(-1)!]];
      for (const v of variants) {
        stacks.push(v);
        for (const root of ROOTS) stacks.push([root, ...v]);
        stacks.push(["text.html.quarto", "markup.fenced_code.block.markdown", ...v]);
      }
    }
  }
  return stacks;
}

describe("mergeTokenColors", () => {
  it.each((catalog as { label: string; file: string }[]).map((t) => [t.label, t.file]))("keeps %s the same", async (_, file) => {
    const css = await readFile(join(import.meta.dirname, "..", "vendor", file), "utf8");
    const original = convertRsTheme(css, { mergeRules: false }).theme.tokenColors;
    const merged = mergeTokenColors(original);
    expect(merged.length).toBeLessThan(original.length);
    const before = matcher(original);
    const after = matcher(merged);
    const differences: string[] = [];
    for (const stack of stacksFor(original)) {
      const [a, b] = [before(stack), after(stack)];
      if (a !== b && differences.length < 10) differences.push(`${stack.join(" ")}: ${a} -> ${b}`);
    }
    expect(differences).toEqual([]);
  });
});
