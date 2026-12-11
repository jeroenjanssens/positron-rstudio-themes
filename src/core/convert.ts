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
  type Compound,
  type Declaration,
  type ParsedSelector,
} from "./css.ts";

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
function tokenClasses(selector: ParsedSelector): string[] | undefined {
  const compounds = selector.compounds.map(stripContext).filter((c) => !isEmptyCompound(c));
  const last = compounds.at(-1);
  if (!last || last.ids.length || last.other.length || !last.classes.length) return undefined;
  if (last.tag && last.tag !== "span") return undefined;
  if (!last.classes.every((c) => c.startsWith("ace_") && !NON_TOKEN.has(c))) return undefined;
  // Everything before the token must be editor context, e.g. `.ace_editor .ace_keyword`
  for (const c of compounds.slice(0, -1)) {
    if (c.ids.length || c.other.length || c.tag) return undefined;
    if (!c.classes.every((x) => LAYOUT_CONTEXT.has(x))) return undefined;
  }
  return last.classes;
}

function compareRules(a: { important: boolean; rule: IndexedRule }, b: { important: boolean; rule: IndexedRule }) {
  return (
    Number(a.important) - Number(b.important) ||
    compareSpecificity(a.rule.selector.specificity, b.rule.selector.specificity) ||
    a.rule.order - b.rule.order
  );
}

class Stylesheet {
  readonly tokenRules: { classes: string[]; rule: IndexedRule }[] = [];
  readonly chrome = new Map<string, IndexedRule[]>();
  readonly tokenTypes = new Set<string>();

  constructor(css: string) {
    for (const rule of parseCss(css)) {
      for (const text of rule.selectors) {
        const selector = parseSelector(text);
        if (!selector) continue;
        const indexed: IndexedRule = { selector, declarations: rule.declarations, order: rule.order };
        const classes = tokenClasses(selector);
        if (classes) {
          this.tokenRules.push({ classes, rule: indexed });
          this.tokenTypes.add(classes.map((c) => c.slice(4)).join("."));
        }
        const key = chromeKey(selector);
        const list = this.chrome.get(key) ?? [];
        list.push(indexed);
        this.chrome.set(key, list);
      }
    }
  }

  /** Cascade the declarations of all chrome rules with one of these keys. */
  chromeDeclarations(keys: string[]): Map<string, string> {
    const candidates: { important: boolean; rule: IndexedRule; property: string; value: string }[] = [];
    for (const key of keys) {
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

  /** Compute the style RStudio would give a token of this Ace type, e.g. "keyword.operator". */
  tokenStyle(type: string): TokenStyle {
    const classes = new Set(type.split(".").map((p) => "ace_" + p));
    const declarations = new Map<string, { important: boolean; rule: IndexedRule; value: string }>();
    for (const { classes: required, rule } of this.tokenRules) {
      if (!required.every((c) => classes.has(c))) continue;
      for (const [property, d] of rule.declarations) {
        const candidate = { important: d.important, rule, value: d.value };
        const current = declarations.get(property);
        if (!current || compareRules(current, candidate) <= 0) declarations.set(property, candidate);
      }
    }
    const style: TokenStyle = {};
    const color = declarations.get("color")?.value;
    if (color) style.color = findColor(color);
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

// TextMate scopes (VS Code grammars) and the Ace token type RStudio uses for
// the same thing. Later entries are more specific and override earlier ones.
const BRIDGES: [scopes: string[], aceType: string][] = [
  [["punctuation.definition.comment"], "comment"],
  [["punctuation.definition.string"], "string"],
  [["constant.character.escape"], "constant.language.escape"],
  [["markup.heading", "entity.name.section.markdown", "punctuation.definition.heading.markdown"], "markup.heading"],
  [["markup.bold"], "constant.numeric.text"],
  [["markup.italic"], "constant.language.boolean.text"],
  [["markup.inline.raw", "markup.raw"], "support.function"],
  [["markup.list", "punctuation.definition.list"], "markup.list"],
  [["markup.quote"], "string.blockquote"],
  [["string.other.link", "meta.link.inline.markdown string.other.link.title.markdown"], "constant"],
  [["markup.underline.link"], "markup.href"],
  [["meta.separator.markdown"], "constant.hr"],
  [["markup.fenced_code.block.markdown punctuation.definition.markdown", "fenced_code.block.language"], "support.function.codebegin"],
];

// Positron's R grammar (extensions/positron-r/syntaxes/r.tmGrammar.src.json)
// versus RStudio's R tokenizer (src/gwt/acesupport/acemode/r_highlight_rules.js),
// with RStudio's default of not highlighting function calls. Every entry gets
// an explicit color, so that generic rules (e.g. `variable`, `entity.name.function`)
// meant for other languages don't leak into R code.
const R_SCOPES: [scopes: string[], aceType: string][] = [
  [["source.r"], "text"],
  [
    [
      "source.r variable.object",
      "source.r entity.name.namespace.r",
      "source.r meta.bracket variable.parameter",
      "source.r meta.function.definition variable.parameter",
      "source.r meta.function-call variable.parameter",
    ],
    "identifier",
  ],
  [["source.r entity.name.function", "source.r meta.function-call entity.name.function"], "identifier"],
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
  [["source.r variable.parameter"], "identifier.support.function"],
  [["source.r markup.quote", "source.r markup.underline.link"], "support.function"],
  [["source.r markdown.bold", "source.r markdown.italic"], "constant.numeric"],
];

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

/** Text color (black or white-ish) that's readable on `background`. */
function readableOn(background: Rgba, light = WHITE, dark = BLACK): Rgba {
  return contrast(background, light) >= contrast(background, dark) ? light : dark;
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
  const generic = [...sheet.tokenTypes].filter((t) => !/^paren_color|^rainbow/.test(t)).sort((a, b) => a.split(".").length - b.split(".").length || a.localeCompare(b));
  for (const type of generic) {
    const settings = settingsFor(sheet.tokenStyle(type), false);
    if (Object.keys(settings).length) tokenColors.push({ name: `.ace_${type.replaceAll(".", ".ace_")}`, scope: type, settings });
  }
  for (const [scopes, type] of [...BRIDGES]) {
    const settings = settingsFor(sheet.tokenStyle(type), false);
    if (Object.keys(settings).length) tokenColors.push({ name: `Ace ${type}`, scope: scopes, settings });
  }
  for (const [scopes, type] of R_SCOPES) {
    tokenColors.push({ name: `R: Ace ${type}`, scope: scopes, settings: settingsFor(sheet.tokenStyle(type), true) });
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
    "editor.wordHighlightBackground": findColor(selectedWord.get("background") ?? selectedWord.get("background-color") ?? "") ?? withAlpha(selectionSolid, 0.3),
    "editor.wordHighlightBorder": findColor(selectedWord.get("border") ?? selectedWord.get("border-color") ?? ""),
    "editor.findMatchBackground": findLine ? withAlpha(flatten(findLine, background), 0.8) : undefined,
    "editor.findMatchHighlightBackground": withAlpha(selectionSolid, 0.45),
    "editor.lineHighlightBackground": activeLine,
    "editor.lineHighlightBorder": activeLine ? withAlpha(activeLine, 0) : undefined,
    "editor.stackFrameHighlightBackground": debugLine,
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

  // Bracket pair colorization is on by default in VS Code, but RStudio
  // colors brackets like operators unless rainbow parentheses are enabled
  const parenColor = solid(sheet.tokenStyle("paren.keyword.operator").color) ?? foreground;
  for (let i = 1; i <= 6; i++) {
    const rainbow = sheet.chromeColor(`.ace_paren_color_${i - 1}`, ["color"]);
    colors[`editorBracketHighlight.foreground${i}`] = solid(rainbow) ?? parenColor;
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
  const accent = pickAccent(sheet, background) ?? (dark ? parseColor("#4c9ce0")! : parseColor("#2c6db5")!);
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

  // ---- Positron ---------------------------------------------------------
  // Most Positron colors derive from the VS Code ones above; these have fixed
  // defaults that would clash with the theme
  Object.assign(colors, {
    "positronConsole.background": background,
    "positronConsole.foreground": foreground,
    "positronConsole.errorForeground": solid(consoleError),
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
      tokenColors,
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
  const color = new Stylesheet(css).tokenStyle(type).color;
  return color ? toHex(flatten(color, background)) : theme.colors["editor.foreground"];
}
