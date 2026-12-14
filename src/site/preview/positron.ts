// A mock-up of Positron's window at 1200 × 800 points, colored by a converted
// theme. The layout (positions, sizes, fonts) is measured from the real
// Positron with default settings (see scripts/previews/), and the icons are
// Positron's own Codicons. Scale it with scaleToFit() in ./scale.ts.

import { aceTypeForScopes, type ColorTheme } from "../../core/convert.ts";
import { CONSOLE_OUTPUT, POSITRON_CONSOLE, POSITRON_SAMPLE, SAMPLE_CURRENT_LINE, SAMPLE_FILE, SAMPLE_LINES, SAMPLE_PROBLEMS, SAMPLE_SELECTION, type PositronToken } from "../../core/sample.ts";
import { resolveStyle } from "../../core/textmate.ts";

export const POSITRON_WIDTH = 1200;
export const POSITRON_HEIGHT = 800;
/** Top of the panel (the console), below the editor: room for 6 lines of console, and 24 of the sample */
export const POSITRON_PANEL_TOP = 596;

const UI_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
const CODE_FONT = 'Menlo, Monaco, "Courier New", monospace';
const LINE = 18;
const CHAR = 7.224; // Menlo at 12px
/** The Explorer's width: the narrowest Positron allows (its default is 300), to leave more room for the editor */
const SIDEBAR = 170;
/** Left edge and width of the editor and the console */
const L = 48 + SIDEBAR;
const W = 900 - L;
/** How far the editor's and the console's left-aligned contents move from where Positron puts them by default */
const DX = L - 348;

/** Top of the sample's first code chunk (line 10) in the editor: where small previews start */
const CHUNKS_Y = 153 + (SAMPLE_LINES.findIndex((line) => line.startsWith("```{")) * 18);
/** The parts of the window that small previews show, from the first chunk down: all three chunks (the map's panel), and the R and Python ones (cards) */
export const POSITRON_EDITOR = { x: L, y: CHUNKS_Y, w: 478, h: 270 };
export const POSITRON_CODE = { x: L, y: CHUNKS_Y, w: 470, h: 226 };

type Style = Partial<CSSStyleDeclaration>;

/**
 * A color that knows which color key it's from. Elements given one record
 * the key (data-keys), so the theme editor can tell what was clicked.
 */
class KeyedColor extends String {
  constructor(
    value: string,
    readonly key: string,
  ) {
    super(value);
  }
}

function el(tag: string, style: Style = {}, text?: string): HTMLElement {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  const keys = [...new Set(Object.values(style).flatMap((v) => (v instanceof KeyedColor ? [v.key] : [])))];
  if (keys.length) node.dataset.keys = keys.join(" ");
  if (text !== undefined) node.textContent = text;
  return node;
}

/** An absolutely positioned box, in window coordinates */
function box(parent: HTMLElement, x: number, y: number, w: number, h: number, style: Style = {}, text?: string) {
  const node = el("div", { position: "absolute", left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, boxSizing: "border-box", ...style }, text);
  parent.append(node);
  return node;
}

/** A Codicon, centered in a box */
function icon(parent: HTMLElement, name: string, x: number, y: number, size: number, color: string, glyph = 16, style: Style = {}) {
  const node = box(parent, x, y, size, size, { display: "flex", alignItems: "center", justifyContent: "center", color, fontSize: `${glyph}px`, ...style });
  node.className = `codicon codicon-${name}`;
  return node;
}

/** One line of text, vertically centered in a box */
function label(parent: HTMLElement, x: number, y: number, w: number, h: number, text: string, style: Style = {}) {
  return box(parent, x, y, w, h, { lineHeight: `${h}px`, whiteSpace: "pre", overflow: "hidden", textOverflow: "ellipsis", ...style }, text);
}

/** Brackets in the order VS Code colors them: one color per nesting level */
const OPEN = "([{";
const CLOSE = ")]}";

/**
 * The preview's state: as in the screenshots, a word selected (the default);
 * or for the current line's color, which Positron shows only without a
 * selection, the cursor on an empty line (the theme editor's)
 */
export type PositronState = "selection" | "current-line";

export function positronPreview(theme: ColorTheme, state: PositronState = "selection"): HTMLElement {
  const colors = theme.colors;
  const dark = theme.type !== "light";
  const c = (...keys: string[]): string => {
    for (const k of keys) {
      if (k.startsWith("#")) return k;
      if (colors[k]) return new KeyedColor(colors[k], k) as unknown as string;
    }
    return dark ? "#cccccc" : "#333333";
  };

  const fg = c("foreground");
  const border = c("widget.border", "panel.border");
  const muted = c("descriptionForeground", "foreground");
  const iconColor = c("icon.foreground", "foreground");
  const root = el("div", {
    position: "relative",
    width: `${POSITRON_WIDTH}px`,
    height: `${POSITRON_HEIGHT}px`,
    overflow: "hidden",
    font: `13px/1.4 ${UI_FONT}`,
    color: fg,
    background: c("editor.background"),
    textAlign: "left",
  });
  root.className = "positron-preview";

  // ---- Title bar ----------------------------------------------------------
  const titleFg = c("titleBar.activeForeground", "foreground");
  box(root, 0, 0, 1200, 32, { background: c("titleBar.activeBackground"), borderBottom: `1px solid ${c("titleBar.border", border)}` });
  label(root, 400, 4.5, 400, 22, `${SAMPLE_FILE} — work`, { textAlign: "center", fontSize: "12px", color: titleFg });
  for (const [i, name] of ["layout", "layout-sidebar-left", "layout-panel", "layout-sidebar-right"].entries()) {
    icon(root, name, 1088 + i * 26, 4.5, 22, titleFg);
  }

  // ---- Top action bar -----------------------------------------------------
  const barBg = c("positronTopActionBar.background", "editor.background");
  box(root, 0, 32, 1200, 34, { background: barBg, borderBottom: `1px solid ${border}` });
  icon(root, "add", 5, 36.5, 24, fg, 16, { border: `1.3px solid ${fg}`, borderRadius: "50%", width: "15px", height: "15px", left: "9.5px", top: "41px", fontSize: "11px" });
  label(root, 29, 41.5, 26, 14, "New", { fontSize: "12px" });
  icon(root, "triangle-down", 54, 36.5, 14, fg, 10);
  icon(root, "folder-opened", 78.4, 36.5, 24, fg);
  label(root, 102.4, 41.5, 31, 14, "Open", { fontSize: "12px" });
  icon(root, "triangle-down", 132, 36.5, 14, fg, 10);
  box(root, 149, 41, 1, 16, { background: border });
  icon(root, "multiple-windows", 157, 36.5, 24, iconColor);
  icon(root, "chevron-left", 417, 36.5, 24, iconColor);
  icon(root, "chevron-right", 443, 36.5, 24, iconColor);
  box(root, 476, 36.5, 240, 24, { background: barBg, border: `1px solid ${border}`, borderRadius: "4px" });
  icon(root, "search", 552, 36.5, 22, fg, 14);
  label(root, 574.3, 41.5, 40, 14, "Search", { fontSize: "12px" });
  icon(root, "chevron-down", 696, 41.5, 14, fg, 14);
  icon(root, "circle-large-outline", 939.6, 40.5, 16, c("positronTopActionBar.runtimeIdleForeground", "terminal.ansiGreen", "#3fb950"), 14);
  rLogo(root, 956, 43, c("terminal.ansiBlue", "#3b82c4"));
  label(root, 974.6, 41.5, 114, 14, "R 4.6.2 (Homebrew)", { fontSize: "12px" });
  box(root, 1105.8, 36.5, 81.2, 24, { background: barBg, border: `1px solid ${border}`, borderRadius: "4px" });
  icon(root, "folder", 1110.8, 36.5, 24, fg);
  label(root, 1134.8, 41.5, 28, 14, "work", { fontSize: "12px" });
  icon(root, "chevron-down", 1165, 37.5, 20, fg, 14);

  // ---- Activity bar -------------------------------------------------------
  const activityFg = c("activityBar.foreground", "foreground");
  const activityInactive = c("activityBar.inactiveForeground", "descriptionForeground");
  box(root, 0, 66, 48, 712, { background: c("activityBar.background"), borderRight: colors["activityBar.border"] ? `1px solid ${colors["activityBar.border"]}` : "" });
  const activities = ["files", "search", "source-control", "debug-alt", "database", "remote-explorer", "extensions", "package", "beaker", "github", "sparkle", "cloud-upload"];
  activities.forEach((name, i) => icon(root, name, 0, 66 + i * 48, 48, i === 0 ? activityFg : activityInactive, 24));
  box(root, 0, 66, 2, 48, { background: c("activityBar.activeBorder", "focusBorder") });
  icon(root, "account", 0, 682, 48, activityInactive, 24);
  // Positron asks to sign in, with a badge on Accounts
  box(root, 24, 706, 16, 16, { background: c("activityBarBadge.background", "focusBorder"), color: c("activityBarBadge.foreground", "#ffffff"), borderRadius: "20px", font: `600 9px/16px ${UI_FONT}`, textAlign: "center" }, "1");
  icon(root, "settings-gear", 0, 730, 48, activityInactive, 24);

  // ---- Side bar: Explorer -------------------------------------------------
  const sideFg = c("sideBar.foreground", "foreground");
  box(root, 48, 66, SIDEBAR, 712, { background: c("sideBar.background", "editor.background"), borderRight: `1px solid ${c("sideBar.border", border)}` });
  label(root, 68, 66, 120, 35, "EXPLORER", { fontSize: "11px", color: c("sideBarTitle.foreground", "sideBar.foreground") });
  icon(root, "ellipsis", L - 35, 72.5, 22, iconColor);
  const sectionBg = c("sideBarSectionHeader.background", "sideBar.background");
  const sectionFg = c("sideBarSectionHeader.foreground", "sideBar.foreground");
  const sectionBorder = colors["sideBarSectionHeader.border"];
  box(root, 48, 101, SIDEBAR - 1, 22, { background: sectionBg });
  icon(root, "chevron-down", 50, 104, 16, sectionFg);
  label(root, 68, 101, 100, 22, "WORK", { fontSize: "11px", fontWeight: "700", color: sectionFg });
  const errorFg = c("list.errorForeground", "errorForeground", "editorError.foreground");
  const files: [string, string, string, number][] = [
    ["data", "chevron-right", sideFg, 0],
    [SAMPLE_FILE, "quarto", c("terminal.ansiBlue", "#519aba"), 1],
    ["README.md", "info", c("terminal.ansiBlue", "#519aba"), 0],
    ["report.qmd", "quarto", c("terminal.ansiBlue", "#519aba"), 0],
  ];
  files.forEach(([name, kind, color, selected], i) => {
    const y = 123 + i * 22;
    if (selected) box(root, 48, y, SIDEBAR - 1, 22, { background: c("list.inactiveSelectionBackground", "list.activeSelectionBackground") });
    if (kind === "chevron-right") icon(root, "chevron-right", 56, y + 3, 16, sideFg);
    else if (kind === "r") rLogo(root, 62, y + 6, color);
    else if (kind === "info") icon(root, "info", 59, y + 3, 16, color, 14);
    else quartoLogo(root, 61, y + 6, color);
    // The sample has problems (`re` isn't imported): its name is in the error color, with their count
    const problems = name === SAMPLE_FILE;
    label(root, 78, y, SIDEBAR - 40, 22, name, { color: problems ? errorFg : selected ? c("list.inactiveSelectionForeground", "sideBar.foreground") : sideFg });
    if (problems) problemCount(root, 194, y, errorFg);
  });
  for (const [i, name] of ["OUTLINE", "TIMELINE"].entries()) {
    const y = 734 + i * 22;
    box(root, 48, y, SIDEBAR - 1, 22, { background: sectionBg, borderTop: `1px solid ${sectionBorder ?? border}` });
    icon(root, "chevron-right", 50, y + 3, 16, sectionFg);
    label(root, 68, y, 100, 22, name, { fontSize: "11px", fontWeight: "700", color: sectionFg });
  }

  // ---- Editor -------------------------------------------------------------
  const tabsBg = c("editorGroupHeader.tabsBackground", "editor.background");
  // The tab strip has a border on top; the tab starts below it, with the accent line inside it
  box(root, L, 66, W, 36, { background: tabsBg, borderTop: colors["editorGroupHeader.tabsBorder"] ? `1px solid ${colors["editorGroupHeader.tabsBorder"]}` : "" });
  // As wide as Positron makes it with the number of problems after the name (a 1 is narrower than a 2)
  const countW = SAMPLE_PROBLEMS.count === 1 ? 10.8 : 12.4;
  const tab = box(root, L, 67, 139.8 + countW, 35, {
    background: c("tab.activeBackground", "editor.background"),
    borderRight: colors["tab.border"] ? `1px solid ${colors["tab.border"]}` : "",
  });
  if (colors["tab.activeBorder"]) tab.style.borderBottom = `1px solid ${colors["tab.activeBorder"]}`;
  if (colors["tab.activeBorderTop"]) box(root, L, 67, 138.8 + countW, 1, { background: c("tab.activeBorderTop") });
  quartoLogo(root, 233, 79.5, c("terminal.ansiBlue", "#519aba"));
  label(root, 250, 66, 79, 36, SAMPLE_FILE, { color: errorFg });
  problemCount(root, 334, 73.5, errorFg);
  icon(root, "close", 332.8 + countW, 74.5, 20, c("tab.activeForeground", "foreground"), 14);

  const editorBg = c("editor.background");
  // The editor's toolbar has the active tab's color
  box(root, L, 102, W, 28, { background: c("tab.activeBackground", "editor.background"), borderBottom: `1px solid ${border}` });
  // A Quarto document's: run all, Preview, the Assistant, Render on Save, save; on the right, insert, publish, split, open in a window, more
  icon(root, "run-all", 227, 103.5, 24, iconColor);
  label(root, 257, 108.5, 45, 14, "Preview", { fontSize: "12px" });
  icon(root, "triangle-down", 306.5, 103.5, 14, iconColor, 10, { top: "108.5px" });
  icon(root, "copilot", 323.7, 103.5, 24, iconColor);
  box(root, 351.7, 107.5, 1, 16, { background: c("positronActionBar.separator", border) });
  box(root, 359.7, 106.5, 18, 18, { border: `1px solid ${c("checkbox.border", "foreground")}`, borderRadius: "3px", background: c("checkbox.background", "editor.background") });
  label(root, 383.7, 108.5, 90, 14, "Render on Save", { fontSize: "12px" });
  box(root, 479, 107.5, 1, 16, { background: c("positronActionBar.separator", border) });
  icon(root, "save", 484, 103.5, 24, iconColor, 16, { opacity: "0.5" });
  for (const [x, name] of [[761, "insert"], [789, "cloud-upload"], [815, "split-horizontal"], [841, "link-external"]] as const) icon(root, name, x, 103.5, 24, iconColor);
  icon(root, "ellipsis", 867, 103.5, 24, iconColor, 16, { opacity: "0.5" });

  const crumbFg = c("breadcrumb.foreground", "descriptionForeground");
  box(root, L, 130, W, 22, { background: c("breadcrumb.background", "editor.background") });
  quartoLogo(root, 239, 136, c("terminal.ansiBlue", "#519aba"));
  label(root, 256, 130, 79, 22, SAMPLE_FILE, { color: crumbFg });
  // The outline: the heading, the chunk (by its label), and the name defined where the cursor is
  const crumbs: [number, string, string, string, number][] = [
    [351.8, "symbol-constant", "symbolIcon.constantForeground", "Cars with good mileage", 143],
    [528.9, "symbol-function", "symbolIcon.functionForeground", "fig-mpg", 49],
    [612.5, "symbol-variable", "symbolIcon.variableForeground", "fast", 23],
  ];
  if (state === "current-line") {
    // Line 4 isn't in the heading or a chunk: Positron shows an ellipsis
    icon(root, "chevron-right", 334.8, 133, 16, crumbFg);
    label(root, 350.8, 131.9, 11, 18.2, "…", { fontSize: "13px", color: crumbFg });
  }
  for (const [x, name, key, text, w] of state === "current-line" ? [] : crumbs) {
    icon(root, "chevron-right", x - 17, 133, 16, crumbFg);
    icon(root, name, x, 133, 16, c(key, crumbFg));
    label(root, x + 18, 130, w, 22, text, { color: crumbFg });
  }

  codeEditor(root, theme, c, { x: L, y: 153, width: W, height: POSITRON_PANEL_TOP - 153, gutter: 66, state });
  // The error's mark in the overview ruler, on the scrollbar's right (measured: 9.09 points per line)
  box(root, 895.5, 153 + SAMPLE_PROBLEMS.line * 9.09, 4.5, 9, { background: c("editorOverviewRuler.errorForeground", "editorError.foreground") });

  // ---- Panel: Console -----------------------------------------------------
  // Positron's panel has the side bars' color; the console inside it its own
  const P = POSITRON_PANEL_TOP;
  const panelBg = c("sideBar.background", "panel.background", "editor.background");
  box(root, L, P, W, 778 - P, { background: panelBg, borderTop: `1px solid ${c("panel.border", border)}` });
  // With the narrow Explorer, there's room for all of the panel's tabs
  const titles = ["CONSOLE", "TERMINAL", "PROBLEMS", "OUTPUT", "PORTS"];
  // PROBLEMS has a badge with the count, which moves the tabs after it over
  const titleX = [366, 443.3, 522.9, 624.9, 694.9].map((x) => x + DX);
  const titleW = [57.3, 59.6, 63.8, 50, 41];
  titles.forEach((title, i) => {
    label(root, titleX[i], P + 2.5, titleW[i], 31, title, {
      fontSize: "11px",
      textAlign: "center",
      color: i === 0 ? c("panelTitle.activeForeground", "foreground") : c("panelTitle.inactiveForeground", "descriptionForeground"),
    });
  });
  // As wide as the label (measured)
  // On a half point, like in Positron: Chrome rounds a box's position, but not a transform
  box(root, titleX[0], P + 28, titleW[0], 1, { background: c("panelTitle.activeBorder", "focusBorder"), transform: "translateY(0.5px)" });
  box(root, 458.7, P + 10, 16.2, 16, { background: c("activityBarBadge.background", "badge.background"), color: c("activityBarBadge.foreground", "badge.foreground"), borderRadius: "10px", font: `10px/16px ${UI_FONT}`, textAlign: "center" }, String(SAMPLE_PROBLEMS.count));
  icon(root, "ellipsis", 618.9, P + 8, 20, iconColor);
  icon(root, "add", 710, P + 7.5, 22, iconColor);
  icon(root, "chevron-down", 729, P + 7.5, 16, iconColor, 14, { height: "22px" });
  icon(root, "ellipsis", 749, P + 7.5, 22, iconColor);
  box(root, 779, P + 10.5, 1, 16, { background: c("positronActionBar.separator", border) });
  // Positron's close and restore icons are smaller than the others
  for (const [i, name] of ["chrome-minimize", "close", "multiple-windows", "chrome-maximize"].entries()) icon(root, name, 788 + i * 26, P + 7, 22, iconColor, name === "close" ? 13 : name === "multiple-windows" ? 12 : 16);

  const consoleBg = c("positronConsole.background", "panel.background");
  const consoleFg = c("positronConsole.foreground", "terminal.foreground", "foreground");
  box(root, L, P + 35, W, 743 - P, { background: consoleBg });
  icon(root, "folder", 356 + DX, P + 40.5, 16, iconColor, 14);
  label(root, 376 + DX, P + 39.9, 225, 18.2, "/private/tmp/previews-positron/work", { fontSize: "13px" });
  // The resource monitor: memory use over time, and now
  box(root, 503, P + 40, 152, 18, { border: `1px solid ${border}`, borderRadius: "3px", background: `linear-gradient(to top, ${alpha(c("focusBorder", "progressBar.background"), 0.2)} 0 10%, transparent 10%)` });
  label(root, 661, P + 39.9, 46, 18.2, "93.5MB", { fontSize: "10px", color: muted });
  for (const [x, name] of [[720, "refresh"], [751, "trash"], [775, "info"], [806, "whole-word"], [837, "go-to-file"], [868, "clear-all"]] as const) {
    icon(root, name, x, P + 37, 24, iconColor);
  }
  box(root, 744.5, P + 42, 1, 14, { background: c("positronActionBar.separator", border) });
  box(root, 830.5, P + 42, 1, 14, { background: c("positronActionBar.separator", border) });

  // The console's output, scrolled to the bottom: the last lines, with the
  // failing command, its error, and the prompt; a scrollbar on the right
  const output = box(root, L, P + 63, W, 778 - P - 63, { overflow: "hidden" });
  // Positions are those of the console's full output, moved up so that the
  // prompt (just below the error) is on the console's last line
  const shift = 778 - 28 - 602;
  const Y = (y: number) => y + shift - (P + 63);
  const consoleLine = (y: number, parts: Node[]) => {
    const row = box(output, 358 + DX - L, Y(y), W - 24, LINE, { font: `12px/${LINE}px ${CODE_FONT}`, whiteSpace: "pre", color: consoleFg });
    row.append(...parts);
    return row;
  };
  const prompt = () => el("span", {}, "> ");
  consoleLine(451, [prompt(), ...tokenSpans(theme, POSITRON_CONSOLE[0], consoleFg)]);
  consoleLine(469, [prompt(), ...tokenSpans(theme, POSITRON_CONSOLE[1], consoleFg)]);
  consoleLine(487, [el("span", {}, CONSOLE_OUTPUT[0])]);
  consoleLine(505, [el("span", {}, CONSOLE_OUTPUT[1])]);
  consoleLine(523, [prompt(), ...tokenSpans(theme, POSITRON_CONSOLE[2], consoleFg)]);
  // R's error, formatted by rlang/cli: the error color at 10% behind it
  // As in Positron's CSS: the block is the console's red at 10% (5% in light
  // themes), and the bar on its left the same red at 75%
  const consoleRed = c("positronConsole.ansiRed", "terminal.ansiRed", "positronConsole.errorForeground");
  const errorBlock = box(output, 0, Y(541), W - 14, 61, {
    background: colors["positronConsole.errorBackground"] ?? alpha(consoleRed, dark ? 0.1 : 0.05),
    borderLeft: `4px solid ${alpha(consoleRed, 0.75)}`,
  });
  errorBlock.dataset.keys = (consoleRed as unknown as KeyedColor).key ?? "";
  const yellow = c("terminal.ansiYellow", consoleFg);
  consoleLine(545, [el("span", { fontWeight: "700", color: yellow }, "Error"), el("span", { fontWeight: "700" }, ":")]);
  consoleLine(563, [el("span", { color: yellow }, "!"), el("span", {}, ' could not find function "describe"')]);
  const link = c("textLink.foreground", "focusBorder");
  for (const [x, text] of [[364 + DX, "Fix"], [417.7 + DX, "Explain"]] as const) {
    icon(output, "sparkle", x - 2 - L, Y(581), 15, link, 11);
    label(output, x + 12 - L, Y(582), text.length * CHAR + 2, 15, text, { font: `12px ${CODE_FONT}`, color: link, textDecoration: "underline" });
  }
  consoleLine(602, [prompt()]);
  // The scrollbar: its slider, at the bottom
  box(root, 886, 703, 14, 75, { background: c("scrollbarSlider.background") });

  // ---- Secondary side bar: Session ----------------------------------------
  const auxBg = c("sideBar.background", "editor.background");
  box(root, 900, 66, 300, 712, { background: auxBg, borderLeft: `1px solid ${c("sideBar.border", border)}` });
  label(root, 919, 68, 52, 31, "SESSION", { fontSize: "11px", textAlign: "center", color: c("panelTitle.activeForeground", "foreground") });
  box(root, 919, 94, 51.6, 1, { background: c("panelTitle.activeBorder", "focusBorder") });
  label(root, 990.6, 68, 33, 31, "HELP", { fontSize: "11px", textAlign: "center", color: c("panelTitle.inactiveForeground", "descriptionForeground") });
  icon(root, "ellipsis", 1035.8, 73.5, 20, iconColor);
  icon(root, "ellipsis", 1102, 72.5, 22, iconColor);
  box(root, 1132.5, 76, 1, 16, { background: c("positronActionBar.separator", border) });
  icon(root, "screen-full", 1140, 72.5, 22, iconColor);
  icon(root, "close", 1166, 72.5, 22, iconColor, 13);

  const section = (y: number, title: string) => {
    box(root, 901, y, 299, 22, { background: sectionBg, borderTop: y > 101 ? `1px solid ${sectionBorder ?? border}` : "" });
    icon(root, "chevron-down", 903, y + 3, 16, sectionFg);
    label(root, 921, y, 120, 22, title, { fontSize: "11px", fontWeight: "700", color: sectionFg });
  };
  // The Variables and Plots panes have the editor's background
  const paneBg = c("positronVariables.background", "editor.background");
  box(root, 901, 123, 299, 316.5, { background: paneBg });
  box(root, 901, 461.5, 299, 316.5, { background: c("positronPlots.background", "editor.background") });
  section(101, "VARIABLES");
  box(root, 901, 123, 299, 28, { borderBottom: `1px solid ${border}` });
  icon(root, "list-tree", 909.4, 125, 24, iconColor);
  icon(root, "triangle-down", 931, 129.5, 14, iconColor, 10);
  icon(root, "arrow-swap", 945.4, 125, 24, iconColor, 16, { transform: "rotate(90deg)" });
  icon(root, "triangle-down", 967, 129.5, 14, iconColor, 10);
  box(root, 1012, 133, 45, 8, { border: `1px solid ${border}`, background: `linear-gradient(to right, ${c("progressBar.background", "focusBorder")} 0 8%, transparent 8%)` });
  label(root, 1060, 129, 50, 14, "2.14GB", { fontSize: "11px", color: muted, textAlign: "right" });
  icon(root, "triangle-down", 1111, 129.5, 14, iconColor, 10);
  box(root, 1133, 130, 1, 14, { background: c("positronActionBar.separator", border) });
  icon(root, "refresh", 1137, 125, 24, iconColor);
  icon(root, "trash", 1168, 125, 24, iconColor);
  box(root, 901, 151, 299, 28, { borderBottom: `1px solid ${border}` });
  icon(root, "table", 909, 153, 24, iconColor);
  const filter = box(root, 1044, 154, 148, 22, { background: c("input.background"), border: `1px solid ${c("input.border", border)}`, borderRadius: "3px" });
  filter.append(el("span", { position: "absolute", left: "8px", top: "2px", fontSize: "13px", color: c("input.placeholderForeground", "descriptionForeground") }, "Filter"));
  // A variable group's header: the pane's color, lighter in dark themes and darker in light ones
  box(root, 901, 179, 299, 26, { background: colors["positronVariables.headerBackground"] ?? shade(paneBg, dark ? 0.2 : -0.05) });
  icon(root, "chevron-down", 906, 184, 16, sectionFg);
  label(root, 927, 182.9, 40, 18.2, "DATA", { fontSize: "11px", fontWeight: "700", color: sectionFg });
  const rowBorder = alpha(fg, 0.13);
  box(root, 901, 205, 299, 26, { borderTop: `0.5px solid ${rowBorder}`, borderBottom: `0.5px solid ${rowBorder}` });
  icon(root, "chevron-right", 906, 210, 16, fg);
  label(root, 927, 208.9, 100, 18.2, "cars");
  box(root, 1031, 205, 1, 26, { background: rowBorder });
  label(root, 1039, 208.9, 115, 18.2, "[32 rows x 11 columns] <data.frame>", { color: fg });
  icon(root, "table", 1159, 205, 26, iconColor, 16, { opacity: "0.75" });

  section(439.5, "PLOTS");
  box(root, 901, 461.5, 299, 28, { borderBottom: `1px solid ${border}` });
  icon(root, "arrow-left", 915, 463, 24, iconColor, 16, { opacity: "0.5" });
  icon(root, "arrow-right", 939, 463, 24, iconColor, 16, { opacity: "0.5" });
  icon(root, "link-external", 1122.9, 463, 24, iconColor);
  box(root, 1164, 468, 1, 14, { background: c("positronActionBar.separator", border) });
  icon(root, "triangle-down", 1146, 467.5, 14, iconColor, 10);
  icon(root, "trash", 1168, 463, 24, iconColor, 16, { opacity: "0.5" });
  icon(root, "graph", 1018.5, 569.9, 64, iconColor, 64, { opacity: "0.5" });
  label(root, 905, 645.9, 291, 18.2, "Plots created in your session appear here.", { textAlign: "center", color: muted });
  const docs = box(root, 964.9, 680.1, 171.2, 25, { border: `1px solid ${border}`, borderRadius: "3px" });
  docs.append(el("span", { position: "absolute", left: "34px", top: "3px", color: fg }, "View Documentation"));
  icon(root, "link-external", 977.9, 685.6, 14, fg, 14);

  // ---- Status bar ---------------------------------------------------------
  const statusFg = c("statusBar.foreground", "foreground");
  box(root, 0, 778, 1200, 22, { background: c("statusBar.background"), borderTop: colors["statusBar.border"] ? `1px solid ${colors["statusBar.border"]}` : "" });
  icon(root, "remote", 10, 781, 16, statusFg);
  icon(root, "error", 42, 781, 16, statusFg);
  label(root, 61.5, 778.5, 12, 22, String(SAMPLE_PROBLEMS.count), { fontSize: "12px", color: statusFg });
  icon(root, "warning", 72.3, 781, 16, statusFg);
  label(root, 92, 778.5, 12, 22, "0", { fontSize: "12px", color: statusFg });
  icon(root, "debug-alt-small", 115.3, 781, 16, statusFg);
  label(root, 142.3, 778, 94, 22, "Quarto: 1.11.9", { fontSize: "12px", color: statusFg });
  const position =
    state === "current-line" ? `Ln ${SAMPLE_CURRENT_LINE + 1}, Col 1` : `Ln ${SAMPLE_SELECTION.line + 1}, Col ${SAMPLE_SELECTION.to + 1} (${SAMPLE_SELECTION.to - SAMPLE_SELECTION.from} selected)`;
  for (const [x, w, text] of [[state === "current-line" ? 853.6 : 774.2, state === "current-line" ? 72 : 151, position], [930.9, 66, "Spaces: 2"], [1002.8, 47, "UTF-8"], [1055.4, 24, "LF"], [1085.1, 43, "Quarto"]] as const) {
    label(root, x, 778, w, 22, text, { fontSize: "12px", color: statusFg });
  }
  icon(root, "edit-sparkle", 1142, 781, 16, statusFg);
  icon(root, "bell", 1174, 781, 16, statusFg);

  return root;
}

/** The editor with the sample: gutter, code, selection, cursor, and guides */
function codeEditor(
  root: HTMLElement,
  theme: ColorTheme,
  c: (...keys: string[]) => string,
  { x, y, width, height, gutter, state }: { x: number; y: number; width: number; height: number; gutter: number; state: PositronState },
) {
  const colors = theme.colors;
  const editor = box(root, x, y, width, height, { background: c("editor.background"), overflow: "hidden", font: `12px/${LINE}px ${CODE_FONT}`, color: c("editor.foreground") });
  box(editor, 0, 0, gutter, height, { background: c("editorGutter.background", "editor.background") });
  const codeX = gutter;
  // In the current-line state, an empty "selection": just the cursor, at the start of the empty line
  const sel = state === "current-line" ? { line: SAMPLE_CURRENT_LINE, from: 0, to: 0 } : SAMPLE_SELECTION;
  // Monaco doesn't highlight the cursor line while there's a selection, nor
  // words under the cursor in a Quarto document; it does highlight the other
  // occurrences of the selection
  const words = SAMPLE_LINES[sel.line].slice(sel.from, sel.to);
  const depth = { value: 0 };
  // The Quarto extension's backgrounds of code cells, darker for the cell options (`#|`), whose text it dims
  const cells = cellRows();
  const dark = theme.type !== "light";
  POSITRON_SAMPLE.forEach((line, i) => {
    const top = i * LINE;
    if (top > height) return;
    box(editor, 0, top, gutter - 26, LINE, {
      textAlign: "right",
      color: i === sel.line ? c("editorLineNumber.activeForeground", "editorLineNumber.foreground") : c("editorLineNumber.foreground"),
    }, String(i + 1));
    const text = SAMPLE_LINES[i];
    // The current line, where nothing is selected: highlighted under everything else
    if (state === "current-line" && i === sel.line) {
      const border = colors["editor.lineHighlightBorder"];
      box(editor, codeX, top, width - codeX, LINE, { background: c("editor.lineHighlightBackground"), border: border ? `2px solid ${border}` : "" });
    }
    const option = cells.has(i) && text.startsWith("#|");
    if (option) box(editor, codeX, top, width - codeX, LINE, { background: dark ? "rgba(0, 0, 0, 0.2)" : "rgba(0, 0, 0, 0.07)" });
    // Indent guides, two spaces each
    const indent = text.match(/^ */)![0].length;
    for (let level = 0; level * 2 < indent; level++) {
      box(editor, codeX + level * 2 * CHAR, top, 1, LINE, { background: c("editorIndentGuide.background1", "editorIndentGuide.background") });
    }
    // In Monaco's order: the selection, then the cell's background over it, then the other occurrences
    if (i === sel.line && sel.to > sel.from) {
      box(editor, codeX + sel.from * CHAR, top, (sel.to - sel.from) * CHAR, LINE, { background: c("editor.selectionBackground"), borderRadius: "3px" });
    }
    if (cells.has(i)) box(editor, codeX, top, width - codeX, LINE, { background: dark ? "rgba(64, 64, 64, 0.4)" : "rgba(225, 225, 225, 0.4)" });
    // Other occurrences of the selected text
    for (let from = words ? text.indexOf(words) : -1; from >= 0; from = text.indexOf(words, from + 1)) {
      if (!(i === sel.line && from === sel.from)) {
        box(editor, codeX + from * CHAR, top, words.length * CHAR, LINE, { background: c("editor.selectionHighlightBackground") });
      }
    }
    const row = box(editor, codeX, top, width - codeX, LINE, { whiteSpace: "pre", opacity: option ? "0.75" : "" });
    row.append(...tokenSpans(theme, line, c("editor.foreground"), depth, c));
    // The error's squiggle, VS Code's wave in the error color
    if (i === SAMPLE_PROBLEMS.line) {
      const p = SAMPLE_PROBLEMS;
      const error = c("editorError.foreground", "errorForeground");
      // Only the wave, at the line's bottom: pointing at the letters is pointing at the name
      const wave = box(editor, codeX + p.from * CHAR, top + LINE - 3, (p.to - p.from) * CHAR, 3, { background: `${squiggle(error)} repeat-x left top` });
      // Its color is in an image, so say which key it is, for the theme editor
      wave.dataset.keys = (error as unknown as KeyedColor).key ?? "";
    }
    if (i === sel.line) box(editor, codeX + sel.to * CHAR, top, 2, LINE, { background: c("editorCursor.foreground", "editor.foreground") });
  });
  // The empty line after the last newline
  box(editor, 0, POSITRON_SAMPLE.length * LINE, gutter - 26, LINE, { textAlign: "right", color: c("editorLineNumber.foreground") }, String(POSITRON_SAMPLE.length + 1));
}

/** VS Code's squiggle: a 6 × 3 wave, in a color */
function squiggle(color: string): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 6 3' height='3' width='6'><g fill='${String(color)}'><polygon points='5.5,0 2.5,3 1.1,3 4.1,0'/><polygon points='4,0 6,2 6,0.6 5.4,0'/><polygon points='0,2 1,3 2.4,3 0,0.6'/></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** The lines of code cells, fences included */
function cellRows(): Set<number> {
  const rows = new Set<number>();
  let inCell = false;
  SAMPLE_LINES.forEach((line, i) => {
    if (/^```\{/.test(line)) inCell = true;
    if (inCell) rows.add(i);
    if (line === "```") inCell = false;
  });
  return rows;
}

/** Spans for tokens in the theme's colors; with `depth`, brackets get their pair colors like in Monaco */
function tokenSpans(theme: ColorTheme, tokens: PositronToken[], fallback: string, depth?: { value: number }, c?: (...keys: string[]) => string): HTMLElement[] {
  const spans: HTMLElement[] = [];
  for (const token of tokens) {
    const style = (token.semantic && semanticStyle(theme, token.semantic)) || resolveStyle(theme, token.scopes);
    const base: Style = { color: style.foreground ?? fallback };
    if (style.fontStyle?.includes("italic")) base.fontStyle = "italic";
    if (style.fontStyle?.includes("bold")) base.fontWeight = "bold";
    // Monaco underlines the links it detects, like the sample's URL
    if (style.fontStyle?.includes("underline") || /^https?:\/\//.test(token.text)) base.textDecoration = "underline";
    // The token's Ace type, and for brackets their level, so the theme editor can tell what was clicked
    const span = (text: string, style: Style, level?: number) => {
      const node = el("span", style, text);
      node.dataset.ace = aceTypeForScopes(token.scopes);
      // For the theme editor, which finds the type in the edited theme
      node.dataset.scopes = token.scopes.join(" ");
      if (token.semantic) node.dataset.semantic = token.semantic;
      if (level !== undefined) node.dataset.bracket = String((level % 6) + 1);
      return node;
    };
    if (depth && c && /[()[\]{}]/.test(token.text) && pairColored(token.scopes)) {
      for (const ch of token.text) {
        if (OPEN.includes(ch)) spans.push(span(ch, { ...base, color: bracketColor(c, depth.value) }, depth.value++));
        else if (CLOSE.includes(ch)) spans.push(span(ch, { ...base, color: bracketColor(c, --depth.value) }, depth.value));
        else spans.push(span(ch, base));
      }
    } else {
      spans.push(span(token.text, base));
    }
  }
  return spans;
}

/**
 * A semantic token's style from the theme's semanticTokenColors, like VS Code
 * resolves it: the type with its modifiers ("class.defaultLibrary"), else the
 * bare type ("class"); undefined if the theme has neither
 */
function semanticStyle(theme: ColorTheme, type: string): { foreground?: string; fontStyle?: string } | undefined {
  const rules = (theme.semanticTokenColors ?? {}) as Record<string, string | { foreground?: string; fontStyle?: string }>;
  for (const key of [type, type.split(".")[0]]) {
    const rule = rules[key];
    if (rule) return typeof rule === "string" ? { foreground: rule } : rule;
  }
  return undefined;
}

/**
 * Whether Monaco colors this token's brackets by pair: in the sample's R,
 * Python, and `{ojs}` cells (since Positron 2027.01), not in its Markdown or
 * YAML, and not in strings and comments
 */
const pairColored = (scopes: string[]) =>
  scopes.some((s) => /^meta\.embedded\.block\.(r|python|javascript)$/.test(s)) && !scopes.some((s) => /^(string|comment)\b/.test(s));

const bracketColor = (c: (...keys: string[]) => string, level: number) => c(`editorBracketHighlight.foreground${(level % 6) + 1}`, "editor.foreground");

/** Lighten (f > 0) or darken (f < 0) a #rrggbb color, like VS Code's Color.lighten/darken: by a fraction of its HSL lightness */
function shade(color: string, f: number): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(String(color).slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const l2 = Math.min(1, Math.max(0, l + l * f));
  const c2 = (1 - Math.abs(2 * l2 - 1)) * s;
  const x = c2 * (1 - Math.abs(((h % 6) + 6) % 2 - 1));
  const m = l2 - c2 / 2;
  const sector = Math.floor((((h % 6) + 6) % 6));
  const [r1, g1, b1] = [[c2, x, 0], [x, c2, 0], [0, c2, x], [0, x, c2], [x, 0, c2], [c2, 0, x]][sector];
  return "#" + [r1, g1, b1].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("");
}

/** #rrggbb with an alpha */
function alpha(color: string, a: number): string {
  const hex = color.match(/^#([0-9a-f]{6})/i)?.[1];
  return hex ? `#${hex}${Math.round(a * 255).toString(16).padStart(2, "0")}` : color;
}

/** The number of problems in a file, after its name in a tab or the Explorer */
function problemCount(parent: HTMLElement, x: number, y: number, color: string) {
  label(parent, x, y, 10, 22, String(SAMPLE_PROBLEMS.count), { font: `600 11.7px/22px ${UI_FONT}`, color, opacity: "0.7" });
}

/** Seti's R file icon, as a small "R" mark */
function rLogo(parent: HTMLElement, x: number, y: number, color: string) {
  box(parent, x, y, 13, 10, { border: `1.5px solid ${color}`, borderRadius: "50%", transform: "scaleY(0.8)" });
  box(parent, x + 3, y - 1, 10, 12, { color, font: `700 10px/12px ${UI_FONT}`, textAlign: "center" }, "R");
}

/** Seti's Quarto icon, as a small quartered circle */
function quartoLogo(parent: HTMLElement, x: number, y: number, color: string) {
  box(parent, x, y, 10, 10, { borderRadius: "50%", background: `conic-gradient(${color} 0 90deg, transparent 90deg 100deg, ${color} 100deg 190deg, transparent 190deg 200deg, ${color} 200deg 280deg, transparent 280deg 290deg, ${color} 290deg)` });
}
