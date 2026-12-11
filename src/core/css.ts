// A small CSS parser that is just good enough for .rstheme files: rules,
// selectors, declarations, !important, and @media blocks (whose rules are
// kept). Other at-rules such as @keyframes and @font-face are skipped.

export interface Declaration {
  value: string;
  important: boolean;
}

export interface Rule {
  selectors: string[];
  declarations: Map<string, Declaration>;
  /** Position in the file, used to break specificity ties like CSS does */
  order: number;
}

export interface Compound {
  tag?: string;
  ids: string[];
  classes: string[];
  /** Attribute selectors, pseudo-classes, and pseudo-elements */
  other: string[];
}

export interface ParsedSelector {
  compounds: Compound[];
  /** Combinators between compounds: " ", ">", "+", "~" */
  combinators: string[];
  specificity: [number, number, number];
}

/** Read `/* key: value *\/` metadata comments (rs-theme-name, rs-theme-is-dark). */
export function readMetadata(css: string): Record<string, string> {
  const meta: Record<string, string> = {};
  for (const m of css.matchAll(/\/\*\s*([a-z][a-z0-9-]*)\s*:\s*(.*?)\s*\*\//gi)) {
    const key = m[1].toLowerCase();
    if (!(key in meta)) meta[key] = m[2];
  }
  return meta;
}

function stripComments(css: string): string {
  let out = "";
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (ch === '"' || ch === "'") {
      const end = findStringEnd(css, i);
      out += css.slice(i, end);
      i = end;
    } else if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end === -1 ? css.length : end + 2;
      out += " ";
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

function findStringEnd(css: string, start: number): number {
  const quote = css[start];
  let i = start + 1;
  while (i < css.length && css[i] !== quote) {
    if (css[i] === "\\") i++;
    i++;
  }
  return Math.min(i + 1, css.length);
}

/** Index just past the `}` that closes the block opened at `open`. */
function findBlockEnd(css: string, open: number): number {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    const ch = css[i];
    if (ch === '"' || ch === "'") i = findStringEnd(css, i) - 1;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i + 1;
  }
  return css.length;
}

/** Split on `sep` at the top level, i.e. not inside parentheses, brackets, or strings. */
export function splitTopLevel(text: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'") i = findStringEnd(text, i) - 1;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    else if (ch === sep && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

function parseDeclarations(body: string): Map<string, Declaration> {
  const declarations = new Map<string, Declaration>();
  for (const part of splitTopLevel(body, ";")) {
    const colon = part.indexOf(":");
    if (colon <= 0) continue;
    const property = part.slice(0, colon).trim().toLowerCase();
    let value = part.slice(colon + 1).trim();
    const important = /!\s*important\s*$/i.test(value);
    if (important) value = value.replace(/!\s*important\s*$/i, "").trim();
    // Within a block, a later declaration wins unless the earlier one is
    // !important and the later one isn't
    const previous = declarations.get(property);
    if (previous?.important && !important) continue;
    declarations.set(property, { value, important });
  }
  return declarations;
}

/**
 * Replace `var(--name, fallback)` in declaration values with the custom
 * property's value. Custom properties are treated as global (the last
 * definition wins), which is how themes use them in practice: defined once in
 * `:root` or `.ace_editor`.
 */
function resolveVariables(rules: Rule[]): void {
  const variables = new Map<string, string>();
  for (const rule of rules) {
    for (const [property, d] of rule.declarations) if (property.startsWith("--")) variables.set(property, d.value);
  }
  if (!variables.size) return;
  const resolve = (value: string, depth = 0): string => {
    if (depth > 10 || !value.includes("var(")) return value;
    return resolve(
      value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g, (_, name: string, fallback?: string) => variables.get(name.toLowerCase()) ?? fallback?.trim() ?? ""),
      depth + 1,
    );
  };
  for (const rule of rules) {
    for (const [property, d] of rule.declarations) {
      if (d.value.includes("var(")) rule.declarations.set(property, { ...d, value: resolve(d.value) });
    }
  }
}

export function parseCss(input: string): Rule[] {
  const rules: Rule[] = [];
  const parse = (css: string) => {
    let i = 0;
    while (i < css.length) {
      const open = css.indexOf("{", i);
      if (open === -1) break;
      // Anything that ended with `;` before the brace (e.g. @import) is not
      // part of the prelude
      let prelude = css.slice(i, open);
      const semicolon = prelude.lastIndexOf(";");
      if (semicolon !== -1) prelude = prelude.slice(semicolon + 1);
      prelude = prelude.replace(/^[\s}]+/, "").trim();
      const end = findBlockEnd(css, open);
      const body = css.slice(open + 1, end - 1);
      if (prelude.startsWith("@")) {
        if (/^@(media|supports|document|layer)\b/i.test(prelude)) parse(body);
      } else if (prelude) {
        rules.push({
          selectors: splitTopLevel(prelude, ","),
          declarations: parseDeclarations(body),
          order: rules.length,
        });
      }
      i = end;
    }
  };
  parse(stripComments(input));
  resolveVariables(rules);
  return rules;
}

const SIMPLE = /([.#]-?[_a-zA-Z0-9\u00a0-\uffff-]+|\[[^\]]*\]|::?[a-zA-Z-]+(?:\([^)]*\))?|\*|[a-zA-Z][a-zA-Z0-9-]*)/y;

export function parseSelector(selector: string): ParsedSelector | undefined {
  const compounds: Compound[] = [];
  const combinators: string[] = [];
  const text = selector.trim();
  let i = 0;
  let current: Compound | undefined;
  let pending = "";
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch) || ch === ">" || ch === "+" || ch === "~") {
      if (ch !== " " && !/\s/.test(ch)) pending = ch;
      else if (!pending) pending = " ";
      if (current) {
        compounds.push(current);
        current = undefined;
      }
      i++;
      continue;
    }
    SIMPLE.lastIndex = i;
    const m = SIMPLE.exec(text);
    if (!m) return undefined;
    if (!current) {
      if (compounds.length) combinators.push(pending.trim() || " ");
      else if (pending.trim()) return undefined; // leading combinator
      current = { ids: [], classes: [], other: [] };
      pending = "";
    }
    const token = m[1];
    if (token.startsWith(".")) current.classes.push(token.slice(1));
    else if (token.startsWith("#")) current.ids.push(token.slice(1));
    else if (token.startsWith("[") || token.startsWith(":")) current.other.push(token);
    else if (token !== "*") current.tag = token.toLowerCase();
    i = SIMPLE.lastIndex;
  }
  if (current) compounds.push(current);
  if (!compounds.length) return undefined;

  let a = 0;
  let b = 0;
  let c = 0;
  for (const compound of compounds) {
    a += compound.ids.length;
    b += compound.classes.length;
    for (const o of compound.other) {
      if (o.startsWith("::")) c++;
      else b++;
    }
    if (compound.tag) c++;
  }
  return { compounds, combinators, specificity: [a, b, c] };
}

export function compareSpecificity(x: [number, number, number], y: [number, number, number]): number {
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
