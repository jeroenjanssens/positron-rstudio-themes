// Convert an RStudio theme (.rstheme, which is CSS for the Ace editor plus
// some RStudio-specific rules) into a VS Code / Positron color theme.
//
// Syntax colors are resolved the way RStudio's browser would resolve them: we
// run a small CSS cascade over the Ace token rules for the token type that
// RStudio's tokenizer produces (e.g. `paren.keyword.operator` for brackets),
// and assign the result to the TextMate scopes that Positron's grammars
// produce for the same piece of code.

import {
  BLACK,
  contrast,
  findColor,
  flatten,
  isDark,
  mix,
  parseColor,
  saturation,
  toHex,
  WHITE,
  withAlpha,
  type Rgba,
} from "./color.ts";
import {
  compareSpecificity,
  parseCss,
  parseSelector,
  readMetadata,
  splitTopLevel,
  type Compound,
  type Declaration,
  type ParsedSelector,
} from "./css.ts";
import { resolveStyle } from "./textmate.ts";

export interface TokenColor {
  name?: string;
  scope?: string | string[];
  settings: { foreground?: string; background?: string; fontStyle?: string };
}

export interface ColorTheme {
  $schema: string;
  name: string;
  type: "dark" | "light";
  colors: Record<string, string>;
  tokenColors: TokenColor[];
  semanticHighlighting: boolean;
  semanticTokenColors: Record<string, { foreground?: string; fontStyle?: string }>;
}

export interface ConversionResult {
  /** The rs-theme-name, or the name passed in the options */
  name: string;
  isDark: boolean;
  theme: ColorTheme;
  warnings: string[];
}

export interface ConvertOptions {
  /** Theme name; defaults to rs-theme-name, then to "Converted RStudio Theme" */
  name?: string;
  /** Merge token color rules with the same style (default true; off for tests) */
  mergeRules?: boolean;
  /** The accent color (links, focus, the active tab's marker, ...); by default picked from the theme's colors */
  accent?: string;
}

/**
 * Make a theme's token colors smaller without changing how any token looks:
 * selectors that appear more than once are combined (later fields win, as in
 * VS Code), and rules with the same style become one rule. Rule names are
 * dropped.
 */
export function mergeTokenColors(rules: TokenColor[]): TokenColor[] {
  const defaults = rules.filter((r) => r.scope === undefined);
  // Selector -> combined settings, in order of last appearance
  const bySelector = new Map<string, TokenColor["settings"]>();
  for (const rule of rules) {
    if (rule.scope === undefined) continue;
    for (const raw of Array.isArray(rule.scope) ? rule.scope : rule.scope.split(",")) {
      const selector = raw.trim().replace(/\s+/g, " ");
      if (!selector) continue;
      const settings = { ...bySelector.get(selector), ...rule.settings };
      bySelector.delete(selector);
      bySelector.set(selector, settings);
    }
  }
  const byStyle = new Map<string, { settings: TokenColor["settings"]; scope: string[] }>();
  for (const [selector, settings] of bySelector) {
    const key = JSON.stringify([settings.foreground, settings.background, settings.fontStyle]);
    const group = byStyle.get(key) ?? { settings, scope: [] };
    group.scope.push(selector);
    byStyle.set(key, group);
  }
  return [...defaults.map((d) => ({ settings: d.settings })), ...[...byStyle.values()].map((g) => ({ scope: g.scope, settings: g.settings }))];
}

interface TokenStyle {
  color?: Rgba;
  fontStyle?: string;
}

interface IndexedRule {
  selector: ParsedSelector;
  declarations: Map<string, Declaration>;
  order: number;
}

// Classes that only say where a rule applies (the editor, RStudio's flat
// theme, dark mode), not what it styles. They are ignored when matching.
const CONTEXT_CLASS = /^(ace-.*|ace_dark|editor_dark|rstudio-themes-(flat|dark|dark-menus|default|dark-grey)|rstudio_rainbow_.*)$/;

// Ace classes for parts of the editor rather than syntax tokens
const NON_TOKEN = new Set(
  [
    "editor", "editor_theme", "scroller", "content", "layer", "text-layer", "marker-layer", "gutter-layer",
    "print-margin-layer", "cursor-layer", "line", "line-group", "gutter", "gutter-cell", "gutter-active-line",
    "print-margin", "cursor", "selection", "start", "step", "stack", "bracket", "active-line", "selected-word",
    "invisible", "indent-guide", "fold", "fold-widget", "foreign_line", "find_line", "active_debug_line",
    "node-selector", "comment-highlight", "console_error", "scrollbar", "scrollbar-v", "scrollbar-h",
    "search", "tooltip", "autocomplete", "line-hover", "placeholder", "hidden-cursors", "overwrite-cursors",
    "smooth-blinking", "multiselect", "completion-highlight", "highlight-marker", "nobold", "focus", "dragging",
    "error", "warning", "info", "info-marker", "error-marker", "warning-marker", "snippet-marker", "debugging",
    "breakpoint", "executing-line", "inactive-line", "chunk-marker",
  ].map((c) => "ace_" + c),
);

const LAYOUT_CONTEXT = new Set(["ace_editor", "ace_editor_theme", "ace_scroller", "ace_content", "ace_layer", "ace_text-layer", "ace_line"]);

function stripContext(compound: Compound): Compound {
  return { ...compound, classes: compound.classes.filter((c) => !CONTEXT_CLASS.test(c)) };
}

const isEmptyCompound = (c: Compound) => !c.tag && !c.ids.length && !c.classes.length && !c.other.length;

/**
 * Key for "chrome" rules (editor background, gutter, selection, ...): the
 * selector without context classes and without leading layout compounds,
 * e.g. `.rstudio-themes-flat .ace_marker-layer .ace_selection` becomes
 * `.ace_marker-layer .ace_selection`.
 */
function chromeKey(selector: ParsedSelector): string {
  const compounds = selector.compounds.map(stripContext).filter((c) => !isEmptyCompound(c));
  while (
    compounds.length > 1 &&
    compounds[0].classes.length &&
    !compounds[0].other.length &&
    compounds[0].classes.every((c) => LAYOUT_CONTEXT.has(c))
  ) {
    compounds.shift();
  }
  return compounds.map(compoundText).join(" ");
}

function compoundText(c: Compound): string {
  return (c.tag ?? "") + c.ids.map((i) => "#" + i).join("") + c.classes.map((x) => "." + x).join("") + c.other.join("");
}

/** The Ace token classes a rule applies to, or undefined if it's not a token rule. */
interface TokenMatch {
  /** The token must have all of these classes... */
  classes: string[];
  /** ...and none of these groups, from :not(), e.g. `:not(.ace_operator)` */
  excluded: string[][];
}

/** Parse `:not(.a, .b.c)` into [["a"], ["b", "c"]], or undefined if it's anything else. */
function parseNot(pseudo: string): string[][] | undefined {
  const m = /^:not\((.*)\)$/.exec(pseudo);
  if (!m) return undefined;
  const groups = m[1].split(",").map((g) => g.trim());
  if (!groups.every((g) => /^(\.[\w-]+)+$/.test(g))) return undefined;
  return groups.map((g) => g.slice(1).split("."));
}

function tokenClasses(selector: ParsedSelector): TokenMatch | undefined {
  const compounds = selector.compounds.map(stripContext).filter((c) => !isEmptyCompound(c));
  const last = compounds.at(-1);
  if (!last || last.ids.length || !last.classes.length) return undefined;
  const excluded: string[][] = [];
  for (const pseudo of last.other) {
    const groups = parseNot(pseudo);
    if (!groups) return undefined;
    excluded.push(...groups);
  }
  if (last.tag && last.tag !== "span") return undefined;
  if (!last.classes.every((c) => c.startsWith("ace_") && !NON_TOKEN.has(c))) return undefined;
  // Everything before the token must be editor context, e.g. `.ace_editor .ace_keyword`
  for (const c of compounds.slice(0, -1)) {
    if (c.ids.length || c.other.length || c.tag) return undefined;
    if (!c.classes.every((x) => LAYOUT_CONTEXT.has(x))) return undefined;
  }
  return { classes: last.classes, excluded };
}

function compareRules(a: { important: boolean; rule: IndexedRule }, b: { important: boolean; rule: IndexedRule }) {
  return (
    Number(a.important) - Number(b.important) ||
    compareSpecificity(a.rule.selector.specificity, b.rule.selector.specificity) ||
    a.rule.order - b.rule.order
  );
}

class Stylesheet {
  readonly tokenRules: { classes: string[]; excluded: string[][]; rule: IndexedRule }[] = [];
  readonly chrome = new Map<string, IndexedRule[]>();
  readonly tokenTypes = new Set<string>();

  constructor(css: string) {
    for (const rule of parseCss(css)) {
      for (const text of rule.selectors) {
        const selector = parseSelector(text);
        if (!selector) continue;
        const indexed: IndexedRule = { selector, declarations: rule.declarations, order: rule.order };
        const match = tokenClasses(selector);
        if (match) {
          this.tokenRules.push({ ...match, rule: indexed });
          this.tokenTypes.add(match.classes.map((c) => c.slice(4)).join("."));
        }
        const key = chromeKey(selector);
        const list = this.chrome.get(key) ?? [];
        list.push(indexed);
        this.chrome.set(key, list);
      }
    }
  }

  /**
   * Cascade the declarations of all chrome rules with one of these keys. The
   * keys are selectors, normalized like the rules' (see chromeKey), so
   * `.rstudio-themes-dark-grey .rstudio-themes-background` finds the rules
   * for `.rstudio-themes-background` in any context.
   */
  chromeDeclarations(keys: string[]): Map<string, string> {
    const candidates: { important: boolean; rule: IndexedRule; property: string; value: string }[] = [];
    const normalized = new Set(keys.map((key) => {
      const selector = parseSelector(key);
      return selector ? chromeKey(selector) : key;
    }));
    for (const key of normalized) {
      for (const rule of this.chrome.get(key) ?? []) {
        for (const [property, d] of rule.declarations) candidates.push({ important: d.important, rule, property, value: d.value });
      }
    }
    candidates.sort(compareRules);
    const result = new Map<string, string>();
    for (const c of candidates) result.set(c.property, c.value);
    return result;
  }

  chromeColor(keys: string | string[], properties: string[]): Rgba | undefined {
    const declarations = this.chromeDeclarations(Array.isArray(keys) ? keys : [keys]);
    for (const property of properties) {
      const value = declarations.get(property);
      if (value === undefined) continue;
      const color = findColor(value);
      if (color) return color;
    }
    return undefined;
  }

  /**
   * Like tokenStyle, for a fallback chain such as "variable.parameter|identifier":
   * the first type the theme gives a color, else the last one.
   */
  chainStyle(chain: string): TokenStyle {
    const types = chain.split("|");
    for (const type of types) {
      const style = this.tokenStyle(type);
      if (style.color) return style;
    }
    return this.tokenStyle(types.at(-1)!);
  }

  /** Compute the style RStudio would give a token of this Ace type, e.g. "keyword.operator". */
  tokenStyle(type: string): TokenStyle {
    const classes = new Set(type.split(".").map((p) => "ace_" + p));
    const declarations = new Map<string, { important: boolean; rule: IndexedRule; value: string }>();
    for (const { classes: required, excluded, rule } of this.tokenRules) {
      if (!required.every((c) => classes.has(c))) continue;
      if (excluded.some((group) => group.every((c) => classes.has(c)))) continue;
      for (const [property, d] of rule.declarations) {
        const candidate = { important: d.important, rule, value: d.value };
        const current = declarations.get(property);
        if (!current || compareRules(current, candidate) <= 0) declarations.set(property, candidate);
      }
    }
    const style: TokenStyle = {};
    const color = declarations.get("color")?.value;
    if (color) style.color = findColor(color);
    // Some themes (Synthwave85) give nearly white text a colored glow
    // (text-shadow), which VS Code can't show; keep the glow's color as a tint
    const shadow = declarations.get("text-shadow")?.value;
    // Chroma: how colorful (0 = gray, 1 = pure color); unlike HSL
    // saturation, it's low for near-whites like #f4eee4
    const chroma = (c: Rgba) => (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)) / 255;
    if (style.color && shadow && chroma(style.color) < 0.15) {
      const glows = splitTopLevel(shadow, ",")
        .map((s) => findColor(s))
        .filter((c): c is Rgba => !!c && c.a >= 0.3 && chroma(c) >= 0.5);
      const glow = glows.sort((a, b) => chroma(b) - chroma(a))[0];
      if (glow) style.color = { ...mix(style.color, { ...glow, a: 1 }, 0.45), a: style.color.a };
    }
    const fontStyle: string[] = [];
    const italic = declarations.get("font-style")?.value;
    const weight = declarations.get("font-weight")?.value;
    const decoration = declarations.get("text-decoration")?.value ?? declarations.get("text-decoration-line")?.value;
    if (italic && /italic|oblique/.test(italic)) fontStyle.push("italic");
    if (weight && (/bold/.test(weight) || parseInt(weight) >= 600)) fontStyle.push("bold");
    if (decoration && /underline/.test(decoration)) fontStyle.push("underline");
    if (decoration && /line-through/.test(decoration)) fontStyle.push("strikethrough");
    if (italic || weight || decoration) style.fontStyle = fontStyle.join(" ");
    return style;
  }
}

const COMMON_TYPES = [
  "comment", "string", "string.regexp", "constant.numeric", "constant.language", "constant.character", "keyword",
  "keyword.control", "keyword.operator", "storage", "storage.type", "storage.modifier", "support.function",
  "support.class", "support.type", "support.constant", "entity.name.function", "entity.name.type", "entity.name.tag",
  "entity.other.attribute-name", "variable", "variable.parameter", "variable.language", "markup.heading", "invalid",
];

// TextMate scopes (VS Code grammars) and the Ace token type RStudio uses for
// the same thing, mostly for Markdown and Quarto (RStudio's R Markdown mode).
// Later entries are more specific and override earlier ones.
const BRIDGES: [scopes: string[], aceType: string][] = [
  [["punctuation.definition.comment"], "comment"],
  [["punctuation.definition.string"], "string"],
  [["constant.character.escape"], "constant.language.escape"],
  [["markup.heading", "entity.name.section.markdown", "punctuation.definition.heading.markdown"], "markup.heading"],
  [["markup.bold"], "constant.numeric.text"],
  [["markup.italic"], "constant.language.boolean.text"],
  [["markup.inline.raw", "markup.raw"], "support.function"],
  [["markup.list", "punctuation.definition.list"], "markup.list"],
  // The front matter's --- are like a chunk's fences in RStudio
  [["punctuation.definition.begin.frontmatter", "punctuation.definition.end.frontmatter"], "support.function.codebegin"],
  [["markup.quote"], "string.blockquote"],
  [["string.other.link", "meta.link.inline.markdown string.other.link.title.markdown"], "constant"],
  [["markup.underline.link"], "markup.href"],
  [["meta.separator.markdown"], "constant.hr"],
  [["markup.fenced_code.block.markdown punctuation.definition.markdown", "fenced_code.block.language"], "support.function.codebegin"],
];

// Positron's R grammar (extensions/positron-r/syntaxes/r.tmGrammar.src.json)
// versus RStudio's R tokenizer (src/gwt/acesupport/acemode/r_highlight_rules.js).
// We use RStudio's "Highlight R function calls" mode, which colors calls and
// `pkg::` and treats commas as operators, and color parameters too, which
// RStudio can't. Types like "variable.parameter|identifier" are fallback
// chains: the first one the theme colors wins. Every entry gets an explicit
// color, so that generic rules meant for other languages don't leak into R.
const R_SCOPES: [scopes: string[], aceType: string][] = [
  [["source.r"], "text"],
  [["source.r variable.object"], "identifier"],
  [["source.r entity.name.namespace.r"], "identifier.support.class"],
  [["source.r entity.name.function", "source.r meta.function-call entity.name.function"], "identifier.support.function"],
  [
    ["source.r meta.bracket variable.parameter", "source.r meta.function.definition variable.parameter", "source.r meta.function-call variable.parameter"],
    "variable.parameter|identifier",
  ],
  [["source.r keyword", "source.r keyword.other"], "keyword"],
  [["source.r keyword.operator"], "keyword.operator"],
  // meta.bracket wraps everything between brackets; deeper scopes win
  [["source.r meta.bracket"], "paren.keyword.operator"],
  [["source.r constant.language"], "constant.language"],
  [["source.r constant.numeric"], "constant.numeric"],
  [["source.r string", "source.r string constant.character.escape", "source.r string constant.numeric", "source.r string invalid"], "string"],
  [["source.r comment", "source.r entity.name.section"], "comment"],
  // Roxygen. Positron doesn't nest these under the comment scope: a tag is a
  // bare keyword.other and its argument a bare variable.parameter
  // Directly under the root (`>`): a rule for any variable.parameter in R would
  // win over the one for arguments in Quarto cells (VS Code ranks rules by the
  // length of their parent scope, and meta.embedded.block.r is longer than meta.bracket)
  [["source.r > variable.parameter"], "identifier.support.function"],
  [["source.r markup.quote", "source.r markup.underline.link"], "support.function"],
  [["source.r markdown.bold", "source.r markdown.italic"], "constant.numeric"],
];

// VS Code's Python grammar (MagicPython) versus RStudio's Python tokenizer
// (python_highlight_rules.js), which only knows keywords, builtins,
// constants, and plain identifiers. Like for R, we also color definitions,
// calls, parameters, and self/cls with the theme's colors for those.
const PYTHON_SCOPES: [scopes: string[], aceType: string][] = [
  // Names have no scope of their own
  [["source.python"], "identifier"],
  [["source.python meta.indexed-name", "source.python meta.member.access"], "identifier"],
  [["source.python entity.name.function"], "entity.name.function|identifier.support.function"],
  [["source.python entity.name.type"], "support.class|identifier"],
  [["source.python meta.function-call.generic"], "identifier.support.function"],
  [["source.python variable.parameter"], "variable.parameter|identifier"],
  [["source.python variable.language.special", "source.python variable.parameter.function.language.special"], "variable.language|identifier"],
  [["source.python storage.type.function", "source.python storage.type.class", "source.python storage.modifier.declaration", "source.python keyword.operator.logical"], "keyword"],
  [["source.python support.type"], "support.function"],
  // RStudio colors Python's commas, colons, and dots as operators, like R's
  [["source.python punctuation.separator", "source.python punctuation.section.function.begin", "source.python punctuation.section.class.begin"], "keyword.operator"],
  [["source.python entity.name.function.decorator", "source.python punctuation.definition.decorator"], "constant.language"],
  // RStudio colors f-strings and format strings as plain strings. Keep that
  // for the f prefix, braces, format specs, and placeholders (%s, {x}), but
  // let code inside f-string braces keep its colors, like JavaScript's ${...}
  [
    [
      "source.python storage.type.string",
      "source.python constant.character.format.placeholder",
      "source.python storage.type.format",
      "source.python meta.format",
    ],
    "string",
  ],
  [
    [
      "source.python punctuation.parenthesis",
      "source.python punctuation.definition.parameters",
      "source.python punctuation.definition.arguments",
      "source.python punctuation.definition.list",
      "source.python punctuation.definition.dict",
    ],
    "paren.keyword.operator",
  ],
];

// VS Code's SQL grammar versus RStudio's SQL tokenizer (sql_highlight_rules.js)
const SQL_SCOPES: [scopes: string[], aceType: string][] = [
  [["source.sql"], "identifier"],
  [["source.sql entity.name.function"], "identifier"],
];

// VS Code's JavaScript/TypeScript grammars versus Ace's JavaScript mode, which
// RStudio uses. Like other VS Code themes, reset code inside template literals
// (`${...}`), which would otherwise get the string color.
const jsScopes = (root: string): [scopes: string[], aceType: string][] => [
  [[root], "identifier"],
  [
    [
      `${root} variable.other`,
      `${root} meta.object-literal.key`,
      `${root} meta.template.expression`,
    ],
    "identifier",
  ],
  // Also with the grammar's suffix (entity.name.function.js), which VS Code
  // ranks first: in Quarto cells, the definition rule would win otherwise
  [[`${root} meta.function-call entity.name.function`, `${root} meta.function-call entity.name.function.${root.split(".")[1]}`], "identifier.support.function"],
  [[`${root} entity.name.type`], "support.class|identifier"],
  [[`${root} punctuation.definition.template-expression`], "paren.quasi.start"],
  [
    [`${root} meta.brace`, `${root} punctuation.definition.block`, `${root} punctuation.definition.parameters`, `${root} punctuation.definition.binding-pattern`],
    "paren.lparen",
  ],
  [[`${root} punctuation.accessor`, `${root} punctuation.terminator`, `${root} punctuation.separator`], "punctuation.operator"],
  [[`${root} support.variable.property`, `${root} support.constant`], "support.constant"],
  // An operator in RStudio, storage in VS Code's grammar (storage.type.function.arrow)
  [[`${root} storage.type.function.arrow`], "keyword.operator"],
];

// VS Code's JSON grammar versus Ace's JSON mode, which colors keys as variables
const JSON_SCOPES: [scopes: string[], aceType: string][] = [
  [["source.json"], "text"],
  [["source.json support.type.property-name", "source.json support.type.property-name punctuation"], "variable"],
  [["source.json punctuation.definition.dictionary", "source.json punctuation.definition.array"], "paren.lparen"],
  [["source.json constant.language"], "constant.language.boolean"],
];

// VS Code's YAML grammar versus RStudio's YAML mode. Used for .yaml files,
// Quarto front matter, and `#|` chunk options
const YAML_SCOPES: [scopes: string[], aceType: string][] = [
  [["source.yaml"], "text"],
  [["source.yaml string", "source.yaml punctuation.definition.string"], "string"],
  [["source.yaml entity.name.tag"], "meta.tag"],
  [["source.yaml punctuation.separator.map.value", "source.yaml punctuation.definition.block.sequence.item"], "keyword.operator"],
  [["source.yaml constant.language"], "constant.language.boolean"],
  [["source.yaml constant.numeric"], "constant.numeric"],
  [["source.yaml comment", "source.yaml punctuation.definition.comment"], "comment"],
];

// Markdown, Quarto, and R Markdown embed code with a scope like
// `meta.embedded.block.r` instead of the language's root scope (`source.r`),
// so every language rule is repeated for those
const EMBEDDED: Record<string, string[]> = {
  "source.r": ["meta.embedded.block.r"],
  "source.python": ["meta.embedded.block.python"],
  "source.sql": ["meta.embedded.block.sql"],
  "source.js": ["meta.embedded.block.javascript"],
  "source.ts": ["meta.embedded.block.typescript"],
  "source.tsx": ["meta.embedded.block.typescriptreact"],
  "source.json": ["meta.embedded.block.json"],
  "source.yaml": ["meta.embedded.block.yaml", "meta.embedded.block.frontmatter"],
};

function withEmbedded(selectors: string[]): string[] {
  const result = [...selectors];
  for (const selector of selectors) {
    const [root, ...rest] = selector.split(" ");
    for (const embedded of EMBEDDED[root] ?? []) result.push([embedded, ...rest].join(" "));
  }
  return result;
}

/**
 * Explicit entries for the basic token kinds, inserted after the root entry.
 * Needed when the root gets the identifier style: otherwise e.g. keywords in
 * a theme that doesn't color keywords would inherit it.
 */
function withBasics(root: string, mapping: [string[], string][]): [string[], string][] {
  const basics: [string[], string][] = [
    [[`${root} keyword`], "keyword"],
    // RStudio's keywords are VS Code's keyword.control.flow and the like; a
    // theme's own .ace_keyword.ace_control, for other languages, would win for them
    [[`${root} keyword.control`], "keyword"],
    [[`${root} keyword.operator`], "keyword.operator"],
    [[`${root} storage`, `${root} storage.type`], "storage.type"],
    [[`${root} support.function`], "support.function"],
    [[`${root} support.constant`], "support.constant"],
    [[`${root} support.type`], "support.type"],
    [[`${root} support.class`], "support.class|identifier"],
    [[`${root} entity.name.function`], "entity.name.function|identifier.support.function"],
    [[`${root} variable.parameter`], "variable.parameter|identifier"],
    [[`${root} variable.language`], "variable.language|identifier"],
    [[`${root} constant.numeric`], "constant.numeric"],
    [[`${root} constant.language`], "constant.language"],
    [[`${root} string`, `${root} punctuation.definition.string`], "string"],
    // Its own style, else regular expressions would get the string's bold or italic
    [[`${root} string.regexp`], "string.regexp"],
    [[`${root} comment`, `${root} punctuation.definition.comment`], "comment"],
  ];
  return [mapping[0], ...basics, ...mapping.slice(1)];
}

/** The languages' TextMate scopes and the Ace token types they get their style from */
function scopeMappings(): [language: string, mapping: [scopes: string[], aceType: string][]][] {
  return [
    ["R", R_SCOPES],
    ["Python", withBasics("source.python", PYTHON_SCOPES)],
    ["SQL", withBasics("source.sql", SQL_SCOPES)],
    ["JavaScript", withBasics("source.js", jsScopes("source.js"))],
    ["TypeScript", withBasics("source.ts", jsScopes("source.ts"))],
    ["TSX", withBasics("source.tsx", jsScopes("source.tsx"))],
    ["JSON", withBasics("source.json", JSON_SCOPES)],
    ["YAML", YAML_SCOPES],
    // Headings in Markdown and Quarto: the text inside has its own scope
    // (entity.name.section), which generic `entity` rules would color
    // Markers like ** and > are part of the bold or quote token in RStudio,
    // but get their own punctuation scope in VS Code
    ["Markdown", [
      ...BRIDGES.map(([scopes, type]): [string[], string] => [[...scopes, ...scopes.filter((x) => x.startsWith("markup")).map((x) => `${x} punctuation`)], type]),
      // RStudio colors a list's marker, not the whole item: the item's text is text
      [["markup.list meta.paragraph", "markup.list meta.paragraph punctuation"], "text"],
      // The markers of bold, italic, and code are part of their token in RStudio:
      // their own rules, which VS Code ranks over ones for any punctuation
      [["punctuation.definition.bold"], "constant.numeric.text"],
      [["punctuation.definition.italic"], "constant.language.boolean.text"],
      [["punctuation.definition.raw"], "support.function"],
      // Like RStudio's tokens: the # is markup.heading, the words are heading
      // (themes may color only one of them), and bold, italic, and code in a
      // heading keep their own colors
      [["markup.heading", "markup.heading punctuation"], "markup.heading"],
      [["markup.heading entity.name.section", "heading entity.name.section"], "heading"]]],
  ];
}

const fontStyleOf = (s: TokenStyle) => s.fontStyle;

function pickAccent(sheet: Stylesheet, background: Rgba): Rgba | undefined {
  const candidates = ["keyword", "support.function", "constant.numeric", "constant.language", "string", "storage"];
  let best: { color: Rgba; score: number } | undefined;
  for (const type of candidates) {
    const color = sheet.tokenStyle(type).color;
    if (!color) continue;
    const solid = flatten(color, background);
    const c = contrast(solid, background);
    if (c < 2.5) continue;
    const score = saturation(solid) * Math.min(c, 7);
    if (!best || score > best.score * 1.15) best = { color: solid, score };
  }
  return best && saturation(best.color) > 0.25 ? best.color : undefined;
}

/** A color as a translucent one, if it's opaque: for colors drawn over others, like word highlights */
const translucent = (c: Rgba | undefined) => (c && c.a === 1 ? withAlpha(c, 0.4) : c);

/** Text color (black or white-ish) that's readable on `background`. */
function readableOn(background: Rgba, light = WHITE, dark = BLACK): Rgba {
  return contrast(background, light) >= contrast(background, dark) ? light : dark;
}

// Semantic token types (from language servers) and the Ace types whose colors
// they get. Covers all standard types, so none falls back to TextMate scopes
// like `variable.other.readwrite`, which generic rules could color oddly.
const SEMANTIC: [selector: string, aceType: string][] = [
  ["namespace", "identifier.support.class"],
  ["class", "support.class|identifier"],
  ["enum", "support.class|identifier"],
  ["interface", "support.class|identifier"],
  ["struct", "support.class|identifier"],
  ["type", "support.type|support.class|identifier"],
  ["typeParameter", "support.type|support.class|identifier"],
  ["parameter", "variable.parameter|identifier"],
  ["selfParameter", "variable.language|identifier"],
  ["clsParameter", "variable.language|identifier"],
  ["variable", "identifier"],
  ["property", "identifier"],
  ["event", "identifier"],
  ["label", "identifier"],
  ["enumMember", "constant.language"],
  ["decorator", "constant.language"],
  ["function", "identifier.support.function"],
  ["method", "identifier.support.function"],
  ["macro", "identifier.support.function"],
  ["function.declaration", "entity.name.function|identifier.support.function"],
  ["method.declaration", "entity.name.function|identifier.support.function"],
  ["function.defaultLibrary", "support.function"],
  ["class.defaultLibrary", "support.function"],
  ["comment", "comment"],
  ["string", "string"],
  ["keyword", "keyword"],
  ["number", "constant.numeric"],
  ["regexp", "string.regexp"],
  ["operator", "keyword.operator"],
];

function semanticTokenColors(sheet: Stylesheet, background: Rgba, foreground: Rgba) {
  const result: ColorTheme["semanticTokenColors"] = {};
  for (const [selector, type] of SEMANTIC) {
    const style = sheet.chainStyle(type);
    result[selector] = {
      foreground: toHex(style.color ? flatten(style.color, background) : foreground),
      fontStyle: style.fontStyle ?? "",
    };
  }
  return result;
}

// RStudio's rainbow parentheses (themeStyles.css in RStudio's source), used
// for every theme that doesn't define its own (all rsthemes do)
const RSTUDIO_RAINBOW = ["#ed90a4", "#d3a263", "#99b657", "#33c192", "#00bdce", "#94a9ec", "#dc91db"].map((c) => parseColor(c)!);

/**
 * Make `color` readable as text on `background` (contrast >= `min`), moving
 * it towards white or black as little as needed.
 */
function readable(color: Rgba, background: Rgba, min = 3): Rgba {
  const target = isDark(background) ? WHITE : BLACK;
  let result = color;
  for (let t = 0.1; contrast(result, background) < min && t <= 1; t += 0.1) result = mix(color, target, t);
  return result;
}

const ANSI_NAMES = ["Black", "Red", "Green", "Yellow", "Blue", "Magenta", "Cyan", "White"];

export function convertRsTheme(css: string, options: ConvertOptions = {}): ConversionResult {
  const warnings: string[] = [];
  const meta = readMetadata(css);
  const name = options.name?.trim() || meta["rs-theme-name"]?.trim() || "Converted RStudio Theme";
  const sheet = new Stylesheet(css);

  const editorKeys = [".ace_editor", ".ace_editor_theme", ".ace_editor.ace_editor_theme", ".ace_scroller", ".ace_content"];
  let background = sheet.chromeColor(editorKeys, ["background-color", "background"]);
  let foreground = sheet.chromeColor(editorKeys, ["color"]);

  const declaredDark = meta["rs-theme-is-dark"]?.trim().toUpperCase();
  let dark = declaredDark === "TRUE" ? true : declaredDark === "FALSE" ? false : background ? isDark(background) : false;
  if (!background || background.a === 0) {
    warnings.push("No editor background found; using a default.");
    background = dark ? parseColor("#1e1e1e")! : WHITE;
  }
  background = flatten(background, dark ? BLACK : WHITE);
  if (declaredDark === undefined) dark = isDark(background);
  if (!foreground) {
    warnings.push("No editor foreground found; using a default.");
    foreground = dark ? parseColor("#d4d4d4")! : parseColor("#000000")!;
  }
  foreground = flatten(foreground, background);
  if (sheet.tokenRules.length === 0) warnings.push("No syntax highlighting rules (.ace_keyword, .ace_string, ...) found.");

  const solid = (c: Rgba | undefined) => (c ? flatten(c, background) : undefined);
  const surface = (t: number) => mix(background, foreground, t);

  // ---- Syntax -----------------------------------------------------------
  const tokenColors: TokenColor[] = [{ settings: { foreground: toHex(foreground), background: toHex(background) } }];
  const settingsFor = (style: TokenStyle, explicit: boolean) => {
    const settings: TokenColor["settings"] = {};
    const color = solid(style.color) ?? (explicit ? foreground : undefined);
    if (color) settings.foreground = toHex(color);
    const fontStyle = fontStyleOf(style) ?? (explicit ? "" : undefined);
    if (fontStyle !== undefined) settings.fontStyle = fontStyle;
    return settings;
  };

  // Every token type the theme styles, e.g. `.ace_support.ace_function`
  // becomes the TextMate scope `support.function`. Ace's names come from
  // TextMate, so this covers most languages without any mapping.
  // Plus common types: Ace matches classes as a set, so a rule like
  // `.ace_function` also styles `support.function`, which TextMate's prefix
  // matching wouldn't. A bare `meta` would color whole regions in TextMate
  // grammars (meta.function, ...), so it's left out.
  const generic = [...new Set([...sheet.tokenTypes, ...COMMON_TYPES])]
    .filter((t) => t !== "meta" && !/^paren_color|^rainbow/.test(t)).sort((a, b) => a.split(".").length - b.split(".").length || a.localeCompare(b));
  for (const type of generic) {
    const settings = settingsFor(sheet.tokenStyle(type), false);
    if (Object.keys(settings).length) tokenColors.push({ name: `.ace_${type.replaceAll(".", ".ace_")}`, scope: type, settings });
  }
  const languages = scopeMappings();
  for (const [language, mapping] of languages) {
    for (const [scopes, type] of mapping) {
      tokenColors.push({ name: `${language}: Ace ${type}`, scope: withEmbedded(scopes), settings: settingsFor(sheet.chainStyle(type), true) });
    }
  }

  // ---- Editor -----------------------------------------------------------
  const colors: Record<string, Rgba | undefined> = {};
  const gutterBackground = sheet.chromeColor(".ace_gutter", ["background-color", "background"]);
  const gutterForeground = sheet.chromeColor(".ace_gutter", ["color"]);
  const selection = sheet.chromeColor([".ace_marker-layer .ace_selection", ".ace_selection"], ["background-color", "background"]) ?? withAlpha(foreground, 0.25);
  const activeLine = sheet.chromeColor(".ace_marker-layer .ace_active-line", ["background-color", "background"]);
  const gutterActive = sheet.chromeDeclarations([".ace_gutter-active-line"]);
  const selectedWord = sheet.chromeDeclarations([".ace_marker-layer .ace_selected-word"]);
  const bracket = sheet.chromeDeclarations([".ace_marker-layer .ace_bracket"]);
  const cursor = sheet.chromeColor([".ace_cursor", ".normal-mode .ace_cursor"], ["color", "border-left-color", "border-left", "border-color"]);
  const printMargin = sheet.chromeColor([".ace_print-margin"], ["background-color", "background"]);
  const invisible = sheet.chromeColor(".ace_invisible", ["color"]);
  const findLine = sheet.chromeColor(".ace_marker-layer .ace_find_line", ["background-color", "background"]);
  const debugLine = sheet.chromeColor(".ace_marker-layer .ace_active_debug_line", ["background-color", "background"]);
  const chunk = sheet.chromeColor(".ace_marker-layer .ace_foreign_line", ["background-color", "background"]);

  const selectionSolid = flatten(selection, background);
  // VS Code draws find matches and word highlights on top of the selection,
  // so the selection itself should be somewhat transparent
  const selectionColor = selection.a < 1 ? selection : withAlpha(selection, 0.85);

  Object.assign(colors, {
    "editor.background": background,
    "editor.foreground": foreground,
    "editorCursor.foreground": solid(cursor) ?? foreground,
    "editor.selectionBackground": selectionColor,
    "editor.inactiveSelectionBackground": withAlpha(selectionSolid, 0.5),
    "editor.selectionHighlightBackground": withAlpha(selectionSolid, 0.35),
    // Positron draws this on top of the selection, so it mustn't be opaque (RStudio's
    // Textmate's is): it would hide the selection of the word under the cursor
    "editor.wordHighlightBackground": translucent(findColor(selectedWord.get("background") ?? selectedWord.get("background-color") ?? "")) ?? withAlpha(selectionSolid, 0.3),
    "editor.wordHighlightBorder": findColor(selectedWord.get("border") ?? selectedWord.get("border-color") ?? ""),
    "editor.findMatchBackground": findLine ? withAlpha(flatten(findLine, background), 0.8) : undefined,
    "editor.findMatchHighlightBackground": withAlpha(selectionSolid, 0.45),
    "editor.lineHighlightBackground": activeLine,
    "editor.lineHighlightBorder": activeLine ? withAlpha(activeLine, 0) : undefined,
    "editor.stackFrameHighlightBackground": debugLine,
    // RStudio's chunk background. The Quarto extension uses this color for
    // code cells when "quarto.cells.background.color" is "useTheme"; it
    // should be translucent so selections show through
    "notebook.selectedCellBackground": chunk ? withAlpha(flatten(chunk, background), 0.6) : undefined,
    "editorGutter.background": solid(gutterBackground) ?? background,
    "editorLineNumber.foreground": solid(gutterForeground) ?? mix(background, foreground, 0.45),
    "editorLineNumber.activeForeground": solid(findColor(gutterActive.get("color") ?? "")) ?? foreground,
    "editorRuler.foreground": solid(printMargin) ?? surface(0.15),
    "editorWhitespace.foreground": solid(invisible) ?? surface(0.25),
    "editorIndentGuide.background1": surface(0.1),
    "editorIndentGuide.activeBackground1": surface(0.25),
    "editorBracketMatch.border": findColor(bracket.get("border") ?? bracket.get("border-color") ?? ""),
    "editorBracketMatch.background": findColor(bracket.get("background") ?? bracket.get("background-color") ?? "") ?? withAlpha(foreground, 0),
  });

  // Bracket pair colorization (on by default) uses RStudio's rainbow
  // parentheses: the theme's own if it defines them, else RStudio's
  for (let i = 1; i <= 6; i++) {
    const rainbow = sheet.chromeColor(`.ace_paren_color_${i - 1}`, ["color"]);
    colors[`editorBracketHighlight.foreground${i}`] = solid(rainbow) ?? RSTUDIO_RAINBOW[i - 1];
  }
  colors["editorBracketHighlight.unexpectedBracket.foreground"] = solid(sheet.tokenStyle("invalid").color);

  // ---- Workbench --------------------------------------------------------
  // rsthemes style the whole IDE; RStudio's own themes only style the editor,
  // in which case RStudio derives the rest. We do the same.
  const ui = (keys: string[], properties = ["background-color", "background"]) => solid(sheet.chromeColor(keys, properties));
  const pane = ui([".rstudio-themes-dark-grey .rstudio-themes-background", ".rstudio-themes-background"]) ?? background;
  const toolbar = ui([".rstheme_toolbarWrapper"]) ?? (dark ? surface(0.06) : mix(background, BLACK, 0.035));
  const tabArea = ui([".rstheme_multiPodUtilityTabArea"]) ?? toolbar;
  const tabActive = ui([".rstudio-themes-dark-grey .gwt-TabLayoutPanelTabs .gwt-TabLayoutPanelTab-selected table.rstheme_tabLayoutCenter"]) ?? background;
  const border =
    ui([".rstudio-themes-dark-grey .rstudio-themes-border", ".rstudio-themes-border"], ["border-color", "border", "background-color", "background"]) ??
    (dark ? surface(0.14) : mix(background, BLACK, 0.12));
  const popup = ui([".suggestPopupMiddleCenter", ".themedPopupPanel", ".popupContent"]) ?? (dark ? surface(0.05) : background);
  const popupSelected = ui([".suggestPopupMiddleCenter .item.item-selected"]) ?? selectionSolid;
  const scrollbar = ui(["*::-webkit-scrollbar-thumb", "::-webkit-scrollbar-thumb"]);
  const input = dark ? mix(pane, foreground, 0.07) : mix(pane, WHITE, 0.6);
  const muted = mix(foreground, background, 0.35);
  const accent =
    (options.accent ? parseColor(options.accent) : undefined) ?? pickAccent(sheet, background) ?? (dark ? parseColor("#4c9ce0")! : parseColor("#2c6db5")!);
  const onAccent = readableOn(accent, WHITE, mix(background, BLACK, dark ? 0.4 : 0.85));
  const listSelection = flatten(withAlpha(selectionSolid, 0.9), pane);

  Object.assign(colors, {
    foreground,
    descriptionForeground: muted,
    disabledForeground: mix(foreground, background, 0.55),
    focusBorder: withAlpha(accent, 0.7),
    "selection.background": selectionColor,
    "widget.border": border,
    "textLink.foreground": accent,
    "textLink.activeForeground": accent,
    "icon.foreground": muted,

    "titleBar.activeBackground": toolbar,
    "titleBar.activeForeground": foreground,
    "titleBar.inactiveBackground": toolbar,
    "titleBar.inactiveForeground": muted,
    "titleBar.border": border,
    "activityBar.background": toolbar,
    "activityBar.foreground": foreground,
    "activityBar.inactiveForeground": mix(foreground, toolbar, 0.45),
    "activityBar.activeBorder": accent,
    "activityBar.border": border,
    "activityBarBadge.background": accent,
    "activityBarBadge.foreground": onAccent,
    "sideBar.background": pane,
    "sideBar.foreground": foreground,
    "sideBar.border": border,
    "sideBarTitle.foreground": foreground,
    "sideBarSectionHeader.background": tabArea,
    "sideBarSectionHeader.foreground": foreground,
    "sideBarSectionHeader.border": border,
    "statusBar.background": toolbar,
    "statusBar.foreground": muted,
    "statusBar.border": border,
    "statusBar.noFolderBackground": toolbar,
    "statusBar.debuggingBackground": accent,
    "statusBar.debuggingForeground": onAccent,
    "statusBarItem.remoteBackground": accent,
    "statusBarItem.remoteForeground": onAccent,

    "editorGroup.border": border,
    "editorGroupHeader.tabsBackground": tabArea,
    "editorGroupHeader.tabsBorder": border,
    "editorGroupHeader.noTabsBackground": tabArea,
    "tab.activeBackground": tabActive,
    "tab.activeForeground": foreground,
    "tab.inactiveBackground": tabArea,
    "tab.inactiveForeground": muted,
    "tab.hoverBackground": mix(tabArea, tabActive, 0.5),
    "tab.border": border,
    "tab.activeBorderTop": accent,
    "tab.unfocusedActiveBorderTop": withAlpha(accent, 0.4),
    "breadcrumb.background": background,
    "breadcrumb.foreground": muted,
    "breadcrumb.focusForeground": foreground,

    "panel.background": background,
    "panel.border": border,
    "panelTitle.activeForeground": foreground,
    "panelTitle.inactiveForeground": muted,
    "panelTitle.activeBorder": accent,
    "panelSectionHeader.background": tabArea,

    "list.activeSelectionBackground": listSelection,
    "list.activeSelectionForeground": readableOn(listSelection, foreground, dark ? BLACK : foreground),
    "list.inactiveSelectionBackground": flatten(withAlpha(selectionSolid, 0.55), pane),
    "list.hoverBackground": mix(pane, foreground, 0.07),
    "list.focusOutline": withAlpha(accent, 0.6),
    "list.highlightForeground": accent,
    "list.focusHighlightForeground": accent,

    "input.background": input,
    "input.foreground": foreground,
    "input.border": border,
    "input.placeholderForeground": mix(foreground, input, 0.5),
    "inputOption.activeBorder": accent,
    "dropdown.background": input,
    "dropdown.foreground": foreground,
    "dropdown.border": border,
    "checkbox.background": input,
    "checkbox.border": border,
    "button.background": accent,
    "button.foreground": onAccent,
    "button.hoverBackground": mix(accent, background, 0.15),
    "button.secondaryBackground": mix(pane, foreground, 0.12),
    "button.secondaryForeground": foreground,
    "button.secondaryHoverBackground": mix(pane, foreground, 0.18),
    "badge.background": mix(pane, foreground, 0.18),
    "badge.foreground": foreground,
    "progressBar.background": accent,

    "scrollbarSlider.background": scrollbar ? withAlpha(scrollbar, 0.6) : withAlpha(foreground, 0.15),
    "scrollbarSlider.hoverBackground": scrollbar ? withAlpha(scrollbar, 0.8) : withAlpha(foreground, 0.25),
    "scrollbarSlider.activeBackground": scrollbar ?? withAlpha(foreground, 0.35),
    "scrollbar.shadow": withAlpha(BLACK, dark ? 0.35 : 0.12),
    "widget.shadow": withAlpha(BLACK, dark ? 0.45 : 0.16),

    "editorWidget.background": popup,
    "editorWidget.foreground": foreground,
    "editorWidget.border": border,
    "editorSuggestWidget.background": popup,
    "editorSuggestWidget.foreground": foreground,
    "editorSuggestWidget.border": border,
    "editorSuggestWidget.selectedBackground": popupSelected,
    "editorSuggestWidget.highlightForeground": accent,
    "editorSuggestWidget.focusHighlightForeground": accent,
    "editorHoverWidget.background": popup,
    "editorHoverWidget.foreground": foreground,
    "editorHoverWidget.border": border,
    "menu.background": popup,
    "menu.foreground": foreground,
    "menu.selectionBackground": popupSelected,
    "menu.selectionForeground": readableOn(popupSelected, foreground, dark ? BLACK : foreground),
    "menu.border": border,
    "menu.separatorBackground": border,
    "quickInput.background": popup,
    "quickInput.foreground": foreground,
    "quickInputList.focusBackground": popupSelected,
    "quickInputList.focusForeground": readableOn(popupSelected, foreground, dark ? BLACK : foreground),
    "notifications.background": popup,
    "notifications.foreground": foreground,
    "notifications.border": border,
    "peekViewEditor.background": surface(0.03),
    "peekViewResult.background": pane,
    "peekViewTitle.background": tabArea,
    "peekView.border": accent,
  });

  // ---- Terminal and console ---------------------------------------------
  colors["terminal.background"] = background;
  colors["terminal.foreground"] = foreground;
  colors["terminalCursor.foreground"] = colors["editorCursor.foreground"];
  colors["terminal.selectionBackground"] = selectionColor;
  for (let i = 0; i < 16; i++) {
    const ansi = sheet.chromeColor(`.xtermColor${i}`, ["color"]);
    if (!ansi) continue;
    colors[`terminal.ansi${i >= 8 ? "Bright" : ""}${ANSI_NAMES[i % 8]}`] = solid(ansi);
  }
  const consoleError = sheet.chromeColor(".ace_console_error", ["color"]);

  // ---- Status colors, source control, symbols, and other details ---------
  // Taken from the theme's console (ANSI) colors, made readable on the
  // background if needed. The normal variant keeps its hue; some themes
  // (Solarized) use grays for the bright variants
  const ansi = (name: string, fallback: string) =>
    readable(colors[`terminal.ansi${name}`] ?? colors[`terminal.ansiBright${name}`] ?? parseColor(fallback)!, background);
  const red = consoleError ? readable(flatten(consoleError, background), background) : ansi("Red", "#e05252");
  const yellow = ansi("Yellow", "#d7a500");
  const green = ansi("Green", "#3fa34d");
  const blue = ansi("Blue", "#3b8eea");
  const magenta = ansi("Magenta", "#b064c7");
  const syntax = (type: string) => {
    const color = sheet.chainStyle(type).color;
    return color ? readable(flatten(color, background), background, 2) : muted;
  };
  const fn = syntax("identifier.support.function");
  const keywordColor = syntax("keyword");
  const stringColor = syntax("string");
  const numberColor = syntax("constant.numeric");
  const constantColor = syntax("constant.language");
  const typeColor = syntax("support.class|support.type|keyword");
  const variableColor = syntax("variable.parameter|identifier");
  const operatorColor = syntax("keyword.operator");

  Object.assign(colors, {
    errorForeground: red,
    "editorError.foreground": red,
    "editorWarning.foreground": yellow,
    "editorInfo.foreground": blue,
    "list.errorForeground": red,
    "list.warningForeground": yellow,
    "problemsErrorIcon.foreground": red,
    "problemsWarningIcon.foreground": yellow,
    "problemsInfoIcon.foreground": blue,
    "notificationsErrorIcon.foreground": red,
    "notificationsWarningIcon.foreground": yellow,
    "notificationsInfoIcon.foreground": blue,
    "editorMarkerNavigationError.background": red,
    "editorMarkerNavigationWarning.background": yellow,
    "editorMarkerNavigationInfo.background": blue,
    "debugConsole.errorForeground": red,
    "debugConsole.warningForeground": yellow,
    "debugConsole.infoForeground": blue,
    "debugConsole.sourceForeground": muted,
    "debugIcon.breakpointForeground": red,

    "gitDecoration.addedResourceForeground": green,
    "gitDecoration.untrackedResourceForeground": green,
    "gitDecoration.modifiedResourceForeground": yellow,
    "gitDecoration.deletedResourceForeground": red,
    "gitDecoration.conflictingResourceForeground": magenta,
    "gitDecoration.ignoredResourceForeground": mix(foreground, background, 0.5),
    "editorGutter.addedBackground": green,
    "editorGutter.modifiedBackground": blue,
    "editorGutter.deletedBackground": red,
    "minimapGutter.addedBackground": green,
    "minimapGutter.modifiedBackground": blue,
    "minimapGutter.deletedBackground": red,
    "editorOverviewRuler.addedForeground": withAlpha(green, 0.6),
    "editorOverviewRuler.modifiedForeground": withAlpha(blue, 0.6),
    "editorOverviewRuler.deletedForeground": withAlpha(red, 0.6),
    "editorOverviewRuler.errorForeground": withAlpha(red, 0.7),
    "editorOverviewRuler.warningForeground": withAlpha(yellow, 0.7),
    "editorOverviewRuler.border": withAlpha(border, 0),
    "diffEditor.insertedTextBackground": withAlpha(green, 0.2),
    "diffEditor.removedTextBackground": withAlpha(red, 0.2),
    "diffEditor.insertedLineBackground": withAlpha(green, 0.1),
    "diffEditor.removedLineBackground": withAlpha(red, 0.1),
    "scmGraph.foreground1": blue,
    "scmGraph.foreground2": magenta,
    "scmGraph.foreground3": green,
    "scmGraph.foreground4": yellow,
    "scmGraph.foreground5": red,

    // Icons in the outline, breadcrumbs, and autocomplete, in the colors of
    // what they stand for
    "symbolIcon.functionForeground": fn,
    "symbolIcon.methodForeground": fn,
    "symbolIcon.constructorForeground": fn,
    "symbolIcon.eventForeground": fn,
    "symbolIcon.variableForeground": variableColor,
    "symbolIcon.fieldForeground": variableColor,
    "symbolIcon.propertyForeground": variableColor,
    "symbolIcon.keyForeground": variableColor,
    "symbolIcon.classForeground": typeColor,
    "symbolIcon.interfaceForeground": typeColor,
    "symbolIcon.structForeground": typeColor,
    "symbolIcon.enumeratorForeground": typeColor,
    "symbolIcon.typeParameterForeground": typeColor,
    "symbolIcon.moduleForeground": typeColor,
    "symbolIcon.namespaceForeground": typeColor,
    "symbolIcon.packageForeground": typeColor,
    "symbolIcon.keywordForeground": keywordColor,
    "symbolIcon.operatorForeground": operatorColor,
    "symbolIcon.stringForeground": stringColor,
    "symbolIcon.textForeground": stringColor,
    "symbolIcon.numberForeground": numberColor,
    "symbolIcon.unitForeground": numberColor,
    "symbolIcon.booleanForeground": constantColor,
    "symbolIcon.constantForeground": constantColor,
    "symbolIcon.nullForeground": constantColor,
    "symbolIcon.enumeratorMemberForeground": constantColor,
    "symbolIcon.arrayForeground": muted,
    "symbolIcon.objectForeground": muted,
    "symbolIcon.colorForeground": muted,
    "symbolIcon.fileForeground": muted,
    "symbolIcon.folderForeground": muted,
    "symbolIcon.referenceForeground": muted,
    "symbolIcon.snippetForeground": muted,

    // Values in the debugger's Variables and Watch views
    "debugTokenExpression.name": variableColor,
    "debugTokenExpression.value": foreground,
    "debugTokenExpression.string": stringColor,
    "debugTokenExpression.number": numberColor,
    "debugTokenExpression.boolean": constantColor,
    "debugTokenExpression.error": red,
    "debugToolBar.background": popup,
    "editor.focusedStackFrameHighlightBackground": debugLine ? withAlpha(flatten(debugLine, background), 0.6) : withAlpha(yellow, 0.2),

    // Inline hints, e.g. parameter names
    "editorInlayHint.foreground": mix(foreground, background, 0.45),
    "editorInlayHint.background": withAlpha(foreground, 0.07),
    "editorInlayHint.parameterForeground": mix(foreground, background, 0.45),
    "editorInlayHint.parameterBackground": withAlpha(foreground, 0.07),
    "editorInlayHint.typeForeground": mix(foreground, background, 0.45),
    "editorInlayHint.typeBackground": withAlpha(foreground, 0.07),

    // Rendered Markdown: hovers, help, release notes, notebooks
    "textCodeBlock.background": surface(dark ? 0.06 : 0.04),
    "textPreformat.foreground": fn,
    "textPreformat.background": surface(dark ? 0.08 : 0.05),
    "textBlockQuote.background": surface(0.04),
    "textBlockQuote.border": border,
    "textSeparator.foreground": border,

    // Remaining details
    "editor.foldBackground": withAlpha(selectionSolid, 0.25),
    "editor.wordHighlightStrongBackground": withAlpha(selectionSolid, 0.45),
    "editor.linkedEditingBackground": withAlpha(selectionSolid, 0.35),
    "editorIndentGuide.background": surface(0.1),
    "editorIndentGuide.activeBackground": surface(0.25),
    "tree.indentGuidesStroke": surface(0.25),
    "minimap.background": background,
    "minimapSlider.background": scrollbar ? withAlpha(scrollbar, 0.35) : withAlpha(foreground, 0.1),
    "minimapSlider.hoverBackground": scrollbar ? withAlpha(scrollbar, 0.5) : withAlpha(foreground, 0.15),
    "minimapSlider.activeBackground": scrollbar ? withAlpha(scrollbar, 0.65) : withAlpha(foreground, 0.2),
    "list.hoverForeground": foreground,
    "list.inactiveSelectionForeground": foreground,
    "list.focusForeground": foreground,
    "pickerGroup.foreground": accent,
    "pickerGroup.border": border,
    "keybindingLabel.foreground": foreground,
    "keybindingLabel.background": withAlpha(foreground, 0.08),
    "keybindingLabel.border": border,
    "keybindingLabel.bottomBorder": border,
    "settings.headerForeground": foreground,
    "settings.modifiedItemIndicator": accent,
    "breadcrumbPicker.background": popup,
    "dropdown.listBackground": popup,
    "notificationCenterHeader.background": tabArea,
    "notificationCenterHeader.foreground": foreground,
    "panelInput.border": border,
    "statusBarItem.hoverBackground": withAlpha(foreground, 0.1),
    "statusBarItem.activeBackground": withAlpha(foreground, 0.16),
    "statusBarItem.prominentBackground": withAlpha(foreground, 0.12),
    "statusBar.focusBorder": accent,
    "statusBarItem.focusBorder": accent,
    "terminal.tab.activeBorder": accent,
    "welcomePage.progress.foreground": accent,
    "button.border": withAlpha(border, 0),
    // Positron's tab strip and activity bar
    "editorGroupHeader.connectedTabsBackground": tabArea,
    "modernActivityBarItem.activeForeground": foreground,
    "modernActivityBarItem.hoverForeground": foreground,
  });

  // ---- Positron ---------------------------------------------------------
  // Most Positron colors derive from the VS Code ones above; these have fixed
  // defaults that would clash with the theme
  Object.assign(colors, {
    "positronConsole.background": background,
    "positronConsole.foreground": foreground,
    "positronConsole.errorForeground": red,
    "positronConsole.traceBackground": surface(dark ? 0.05 : 0.04),
    "positronToolTip.background": popup,
    "positronToolTip.border": border,
    "positronActionBar.separator": border,
    "positronActionBar.textInputBackground": input,
    "positronActionBar.textInputBorder": border,
    "positronActionBar.textInputSelectionBackground": selectionSolid,
    "positronActionBar.textInputSelectionForeground": foreground,
    "positronModalDialog.separator": border,
    "positronModalDialog.textInputBackground": input,
    "positronModalDialog.textInputBorder": border,
    "positronModalDialog.textInputSelectionBackground": selectionSolid,
    "positronModalDialog.textInputSelectionForeground": foreground,
    "positronCheckbox.background": input,
    "positronCheckbox.foreground": foreground,
    "positronCheckbox.border": border,
    "positronDataGrid.selectionBackground": withAlpha(selectionSolid, 0.5),
    "positronDataGrid.selectionBorder": withAlpha(accent, 0.8),
    "positronDataGrid.cursorBorder": accent,
  });

  const hexColors: Record<string, string> = {};
  for (const [key, value] of Object.entries(colors)) if (value) hexColors[key] = toHex(value);

  return {
    name,
    isDark: dark,
    warnings,
    theme: {
      $schema: "vscode://schemas/color-theme",
      name,
      type: dark ? "dark" : "light",
      colors: hexColors,
      tokenColors: options.mergeRules === false ? tokenColors : mergeTokenColors(tokenColors),
      semanticHighlighting: true,
      semanticTokenColors: semanticTokenColors(sheet, background, foreground),
    },
  };
}

/**
 * The color RStudio gives a token of this Ace type (e.g. "keyword.operator"),
 * as it would be shown: composited over the editor background, falling back to
 * the editor foreground. Used by the tests and previews.
 */
export function aceTokenForeground(css: string, type: string): string {
  const { theme } = convertRsTheme(css);
  const background = parseColor(theme.colors["editor.background"])!;
  const color = new Stylesheet(css).chainStyle(type).color;
  return color ? toHex(flatten(color, background)) : theme.colors["editor.foreground"];
}

/** Every scope selector the conversion writes, with the Ace type it takes its style from: the common types, then each language's */
export function scopeSelectors(): [selector: string, aceType: string][] {
  const result: [string, string][] = COMMON_TYPES.map((type) => [type, type]);
  for (const [, mapping] of scopeMappings()) for (const [selectors, type] of mapping) for (const selector of withEmbedded(selectors)) result.push([selector, type]);
  return result;
}

/** The semantic token selectors the conversion writes, with the Ace types they take their style from */
export const SEMANTIC_TYPES: readonly (readonly [selector: string, aceType: string])[] = SEMANTIC;

/** The Ace type a converted rule was made from, from its name (".ace_support.ace_function", "R: Ace identifier") */
function aceTypeOfRule(name: string | undefined): string | undefined {
  if (!name) return undefined;
  if (name.startsWith(".ace_")) return name.slice(5).replaceAll(".ace_", ".");
  return /: Ace (.+)$/.exec(name)?.[1];
}

/** The rules with each one's index as its "color", to find which rule wins with VS Code's matching */
const indexed = new WeakMap<TokenColor[], TokenColor[]>();
function winningRule(rules: TokenColor[], scopes: string[]): number | undefined {
  let byIndex = indexed.get(rules);
  if (!byIndex) {
    byIndex = rules.map((r, i) => ({ scope: r.scope, settings: { foreground: `#${(i + 1).toString(16).padStart(6, "0")}` } }));
    indexed.set(rules, byIndex);
  }
  const winner = resolveStyle({ tokenColors: byIndex }, scopes).foreground;
  return winner ? parseInt(winner.slice(1), 16) - 1 : undefined;
}

let generic: TokenColor[] | undefined;

/**
 * The Ace token type a token with these TextMate scopes (outermost first) gets
 * its style from: e.g. "keyword" for Python's `def`. A chain like
 * "variable.parameter|identifier" means the first of these types that the
 * theme styles. With a converted theme whose rules have their names (from
 * convertRsTheme(css, { mergeRules: false })), the type of the rule that wins
 * in that theme, which can be one of the theme's own types (Cobalt's
 * `.ace_support`); without one, by the conversion's mapping.
 */
export function aceTypeForScopes(scopes: string[], theme?: Pick<ColorTheme, "tokenColors">): string {
  if (theme?.tokenColors.some((r) => r.name)) {
    const i = winningRule(theme.tokenColors, scopes);
    const type = i === undefined ? undefined : aceTypeOfRule(theme.tokenColors[i].name);
    if (type) return type;
  }
  generic ??= scopeSelectors().map(([selector, type]) => ({ name: `Ace ${type}`, scope: selector, settings: {} }));
  const i = winningRule(generic, scopes);
  return i === undefined ? "text" : generic[i].name!.slice(4);
}
