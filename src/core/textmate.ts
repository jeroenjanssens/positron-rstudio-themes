// Resolve the style of a token from a theme's tokenColors, following the
// TextMate rules VS Code uses: a selector like `source.r comment keyword`
// matches if its parts are prefixes of scopes in the token's scope stack, in
// order, with the last part matching the deepest possible scope. Only used
// for previews.

import type { ColorTheme, TokenColor } from "./convert.ts";

export interface ResolvedStyle {
  foreground?: string;
  fontStyle?: string;
}

const matchesScope = (selector: string, scope: string) => scope === selector || scope.startsWith(selector + ".");

/** Score per selector part from last to first: [depth of matched scope, segments in selector part]. */
function score(selector: string, scopes: string[]): number[] | undefined {
  const parts = selector.trim().split(/\s+/);
  const result: number[] = [];
  let depth = scopes.length - 1;
  for (let p = parts.length - 1; p >= 0; p--) {
    let found = -1;
    for (let d = depth; d >= 0; d--) {
      if (matchesScope(parts[p], scopes[d])) {
        found = d;
        break;
      }
    }
    if (found === -1) return undefined;
    result.push(found + 1, parts[p].split(".").length);
    depth = found - 1;
  }
  return result;
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export function resolveStyle(theme: Pick<ColorTheme, "tokenColors">, scopes: string[]): ResolvedStyle {
  let foreground: { score: number[]; value: string } | undefined;
  let fontStyle: { score: number[]; value: string } | undefined;
  const consider = (rule: TokenColor, s: number[]) => {
    if (rule.settings.foreground && (!foreground || compare(s, foreground.score) >= 0)) {
      foreground = { score: s, value: rule.settings.foreground };
    }
    if (rule.settings.fontStyle !== undefined && (!fontStyle || compare(s, fontStyle.score) >= 0)) {
      fontStyle = { score: s, value: rule.settings.fontStyle };
    }
  };
  for (const rule of theme.tokenColors) {
    if (rule.scope === undefined) {
      consider(rule, [0]);
      continue;
    }
    const selectors = Array.isArray(rule.scope) ? rule.scope : rule.scope.split(",");
    for (const selector of selectors) {
      const s = score(selector, scopes);
      if (s) consider(rule, s);
    }
  }
  return { foreground: foreground?.value, fontStyle: fontStyle?.value };
}
