// Edits to a converted theme, from the website's theme editor.
//
// Most edits are CSS rules appended to the .rstheme, which the converter
// reads like the theme's own: a code color is a rule for an Ace token type
// (`.ace_keyword { color: ... }`), an interface color one for the RStudio
// class the converter derives Positron's colors from (`.rstheme_toolbarWrapper`
// for the title, activity, and status bars, ...). So an edit applies the way
// it would in RStudio, and everything the converter derives from it (muted
// text, borders, contrast-adjusted colors) follows. The accent is a converter
// option, and the advanced edits set single color keys afterwards.

import { strFromU8, strToU8, unzlibSync, zlibSync } from "fflate";
import { convertRsTheme, scopeSelectors, SEMANTIC_TYPES, type ColorTheme, type ConversionResult, type TokenColor } from "./convert.ts";
import { parseColor, toHex } from "./color.ts";
import { resolveStyle } from "./textmate.ts";

export interface PartEdit {
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export interface ThemeEdits {
  /** Name of the edited theme */
  name?: string;
  /** Edits of parts, by part id */
  parts?: Record<string, PartEdit>;
  /** Advanced: colors of single color keys, e.g. "tab.activeBorderTop" */
  keys?: Record<string, string>;
}

export type PartGroup = "Code" | "Editor" | "Window" | "Console";

export interface Part {
  id: string;
  label: string;
  group: PartGroup;
  /** Shown under the label */
  hint?: string;
  /**
   * A code color: the Ace classes it styles (and those it doesn't), other sets
   * of classes it styles too, and a token's scopes to read its style
   */
  token?: { classes: string[]; not?: string[]; also?: string[][]; scopes: string[] };
  /** An interface color: the CSS rule and property the converter reads it from */
  chrome?: { selector: string; property: string };
  /** The accent, a converter option */
  accent?: true;
  /** Color keys it sets directly, for a part the converter has no input for */
  keys?: string[];
  /** The color key that shows the part's color */
  key: string;
}

const code = (id: string, label: string, classes: string[], scopes: string[], options: { not?: string[]; also?: string[][]; hint?: string } = {}): Part => ({
  id,
  label,
  group: "Code",
  hint: options.hint,
  token: { classes, not: options.not, ...(options.also ? { also: options.also } : {}), scopes },
  key: "editor.foreground",
});
const chrome = (id: string, label: string, group: PartGroup, selector: string, property: string, key: string, hint?: string): Part => ({
  id,
  label,
  group,
  hint,
  chrome: { selector, property },
  key,
});

const BRACKETS = [1, 2, 3, 4, 5, 6].map((n) =>
  chrome(`bracket${n}`, `Brackets, level ${n}`, "Code", `.ace_paren_color_${n - 1}`, "color", `editorBracketHighlight.foreground${n}`, n === 1 ? "Rainbow brackets: each level of nesting gets the next color" : undefined),
);
const ANSI = ["Black", "Red", "Green", "Yellow", "Blue", "Magenta", "Cyan", "White"];

export const PARTS: Part[] = [
  // ---- Code ---------------------------------------------------------------
  chrome("text", "Text", "Code", ".ace_editor", "color", "editor.foreground", "Names, and everything without a color of its own"),
  code("name", "Names", ["identifier"], ["source.r", "variable.object.r"], { hint: "Variables and other names, where the theme colors them apart from text" }),
  code("comment", "Comments", ["comment"], ["source.r", "comment.line"]),
  code("keyword", "Keywords", ["keyword"], ["source.r", "keyword"], { not: ["operator"], hint: "library, def, return, if" }),
  code("operator", "Operators", ["keyword", "operator"], ["source.r", "keyword.operator"], { not: ["paren"], hint: "<-, =, |>, ::, commas" }),
  code("call", "Function calls", ["support", "function"], ["source.r", "meta.function-call", "entity.name.function"], { hint: "filter(), plot(), print(); and inline `code` in Markdown, which RStudio gives the same type" }),
  code("definition", "Function definitions", ["entity", "name", "function"], ["source.python", "meta.function.python", "entity.name.function.python"], { hint: "Names after def and function (Python's language server colors them as calls)" }),
  code("parameter", "Parameters", ["variable", "parameter"], ["source.r", "meta.bracket", "variable.parameter"], { hint: "main = in R calls, and Python's parameters" }),
  code("namespace", "Namespaces and classes", ["support", "class"], ["source.r", "entity.name.namespace.r"], { hint: "dplyr:: and Python classes" }),
  code("string", "Strings", ["string"], ["source.r", "string.quoted.double"]),
  code("number", "Numbers", ["constant", "numeric"], ["source.r", "constant.numeric"]),
  code("constant", "Constants", ["constant", "language"], ["source.r", "constant.language"], { hint: "TRUE, None" }),
  code("fence", "Chunk fences", ["support", "function", "codebegin"], ["text.html.markdown", "markup.fenced_code.block.markdown", "punctuation.definition.markdown"], {
    also: [["support", "function", "codeend"]],
    hint: "```{r} and ``` around code chunks",
  }),
  code("storage", "Storage and types", ["storage"], ["source.js", "storage.type.js"], { hint: "const and => in JavaScript, types in SQL" }),
  code("regexp", "Regular expressions", ["string", "regexp"], ["source.js", "string.regexp.js"], { hint: "/^Merc/ in JavaScript, r\"...\" in Python" }),
  code("escape", "Escapes", ["constant", "language", "escape"], ["source.python", "string.quoted.single.python", "constant.character.escape.python"], { hint: "\\n in strings" }),
  code("heading", "Headings", ["heading"], ["text.html.markdown", "markup.heading.markdown", "entity.name.section.markdown"], { hint: "## in Markdown" }),
  code("bold", "Bold text", ["constant", "numeric", "text"], ["text.html.markdown", "markup.bold.markdown"], { hint: "**bold** in Markdown" }),
  code("italic", "Italic text", ["constant", "language", "boolean", "text"], ["text.html.markdown", "markup.italic.markdown"], { hint: "*italic* and _italic_ in Markdown" }),
  code("list", "Lists", ["markup", "list"], ["text.html.markdown", "markup.list.unnumbered.markdown"], { hint: "Markdown lists; Positron colors their text too" }),
  // RStudio colors a link's text like a keyword; Positron with the theme's constant color
  code("linkText", "Link text", ["constant"], ["text.html.markdown", "meta.link.inline.markdown", "string.other.link.title.markdown"], {
    not: ["numeric", "language", "character", "other", "buildin", "library", "hr"],
    hint: "[text] of Markdown links",
  }),
  code("link", "Link addresses", ["markup", "href"], ["text.html.markdown", "markup.underline.link.markdown"], { hint: "(https://...) in Markdown" }),
  code("key", "Keys", ["meta", "tag"], ["source.yaml", "entity.name.tag.yaml"], { hint: "In YAML: the front matter and chunk options" }),
  code("tag", "HTML tags", ["entity", "name", "tag"], ["text.html.basic", "entity.name.tag.html"]),
  code("attribute", "HTML attributes", ["entity", "other", "attribute-name"], ["text.html.basic", "entity.other.attribute-name.html"]),
  code("bracket", "Brackets", ["paren"], ["source.r", "meta.bracket"], { hint: "Where they aren't rainbow-colored, like in the console" }),
  ...BRACKETS,

  // ---- Editor -------------------------------------------------------------
  chrome("background", "Background", "Editor", ".ace_editor", "background-color", "editor.background", "Also of the side bars, the console, and the active tab"),
  chrome("cursor", "Cursor", "Editor", ".ace_cursor", "color", "editorCursor.foreground"),
  chrome("selection", "Selection", "Editor", ".ace_marker-layer .ace_selection", "background-color", "editor.selectionBackground", "And other occurrences of the selection"),
  chrome("line", "Current line", "Editor", ".ace_marker-layer .ace_active-line", "background-color", "editor.lineHighlightBackground", "Positron highlights it when nothing is selected: point at this row to see it"),
  chrome("gutter", "Gutter", "Editor", ".ace_gutter", "background-color", "editorGutter.background", "Behind the line numbers"),
  chrome("lineNumbers", "Line numbers", "Editor", ".ace_gutter", "color", "editorLineNumber.foreground"),
  chrome("activeLineNumber", "Current line number", "Editor", ".ace_gutter-active-line", "color", "editorLineNumber.activeForeground"),
  chrome("ruler", "Ruler", "Editor", ".ace_print-margin", "background-color", "editorRuler.foreground"),

  // ---- Window -------------------------------------------------------------
  { id: "accent", label: "Accent", group: "Window", hint: "Links, focus, the active tab's and activity's marker, buttons", accent: true, key: "textLink.foreground" },
  chrome("toolbar", "Bars", "Window", ".rstheme_toolbarWrapper", "background-color", "titleBar.activeBackground", "Title bar, activity bar, status bar, tab strip, section headers"),
  chrome("pane", "Side bars", "Window", ".rstudio-themes-background", "background-color", "sideBar.background", "The Explorer, the Session pane, lists"),
  chrome("tab", "Active tab", "Window", ".gwt-TabLayoutPanelTabs .gwt-TabLayoutPanelTab-selected table.rstheme_tabLayoutCenter", "background-color", "tab.activeBackground"),
  chrome("border", "Borders", "Window", ".rstudio-themes-border", "border-color", "widget.border"),
  chrome("popup", "Menus and pop-ups", "Window", ".suggestPopupMiddleCenter", "background-color", "editorWidget.background", "Autocomplete, hovers, menus"),

  // ---- Console ------------------------------------------------------------
  ...Array.from({ length: 16 }, (_, i) =>
    chrome(`ansi${i}`, `${i >= 8 ? "Bright " : ""}${ANSI[i % 8].toLowerCase()}`.replace(/^./, (c) => c.toUpperCase()), "Console", `.xtermColor${i}`, "color", `terminal.ansi${i >= 8 ? "Bright" : ""}${ANSI[i % 8]}`, i === 0 ? "Colored output (ANSI colors), also of errors and warnings" : undefined),
  ),
];

export const partById = new Map(PARTS.map((p) => [p.id, p]));

/**
 * A part for one of a theme's own token types that no other part covers,
 * like Cobalt's `.ace_support`: its id is "ace:" and the type
 */
export function themeTypePart(type: string): Part {
  return { ...code(`ace:${type}`, `.ace_${type.replaceAll(".", ".ace_")}`, type.split("."), [type], { hint: "A token type of this theme" }) };
}

/** A part by its id, including parts for a theme's own token types */
export function partFor(id: string): Part | undefined {
  return partById.get(id) ?? (id.startsWith("ace:") ? themeTypePart(id.slice(4)) : undefined);
}

// RStudio's context classes, which the converter ignores when matching but
// which count for specificity: so an edit wins over the theme's own rules,
// even over its more specific !important ones
const CONTEXT = ".rstudio-themes-flat.rstudio-themes-dark.rstudio-themes-default.rstudio-themes-dark-grey.rstudio-themes-dark-menus ";

/**
 * The code part that styles a token of this Ace type (the first of a chain
 * like "variable.parameter|identifier"), matched like the converter does: the
 * part with the most classes that the type all has.
 */
export function partForAce(type: string): Part {
  const classes = new Set(type.split("|")[0].split("."));
  let best: { part: Part; size: number } | undefined;
  for (const part of PARTS) {
    if (!part.token || part.token.not?.some((c) => classes.has(c))) continue;
    for (const set of classSets(part)) {
      if (set.every((c) => classes.has(c)) && (!best || set.length > best.size)) best = { part, size: set.length };
    }
  }
  return best?.part ?? partById.get("text")!;
}

/** A code part's sets of Ace classes: its classes, and the others it styles too */
const classSets = (part: Part): string[][] => [part.token!.classes, ...(part.token!.also ?? [])];

/**
 * The CSS selector of a code part, e.g. `.ace_keyword:not(.ace_operator)`.
 * Ace matches classes as a set, so `.ace_constant.ace_numeric` would also
 * color bold Markdown (`constant.numeric.text`), and `.ace_identifier` calls
 * (`identifier.support.function`): it leaves out the tokens that belong to
 * other code parts (see partForAce()), so an edit changes only its own.
 */
function tokenSelector(part: Part): string {
  const { not } = part.token!;
  return classSets(part)
    .map((classes) => {
      // The tokens partForAce() gives another part: ones with all of a set of
      // its classes, if that set is bigger than this one (and the part doesn't exclude these classes)
      const others = PARTS.flatMap((p) => {
        if (p === part || !p.token || p.token.not?.some((c) => classes.includes(c))) return [];
        return classSets(p).flatMap((set) => {
          if (set.length <= classes.length) return [];
          const extra = set.filter((c) => !classes.includes(c));
          return extra.length ? [extra] : [];
        });
      });
      const excluded = [...(not ?? []).map((c) => [c]), ...others];
      return CONTEXT + classes.map((c) => `.ace_${c}`).join("") + excluded.map((group) => `:not(${group.map((c) => `.ace_${c}`).join("")})`).join("");
    })
    .join(", ");
}

/** The edits as CSS, to append to the .rstheme */
export function editsCss(edits: ThemeEdits): string {
  const rules: string[] = [];
  for (const [id, edit] of Object.entries(edits.parts ?? {})) {
    const part = partFor(id);
    if (!part || part.accent || part.keys) continue;
    const declarations: string[] = [];
    if (part.token) {
      if (edit.color) declarations.push(`color: ${edit.color} !important`);
      if (edit.bold !== undefined) declarations.push(`font-weight: ${edit.bold ? "bold" : "normal"} !important`);
      if (edit.italic !== undefined) declarations.push(`font-style: ${edit.italic ? "italic" : "normal"} !important`);
      if (edit.underline !== undefined) declarations.push(`text-decoration: ${edit.underline ? "underline" : "none"} !important`);
      if (declarations.length) rules.push(`${tokenSelector(part)} { ${declarations.join("; ")}; }`);
    } else if (part.chrome && edit.color) {
      rules.push(`${CONTEXT}${part.chrome.selector} { ${part.chrome.property}: ${edit.color} !important; }`);
    }
  }
  return rules.length ? `\n/* Edited with the RStudio Themes for Positron theme editor */\n${rules.join("\n")}\n` : "";
}

/** The theme with the edits */
export function editTheme(css: string, edits: ThemeEdits, options: { mergeRules?: boolean } = {}): ConversionResult {
  const result = convertRsTheme(css + editsCss(edits), { name: edits.name, accent: edits.parts?.accent?.color, mergeRules: options.mergeRules });
  for (const [id, edit] of Object.entries(edits.parts ?? {})) {
    for (const key of partFor(id)?.keys ?? []) if (edit.color) result.theme.colors[key] = edit.color;
  }
  for (const [key, value] of Object.entries(edits.keys ?? {})) result.theme.colors[key] = value;
  return result;
}

// ---- Positron themes ----------------------------------------------------------

/** The scope selectors whose style comes from a code part's tokens, in the conversion's mapping */
function partSelectors(part: Part): string[] {
  if (part.id.startsWith("ace:")) return [part.id.slice(4)];
  return [...new Set(scopeSelectors().filter(([, type]) => partForAce(type) === part).map(([selector]) => selector))];
}

const same = (a: string | undefined, b: string | undefined) => !!a && !!b && toHex(parseColor(a) ?? { r: 0, g: 0, b: 0, a: 0 }) === toHex(parseColor(b) ?? { r: 1, g: 1, b: 1, a: 0 });

/**
 * The edits applied to a Positron (VS Code) theme, one that wasn't converted
 * from an .rstheme, so there's no CSS to add rules to. A code part gets rules
 * for the scopes (and semantic token types) the conversion would color from
 * its Ace classes. An interface part sets its color key, and the keys the
 * conversion derives from it (`derived`, from partKeys() of any .rstheme)
 * that have the same color as that key in this theme.
 */
export function editJsonTheme(base: ColorTheme, edits: ThemeEdits, derived: Map<string, Set<string>>): ColorTheme {
  const theme: ColorTheme = JSON.parse(JSON.stringify(base));
  if (edits.name) theme.name = edits.name;
  theme.tokenColors ??= [];
  for (const [id, edit] of Object.entries(edits.parts ?? {})) {
    const part = partFor(id);
    if (!part || !Object.keys(edit).length) continue;
    if (part.token) {
      const current = resolveStyle(base, part.token.scopes).fontStyle ?? "";
      const flag = (name: "bold" | "italic" | "underline") => edit[name] ?? current.includes(name);
      const settings: TokenColor["settings"] = {};
      if (edit.color) settings.foreground = edit.color;
      if (edit.bold !== undefined || edit.italic !== undefined || edit.underline !== undefined) {
        settings.fontStyle = (["italic", "bold", "underline"] as const).filter(flag).join(" ");
      }
      theme.tokenColors.push({ name: `Edited: ${part.label}`, scope: partSelectors(part), settings });
      if (theme.semanticTokenColors) {
        for (const [selector, type] of SEMANTIC_TYPES) {
          if (partForAce(type) !== part) continue;
          const rule = theme.semanticTokenColors[selector];
          const old = typeof rule === "string" ? { foreground: rule } : (rule ?? {});
          theme.semanticTokenColors[selector] = { ...old, ...settings };
        }
      }
    } else if (edit.color) {
      const main = part.accent ? "textLink.foreground" : part.key;
      const keys = new Set([main, ...[...(derived.get(part.id) ?? [])].filter((k) => same(base.colors[k], base.colors[main]))]);
      for (const key of keys) theme.colors[key] = edit.color;
    }
  }
  for (const [key, value] of Object.entries(edits.keys ?? {})) theme.colors[key] = value;
  return theme;
}

/** True if there are no edits that change anything */
export function isEmpty(edits: ThemeEdits): boolean {
  return !Object.values(edits.parts ?? {}).some((e) => Object.keys(e).length) && !Object.keys(edits.keys ?? {}).length;
}

/**
 * The color keys each part changes, for this theme: what changes when it's
 * set to an unusual color. Many parts change many keys, like the bars.
 */
export function partKeys(css: string): Map<string, Set<string>> {
  const base = editTheme(css, {}).theme.colors;
  const result = new Map<string, Set<string>>();
  for (const part of PARTS) {
    if (part.token) continue;
    const probe = editTheme(css, { parts: { [part.id]: { color: "#ff00ee" } } }).theme.colors;
    const changed = new Set(Object.keys(probe).filter((k) => probe[k] !== base[k]));
    changed.add(part.key);
    result.set(part.id, changed);
  }
  return result;
}

// ---- settings.json ------------------------------------------------------------

const ruleKey = (r: TokenColor) => `${r.name ?? ""}\0${[r.scope ?? []].flat().join(",")}`;
const sameSettings = (a: TokenColor["settings"], b: TokenColor["settings"]) => a.foreground === b.foreground && (a.fontStyle ?? "") === (b.fontStyle ?? "") && a.background === b.background;

/**
 * The edits as settings for an installed theme: `workbench.colorCustomizations`,
 * `editor.tokenColorCustomizations`, and `editor.semanticTokenColorCustomizations`
 * for that theme only. The token rules have the same selectors as the theme's,
 * so they win (VS Code puts customizations after the theme's rules).
 */
export function editsSettings(css: string, edits: ThemeEdits, themeLabel: string): Record<string, unknown> {
  const base = convertRsTheme(css, { name: themeLabel, mergeRules: false }).theme;
  const edited = editTheme(css, { ...edits, name: themeLabel }, { mergeRules: false }).theme;
  const colors: Record<string, string> = {};
  for (const [key, value] of Object.entries(edited.colors)) if (base.colors[key] !== value) colors[key] = value;
  const baseRules = new Map(base.tokenColors.map((r) => [ruleKey(r), r]));
  const textMateRules = edited.tokenColors
    .filter((r) => r.scope && !(baseRules.has(ruleKey(r)) && sameSettings(baseRules.get(ruleKey(r))!.settings, r.settings)))
    .map((r) => ({ scope: r.scope, settings: r.settings }));
  const semantic: ColorTheme["semanticTokenColors"] = {};
  for (const [key, value] of Object.entries(edited.semanticTokenColors)) {
    if (JSON.stringify(base.semanticTokenColors[key]) !== JSON.stringify(value)) semantic[key] = value;
  }
  const settings: Record<string, unknown> = { "workbench.colorTheme": themeLabel };
  const scope = `[${themeLabel}]`;
  if (Object.keys(colors).length) settings["workbench.colorCustomizations"] = { [scope]: colors };
  if (textMateRules.length) settings["editor.tokenColorCustomizations"] = { [scope]: { textMateRules } };
  if (Object.keys(semantic).length) settings["editor.semanticTokenColorCustomizations"] = { [scope]: { rules: semantic } };
  return settings;
}

// ---- Sharing --------------------------------------------------------------------

/** Text, compressed, as a string for URLs */
export function encodeText(text: string): string {
  const bytes = zlibSync(strToU8(text), { level: 9 });
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeText(encoded: string): string | undefined {
  try {
    const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    return strFromU8(unzlibSync(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
  } catch {
    return undefined;
  }
}

/** Edits as a short string for URLs */
export const encodeEdits = (edits: ThemeEdits) => encodeText(JSON.stringify(edits));

export function decodeEdits(encoded: string): ThemeEdits | undefined {
  try {
    return JSON.parse(decodeText(encoded) ?? "");
  } catch {
    return undefined;
  }
}
