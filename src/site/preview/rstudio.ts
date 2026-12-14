// A mock-up of RStudio's window at 1200 × 800 points, styled by the original
// .rstheme file. It mirrors RStudio's element tree and class names (as
// measured from the real RStudio, see scripts/previews/), so the theme's own
// CSS applies to it like in RStudio: Ace's classes for the editor and console,
// and for themes such as rsthemes, RStudio's classes for panes, tabs, and
// toolbars. The base styles below are RStudio's default light and dark
// palettes, which apply where a theme doesn't style the UI itself.

import { CONSOLE_COMMANDS, CONSOLE_OUTPUT, RSTUDIO_SAMPLE, SAMPLE_FILE, SAMPLE_LINES, SAMPLE_SELECTION, SAMPLE_SOURCE } from "../../core/sample.ts";
import ICONS from "./rstudio-icons.json" with { type: "json" };

/** Where the website serves RStudio's icons (see scripts/build.js) */
export const ICON_URL = "/assets/rstudio-icons/";

export const RSTUDIO_WIDTH = 1200;
export const RSTUDIO_HEIGHT = 800;
/** Top of the splitter between the editor and the console (it's 7 high): as low as RStudio lets it go, which leaves room for 6 lines of console */
export const RSTUDIO_SPLIT = 623;

const DEFAULT_LINE = 17; // Ace's line height for 12px Monaco
// Some themes change them (set per document): the editor's and the console input's
let LINE = DEFAULT_LINE;
let CONSOLE_LINE = DEFAULT_LINE;

/** Ace's line height (it measures it) when a theme forces one on the editor with this id. */
function aceLineHeight(css: string, id: string): number {
  const target = new RegExp(`(\\.ace_editor|#${id})(?![-\\w])`);
  for (const [, selector, body] of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    if (!target.test(selector)) continue;
    const m = /line-height\s*:\s*([\d.]+)(px)?\s*!important/.exec(body);
    if (m) return Math.round(m[2] ? Number(m[1]) : Number(m[1]) * 12);
  }
  return DEFAULT_LINE;
}
const CHAR = 7.2;
const CODE_X = 60.4; // left edge of the code in the source editor

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Node {
  tag?: string;
  id?: string;
  cls?: string;
  rect?: Rect;
  style?: string;
  text?: string;
  html?: string;
  attrs?: string;
  children?: Node[];
  /** HTML added after the children, positioned like them (icons) */
  extra?: string;
}

const escape = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);
const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

/** Render nodes; rects are in window coordinates, made relative to the parent's */
function render(nodes: Node[], parent: Rect = r(0, 0, 0, 0)): string {
  return nodes
    .map((n) => {
      const tag = n.tag ?? "div";
      const pos = n.rect ? `position:absolute;left:${round(n.rect.x - parent.x)}px;top:${round(n.rect.y - parent.y)}px;width:${round(n.rect.w)}px;height:${round(n.rect.h)}px;` : "";
      const style = pos + (n.style ?? "");
      // A pane frame's border is around its content, which is positioned inside it
      const inside = n.rect && n.cls?.includes("rs-frame-border") ? r(n.rect.x + 1, n.rect.y + 1, n.rect.w - 2, n.rect.h - 2) : n.rect;
      let inner = (n.text !== undefined ? escape(n.text) : "") + (n.html ?? "") + render(n.children ?? [], inside ?? parent) + (n.extra ?? "");
      // Only table cells can hold elements in a table; the table itself is their positioned parent
      if (tag === "table" && !n.html) inner = `<tbody><tr><td style="padding:0">${inner}</td></tr></tbody>`;
      return `<${tag}${n.id ? ` id="${n.id}"` : ""}${n.cls ? ` class="${n.cls}"` : ""}${style ? ` style="${style}"` : ""}${n.attrs ? " " + n.attrs : ""}>${inner}</${tag}>`;
    })
    .join("");
}
const round = (v: number) => Math.round(v * 10) / 10;

/** Fill the parent down to its bottom, whatever the top (inline, after the position) */
const FILL = "height:auto;bottom:0;";

/** GWT's offscreen measuring elements, which count for themes' :nth-child() selectors */
const measure = (x: number, y: number): Node => ({ rect: r(x, y - 127, 120, 64), style: "visibility:hidden", attrs: 'aria-hidden="true"' });

// ---- Building blocks ----------------------------------------------------------

/**
 * A tab, with RStudio's markup (measured from it, see scripts/previews/):
 * tables of cells for the file icon, the label, the hidden "modified" mark,
 * and the close button. Sizes are in the base styles, so themes can change
 * them like in RStudio (Elm makes tabs 40px high and hides close buttons).
 */
function tab(label: string, selected: boolean, id?: string, closable = false, focused = false): string {
  const file = /\.(R|qmd)$/.test(label);
  const hidden = `<td align="left" style="display:none"><div style="display:none"></div></td>`;
  const cells = [
    file ? `<td align="left" class="rs-tab-file"><img alt="R Script" width="16" height="16" style="${tabIcons.file ?? ""}" draggable="false"></td>` : "",
    `<td align="left"><div class="gwt-Label">${escape(label)}</div></td>`,
    file ? `<td align="left"><div style="display:none">*</div></td>` : "",
    closable ? `<td align="left" class="${file ? "rs-tab-close-doc" : "rs-tab-close"}"><img alt="Close" width="9" height="9" style="${tabIcons.close ?? ""}"></td>` : "",
  ].join("");
  return (
    `<div${id ? ` id="${id}"` : ""} class="gwt-TabLayoutPanelTab${selected ? " gwt-TabLayoutPanelTab-selected" : ""}${focused ? " rs-focused-tab" : ""}" role="tab" aria-selected="${selected}" style="position:relative;flex:none">` +
    `<div class="gwt-TabLayoutPanelTabInner">` +
    `<table role="presentation" cellspacing="0" cellpadding="0"><tbody><tr>${hidden}<td align="left">` +
    `<table class="rstheme_tabLayoutCenter" role="presentation" cellspacing="0" cellpadding="0" style="position:relative;margin-left:-1px"><tbody><tr>${cells}</tr></tbody></table>` +
    `</td>${hidden}</tr></tbody></table></div></div>`
  );
}

/** A tab strip, the first tab selected */
function tabStrip(x: number, y: number, w: number, tabs: [string, string?, boolean?][], focused = false): Node {
  return {
    rect: r(x, y + 1, w, 23),
    children: [{ cls: "gwt-TabLayoutPanelTabs", rect: r(x, y, w, 24), style: "display:flex;align-items:flex-start", html: tabs.map(([label, id, closable], i) => tab(label, i === 0, id, closable, focused && i === 0)).join("") }],
  };
}

function toolbar(x: number, y: number, w: number, h: number, items: Node[], extra = ""): Node {
  return { cls: `rstheme_toolbarWrapper${extra}`, rect: r(x, y, w, h), children: items };
}

/**
 * A toolbar button. RStudio's icon for it is drawn on top (see icons()); the
 * label starts where RStudio's does: 22px in after an icon, 2px without one.
 */
function button(x: number, y: number, label?: string, options: { icon?: string; menu?: boolean; w?: number; dim?: boolean; offset?: number } = {}): Node {
  const hasIcon = options.icon !== "none";
  const offset = options.offset ?? (hasIcon ? 22 : 2);
  const children: Node[] = [];
  if (hasIcon) children.push({ cls: `rs-icon rs-icon-${options.icon ?? "doc"}`, rect: r(x + 2, y + 3, 16, 16) });
  if (label) children.push({ rect: r(x + offset, y + 4, 200, 13), text: label, style: "line-height:13px;white-space:nowrap;width:max-content" });
  // Not dimmed here: the measured opacity of the icon in it already is
  return { tag: "button", rect: r(x, y, options.w ?? 20, 21), children };
}

/** A pane: RStudio's .windowframe and its nesting, with the tab strip and content */
function pane(id: string, frame: Rect, tabs: Node, content: Node[], options: { panelClass?: string; minMax?: string; extraLevel?: boolean } = {}): Node {
  const { x, y, w, h } = frame;
  const inner = r(x + 1, y + 1, w - 2, h - 2);
  const panel: Node = {
    cls: options.panelClass ?? "gwt-TabLayoutPanel gwt-TabLayoutPanel-Workbench",
    rect: inner,
    // The content fills the pane down to its bottom, so where a theme moves it
    // down (Elm's taller tabs), it gets shorter, like in RStudio
    children: [
      measure(inner.x, inner.y),
      tabs,
      {
        rect: r(inner.x, y + 24, inner.w, h - 25),
        style: FILL,
        children: [{ cls: "gwt-TabLayoutPanelContentContainer", rect: r(inner.x, y + 24, inner.w, h - 25), style: FILL, children: [measure(inner.x, y + 24), { rect: r(inner.x, y + 24, inner.w, h - 25), style: FILL, children: content }] }],
      },
    ],
  };
  const wrapped: Node = options.extraLevel ? { rect: inner, children: [measure(inner.x, inner.y), { rect: inner, children: [panel] }] } : panel;
  const name = options.minMax ?? id.replace(/^rstudio_|_pane$/g, "").toLowerCase();
  return {
    id: `rstudio_${id}_pane`,
    cls: "windowframe",
    rect: frame,
    children: [
      measure(x, y),
      { rect: r(x + w - 42, y + 7, 14, 14), children: [{ cls: `rstudio_panel_min_btn_${name} rs-min`, rect: r(x + w - 42, y + 7, 14, 14) }] },
      { rect: r(x + w - 24, y + 7, 14, 14), children: [{ cls: `rstudio_panel_max_btn_${name} rs-max`, rect: r(x + w - 24, y + 7, 14, 14) }] },
      { rect: frame, children: [{ rect: frame }] },
      // The border is on the frame's last child, which themes style as such (`.windowframe > div:last-child`)
      {
        rect: frame,
        cls: "rs-frame-border",
        children: [
          { rect: inner, children: [measure(inner.x, inner.y), { rect: inner, children: [wrapped] }] },
          { rect: r(x + w - 53, y + 1, 52, 22), children: [{ cls: "rstheme_multiPodUtilityTabArea", rect: r(x + w - 53, y + 1, 52, 22) }] },
        ],
      },
    ],
  };
}

// ---- The editor and console ---------------------------------------------------

const aceClasses = (type: string) => type.split("|").at(-1)!.split(".").map((p) => "ace_" + p).join(" ");

/** The sample's lines as RStudio's Ace draws them: a span per token, with the token type's classes */
function sourceLines(): string {
  return RSTUDIO_SAMPLE.map((line, i) => {
    const html = line.map((t) => (t.ace === "text" ? escape(t.text) : `<span class="${aceClasses(t.ace)}">${escape(t.text)}</span>`)).join("");
    return `<div class="ace_line" style="height:${LINE}px;top:${i * LINE}px">${html}</div>`;
  }).join("");
}

/** Where Ace has fold arrows in the sample: front matter, headings, and chunks */
function foldWidgets(): Map<number, "start" | "end"> {
  const folds = new Map<number, "start" | "end">();
  let inFrontMatter = false;
  let inChunk = false;
  SAMPLE_LINES.forEach((line, i) => {
    if (line === "---" && (i === 0 || inFrontMatter)) {
      folds.set(i, inFrontMatter ? "end" : "start");
      inFrontMatter = !inFrontMatter;
    } else if (/^```\{/.test(line)) {
      folds.set(i, "start");
      inChunk = true;
    } else if (line === "```" && inChunk) {
      folds.set(i, "end");
      inChunk = false;
    } else if (/^#+ /.test(line) && !inChunk && !inFrontMatter) {
      folds.set(i, "start");
    }
  });
  return folds;
}

/** The lines of code chunks, fences included, which RStudio gives a background */
function chunkRows(): number[] {
  const rows: number[] = [];
  let inChunk = false;
  SAMPLE_LINES.forEach((line, i) => {
    if (/^```\{/.test(line)) inChunk = true;
    if (inChunk) rows.push(i);
    if (line === "```") inChunk = false;
  });
  return rows;
}

function editor(h: number): Node {
  const x = 9;
  const y = 101;
  const w = 635;
  const sel = SAMPLE_SELECTION;
  const line = SAMPLE_LINES[sel.line];
  const folds = foldWidgets();
  const cell = (i: number, content: string) =>
    `<div class="ace_gutter-cell" style="position:absolute;left:0;top:${i * LINE}px;width:48px;height:${LINE}px;line-height:${LINE}px;padding-right:13px;text-align:right;box-sizing:border-box">${content}</div>`;
  // Ace doesn't mark the cursor line while there's a selection
  const gutter =
    SAMPLE_LINES.map((_, i) => {
      const fold = folds.get(i);
      return cell(i, `${i + 1}${fold ? `<span class="ace_fold-widget ace_${fold} ace_open" style="position:absolute;right:1px;top:0;width:11px;height:${LINE}px"></span>` : ""}`);
    }).join("") + cell(SAMPLE_LINES.length, String(SAMPLE_LINES.length + 1));
  const marker = (cls: string, col: number, width: number, row = sel.line) =>
    `<div class="${cls}" style="position:absolute;left:${4 + col * CHAR}px;top:${row * LINE}px;width:${width * CHAR}px;height:${LINE}px"></div>`;
  // Ace marks the occurrences of a selected word: all of them, also the selected one, under the selection
  const word = line.slice(sel.from, sel.to);
  const others = SAMPLE_LINES.flatMap((text, row) => {
    const found: string[] = [];
    for (let col = text.indexOf(word); col >= 0; col = text.indexOf(word, col + 1)) found.push(marker("ace_selected-word", col, word.length, row));
    return found;
  }).join("");
  // RStudio's background for chunks, and the underline it draws under links
  const chunks = chunkRows().map((row) => `<div class="ace_foreign_line background_highlight" style="position:absolute;left:0;right:0;top:${row * LINE}px;height:${LINE}px"></div>`).join("");
  const links = RSTUDIO_SAMPLE.flatMap((tokens, row) => {
    let col = 0;
    return tokens.flatMap((t) => {
      const at = col;
      col += t.text.length;
      return t.ace === "markup.href" ? [`<div class="ace_marker" style="position:absolute;left:${4 + at * CHAR}px;top:${row * LINE - 3}px;width:${t.text.length * CHAR}px;height:${LINE + 1}px;box-sizing:border-box;border-bottom:1px solid rgb(154, 154, 186)"></div>`] : [];
    });
  }).join("");
  return {
    id: "rstudio_source_text_editor",
    cls: "ace_editor ace_hidpi ace_focus",
    rect: r(x, y, w, h),
    style: "overflow:hidden;" + FILL,
    children: [
      { cls: "ace_gutter", rect: r(x, y, 48, h), html: `<div class="ace_layer ace_gutter-layer ace_folding-enabled" style="position:absolute;inset:0">${gutter}</div>` },
      {
        cls: "ace_scroller",
        rect: r(56.4, y, 587.6, h),
        children: [
          {
            cls: "ace_content",
            rect: r(56.4, y, 587.6, h),
            html:
              `<div class="ace_layer ace_print-margin-layer" style="position:absolute;inset:0"><div class="ace_print-margin" style="position:absolute;left:${4.6 + 80 * CHAR}px;top:0;height:100%"></div></div>` +
              `<div class="ace_layer ace_marker-layer" style="position:absolute;inset:0">${others}${chunks}${links}${marker("ace_selection ace_start ace_br15", sel.from, sel.to - sel.from)}</div>` +
              `<div class="ace_layer ace_text-layer" style="position:absolute;left:4px;top:0;right:0;bottom:0">${sourceLines()}</div>` +
              `<div class="ace_layer ace_cursor-layer" style="position:absolute;inset:0"><div class="ace_cursor" style="position:absolute;left:${4 + sel.to * CHAR}px;top:${sel.line * LINE}px;width:7px;height:${LINE}px"></div></div>`,
          },
        ],
      },
    ],
  };
}

/**
 * The console's output, scrolled to the bottom like RStudio does: its top
 * lines are above the visible part. There's a scrollbar, so it's narrower.
 */
function consoleOutput(top: number): Node {
  const y0 = top + 22; // below the console's toolbar
  const h = 793 - 1 - y0;
  const lh = 17.4;
  // Where the output starts, above the visible part: the prompt is at the bottom
  const out = y0 - 73;
  const scroll = 15; // the scrollbar's width
  const w = 635 - scroll;
  // RStudio's console spans also have a GWT class, so themes' [class="ace_keyword"] rules don't apply to them
  const command = (i: number) => `<span class="rs-input ace_keyword">&gt; </span><span class="rs-input ace_keyword">${escape(CONSOLE_COMMANDS[i])}</span>\n`;
  const output = `${command(0)}${command(1)}<span>${escape(CONSOLE_OUTPUT.join("\n"))}\n</span>${command(2)}`;
  return {
    id: "rstudio_shell_widget_0",
    cls: "rstudio_shell_widget",
    rect: r(9, y0, 635, h),
    style: FILL,
    children: [
      {
        cls: "ace_editor ace_scroller rs-console",
        rect: r(9, y0, 635, h),
        style: FILL + "overflow:hidden;",
        children: [
          // Anchored to the bottom: where a theme makes the console shorter (Elm's taller tabs), its top lines go
          {
            rect: r(9, out, 635, y0 + h - out),
            style: "top:auto;bottom:0;",
            children: [
              { tag: "pre", id: "rstudio_console_output", rect: r(15, out, w - 6, 5 * lh + 1), html: output, style: `margin:0;line-height:${lh}px` },
              {
                cls: "ace_console_error",
                rect: r(9, out + 93, w, 47.2),
                children: [
                  // In the error block, positions are 2px further in than measured: its left border
                  { cls: "__error", rect: r(17.8, out + 99, 460, 34), html: `<span class="rs-error-label">Error</span> in describe(cars$hp) : could not find function "describe"`, style: `line-height:${lh}px;white-space:pre-wrap` },
                  { tag: "a", cls: "show_traceback_text rs-traceback", rect: r(533.4, out + 103.5, 80, 11.5), text: "Show Traceback" },
                  { tag: "a", cls: "rerun_text rs-traceback", rect: r(533.4, out + 113.6, 90, 11.5), text: "Rerun with Debug" },
                ],
              },
              { cls: "rs-input ace_keyword", rect: r(15, out + 163.6, 14.4, lh), text: ">", style: `line-height:${lh}px` },
              {
                id: "rstudio_console_input",
                cls: "ace_editor ace_hidpi nocolor",
                rect: r(28.4, out + 163.6, w - 20.4, CONSOLE_LINE),
                html: `<div class="ace_scroller" style="position:absolute;inset:0"><div class="ace_content" style="position:absolute;inset:0"><div class="ace_layer ace_cursor-layer ace_hidden-cursors" style="position:absolute;inset:0"><div class="ace_cursor" style="position:absolute;left:0;top:0;width:7px;height:${CONSOLE_LINE}px"></div></div></div></div>`,
              },
            ],
          },
          // The browser's scrollbar, styled by RStudio's and the theme's CSS:
          // snapped to the bottom, so it's scrolled there without a script
          {
            cls: "rs-console-scrollbar",
            rect: r(9 + w, y0, scroll, h),
            style: FILL + "overflow-x:hidden;overflow-y:scroll;scroll-snap-type:y mandatory",
            html: `<div style="position:relative;height:${h + 75}px"><div style="position:absolute;bottom:0;height:1px;width:1px;scroll-snap-align:end"></div></div>`,
          },
        ],
      },
    ],
  };
}

// ---- The window ---------------------------------------------------------------

function windowNodes(): Node[] {
  const mainToolbar = toolbar(0, -1, 1200, 25, [{ tag: "table", rect: r(0, -1, 1200, 27), children: [
    button(6, 1.5, undefined, { icon: "new", menu: true, w: 29 }),
    button(46, 1.5, undefined, { icon: "project" }),
    button(77, 1.5, undefined, { icon: "open", menu: true, w: 29 }),
    button(117, 1.5, undefined, { icon: "save", dim: true }),
    button(141, 1.5, undefined, { icon: "saveall" }),
    button(172, 1.5, undefined, { icon: "print" }),
    { rect: r(203, 3.5, 155, 18), children: [{ cls: "search", rect: r(203, 3.5, 147, 18), children: [{ cls: "rstheme_center", rect: r(210, 4.5, 133, 16), children: [{ cls: "rs-icon rs-icon-goto", rect: r(212, 5, 14, 14) }, { rect: r(229, 5, 120, 14), text: "Go to file/function", style: "opacity:0.6;line-height:14px" }] }] }] },
    button(365, 1.5, undefined, { icon: "layout", menu: true, w: 30 }),
    button(399, 1.5, "Addins", { icon: "none", menu: true, w: 54.1, offset: 5 }),
    button(468.1, 1.5, undefined, { icon: "sidebar" }),
    button(952.5, 2, "Posit Assistant", { icon: "assistant", w: 114.9, offset: 28 }),
    { tag: "img", cls: "gwt-Image rs-separator", rect: r(1075.5, 1.8, 2, 19) },
    button(1082.5, 1.5, "Project: (None)", { icon: "projectmenu", menu: true, w: 109.5, offset: 20 }),
  ] }]);

  // Source pane: the editor, its two toolbars (a Quarto document has a second
  // one, with Source and Visual), and its status bar
  const sourceH = RSTUDIO_SPLIT - 31;
  const editorH = sourceH - 87; // below the toolbars, above the status bar
  const statusY = 101 + editorH;
  const source = pane(
    "Source",
    r(8, 31, 637, sourceH),
    tabStrip(9, 31, 635, [[SAMPLE_FILE, undefined, true]], true),
    [
      {
        cls: "gwt-TabLayoutPanelContent",
        rect: r(9, 55, 635, sourceH - 25),
        style: FILL,
        children: [
          { rect: r(9, -72, 120, 64), style: "display:none" },
          { rect: r(9, 55, 635, 22), children: [toolbar(9, 54, 635, 23, [
            button(15, 55, undefined, { icon: "back" }),
            button(33, 55, undefined, { icon: "forward", dim: true }),
            button(64, 55, undefined, { icon: "window" }),
            button(95, 55, undefined, { icon: "save", dim: true }),
            { tag: "span", cls: "gwt-CheckBox", rect: r(119, 58.9, 19, 13), children: [{ tag: "input", rect: r(122, 59, 13, 13), attrs: 'type="checkbox"', style: "margin:0" }] },
            { tag: "label", cls: "gwt-Label", rect: r(138, 59, 81.8, 13), text: "Render on Save", style: "line-height:13px;white-space:nowrap" },
            button(235.8, 55, undefined, { icon: "spelling" }),
            button(259.8, 55, undefined, { icon: "find" }),
            button(290.8, 55, "Render", { icon: "render", w: 57.5, offset: 18 }),
            button(356.3, 55, undefined, { icon: "gear", menu: true, w: 30 }),
            { tag: "img", cls: "rstudio-themes-inverts rs-arrow", rect: r(381.3, 59, 5, 9) },
            button(408.8, 55, undefined, { icon: "chunk", menu: true, w: 30 }),
            { tag: "img", cls: "rstudio-themes-inverts rs-arrow", rect: r(433.8, 59, 5, 9) },
            button(449.8, 55, "Run", { icon: "run", menu: true, w: 54.6 }),
            { tag: "img", cls: "rstudio-themes-inverts rs-arrow", rect: r(499.4, 59, 5, 9) },
            button(519.4, 55, "Publish", { icon: "publish", w: 62.6 }),
            { tag: "img", cls: "rstudio-themes-inverts rs-arrow", rect: r(590, 58.8, 5, 9) },
            button(610, 55, undefined, { icon: "outline", menu: true, w: 30 }),
            { tag: "img", cls: "rstudio-themes-inverts rs-arrow", rect: r(635, 59, 5, 9) },
          ])] },
          { rect: r(9, 77, 635, 24), children: [toolbar(9, 76, 635, 25, [
            { tag: "button", cls: "rstudio-themes-inverts rstudio_visual_md_off rs-mode", rect: r(15, 80, 52.8, 17), children: [{ rect: r(23, 80, 35.8, 13), text: "Source", style: "line-height:13px" }] },
            { tag: "button", cls: "rstudio-themes-inverts rstudio_visual_md_on rs-mode", rect: r(70.8, 80, 49.1, 17), children: [{ rect: r(78.8, 80, 32.1, 13), text: "Visual", style: "line-height:13px" }] },
            {
              tag: "button",
              id: "rstudio_toggle_doc_outline_button",
              cls: "rstudio-themes-inverts rstudio_source_outline_toggle rs-mode",
              rect: r(569.2, 80, 66.8, 17),
              children: [{ rect: r(588.2, 80, 38.8, 13), text: "Outline", style: "line-height:13px" }],
            },
          ])] },
          // Like RStudio, five children, with the status bar fourth (some themes rely on that)
          { rect: r(9, statusY, 635, 16), style: "top:auto;bottom:0;", children: [{
            tag: "table",
            cls: "rstudio-themes-background rs-statusbar",
            rect: r(9, statusY, 635, 17),
            children: [
              { rect: r(9, statusY + 1, 57, 16), cls: "rs-status-cell", children: [{ cls: "gwt-Label", rect: r(24.3, statusY + 2, 30, 13), text: `${SAMPLE_SELECTION.line + 1}:${SAMPLE_SELECTION.to + 1}`, style: "line-height:13px" }] },
              {
                rect: r(81, statusY + 1, 504.2, 16),
                cls: "rs-status-cell",
                children: [
                  { cls: "gwt-Label", rect: r(86, statusY + 2, 96.3, 13), text: "Chunk 1: fig-mpg", style: "line-height:13px;white-space:nowrap" },
                  { tag: "img", cls: "gwt-Image rstudio-themes-inverts rs-updown", rect: r(188.3, statusY + 4.5, 5, 9) },
                ],
              },
              { cls: "gwt-Label", rect: r(590.2, statusY + 2, 36.8, 13), text: "Quarto", style: "line-height:13px;white-space:nowrap" },
              { tag: "img", cls: "gwt-Image rstudio-themes-inverts rs-updown", rect: r(633, statusY + 4.5, 5, 9) },
            ],
          }] },
          // The editor fills the space above the status bar, which is at the bottom
          { rect: r(9, 101, 635, editorH), style: "height:auto;bottom:17px;", children: [{ cls: "ace_editor_theme", rect: r(9, 101, 635, editorH), style: FILL, children: [{ rect: r(644, 101, 9, editorH) }, editor(editorH)] }] },
        ],
      },
    ],
    { panelClass: "gwt-TabLayoutPanel docTabPanel rstudio_source_panel", minMax: "source", extraLevel: true },
  );

  // Console pane, below the splitter
  const consoleTop = RSTUDIO_SPLIT + 7;
  const consolePane = pane(
    "Console",
    r(8, consoleTop, 637, 793 - consoleTop),
    tabStrip(9, consoleTop, 635, [["Console", "rstudio_workbench_tab_console"], ["Terminal", "rstudio_workbench_tab_terminal", true], ["Background Jobs", "rstudio_workbench_tab_background_jobs", true]]),
    [
      {
        id: "rstudio_workbench_panel_console",
        cls: "gwt-TabLayoutPanelContent",
        rect: r(9, consoleTop + 24, 635, 793 - consoleTop - 25),
        style: FILL,
        children: [
          toolbar(9, consoleTop + 23, 635, 23, [
            { cls: "rs-icon rs-icon-rlogo", rect: r(15, consoleTop + 24.3, 21, 21) },
            { tag: "img", cls: "gwt-Image rstudio-themes-inverts rs-arrow", rect: r(40, consoleTop + 27.8, 5, 9) },
            // In a row, like RStudio has them: a theme's font moves the ones after the version
            {
              cls: "rs-console-header",
              rect: r(51, consoleTop + 27.5, 262, 14),
              html:
                `<div id="rstudio_console_interpreter_version_tabbed" class="gwt-Label" style="font-size:12px;line-height:14px;margin-top:0.8px">R 4.5.1</div>` +
                `<span class="rs-dot" style="font-size:12px;line-height:14px;margin-left:6px">·</span>` +
                `<div style="font-size:11px;line-height:13px;margin:0.5px 0 0 6px;white-space:nowrap">/private/tmp/previews-rstudio/work/</div>`,
              style: "display:flex;align-items:flex-start;white-space:nowrap",
            },
            button(312.4, consoleTop + 24, undefined, { icon: "gotodir" }),
            button(602, consoleTop + 24, undefined, { icon: "find", w: 14 }),
            button(620, consoleTop + 24, undefined, { icon: "broom" }),
          ]),
          consoleOutput(consoleTop + 24),
        ],
      },
    ],
    { minMax: "console" },
  );

  // Environment pane
  const environment = pane(
    "TabSet1",
    r(652, 31, 540, 278),
    tabStrip(653, 31, 538, [["Environment", "rstudio_workbench_tab_environment"], ["History", "rstudio_workbench_tab_history"], ["Connections", "rstudio_workbench_tab_connections"], ["Tutorial", "rstudio_workbench_tab_tutorial"]]),
    [
      {
        id: "rstudio_workbench_panel_environment",
        cls: "gwt-TabLayoutPanelContent",
        rect: r(653, 55, 538, 253),
        style: FILL,
        children: [
          toolbar(653, 54, 538, 23, [
            button(659, 55, undefined, { icon: "open" }),
            button(683, 55, undefined, { icon: "save" }),
            button(714, 55, "Import Dataset", { icon: "import", menu: true, w: 113.6 }),
            { cls: "rs-icon rs-icon-pie", rect: r(842.6, 59.5, 13, 13) },
            button(858.6, 53.5, "187 MiB", { icon: "none", menu: true, w: 57.3 }),
            button(930.9, 55, undefined, { icon: "broom", w: 16 }),
            button(1094.2, 55, "List", { icon: "list", menu: true, w: 52.8 }),
            button(1162, 55, undefined, { icon: "refresh", w: 16 }),
          ]),
          toolbar(653, 76, 538, 25, [
            {
              tag: "table",
              cls: "rstheme_secondaryToolbar",
              rect: r(653, 76, 538, 21.5),
              children: [
                button(659, 76.3, "R", { icon: "none", menu: true, w: 21 }),
                button(695, 76.3, "Global Environment", { icon: "env", menu: true, w: 138.6 }),
                { rect: r(1061, 77.8, 130, 18), children: [{ cls: "search", rect: r(1061, 79.8, 122, 18), children: [{ cls: "rs-icon rs-icon-search", rect: r(1067, 81.5, 14, 14) }] }] },
              ],
            },
          ]),
          {
            cls: "ace_editor_theme rs-envlist",
            rect: r(653, 101, 538, 207),
            style: FILL,
            html:
              `<table style="position:absolute;left:0;top:0;width:537.5px;border-collapse:collapse"><tbody>` +
              `<tr><td colspan="3" class="rstudio-themes-background rstudio_env_list_data_hdr" style="height:20px;padding:0 8px">Data</td></tr>` +
              `<tr style="height:21.4px"><td class="rs-env-cell" style="width:20px;border-left:0;border-right:0;padding:0 0 0 5px;vertical-align:top"><span class="rs-icon rs-icon-expand"></span></td><td class="rs-env-cell" style="width:134.4px;border-left:0;padding-left:1.5px">cars</td><td class="rs-env-cell">32 obs. of 11 variables<span class="rs-icon rs-icon-grid"></span></td></tr>` +
              `</tbody></table>`,
          },
        ],
      },
    ],
    { minMax: "tabset1" },
  );

  // Files pane
  const files: [string, string, string, string][] = [
    ["..", "up", "", ""],
    [SAMPLE_FILE, "qmd", `${new TextEncoder().encode(SAMPLE_SOURCE + "\n").length} B`, "Dec 13, 2026, 12:59 PM"],
    ["data", "folder", "", ""],
    ["README.md", "md", "11 B", "Dec 13, 2026, 12:59 PM"],
    ["report.qmd", "qmd", "22 B", "Dec 13, 2026, 12:59 PM"],
  ];
  // Cell padding and text offsets as measured in RStudio
  const cell = (width: string, content: string, pad = 3, cls = "") =>
    `<td style="${width ? `width:${width};` : ""}padding:0 0 0 ${pad}px;vertical-align:top;height:22.5px"><div${cls ? ` class="${cls}"` : ""} style="margin-top:4.3px;height:14px;line-height:14px;white-space:nowrap;overflow:hidden">${content}</div></td>`;
  const fileRows = files
    .map(([name, , size, modified], i) => {
      const check = i === 0 ? "" : `<input type="checkbox" class="rs-check" style="margin:-0.5px 0 0">`;
      return `<tr>${cell("30px", check, 11)}${cell("26px", "", 0)}${cell("242px", escape(name), 3, "rs-file")}${cell("80px", size)}${cell("", modified)}</tr>`;
    })
    .join("");
  const filesPane = pane(
    "TabSet2",
    r(652, 316, 540, 477),
    tabStrip(653, 316, 538, [["Files", "rstudio_workbench_tab_files"], ["Plots", "rstudio_workbench_tab_plots"], ["Packages", "rstudio_workbench_tab_packages"], ["Help", "rstudio_workbench_tab_help"], ["Viewer", "rstudio_workbench_tab_viewer"], ["Presentation", "rstudio_workbench_tab_presentation"]]),
    [
      {
        id: "rstudio_workbench_panel_files",
        cls: "gwt-TabLayoutPanelContent",
        rect: r(653, 340, 538, 452),
        style: FILL,
        children: [
          toolbar(653, 339, 538, 23, [
            button(659, 340, "Folder", { icon: "newfolder", w: 57.4 }),
            button(731.4, 340, "File", { icon: "newfile", menu: true, w: 51.4 }),
            button(797.8, 340, "Delete", { icon: "delete", w: 57.9 }),
            button(863.7, 340, "Rename", { icon: "rename", w: 66.4 }),
            button(945.1, 340, undefined, { icon: "gear", menu: true, w: 30 }),
            button(1130, 340, undefined, { icon: "gear", menu: true, w: 30 }),
            button(1171, 340, undefined, { icon: "refresh", w: 16 }),
          ]),
          {
            cls: "ace_editor_theme",
            rect: r(653, 362, 538, 430),
            style: FILL,
            children: [
              toolbar(653, 361, 538, 22, [
                { tag: "input", rect: r(658, 366, 13, 13), attrs: 'type="checkbox"', style: "margin:0" },
                {
                  cls: "breadcrumb",
                  rect: r(674, 362, 495, 20),
                  // RStudio's links, in a table, where it has them; the chevrons before them are its images (see placeIcons())
                  children: [
                    {
                      tag: "table",
                      rect: r(674, 362, 495, 22),
                      children: ([["/", 674, 22.8], ["tmp", 696.8, 38.3], ["previews-rstudio", 735.1, 107.9], ["work", 843, 45.2]] as const).map(([text, x, w]) => ({
                        tag: "a",
                        cls: "rstudio-HyperlinkLabel",
                        rect: r(x, 362, w, 22),
                        text,
                        style: "padding-left:12px;line-height:20px;white-space:nowrap",
                      })),
                    },
                  ],
                },
                // The button for the path's folders that don't fit
                { tag: "button", cls: "rs-path-more", rect: r(1171, 362, 20, 20), text: "..." },
              ], " rstheme_secondaryToolbar"),
              {
                cls: "rs-filelist",
                rect: r(653, 383, 538, 409),
                style: FILL,
                html:
                  `<table style="width:538px;border-collapse:collapse;table-layout:fixed"><thead><tr __gwt_header_row="0" style="height:19px">` +
                  [["30px", ""], ["26px", ""], ["242px", `<span class="rs-sort"></span>Name`], ["80px", "Size"], ["", "Modified"]]
                    .map(([width, label]) => `<th class="dataGridHeader" style="${width ? `width:${width};` : ""}padding:2.5px 0 0 ${label.startsWith("<") ? 9 : 6}px;vertical-align:top;line-height:13px">${label}</th>`)
                    .join("") +
                  `</tr></thead><tbody>${fileRows}</tbody></table>`,
              },
            ],
          },
        ],
      },
    ],
    { minMax: "tabset2" },
  );

  return [
    measure(0, 0),
    {
      rect: r(0, 0, 1200, 800),
      children: [
        {
          rect: r(0, 0, 1200, 800),
          children: [
            measure(0, 0),
            { rect: r(0, 0, 1200, 29), children: [mainToolbar] },
            { rect: r(-1, -1, 1, 1) },
            {
              rect: r(6, 29, 1188, 765),
              children: [
                {
                  cls: "gwt-SplitLayoutPanel gwt-SplitLayoutPanel-Workbench",
                  rect: r(8, 31, 1184, 762),
                  children: [
                    { rect: r(8, 31, 637, 762), children: [{ rect: r(8, 31, 637, 762), children: [{ rect: r(8, 31, 637, 762), children: [{ rect: r(8, 31, 637, 762), children: [source, { cls: "gwt-SplitLayoutPanel-VDragger", rect: r(8, RSTUDIO_SPLIT, 637, 7) }, consolePane] }] }] }] },
                    { id: "rstudio_middle_column_splitter", cls: "gwt-SplitLayoutPanel-HDragger", rect: r(645, 31, 7, 762) },
                    { rect: r(652, 31, 540, 762), children: [{ rect: r(652, 31, 540, 762), children: [{ rect: r(652, 31, 540, 762), children: [{ rect: r(652, 31, 540, 762), children: [environment, { cls: "gwt-SplitLayoutPanel-VDragger", rect: r(652, 309, 540, 7) }, filesPane] }] }] }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ];
}

// ---- Base styles: RStudio's own, for its light and dark palettes ---------------

// :where() keeps these at the lowest specificity, so the theme's rules win
const BASE = `
html, body { margin: 0; width: ${RSTUDIO_WIDTH}px; height: ${RSTUDIO_HEIGHT}px; overflow: hidden; }
body { font: 11px "Lucida Grande", "Segoe UI", "DejaVu Sans", sans-serif; }
* { box-sizing: border-box; }
#rstudio_container { position: absolute; inset: 0; overflow: hidden; }
table { border-spacing: 0; }
td, th { padding: 0; font: inherit; color: inherit; text-align: left; }
button { padding: 0; margin: 0; border: 0; background: none; font: inherit; color: inherit; text-align: left; }
input[type="checkbox"] { appearance: none; width: 13px; height: 13px; border-radius: 3px; }
.ace_editor, .rs-console, #rstudio_console_output, .rs-envlist, .rs-envlist td { font: 12px/${DEFAULT_LINE}px Monaco, Menlo, Consolas, "DejaVu Sans Mono", monospace; }
.ace_line { position: absolute; left: 0; white-space: pre; }
.ace_gutter-cell { line-height: ${DEFAULT_LINE}px; }
.ace_cursor { border-left: 2px solid; }
.ace_print-margin { width: 1px; }
.ace_selected-word { box-sizing: border-box; }
.ace_fold-widget::after { content: ""; position: absolute; left: 3px; top: 7px; border-left: 3px solid transparent; border-right: 3px solid transparent; border-top: 4px solid currentColor; opacity: 0.8; }
.ace_fold-widget.ace_end::after { border-top: 0; border-bottom: 4px solid currentColor; top: 6px; }
.rs-icon { display: inline-block; width: 16px; height: 16px; border-radius: 3px; opacity: 0.85; }
.rs-arrow, .rs-updown { border-left: 2.5px solid transparent; border-right: 2.5px solid transparent; border-top: 4px solid currentColor; height: 0 !important; width: 5px; margin-top: 3px; opacity: 0.8; }
.rs-close { border-radius: 50%; opacity: 0.4; background: radial-gradient(circle, currentColor 0 1px, transparent 1.5px); }
.rs-close::before, .rs-close::after { content: ""; position: absolute; left: 4px; top: 0; width: 1px; height: 9px; background: currentColor; transform: rotate(45deg); }
.rs-close::after { transform: rotate(-45deg); }
.rs-min::before { content: ""; position: absolute; left: 1px; right: 1px; bottom: 3px; height: 4px; border: 1px solid currentColor; border-radius: 1px; }
.rs-max::before { content: ""; position: absolute; inset: 1px; border: 1px solid currentColor; border-top-width: 3px; border-radius: 1px; }
.rs-min, .rs-max { opacity: 0.7; }
.gwt-TabLayoutPanelTab { cursor: default; }
.rstheme_tabLayoutCenter { border-width: 1px 1px 0 1px; border-style: solid; border-radius: 3px 3px 0 0; }
:where(.gwt-TabLayoutPanelTab, .gwt-TabLayoutPanelTabInner, .gwt-TabLayoutPanelTab table.rstheme_tabLayoutCenter) { height: 23px; }
:where(.gwt-TabLayoutPanelTab-selected, .gwt-TabLayoutPanelTab-selected .gwt-TabLayoutPanelTabInner, .gwt-TabLayoutPanelTab-selected table.rstheme_tabLayoutCenter) { height: 25px; }
/* RStudio's tab layout, as measured */
:where(table.rstheme_tabLayoutCenter) { padding: 0 9px; }
:where(table.rstheme_tabLayoutCenter td) { vertical-align: top; padding: 0; white-space: nowrap; }
:where(.gwt-TabLayoutPanelTab .gwt-Label) { padding-top: 4px; }
:where(.rs-tab-file img) { display: block; padding-top: 1px; margin-top: 2px; margin-right: 3px; }
:where(.rs-tab-close-doc img) { display: block; padding-top: 3px; margin: 4px 0 0 3px; height: 12px; box-sizing: border-box; }
:where(.rs-tab-close img) { display: block; margin: 6.5px 0 0 4px; }
/* The focused pane's selected tab: a line along its top, which themes don't style */
.rs-focused-tab::before { content: ""; position: absolute; z-index: 1; left: -1px; right: 0; top: 0; height: 2px; border-radius: 3px 3px 0 0; }
.rs-frame-border { border-width: 1px; border-style: solid; border-radius: 3px 3px 0 0; }
.rs-status-cell { border-right-width: 1px; border-right-style: solid; }
:where(.rstheme_toolbarWrapper) { overflow: hidden; }
.rs-path-more { font: 13.3333px Arial; line-height: 17px; padding: 0; text-align: center; border: 0; border-left: 1px solid; background: none; box-sizing: border-box; }
:where(.rstudio-themes-default) .rs-path-more { color: #000; border-left-color: #c2c7cb; }
:where(.rstudio-themes-dark) .rs-path-more { color: #fff; border-left-color: #0c1f30; }
.search { border-width: 1px; border-style: solid; border-radius: 3px; }
.ace_console_error { border-left-width: 2px; border-left-style: solid; }
.rs-traceback { font: 9.6px/9.6px "Lucida Grande", sans-serif; opacity: 0.5; white-space: nowrap; }
/* The Source, Visual, and Outline buttons of a Quarto document; Source is the selected mode */
.rs-mode { box-sizing: border-box; border: 1px solid transparent; border-radius: 2px; }
/* The buttons on chunks are above Ace's layers (z-index 1 to 3), like in RStudio */
.ace_content > .rs-ico { z-index: 4; }
/* Scrollbars: macOS's own in light themes, RStudio's in dark ones (measured) */
:where(.rstudio-themes-default) ::-webkit-scrollbar { width: 15px; height: 15px; background: #fafafa; box-shadow: inset 1px 0 #e8e8e8; }
:where(.rstudio-themes-default) ::-webkit-scrollbar-thumb { background: #c1c1c1; background-clip: padding-box; border: solid transparent; border-width: 3px 3px 3px 4px; border-radius: 7px; }
:where(.rstudio-themes-dark) ::-webkit-scrollbar { width: 15px; height: 15px; background: #2f3941; }
:where(.rstudio-themes-dark) ::-webkit-scrollbar-thumb { background: #4e5c68; border: solid 3px #2f3941; border-radius: 10px; }
:where(.rstudio-themes-default) .rs-mode { color: rgb(57, 57, 57); }
:where(.rstudio-themes-dark) .rs-mode { color: rgb(239, 239, 239); }
:where(.rstudio-themes-default) .rstudio_visual_md_off { background: rgb(237, 237, 237); border-color: rgb(191, 200, 208); }
:where(.rstudio-themes-dark) .rstudio_visual_md_off { background: rgba(255, 255, 255, 0.15); border-color: rgb(45, 60, 75); }
.rs-mini-icon { display: inline-block; width: 9px; height: 9px; border-radius: 2px; }
.rs-envlist td.rs-env-cell { border-width: 1px; border-style: solid; padding: 0 4px; }
/* RStudio's expand button, a blue ball with a white triangle */
.rs-envlist .rs-icon-expand { display: block; position: relative; width: 12px; height: 12px; border-radius: 50%; margin: 2px 0 0 0; background: radial-gradient(circle at 30% 22%, #b3d2ee, #82b6e2 55%); box-shadow: inset 0 0 0 0.5px #638bb1; }
.rs-envlist .rs-icon-expand::after { content: ""; position: absolute; left: 5px; top: 2px; border-left: 3.5px solid #fff; border-top: 3.5px solid transparent; border-bottom: 3.5px solid transparent; }
.rs-envlist .rs-icon-grid { float: right; width: 15px; height: 12px; margin: 2px 22px 0 0; border-radius: 1px; background: repeating-linear-gradient(90deg, #fff 0 4px, #9ab 4px 5px), #fff; opacity: 0.9; }
.rs-filelist { font-size: 12px; }
.rs-filelist th { font-size: 11px; font-weight: normal; height: 19px; border-width: 0 1px 1px 0; border-style: solid; }
.rs-sort { display: inline-block; width: 0; height: 0; margin-right: 4px; border-left: 5px solid transparent; border-right: 5px solid transparent; border-bottom: 7px solid #818a98; }
.rs-filelist .rs-icon { width: 14px; height: 15px; margin-top: 3px; }
.breadcrumb a { font-size: 11px; }
.rs-crumb-sep { font-size: 14px; }
.rs-dot { opacity: 0.66; }

/* RStudio's icons are placed in the elements (see placeIcons()); these stand-ins mark where they go */
.rs-icon, .rs-arrow, .rs-updown, .rs-close, .rs-min, .rs-max, .rs-mini-icon { visibility: hidden; }
/* Except these, which RStudio draws without an image */
.rs-icon-pie, .rs-envlist .rs-icon-expand { visibility: visible; }
.rs-ico { pointer-events: none; }
.rs-icon-new, .rs-icon-newfile { background: linear-gradient(#5ab65a, #3d8f3d); border-radius: 50%; width: 13px; height: 13px; margin: 1px; }
.rs-icon-project, .rs-icon-projectmenu, .rs-icon-rfile, .rs-icon-rlogo { background: #75aadb; border-radius: 50%; }
.rs-icon-rlogo { width: 21px; height: 15px; margin-top: 2px; }
.rs-icon-open, .rs-icon-folder, .rs-icon-newfolder, .rs-icon-gotodir { background: #e8b94a; border-radius: 2px 6px 2px 2px; height: 12px; margin-top: 2px; }
.rs-icon-up { background: #4caf50; width: 10px; clip-path: polygon(50% 0, 100% 45%, 65% 45%, 65% 100%, 35% 100%, 35% 45%, 0 45%); }
.rs-icon-run, .rs-icon-source, .rs-icon-rerun, .rs-icon-import { background: linear-gradient(90deg, #62a0d8 0 60%, #49a54b 60%); height: 10px; margin-top: 3px; border-radius: 2px; }
.rs-icon-delete { background: #d23a2e; border-radius: 50%; width: 13px; height: 13px; }
.rs-icon-rename { background: #5c95d0; height: 12px; margin-top: 2px; }
.rs-icon-broom { background: linear-gradient(135deg, transparent 40%, #c8a046 40% 60%, transparent 60%); }
.rs-icon-gear, .rs-icon-pie { background: #6d8fb3; border-radius: 50%; width: 13px; height: 13px; }
.rs-icon-md, .rs-icon-qmd, .rs-icon-env { background: #a7b3c4; border-radius: 2px; }
.rs-icon-function { background: #3c8edb; border-radius: 2px; }
.rs-icon-assistant { width: 14px; height: 14px; border: 1.5px solid currentColor; transform: rotate(45deg) scale(0.75); border-radius: 2px; background: none; opacity: 0.7; }
:where(.rstudio-themes-default) .rs-icon-save, :where(.rstudio-themes-default) .rs-icon-saveall, :where(.rstudio-themes-default) .rs-icon-print,
:where(.rstudio-themes-default) .rs-icon-window, :where(.rstudio-themes-default) .rs-icon-find, :where(.rstudio-themes-default) .rs-icon-wand,
:where(.rstudio-themes-default) .rs-icon-notebook, :where(.rstudio-themes-default) .rs-icon-outline, :where(.rstudio-themes-default) .rs-icon-lines,
:where(.rstudio-themes-default) .rs-icon-layout, :where(.rstudio-themes-default) .rs-icon-sidebar, :where(.rstudio-themes-default) .rs-icon-back,
:where(.rstudio-themes-default) .rs-icon-forward, :where(.rstudio-themes-default) .rs-icon-goto, :where(.rstudio-themes-default) .rs-icon-search,
:where(.rstudio-themes-default) .rs-icon-list, :where(.rstudio-themes-default) .rs-icon-refresh { background: #8a96a3; opacity: 0.55; }
:where(.rstudio-themes-dark) .rs-icon-save, :where(.rstudio-themes-dark) .rs-icon-saveall, :where(.rstudio-themes-dark) .rs-icon-print,
:where(.rstudio-themes-dark) .rs-icon-window, :where(.rstudio-themes-dark) .rs-icon-find, :where(.rstudio-themes-dark) .rs-icon-wand,
:where(.rstudio-themes-dark) .rs-icon-notebook, :where(.rstudio-themes-dark) .rs-icon-outline, :where(.rstudio-themes-dark) .rs-icon-lines,
:where(.rstudio-themes-dark) .rs-icon-layout, :where(.rstudio-themes-dark) .rs-icon-sidebar, :where(.rstudio-themes-dark) .rs-icon-back,
:where(.rstudio-themes-dark) .rs-icon-forward, :where(.rstudio-themes-dark) .rs-icon-goto, :where(.rstudio-themes-dark) .rs-icon-search,
:where(.rstudio-themes-dark) .rs-icon-list, :where(.rstudio-themes-dark) .rs-icon-refresh { background: #d0d6dc; opacity: 0.6; }
.rs-icon-find, .rs-icon-search, .rs-icon-goto, .rs-icon-refresh { border-radius: 50%; width: 12px; height: 12px; margin: 2px; }
.rs-icon-back, .rs-icon-forward { clip-path: polygon(0 50%, 50% 10%, 50% 35%, 100% 35%, 100% 65%, 50% 65%, 50% 90%); height: 12px; margin-top: 2px; }
.rs-icon-forward { transform: scaleX(-1); }
.rs-icon-lines { height: 10px; margin-top: 3px; background-image: repeating-linear-gradient(transparent 0 2px, currentColor 2px 3px) !important; opacity: 0.4; }

/* Light themes (RStudio's "Modern" palette) */
:where(.rstudio-themes-default) { background: #f6f7f9; color: #000; }
:where(.rstudio-themes-default) .rstheme_toolbarWrapper, :where(.rstudio-themes-default) .rstheme_secondaryToolbar, :where(.rstudio-themes-default) .rstudio-themes-background,
:where(.rstudio-themes-default) .gwt-TabLayoutPanelContent, :where(.rstudio-themes-default) .gwt-TabLayoutPanel, :where(.rstudio-themes-default) .dataGridHeader { background: #f4f8f9; }
:where(.rstudio-themes-default) .rstheme_toolbarWrapper { border-bottom: 1px solid #d6dadc; }
:where(.rstudio-themes-default) .gwt-TabLayoutPanelTabs { background: #e7e8ea; border-bottom: 1px solid #d6dadc; }
:where(.rstudio-themes-default) .gwt-TabLayoutPanelTab .rstheme_tabLayoutCenter { background: #ecedee; border-color: #d6dadc; }
:where(.rstudio-themes-default) .gwt-TabLayoutPanelTab-selected .rstheme_tabLayoutCenter { background: #f4f8f9; }
/* Bold labels in the panes' tabs, but not in the editor's */
:where(.rstudio-themes-default) .gwt-TabLayoutPanel-Workbench .gwt-TabLayoutPanelTab .gwt-Label { font-weight: bold; }
/* The focused pane's selected tab gets a line along the top */
:where(.rstudio-highlight-active-tabs) :where(.rstudio-themes-default) .rs-focused-tab::before { background: #3465a4; }
:where(.rstudio-themes-default) .rs-frame-border, :where(.rstudio-themes-default) .rs-status-cell, :where(.rstudio-themes-default) .rstudio-themes-background,
:where(.rstudio-themes-default) .dataGridHeader, :where(.rstudio-themes-default) .rs-env-cell { border-color: #d6dadc; }
:where(.rstudio-themes-default) .rs-statusbar { border-top: 1px solid #d6dadc; }
:where(.rstudio-themes-default) .gwt-SplitLayoutPanel-HDragger, :where(.rstudio-themes-default) .gwt-SplitLayoutPanel-VDragger { background: #f6f7f9; }
:where(.rstudio-themes-default) .search { background: #fff; border-color: #d6dadc; }
:where(.rstudio-themes-default) input[type="checkbox"] { background: #fff; border: 1px solid #b0b0b0; }
:where(.rstudio-themes-default) .rstheme_multiPodUtilityTabArea { background: linear-gradient(to right, rgba(231, 232, 234, 0), #e7e8ea 30%); }
:where(.rstudio-themes-default) .rs-filelist div.rs-file { color: #0000aa; }
:where(.rstudio-themes-default) .rstudio-HyperlinkLabel { color: #0945bf; }
:where(.rstudio-themes-default) .ace_console_error { border-left-color: #991717; }
:where(.rstudio-themes-default) .rs-error-label { color: #991717; }
:where(.rstudio-themes-default) .rs-separator { background: #d6dadc; }
:where(.rstudio-themes-default) .dataGridHeader, :where(.rstudio-themes-default) .rstudio_env_list_data_hdr, :where(.rstudio-themes-default) .rs-env-cell { color: #000; }

/* Dark themes ("Modern" palette with dark grey) */
:where(.rstudio-themes-dark) { background: #324c63; color: #fff; }
:where(.rstudio-themes-dark) .rstheme_toolbarWrapper, :where(.rstudio-themes-dark) .rstheme_secondaryToolbar, :where(.rstudio-themes-dark) .rstudio-themes-background,
:where(.rstudio-themes-dark) .gwt-TabLayoutPanelContent, :where(.rstudio-themes-dark) .gwt-TabLayoutPanel, :where(.rstudio-themes-dark) .dataGridHeader { background: #4e5c68; }
:where(.rstudio-themes-dark) .rstheme_toolbarWrapper { border-bottom: 1px solid #0c1f30; }
:where(.rstudio-themes-dark) .gwt-TabLayoutPanelTabs { background: #2f3941; border-bottom: 1px solid #0c1f30; }
:where(.rstudio-themes-dark) .gwt-TabLayoutPanelTab .rstheme_tabLayoutCenter { background: #39434b; border-color: #0c1f30; }
:where(.rstudio-themes-dark) .gwt-TabLayoutPanelTab-selected .rstheme_tabLayoutCenter { background: #4e5c68; }
:where(.rstudio-themes-dark) .rs-frame-border, :where(.rstudio-themes-dark) .rs-status-cell, :where(.rstudio-themes-dark) .rstudio-themes-background,
:where(.rstudio-themes-dark) .dataGridHeader, :where(.rstudio-themes-dark) .rs-env-cell { border-color: #0c1f30; }
:where(.rstudio-themes-dark) .rs-statusbar { border-top: 1px solid #0c1f30; }
:where(.rstudio-themes-dark) .gwt-SplitLayoutPanel-HDragger, :where(.rstudio-themes-dark) .gwt-SplitLayoutPanel-VDragger { background: #324c63; }
:where(.rstudio-themes-dark) .search { background: #6c7983; border-color: #2d3c4b; }
:where(.rstudio-themes-dark) input[type="checkbox"] { background: #d3d8dc; border: 1px solid #2d3c4b; }
:where(.rstudio-themes-dark) .rstheme_multiPodUtilityTabArea { background: linear-gradient(to right, rgba(47, 57, 65, 0), #2f3941 30%); }
:where(.rstudio-themes-dark) .rs-filelist div.rs-file { color: #b4b4d8; }
:where(.rstudio-themes-dark) .rstudio-HyperlinkLabel { color: #bfd3e8; }
:where(.rstudio-themes-dark) .ace_console_error { border-left-color: #ff8000; }
:where(.rstudio-themes-dark) .rs-error-label { color: #ff8000; }
:where(.rstudio-themes-dark) .rs-separator { background: #0c1f30; }
:where(.rstudio-highlight-active-tabs) :where(.rstudio-themes-dark) .rs-focused-tab::before { background: #4486e3; }
:where(.rstudio-themes-dark) .dataGridHeader, :where(.rstudio-themes-dark) .rstudio_env_list_data_hdr, :where(.rstudio-themes-dark) .rs-env-cell { color: #fff; }
`;

type Icon = (typeof ICONS.light)[number] & { transform?: string };

/** CSS for an icon's image */
const iconStyle = (i: Icon, base: string) =>
  `background:url(${base}${i.file}) ${i.position} / ${i.size} ${i.repeat};${i.opacity < 1 ? `opacity:${i.opacity};` : ""}${i.filter !== "none" ? `filter:${i.filter};` : ""}${i.transform ? `transform:${i.transform};` : ""}`;

/** An icon's image for an <img> in a tab: its file, opacity, and filter */
const imgStyle = (i: Icon, base: string) =>
  `content:url(${base}${i.file});${i.opacity < 1 ? `opacity:${i.opacity};` : ""}${i.filter !== "none" ? `filter:${i.filter};` : ""}`;

/** The icons of the tabs (the R file icon, and the close button), for tab() */
let tabIcons: { file?: string; close?: string } = {};

const inTabStrip = (i: Icon) => [31, 316, RSTUDIO_SPLIT + 7].some((y) => i.y >= y && i.y < y + 25) && i.x < 1140;

/**
 * Put RStudio's icons (measured with scripts/previews/rstudio.ts) in the
 * elements they belong to: each in the innermost element that contains it,
 * so it moves with it where a theme moves things (Elm's taller tabs move the
 * panes' toolbars down). Icons in tabs are part of the tabs (see tab()).
 */
const fileIconOf = (icons: Icon[]) => icons.find((i) => inTabStrip(i) && i.w >= 14 && i.x < 40);

/** The tabs' icons, before the tabs are built */
function setTabIcons(icons: Icon[], base: string) {
  const fileIcon = fileIconOf(icons);
  const closeIcon = icons.find((i) => inTabStrip(i) && i.w === 9);
  tabIcons = { file: fileIcon && imgStyle(fileIcon, base), close: closeIcon && imgStyle(closeIcon, base) };
}

function placeIcons(nodes: Node[], icons: Icon[], base: string) {
  const fileIcon = fileIconOf(icons);
  const contains = (n: Node, x: number, y: number) => n.rect && x >= n.rect.x && x < n.rect.x + n.rect.w && y >= n.rect.y && y < n.rect.y + n.rect.h;
  const innermost = (list: Node[], x: number, y: number, parent?: Node): Node | undefined => {
    for (const n of [...list].reverse()) {
      // Not the measuring elements, nor the hidden stand-ins the icons replace
      if (n.style?.includes("visibility:hidden") || /\brs-(icon|arrow|updown|close|min|max|mini-icon)\b/.test(n.cls ?? "") || !contains(n, x, y)) continue;
      return innermost(n.children ?? [], x, y, n) ?? n;
    }
    return parent;
  };
  for (const icon of icons) {
    if (inTabStrip(icon) && (icon === fileIcon || icon.w === 9)) continue;
    const node = innermost(nodes, icon.x + icon.w / 2, icon.y + icon.h / 2);
    if (!node?.rect) continue;
    const at = node.cls?.includes("rs-frame-border") ? { x: node.rect.x + 1, y: node.rect.y + 1 } : node.rect;
    node.extra = (node.extra ?? "") + `<div class="rs-ico" style="position:absolute;left:${round(icon.x - at.x)}px;top:${round(icon.y - at.y)}px;width:${icon.w}px;height:${icon.h}px;${iconStyle(icon, base)}"></div>`;
  }
}

function renderWithIcons(dark: boolean, base: string): string {
  const icons = dark ? ICONS.dark : ICONS.light;
  setTabIcons(icons, base);
  const nodes = windowNodes();
  placeIcons(nodes, icons, base);
  return render(nodes);
}

/** HTML document for an iframe: RStudio's window with the theme's CSS. */
export function rstudioDocument(css: string, dark: boolean, iconBase = ICON_URL): string {
  const body = `rstudio-themes-flat ${dark ? "editor_dark rstudio-themes-dark-menus" : "editor_light rstudio-themes-light-menus"} rstudio-highlight-active-tabs`;
  LINE = aceLineHeight(css, "rstudio_source_text_editor");
  CONSOLE_LINE = aceLineHeight(css, "rstudio_console_input");
  const container = dark ? "rstudio-themes-dark rstudio-themes-scrollbars rstudio-themes-dark-grey" : "rstudio-themes-scrollbars rstudio-themes-default";
  return `<!doctype html><html><head><meta charset="utf-8"><style>${BASE}</style><style>${css.replace(/<\/style/gi, "")}</style></head>
<body class="${body}"><div id="rstudio_container" class="${container}">${renderWithIcons(dark, iconBase)}</div></body></html>`;
}
