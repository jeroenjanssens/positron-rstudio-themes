// Side-by-side previews: the original .rstheme rendered like RStudio's Ace
// editor, and the converted theme rendered like Positron.

import type { ColorTheme } from "../core/convert.ts";
import { SAMPLE, SAMPLE_ACTIVE_LINE } from "../core/sample.ts";
import { resolveStyle } from "../core/textmate.ts";

const LINE_HEIGHT = 20;

const escapeHtml = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);

// RStudio shows the last type of a fallback chain like "variable.parameter|identifier"
const aceClasses = (type: string) => type.split("|").at(-1)!.split(".").map((p) => "ace_" + p).join(" ");

/** HTML document for an iframe that renders the sample with the original theme CSS. */
export function rstudioDocument(css: string, dark: boolean): string {
  const gutter = SAMPLE.map(
    (_, i) => `<div class="ace_gutter-cell${i === SAMPLE_ACTIVE_LINE ? " ace_gutter-active-line" : ""}">${i + 1}</div>`,
  ).join("");
  const lines = SAMPLE.map(
    (line) =>
      `<div class="ace_line">${line
        .map((t) => (t.ace === "text" ? escapeHtml(t.text) : `<span class="${aceClasses(t.ace)}">${escapeHtml(t.text)}</span>`))
        .join("")}</div>`,
  ).join("");
  // Layout that Ace normally sets itself; the theme provides the colors
  const layout = `
    html, body { margin: 0; height: 100%; overflow: hidden; }
    .ace_editor { position: relative; display: flex; height: 100%; font: 13px/${LINE_HEIGHT}px "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace; }
    .ace_gutter { position: relative; flex: none; width: 44px; padding-top: 8px; }
    .ace_gutter-cell { padding: 0 10px 0 0; text-align: right; height: ${LINE_HEIGHT}px; }
    .ace_scroller { position: relative; flex: 1; overflow: hidden; }
    .ace_content { position: relative; padding-top: 8px; }
    .ace_marker-layer, .ace_text-layer { position: absolute; inset: 8px 0 0 0; }
    .ace_text-layer { padding-left: 6px; }
    .ace_line { height: ${LINE_HEIGHT}px; white-space: pre; }
    .ace_marker-layer .ace_active-line { position: absolute; left: 0; right: 0; height: ${LINE_HEIGHT}px; top: ${SAMPLE_ACTIVE_LINE * LINE_HEIGHT}px; }
    .ace_marker-layer .ace_selection { position: absolute; height: ${LINE_HEIGHT}px; top: ${(SAMPLE_ACTIVE_LINE + 1) * LINE_HEIGHT}px; left: ${6 + 2 * 7.8}px; width: ${7 * 7.8}px; }
    .ace_cursor { position: absolute; top: ${SAMPLE_ACTIVE_LINE * LINE_HEIGHT + 8}px; left: ${6 + 7.8 * 20}px; height: ${LINE_HEIGHT}px; border-left: 2px solid; }
  `;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${layout}</style><style>${css.replace(/<\/style/gi, "")}</style></head>
<body class="rstudio-themes-flat${dark ? " rstudio-themes-dark editor_dark" : ""}">
<div class="ace_editor ace_editor_theme${dark ? " ace_dark" : ""}">
  <div class="ace_gutter"><div class="ace_layer ace_gutter-layer">${gutter}</div></div>
  <div class="ace_scroller"><div class="ace_content">
    <div class="ace_layer ace_marker-layer"><div class="ace_active-line"></div><div class="ace_selection"></div></div>
    <div class="ace_layer ace_text-layer">${lines}</div>
    <div class="ace_cursor"></div>
  </div></div>
</div></body></html>`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: Partial<CSSStyleDeclaration> = {}, text?: string) {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A small mock-up of Positron's window, with the sample in the editor. */
export function positronPreview(theme: ColorTheme, options: { compact?: boolean } = {}): HTMLElement {
  const c = (key: string, fallback?: string) => theme.colors[key] ?? (fallback ? theme.colors[fallback] : undefined) ?? "";
  const root = el("div", {
    display: "grid",
    gridTemplateColumns: options.compact ? "1fr" : "36px 150px 1fr",
    gridTemplateRows: options.compact ? "1fr" : "26px 1fr 22px",
    height: "100%",
    font: '12px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif',
    color: c("foreground"),
    background: c("editor.background"),
    overflow: "hidden",
  });
  root.className = "positron-preview";

  if (!options.compact) {
    const title = el("div", { gridColumn: "1 / -1", background: c("titleBar.activeBackground"), color: c("titleBar.activeForeground"), borderBottom: `1px solid ${c("titleBar.border")}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "11.5px" }, "analysis.R — Positron");
    const activity = el("div", { background: c("activityBar.background"), borderRight: `1px solid ${c("activityBar.border")}`, display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", paddingTop: "10px" });
    for (let i = 0; i < 4; i++) {
      activity.append(el("div", { width: "16px", height: "16px", borderRadius: "3px", background: i === 0 ? c("activityBar.foreground") : c("activityBar.inactiveForeground"), opacity: i === 0 ? "0.9" : "0.6" }));
    }
    const sidebar = el("div", { background: c("sideBar.background"), color: c("sideBar.foreground"), borderRight: `1px solid ${c("sideBar.border")}`, padding: "6px 0", overflow: "hidden" });
    sidebar.append(el("div", { padding: "2px 12px 6px", fontSize: "10.5px", letterSpacing: "0.04em", color: c("sideBarTitle.foreground") }, "EXPLORER"));
    for (const [i, file] of ["data/", "R/", "analysis.R", "report.qmd", "README.md"].entries()) {
      sidebar.append(
        el("div", {
          padding: "1px 12px 1px 18px",
          background: i === 2 ? c("list.activeSelectionBackground") : "transparent",
          color: i === 2 ? c("list.activeSelectionForeground") : "inherit",
        }, file),
      );
    }
    root.append(title, activity, sidebar);
  }

  const main = el("div", { display: "grid", gridTemplateRows: options.compact ? "1fr" : "28px 1fr 92px", minWidth: "0", overflow: "hidden" });
  if (!options.compact) {
    const tabs = el("div", { display: "flex", background: c("editorGroupHeader.tabsBackground"), borderBottom: `1px solid ${c("editorGroupHeader.tabsBorder")}` });
    for (const [i, name] of ["analysis.R", "report.qmd"].entries()) {
      const active = i === 0;
      tabs.append(
        el("div", {
          padding: "5px 14px",
          background: active ? c("tab.activeBackground") : c("tab.inactiveBackground"),
          color: active ? c("tab.activeForeground") : c("tab.inactiveForeground"),
          borderRight: `1px solid ${c("tab.border")}`,
          boxShadow: active ? `inset 0 1px 0 ${c("tab.activeBorderTop")}` : "none",
        }, name),
      );
    }
    main.append(tabs);
  }

  const editor = el("div", { display: "flex", background: c("editor.background"), color: c("editor.foreground"), font: `12.5px/${LINE_HEIGHT}px "SF Mono", Menlo, Consolas, monospace`, padding: "6px 0", overflow: "hidden", position: "relative" });
  const gutter = el("div", { flex: "none", width: "40px", textAlign: "right", paddingRight: "12px", background: c("editorGutter.background", "editor.background"), color: c("editorLineNumber.foreground") });
  const code = el("div", { flex: "1", minWidth: "0", position: "relative" });
  SAMPLE.forEach((line, i) => {
    const active = i === SAMPLE_ACTIVE_LINE;
    gutter.append(el("div", { height: `${LINE_HEIGHT}px`, color: active ? c("editorLineNumber.activeForeground") : "inherit" }, String(i + 1)));
    const row = el("div", { height: `${LINE_HEIGHT}px`, whiteSpace: "pre", paddingLeft: "6px", background: active ? c("editor.lineHighlightBackground") : "transparent", position: "relative" });
    if (i === SAMPLE_ACTIVE_LINE + 1) {
      row.append(el("span", { position: "absolute", left: `${6 + 2 * 7.5}px`, width: `${7 * 7.5}px`, top: "0", bottom: "0", background: c("editor.selectionBackground") }));
    }
    for (const token of line) {
      const style = resolveStyle(theme, token.scopes);
      const span = el("span", { color: style.foreground ?? "inherit", position: "relative" }, token.text);
      if (style.fontStyle?.includes("italic")) span.style.fontStyle = "italic";
      if (style.fontStyle?.includes("bold")) span.style.fontWeight = "bold";
      if (style.fontStyle?.includes("underline")) span.style.textDecoration = "underline";
      row.append(span);
    }
    if (active) row.append(el("span", { position: "absolute", left: `${6 + 7.5 * 20}px`, top: "0", height: `${LINE_HEIGHT}px`, borderLeft: `2px solid ${c("editorCursor.foreground")}` }));
    code.append(row);
  });
  editor.append(gutter, code);
  main.append(editor);

  if (!options.compact) {
    const panel = el("div", { background: c("positronConsole.background", "panel.background"), color: c("positronConsole.foreground", "terminal.foreground"), borderTop: `1px solid ${c("panel.border")}`, font: '12px/18px "SF Mono", Menlo, Consolas, monospace', padding: "0 12px", overflow: "hidden" });
    const header = el("div", { display: "flex", gap: "16px", font: '11px/26px system-ui, sans-serif', color: c("panelTitle.inactiveForeground") });
    header.append(el("span", { color: c("panelTitle.activeForeground"), borderBottom: `1px solid ${c("panelTitle.activeBorder")}` }, "CONSOLE"), el("span", {}, "TERMINAL"));
    panel.append(
      header,
      el("div", {}, "> summary(mtcars$mpg)"),
      el("div", { color: c("terminal.ansiBlue", "terminal.foreground") }, "   Min. 1st Qu.  Median    Mean"),
      el("div", { color: c("positronConsole.errorForeground", "terminal.ansiRed") || "#e05252" }, "Error: object 'mpgg' not found"),
    );
    main.append(panel);
    const status = el("div", { gridColumn: "1 / -1", background: c("statusBar.background"), color: c("statusBar.foreground"), borderTop: `1px solid ${c("statusBar.border")}`, display: "flex", alignItems: "center", gap: "14px", padding: "0 10px", fontSize: "11px" });
    status.append(el("span", {}, "R 4.5.2"), el("span", {}, "Ln 7, Col 21"), el("span", { marginLeft: "auto" }, "UTF-8   R"));
    root.append(main, status);
  } else {
    root.append(main);
  }
  return root;
}
