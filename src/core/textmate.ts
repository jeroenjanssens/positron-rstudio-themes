// Resolve the style of a token from a theme's tokenColors the way VS Code
// does (vscode-textmate's theme matching, which test/textmate.test.ts checks
// this against): a token's style is built one scope at a time, from the
// outermost one in. For each scope, the rule whose selector best matches it
// (its last part a prefix of the scope, its other parts matching scopes above
// it) sets what it sets; the rest stays as the scopes above had it. Only used
// for previews and checks.

import type { ColorTheme, TokenColor } from "./convert.ts";

export interface ResolvedStyle {
  foreground?: string;
  fontStyle?: string;
}

interface Rule {
  /** Segments in the selector's last part, e.g. 2 for `keyword.operator` */
  depth: number;
  /** The selector's other parts, innermost first */
  parents: string[];
  foreground?: string;
  fontStyle?: string;
}

/** A node in the trie of scope names: the rules for its scope name, inherited by the nodes below it */
class Node {
  main: Rule = { depth: 0, parents: [] };
  withParents: Rule[] = [];
  children = new Map<string, Node>();

  clone(): Node {
    const node = new Node();
    node.main = { ...this.main };
    node.withParents = this.withParents.map((r) => ({ ...r }));
    return node;
  }

  insert(depth: number, segments: string[], parents: string[], foreground: string | undefined, fontStyle: string | undefined) {
    if (segments.length) {
      const [head, ...tail] = segments;
      let child = this.children.get(head);
      if (!child) {
        child = this.clone();
        child.children = new Map();
        this.children.set(head, child);
      }
      child.insert(depth + 1, tail, parents, foreground, fontStyle);
      return;
    }
    const overwrite = (rule: Rule) => {
      if (rule.depth <= depth) rule.depth = depth;
      if (foreground !== undefined) rule.foreground = foreground;
      if (fontStyle !== undefined) rule.fontStyle = fontStyle;
    };
    if (!parents.length) return overwrite(this.main);
    const same = this.withParents.find((r) => r.parents.join(" ") === parents.join(" "));
    if (same) return overwrite(same);
    // A new rule starts from the node's main rule, like vscode-textmate's
    const rule: Rule = { depth, parents, foreground: this.main.foreground, fontStyle: this.main.fontStyle };
    overwrite(rule);
    this.withParents.push(rule);
  }

  /** The rules for the deepest node along a scope name, the most specific first */
  match(scope: string): Rule[] {
    const dot = scope.indexOf(".");
    const head = dot === -1 ? scope : scope.slice(0, dot);
    const child = scope ? this.children.get(head) : undefined;
    if (child) return child.match(dot === -1 ? "" : scope.slice(dot + 1));
    return [this.main, ...this.withParents].sort(bySpecificity);
  }
}

function bySpecificity(a: Rule, b: Rule): number {
  if (a.depth !== b.depth) return b.depth - a.depth;
  for (let i = 0; i < Math.min(a.parents.length, b.parents.length); i++) {
    const d = b.parents[i].length - a.parents[i].length;
    if (d) return d;
  }
  return b.parents.length - a.parents.length;
}

const matchesScope = (scope: string, pattern: string) => scope === pattern || (scope.startsWith(pattern) && scope[pattern.length] === ".");

/** Whether the scopes above a token (innermost first) match a rule's other parts */
function parentsMatch(above: string[], parents: string[]): boolean {
  let at = 0;
  for (let i = 0; i < parents.length; i++) {
    let pattern = parents[i];
    let direct = false;
    if (pattern === ">") {
      if (i === parents.length - 1) return false;
      pattern = parents[++i];
      direct = true;
    }
    while (at < above.length && !matchesScope(above[at], pattern)) {
      if (direct) return false;
      at++;
    }
    if (at >= above.length) return false;
    at++;
  }
  return true;
}

interface Compiled {
  root: Node;
  defaults: ResolvedStyle;
}

const compiled = new WeakMap<TokenColor[], Compiled>();

function compile(rules: TokenColor[]): Compiled {
  const parsed: { scope: string; parents: string[]; index: number; foreground?: string; fontStyle?: string }[] = [];
  rules.forEach((rule, index) => {
    const settings = rule.settings ?? {};
    const foreground = typeof settings.foreground === "string" && /^#[0-9a-f]{3,8}$/i.test(settings.foreground) ? settings.foreground : undefined;
    const fontStyle = typeof settings.fontStyle === "string" ? settings.fontStyle.split(/\s+/).filter((s) => /^(italic|bold|underline|strikethrough)$/.test(s)).join(" ") : undefined;
    const selectors = rule.scope === undefined ? [""] : (Array.isArray(rule.scope) ? rule.scope : rule.scope.replace(/^[,\s]+|[,\s]+$/g, "").split(","));
    for (const raw of selectors) {
      const parts = raw.trim().split(/\s+/).filter(Boolean);
      const scope = parts.at(-1) ?? "";
      parsed.push({ scope, parents: parts.slice(0, -1).reverse(), index, foreground, fontStyle });
    }
  });
  // In vscode-textmate's order: by scope, then by parent scopes, then as given
  parsed.sort((a, b) => (a.scope < b.scope ? -1 : a.scope > b.scope ? 1 : 0) || compareArrays(a.parents, b.parents) || a.index - b.index);
  const defaults: ResolvedStyle = {};
  let rest = parsed;
  while (rest.length && rest[0].scope === "") {
    const [first] = rest;
    if (first.foreground !== undefined) defaults.foreground = first.foreground;
    if (first.fontStyle !== undefined) defaults.fontStyle = first.fontStyle;
    rest = rest.slice(1);
  }
  const root = new Node();
  for (const rule of rest) root.insert(0, rule.scope.split("."), rule.parents, rule.foreground, rule.fontStyle);
  return { root, defaults };
}

function compareArrays(a: string[], b: string[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return a.length - b.length;
}

/** A token's style, from its scopes (outermost first), like VS Code resolves it */
export function resolveStyle(theme: Pick<ColorTheme, "tokenColors">, scopes: string[]): ResolvedStyle {
  let c = compiled.get(theme.tokenColors);
  if (!c) {
    c = compile(theme.tokenColors);
    compiled.set(theme.tokenColors, c);
  }
  let foreground: string | undefined;
  let fontStyle: string | undefined;
  for (let i = 0; i < scopes.length; i++) {
    const above = scopes.slice(0, i).reverse();
    const rule = c.root.match(scopes[i]).find((r) => parentsMatch(above, r.parents));
    if (!rule) continue;
    if (rule.foreground !== undefined) foreground = rule.foreground;
    if (rule.fontStyle !== undefined) fontStyle = rule.fontStyle;
  }
  return { foreground: foreground ?? c.defaults.foreground, fontStyle: fontStyle ?? c.defaults.fontStyle };
}
