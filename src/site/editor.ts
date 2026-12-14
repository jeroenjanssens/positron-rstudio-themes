// The Theme Editor page: a preview of Positron at full size, and a table with
// every color of the theme, editable in place. The edits (src/core/edits.ts)
// are kept in the URL and in this browser.
//
// The page opens with ?theme / #theme=<file in vendor/> for an included theme,
// or #source=converter for a theme from the Online Converter (handed over in
// sessionStorage). #e=<edits> has the edits. An .rstheme or a Positron theme
// (.json) can also be opened, or dropped on the page.

import type { CatalogEntry } from "../core/catalog.ts";
import { contrast, flatten, parseColor, toHex } from "../core/color.ts";
import { aceTypeForScopes, SEMANTIC_TYPES, type ColorTheme } from "../core/convert.ts";
import {
  decodeEdits,
  decodeText,
  editJsonTheme,
  editsCss,
  editsSettings,
  editTheme,
  encodeEdits,
  encodeText,
  isEmpty,
  partFor,
  partForAce,
  partKeys,
  PARTS,
  themeTypePart,
  type Part,
  type PartEdit,
  type ThemeEdits,
} from "../core/edits.ts";
import { themePalette } from "../core/explore.ts";
import { minContrast, randomCodeColors } from "../core/randomize.ts";
import { resolveStyle } from "../core/textmate.ts";
import { themeTraits, traitTags } from "../core/traits.ts";
import { packageTheme, slugify } from "../core/vsix.ts";
import { POSITRON_HEIGHT, POSITRON_WIDTH, positronPreview, type PositronState } from "./preview/positron.ts";
import { $, download, fetchRsTheme, loadCatalog } from "./shared.ts";

/** What the edits apply to: an .rstheme (included or not), or a Positron theme */
type Base =
  | { kind: "rstheme"; css: string; entry?: CatalogEntry; name?: string }
  | { kind: "json"; json: ColorTheme; name: string };

/** A row of the table: a part, or a single color key */
type Target = { part: Part } | { key: string };
const idOf = (t: Target) => ("part" in t ? `part:${t.part.id}` : `key:${t.key}`);
const targetOf = (id: string): Target | undefined => {
  if (id.startsWith("key:")) return { key: id.slice(4) };
  const part = partFor(id.slice(5));
  return part ? { part } : undefined;
};

const STORAGE = "theme-editor";
const HANDOFF = "theme-editor-source";

let catalog: CatalogEntry[] = [];
let base: Base;
let edits: ThemeEdits = {};
/** The edited theme, as the preview and the downloads have it */
let theme: ColorTheme;
/** The edited theme with its token rules named after their Ace types, to tell what a token is */
let named: ColorTheme;
/** Which color keys each interface part changes */
let keysOfPart = new Map<string, Set<string>>();
/** For Positron themes: the keys the conversion derives from each part, from a converted theme */
let derived = new Map<string, Set<string>>();
/** The elements in the preview that show each row's color */
let shown = new Map<string, HTMLElement[]>();
const undoStack: string[] = [];
const redoStack: string[] = [];

// ---- Colors ----------------------------------------------------------------------

/** #rrggbb and the alpha (0–1) of a color */
function split(color: string | undefined): { hex: string; alpha: number } {
  const c = parseColor(color ?? "") ?? { r: 128, g: 128, b: 128, a: 1 };
  return { hex: toHex({ ...c, a: 1 }).slice(0, 7), alpha: c.a };
}

function join(hex: string, alpha: number): string {
  const c = parseColor(hex)!;
  return toHex({ ...c, a: Math.round(alpha * 100) / 100 });
}

const editorBackground = () => theme.colors["editor.background"] ?? "#ffffff";

/** A row's current style in the edited theme */
function styleOf(target: Target): { color: string; bold?: boolean; italic?: boolean; underline?: boolean } {
  if ("key" in target) return { color: theme.colors[target.key] ?? "" };
  const { part } = target;
  if (part.token) {
    const style = resolveStyle(theme, part.token.scopes);
    const fontStyle = style.fontStyle ?? "";
    return { color: style.foreground ?? theme.colors["editor.foreground"], bold: fontStyle.includes("bold"), italic: fontStyle.includes("italic"), underline: fontStyle.includes("underline") };
  }
  return { color: theme.colors[part.accent ? "textLink.foreground" : part.key] ?? "#808080" };
}

/** Contrast against what the color is shown on, for text-like colors, and the WCAG level it reaches */
function contrastOf(target: Target, color: string): { ratio: number; min: number } | undefined {
  const fg = parseColor(color);
  if (!fg) return undefined;
  // What it's on, over the editor's background where that's translucent
  const editorBg = parseColor(editorBackground()) ?? { r: 255, g: 255, b: 255, a: 1 };
  const on = (key: string) => flatten(parseColor(theme.colors[key] ?? "") ?? editorBg, editorBg);
  const fgOn = (bg: ReturnType<typeof on>) => flatten(fg, bg);
  if ("part" in target) {
    const { part } = target;
    if (part.token || part.id === "text" || part.id.startsWith("bracket") || part.id === "lineNumbers" || part.id === "activeLineNumber") {
      return { ratio: contrast(fgOn(on("editor.background")), on("editor.background")), min: part.id === "lineNumbers" ? 3 : minContrast(part.id) };
    }
    if (part.group === "Console") return { ratio: contrast(fgOn(on("positronConsole.background")), on("positronConsole.background")), min: 4.5 };
    return undefined;
  }
  // A key's foreground is on the background of the same name (statusBar.foreground on statusBar.background)
  const background = backgroundOf(target.key);
  return background && !/inactive|disabled|placeholder|unfocused/i.test(target.key) ? { ratio: contrast(fgOn(on(background)), on(background)), min: 4.5 } : undefined;
}

/** The color key a foreground key's color is shown on, if the theme has it */
function backgroundOf(key: string): string | undefined {
  if (key === "foreground") return "editor.background";
  if (!/Foreground$|\.foreground$/.test(key)) return undefined;
  const candidate = key.replace(/Foreground$/, "Background").replace(/\.foreground$/, ".background");
  return candidate in theme.colors ? candidate : undefined;
}

// ---- State -----------------------------------------------------------------------

const snapshot = () => JSON.stringify(edits);

/** Record the current edits for undo, before changing them */
function remember() {
  undoStack.push(snapshot());
  if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
}

function setPart(id: string, change: PartEdit | undefined) {
  const parts = { ...edits.parts };
  if (change === undefined) delete parts[id];
  else parts[id] = { ...parts[id], ...change };
  edits = { ...edits, parts };
}

function setKey(key: string, value: string | undefined) {
  const keys = { ...edits.keys };
  if (value === undefined) delete keys[key];
  else keys[key] = value;
  edits = { ...edits, keys };
}

const isEdited = (target: Target) => ("part" in target ? Object.keys(edits.parts?.[target.part.id] ?? {}).length > 0 : target.key in (edits.keys ?? {}));

function save() {
  const source = base.kind === "json" ? { json: base.json, name: base.name } : base.entry ? { file: base.entry.file } : { css: base.css, name: base.name };
  try {
    localStorage.setItem(STORAGE, JSON.stringify({ source, edits }));
  } catch {
    // Too big for storage: the link still has the edits
  }
  const params = new URLSearchParams();
  if (base.kind === "rstheme" && base.entry) params.set("theme", base.entry.file);
  else params.set("source", "local");
  if (!isEmpty(edits) || edits.name) params.set("e", encodeEdits(edits));
  history.replaceState(null, "", `#${params.toString().replace(/%2F/g, "/")}`);
}

const defaultName = () => `${(base.kind === "rstheme" ? base.entry?.label ?? base.name : base.name) ?? "Theme"} (custom)`;

/** The theme with the edits: converted with them, or with them applied to the Positron theme */
function edited(name = edits.name || defaultName(), options: { mergeRules?: boolean } = {}): ColorTheme {
  if (base.kind === "json") return editJsonTheme(base.json, { ...edits, name }, derived);
  return editTheme(base.css, { ...edits, name }, options).theme;
}

// ---- The preview ------------------------------------------------------------------

const preview = () => $("#editor-preview");

/** The rows whose color an element in the preview shows, the most specific first */
function targetsOf(element: HTMLElement): Target[] {
  const targets: Target[] = [];
  if (element.dataset.scopes) {
    if (element.dataset.bracket) targets.push({ part: partFor(`bracket${element.dataset.bracket}`)! });
    targets.push({ part: partOfToken(element.dataset.scopes.split(" "), element.dataset.semantic) });
    return targets;
  }
  for (const key of (element.dataset.keys ?? "").split(" ").filter(Boolean)) {
    // The parts that change this key, the one that changes fewest first
    const parts = PARTS.filter((p) => !p.token && (keysOfPart.get(p.id)?.has(key) || p.key === key)).sort((a, b) => (keysOfPart.get(a.id)?.size ?? 1) - (keysOfPart.get(b.id)?.size ?? 1));
    targets.push(...parts.map((part) => ({ part })), { key });
  }
  return targets;
}

/** The part that colors a token: by the rule that wins in this theme, or for a semantic token, its type's */
function partOfToken(scopes: string[], semantic?: string): Part {
  if (semantic && theme.semanticTokenColors?.[semantic]) {
    const type = SEMANTIC_TYPES.find(([selector]) => selector === semantic)?.[1];
    if (type) return partForAce(type);
  }
  // What the token is, whatever the theme (a tag is an HTML tag, even where a
  // theme colors it with its .ace_meta.ace_tag); but one of the theme's own
  // types that no part covers, like Cobalt's .ace_support, where that colors it
  const type = aceTypeForScopes(scopes, named);
  if (partForAce(type).id === "text" && !/^(text|identifier)$/.test(type)) return themeTypePart(type);
  return partForAce(aceTypeForScopes(scopes));
}

/**
 * The rows whose color the preview shows only in its other state: the
 * current line, which Positron highlights only when nothing is selected
 */
const CURRENT_LINE_ROWS = new Set(["part:line", "key:editor.lineHighlightBackground", "key:editor.lineHighlightBorder"]);
/** The preview's state: a word selected, or while such a row is pointed at or edited, the cursor on an empty line */
let previewState: PositronState = "selection";

/** Show the preview in a state, for a row (or back to the usual one) */
function showState(id: string | undefined) {
  const next: PositronState = id && CURRENT_LINE_ROWS.has(id) ? "current-line" : "selection";
  if (next === previewState) return;
  previewState = next;
  renderPreview();
}

function renderPreview() {
  const node = positronPreview(theme, previewState);
  Object.assign(node.style, { position: "relative", width: `${POSITRON_WIDTH}px`, height: `${POSITRON_HEIGHT}px` });
  node.setAttribute("aria-hidden", "true");
  const old = preview().querySelector(".positron-preview");
  if (old) old.replaceWith(node);
  else preview().prepend(node);
  // Which elements show each row's color
  shown = new Map();
  for (const element of node.querySelectorAll<HTMLElement>("[data-scopes], [data-keys]")) {
    for (const target of targetsOf(element)) {
      const id = idOf(target);
      shown.set(id, [...(shown.get(id) ?? []), element]);
    }
  }
}

/** Outline every element that shows a row's color */
function outline(id: string | undefined) {
  const layer = $(".editor-outlines", preview());
  if (!id) {
    layer.replaceChildren();
    return;
  }
  const frame = preview().getBoundingClientRect();
  layer.replaceChildren(
    ...(shown.get(id) ?? []).map((element) => {
      const box = element.getBoundingClientRect();
      const node = Object.assign(document.createElement("div"), { className: "editor-outline" });
      Object.assign(node.style, { left: `${box.left - frame.left}px`, top: `${box.top - frame.top}px`, width: `${box.width}px`, height: `${box.height}px` });
      return node;
    }),
  );
}

/**
 * Whether the point is on what an element shows: for text, on the text
 * itself (a label's box is often much wider), else anywhere on its box.
 */
function hits(element: HTMLElement, x: number, y: number): boolean {
  const text = [...element.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
  if (!text) return true;
  const range = document.createRange();
  range.selectNodeContents(text);
  return [...range.getClientRects()].some((r) => x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 1 && y <= r.bottom + 1);
}

/** What's at a point in the preview, most specific first */
function targetsAt(x: number, y: number): Target[] {
  const targets: Target[] = [];
  // Everything under the point, from the top: the mock's boxes are stacked, not nested
  for (const element of document.elementsFromPoint(x, y)) {
    if (!(element instanceof HTMLElement) || !element.closest(".positron-preview")) continue;
    if (!(element.dataset.scopes || element.dataset.keys) || !hits(element, x, y)) continue;
    for (const target of targetsOf(element)) if (!targets.some((t) => idOf(t) === idOf(target))) targets.push(target);
  }
  return targets;
}

const describe = (t: Target) => ("part" in t ? t.part.label : t.key);

function setUpPicking() {
  const tip = $(".editor-tip", preview());
  let cycle = 0;
  let lastPoint = "";
  preview().addEventListener("pointermove", (event) => {
    const targets = targetsAt(event.clientX, event.clientY);
    if (!targets.length) {
      tip.hidden = true;
      highlight(undefined);
      return;
    }
    const target = targets[0];
    highlight(idOf(target));
    tip.textContent = `${describe(target)} · ${split(styleOf(target).color).hex}${targets.length > 1 ? "  (⇧-click for more)" : ""}`;
    const frame = preview().getBoundingClientRect();
    Object.assign(tip.style, { left: `${Math.min(event.clientX - frame.left + 12, frame.width - 280)}px`, top: `${event.clientY - frame.top + 16}px` });
    tip.hidden = false;
  });
  preview().addEventListener("pointerleave", () => {
    tip.hidden = true;
    highlight(undefined);
  });
  preview().addEventListener("click", (event) => {
    const targets = targetsAt(event.clientX, event.clientY);
    if (!targets.length) return;
    // Shift-click again on the same spot for the next thing under the pointer
    const point = `${Math.round(event.clientX / 4)},${Math.round(event.clientY / 4)}`;
    cycle = event.shiftKey && point === lastPoint ? (cycle + 1) % targets.length : 0;
    lastPoint = point;
    reveal(targets[cycle]);
  });
}

/** Outline a row's elements in the preview, and mark its row in the table */
function highlight(id: string | undefined) {
  outline(id);
  for (const row of document.querySelectorAll(".editor-table tr.hovered")) row.classList.remove("hovered");
  if (id) rowFor(id)?.classList.add("hovered");
}

// ---- The table -------------------------------------------------------------------

const rows = new Map<string, HTMLTableRowElement>();
const rowFor = (id: string) => rows.get(id);
/** Whether the color keys' group is open */
let keysOpen = false;

const GROUPS = ["Code", "Editor", "Window", "Console"] as const;

/** The theme's own token types that no part covers, like Cobalt's .ace_support */
function themeTypes(): Part[] {
  const types = new Set<string>();
  for (const rule of named.tokenColors) {
    const type = rule.name?.startsWith(".ace_") ? rule.name.slice(5).replaceAll(".ace_", ".") : undefined;
    if (type && partForAce(type).id === "text" && !/^(text|identifier)$/.test(type)) types.add(type);
  }
  return [...types].sort().map(themeTypePart);
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** A row of the table, with inputs that change the color right away */
function buildRow(target: Target): HTMLTableRowElement {
  const id = idOf(target);
  const part = "part" in target ? target.part : undefined;
  const key = "key" in target ? target.key : undefined;
  const row = element("tr", { className: "editor-row" });
  row.dataset.target = id;

  const name = element("td", { className: "editor-name" }, element("div", { className: key ? "editor-key" : "editor-label", textContent: part ? part.label : key! }));
  if (part?.hint) name.append(element("div", { className: "editor-hint muted", textContent: part.hint }));

  const color = element("input", { type: "color", className: "editor-color", title: "Pick a color" });
  color.setAttribute("aria-label", `Color of ${describe(target)}`);
  const hex = element("input", { type: "text", className: "form-control form-control-sm editor-hex", spellcheck: false });
  hex.setAttribute("aria-label", `Color of ${describe(target)}, as text`);
  const alpha = key ? element("input", { type: "number", min: "0", max: "100", step: "5", className: "form-control form-control-sm editor-alpha", title: "Opacity, %" }) : undefined;
  alpha?.setAttribute("aria-label", `Opacity of ${key}, in percent`);
  const apply = (value: string) => {
    if (part) setPart(part.id, { color: value });
    else setKey(key!, value);
    update();
  };
  // While dragging in the picker: live, but one undo step for the whole drag
  let dragging = false;
  color.addEventListener("input", () => {
    if (!dragging) remember();
    dragging = true;
    const a = alpha ? Number(alpha.value) / 100 : 1;
    apply(a < 1 ? join(color.value, a) : color.value);
  });
  color.addEventListener("change", () => (dragging = false));
  hex.addEventListener("change", () => {
    const value = parseColor(hex.value.trim());
    if (!value) return;
    remember();
    apply(toHex(value));
  });
  alpha?.addEventListener("focus", () => remember());
  alpha?.addEventListener("input", () => apply(join(color.value, Math.min(100, Math.max(0, Number(alpha.value))) / 100)));
  const colorCell = element("td", { className: "editor-color-cell" }, element("div", { className: "editor-color-row" }, color, hex, ...(alpha ? [alpha] : [])));

  const flags = (["bold", "italic", "underline"] as const).map((flag) => {
    const cell = element("td", { className: "editor-flag-col" });
    if (part?.token) {
      const box = element("input", { type: "checkbox", className: `form-check-input editor-${flag}` });
      box.setAttribute("aria-label", `${flag[0].toUpperCase()}${flag.slice(1)}: ${part.label}`);
      box.addEventListener("change", () => {
        remember();
        setPart(part.id, { [flag]: box.checked });
        update();
      });
      cell.append(box);
    }
    return cell;
  });

  const notes = element("td", { className: "editor-notes" });
  const reset = element("button", { type: "button", className: "btn btn-sm btn-link editor-reset-one", textContent: "Reset", title: "Back to the theme's color" });
  reset.addEventListener("click", () => {
    remember();
    if (part) setPart(part.id, undefined);
    else setKey(key!, undefined);
    update();
  });
  row.append(name, colorCell, ...flags, notes, element("td", {}, reset));
  // Pointing at a row, or editing it: its elements outlined, in the state that shows them
  const active = () => row.contains(document.activeElement);
  row.addEventListener("pointerenter", () => {
    showState(id);
    outline(id);
  });
  row.addEventListener("pointerleave", () => {
    if (!active()) showState(undefined);
    outline(undefined);
  });
  row.addEventListener("focusin", () => showState(id));
  row.addEventListener("focusout", () => setTimeout(() => !active() && !row.matches(":hover") && showState(undefined)));
  rows.set(id, row);
  return row;
}

/** Labels for a row: contrast, changed, not in the preview, what it follows */
function noteBadges(target: Target, color: string): HTMLElement[] {
  const badges: HTMLElement[] = [];
  const badge = (text: string, className: string, title: string) => badges.push(element("span", { className: `badge ${className}`, textContent: text, title }));
  const ratio = contrastOf(target, color);
  if (ratio) {
    const level = ratio.ratio >= 7 ? "AAA" : ratio.ratio >= ratio.min ? "AA" : undefined;
    if (level) badge(`${ratio.ratio.toFixed(1)}:1 ${level}`, "rt-badge-ok", `Contrast with the background; WCAG ${level}`);
    else badge(`${ratio.ratio.toFixed(1)}:1 Low contrast`, "rt-badge-warn", `Contrast with the background; ${ratio.min}:1 or more is readable (WCAG AA)`);
  }
  if (isEdited(target)) badge("Changed", "rt-badge-info", "You changed this");
  if (!shown.has(idOf(target)) && !CURRENT_LINE_ROWS.has(idOf(target))) badge("Not in the preview", "rt-badge-muted", "The preview doesn't show this color");
  if ("key" in target) {
    const from = PARTS.filter((p) => !p.token && keysOfPart.get(p.id)?.has(target.key) && p.key !== target.key);
    if (from.length) badge(`Follows ${from[0].label}`, "editor-follows", `Changes with ${from.map((p) => p.label).join(", ")}; a color set here wins`);
  }
  return badges;
}

/** Whether a row passes the search and the filter */
function visible(target: Target, color: string): boolean {
  const q = $<HTMLInputElement>("#editor-search").value.trim().toLowerCase();
  if (q && !`${describe(target)} ${"part" in target ? `${target.part.hint ?? ""} ${target.part.id}` : ""}`.toLowerCase().includes(q)) return false;
  const filter = $<HTMLSelectElement>("#editor-filter").value;
  if (filter === "changed") return isEdited(target);
  if (filter === "contrast") {
    const ratio = contrastOf(target, color);
    return !!ratio && ratio.ratio < ratio.min;
  }
  if (filter === "preview") return shown.has(idOf(target));
  return true;
}

/** Build the table's rows for this base: the parts by group, the theme's own types, and every color key */
function buildTable() {
  const table = $<HTMLTableElement>("#editor-table");
  for (const body of table.querySelectorAll("tbody")) body.remove();
  rows.clear();
  const group = (title: string, targets: Target[], options: { toggle?: boolean } = {}) => {
    const body = element("tbody", { className: "editor-group" });
    const head = element("th", { colSpan: 7 });
    if (options.toggle) {
      const button = element("button", { type: "button", className: "editor-group-toggle", textContent: title });
      button.setAttribute("aria-expanded", String(keysOpen));
      button.addEventListener("click", () => {
        keysOpen = !keysOpen;
        button.setAttribute("aria-expanded", String(keysOpen));
        refreshTable();
      });
      head.append(button);
    } else head.textContent = title;
    body.append(element("tr", { className: "editor-group-row" }, head), ...targets.map(buildRow));
    if (options.toggle) body.dataset.keys = "true";
    table.append(body);
  };
  const types = themeTypes();
  for (const g of GROUPS) {
    const parts = PARTS.filter((p) => p.group === g);
    group(g, [...parts, ...(g === "Code" ? types : [])].map((part) => ({ part })));
  }
  group(`All color keys (${Object.keys(theme.colors).length})`, Object.keys(theme.colors).sort().map((key) => ({ key })), { toggle: true });
}

/** Update every row's values and labels, and which rows show */
function refreshTable() {
  let count = 0;
  const q = $<HTMLInputElement>("#editor-search").value.trim();
  for (const [id, row] of rows) {
    const target = targetOf(id)!;
    const style = styleOf(target);
    const inKeys = "key" in target;
    const show = visible(target, style.color) && (!inKeys || keysOpen || !!q || $<HTMLSelectElement>("#editor-filter").value !== "all");
    row.hidden = !show;
    if (!show) continue;
    count++;
    const { hex, alpha } = split(style.color);
    const color = $<HTMLInputElement>(".editor-color", row);
    const text = $<HTMLInputElement>(".editor-hex", row);
    if (document.activeElement !== color) color.value = hex;
    if (document.activeElement !== text) text.value = alpha < 1 ? join(hex, alpha) : hex;
    const opacity = row.querySelector<HTMLInputElement>(".editor-alpha");
    if (opacity && document.activeElement !== opacity) opacity.value = String(Math.round(alpha * 100));
    for (const flag of ["bold", "italic", "underline"] as const) {
      const box = row.querySelector<HTMLInputElement>(`.editor-${flag}`);
      if (box) box.checked = !!style[flag];
    }
    $<HTMLButtonElement>(".editor-reset-one", row).disabled = !isEdited(target);
    row.classList.toggle("edited", isEdited(target));
    $(".editor-notes", row).replaceChildren(...noteBadges(target, style.color));
  }
  // Open the keys' group while searching or filtering, and say how many rows show
  for (const body of document.querySelectorAll<HTMLElement>(".editor-group")) {
    const any = [...body.querySelectorAll<HTMLElement>("tr.editor-row")].some((r) => !r.hidden);
    (body.querySelector(".editor-group-row") as HTMLElement).hidden = !any && !body.dataset.keys;
  }
  $("#editor-count").textContent = `${count} shown`;
}

/** Show a row: scroll the table (not the page) to it, and flash it */
function reveal(target: Target) {
  const id = idOf(target);
  if ("key" in target && !keysOpen) {
    keysOpen = true;
    document.querySelector(".editor-group-toggle")?.setAttribute("aria-expanded", "true");
    refreshTable();
  }
  let row = rowFor(id);
  // Hidden by the search or filter: clear them
  if (row?.hidden) {
    $<HTMLInputElement>("#editor-search").value = "";
    $<HTMLSelectElement>("#editor-filter").value = "all";
    refreshTable();
    row = rowFor(id);
  }
  if (!row) return;
  const box = $("#editor-table-box");
  const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
  box.scrollTo({ top: top - box.clientHeight / 3, behavior: "smooth" });
  row.classList.remove("flash");
  void row.offsetWidth;
  row.classList.add("flash");
  $<HTMLInputElement>(".editor-hex", row).focus({ preventScroll: true });
}

// ---- Rendering -------------------------------------------------------------------

let frame = 0;
/** Re-render on the next frame, at most once per frame (color pickers fire often) */
function update() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(render);
}

function render() {
  theme = edited();
  named = base.kind === "json" ? theme : edited(undefined, { mergeRules: false });
  renderPreview();
  $("#editor-traits").textContent = `Characteristics: ${traitTags(themeTraits(themePalette(theme))).join(" · ")}`;
  refreshTable();
  renderSettings();
  $<HTMLButtonElement>("#editor-undo").disabled = undoStack.length === 0;
  $<HTMLButtonElement>("#editor-redo").disabled = redoStack.length === 0;
  $<HTMLButtonElement>("#editor-reset").disabled = isEmpty(edits);
  $<HTMLButtonElement>("#editor-rstheme").hidden = base.kind === "json";
  save();
}

function renderSettings() {
  const box = $("#editor-settings");
  box.hidden = base.kind !== "rstheme" || !base.entry || isEmpty(edits);
  if (box.hidden || base.kind !== "rstheme") return;
  $("#editor-settings-theme").textContent = base.entry!.label;
  $("#editor-settings-json").textContent = JSON.stringify(editsSettings(base.css, edits, base.entry!.label), null, 2);
}

// ---- Loading -------------------------------------------------------------------------

/** Which keys each interface part changes: probed, or for a Positron theme, by the derived keys */
function probeKeys(): Map<string, Set<string>> {
  if (base.kind === "rstheme") return partKeys(base.css);
  const result = new Map<string, Set<string>>();
  const before = base.json.colors;
  for (const part of PARTS) {
    if (part.token) continue;
    const after = editJsonTheme(base.json, { parts: { [part.id]: { color: "#ff00ee" } } }, derived).colors;
    result.set(part.id, new Set(Object.keys(after).filter((k) => after[k] !== before[k])));
  }
  return result;
}

async function loadBase(next: Base, nextEdits: ThemeEdits) {
  base = next;
  edits = nextEdits;
  if (next.kind === "json" && !derived.size) {
    const reference = catalog.find((t) => t.label === "RStudio Textmate") ?? catalog[0];
    derived = partKeys(await fetchRsTheme(reference));
  }
  $<HTMLInputElement>("#editor-name").value = edits.name ?? "";
  $<HTMLInputElement>("#editor-name").placeholder = defaultName();
  const picker = $<HTMLSelectElement>("#editor-theme");
  const local = picker.querySelector<HTMLOptionElement>('option[value="local"]')!;
  const entry = next.kind === "rstheme" ? next.entry : undefined;
  local.hidden = !!entry;
  if (!entry) local.textContent = next.name ?? "Your theme";
  picker.value = entry?.file ?? "local";
  theme = edited();
  named = next.kind === "json" ? theme : edited(undefined, { mergeRules: false });
  keysOfPart = probeKeys();
  buildTable();
  render();
}

type Stored = { source: { file?: string; css?: string; json?: ColorTheme; name?: string }; edits: ThemeEdits };

async function initialBase(): Promise<[Base, ThemeEdits]> {
  const params = new URLSearchParams(location.hash.slice(1));
  const fromUrl = params.get("e") ? decodeEdits(params.get("e")!) : undefined;
  const stored = (() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE) ?? "null") as Stored | null;
    } catch {
      return null;
    }
  })();
  const entryFor = (file: string | null | undefined) => catalog.find((t) => t.file === file);
  const fromStored = async (s: Stored): Promise<Base | undefined> => {
    const e = entryFor(s.source.file);
    if (e) return { kind: "rstheme", css: await fetchRsTheme(e), entry: e };
    if (s.source.json) return { kind: "json", json: s.source.json, name: s.source.name ?? s.source.json.name ?? "Your theme" };
    if (s.source.css) return { kind: "rstheme", css: s.source.css, name: s.source.name };
    return undefined;
  };

  const handoff = sessionStorage.getItem(HANDOFF);
  if (params.get("source") === "converter" && handoff) {
    sessionStorage.removeItem(HANDOFF);
    const { css, name } = JSON.parse(handoff) as { css: string; name: string };
    return [{ kind: "rstheme", css, name }, { name: `${name} (custom)` }];
  }
  if (params.get("source") === "link" && params.get("css")) {
    const css = decodeText(params.get("css")!);
    if (css) return [{ kind: "rstheme", css, name: params.get("name") ?? undefined }, fromUrl ?? {}];
  }
  const entry = entryFor(params.get("theme"));
  if (entry) return [{ kind: "rstheme", css: await fetchRsTheme(entry), entry }, fromUrl ?? (stored?.source.file === entry.file ? stored.edits : {})];
  if (stored && (params.get("source") === "local" || !params.toString())) {
    const b = await fromStored(stored);
    if (b) return [b, fromUrl ?? stored.edits];
  }
  const fallback = catalog.find((t) => t.label === "RStudio Textmate") ?? catalog[0];
  return [{ kind: "rstheme", css: await fetchRsTheme(fallback), entry: fallback }, {}];
}

/** JSON with comments and trailing commas, like VS Code's theme files */
function parseJsonc(text: string): unknown {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      // A string, with its escapes, as it is
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1;
      if (i === 0) break;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

/** Open a file: an .rstheme (or its CSS), or a Positron theme */
async function openFile(file: File) {
  const error = $("#editor-error");
  error.hidden = true;
  const text = await file.text();
  try {
    if (/\.jsonc?$/i.test(file.name) || /^\s*[{[]/.test(text)) {
      const json = parseJsonc(text) as Partial<ColorTheme>;
      if (!json || typeof json !== "object" || (!json.colors && !json.tokenColors)) throw new Error("It has no colors or token colors.");
      const name = json.name ?? file.name.replace(/(-color-theme)?\.jsonc?$/i, "");
      const theme: ColorTheme = { type: "dark", colors: {}, tokenColors: [], ...json, name } as ColorTheme;
      if (Array.isArray(theme.tokenColors) === false) throw new Error("Its tokenColors refer to another file; open the theme with its token colors in it.");
      await loadBase({ kind: "json", json: theme, name }, {});
    } else {
      if (!/\.ace_|rs-theme-name/.test(text)) throw new Error("It doesn't look like an RStudio theme.");
      const name = /rs-theme-name:\s*([^*]*?)\s*\*\//.exec(text)?.[1] ?? file.name.replace(/\.(rstheme|css)$/i, "");
      await loadBase({ kind: "rstheme", css: text, name }, {});
    }
    undoStack.length = redoStack.length = 0;
  } catch (e) {
    error.textContent = `Couldn't open ${file.name}: ${e instanceof Error ? e.message : e}`;
    error.hidden = false;
  }
}

// ---- Controls ------------------------------------------------------------------------

function setUpControls() {
  const picker = $<HTMLSelectElement>("#editor-theme");
  picker.addEventListener("change", async () => {
    // Keep the edits: they apply to any theme
    if (picker.value === "local") return;
    const entry = catalog.find((t) => t.file === picker.value)!;
    await loadBase({ kind: "rstheme", css: await fetchRsTheme(entry), entry }, edits);
  });
  $<HTMLInputElement>("#editor-name").addEventListener("change", (e) => {
    remember();
    edits = { ...edits, name: (e.target as HTMLInputElement).value.trim() || undefined };
    update();
  });
  const undo = () => {
    if (!undoStack.length) return;
    redoStack.push(snapshot());
    edits = JSON.parse(undoStack.pop()!);
    update();
  };
  const redo = () => {
    if (!redoStack.length) return;
    undoStack.push(snapshot());
    edits = JSON.parse(redoStack.pop()!);
    update();
  };
  $("#editor-undo").addEventListener("click", undo);
  $("#editor-redo").addEventListener("click", redo);
  $("#editor-reset").addEventListener("click", () => {
    remember();
    edits = { name: edits.name };
    update();
  });
  $("#editor-randomize").addEventListener("click", () => {
    remember();
    // The code's colors: the parts, the theme's own token types, and the rainbow brackets
    const ids = [...PARTS.filter((p) => p.token || p.id.startsWith("bracket")).map((p) => p.id), ...themeTypes().map((p) => p.id)];
    const colors = randomCodeColors(editorBackground(), ids);
    const parts = { ...edits.parts };
    // The accent can come from the code's colors (Cobalt's from its strings): keep the window's as it is
    if (base.kind === "rstheme" && !parts.accent?.color) parts.accent = { color: theme.colors["textLink.foreground"] };
    for (const [id, color] of Object.entries(colors)) parts[id] = { ...parts[id], color };
    edits = { ...edits, parts };
    update();
  });
  document.addEventListener("keydown", (e) => {
    if (!(e.metaKey || e.ctrlKey) || (e.target as HTMLElement).matches("input[type=text], input[type=search], input[type=number], textarea")) return;
    if (e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    }
  });
  $("#editor-search").addEventListener("input", refreshTable);
  $("#editor-filter").addEventListener("change", refreshTable);

  // Opening files: with the button, or dropped anywhere on the page
  const input = $<HTMLInputElement>("#editor-file");
  $("#editor-upload").addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    if (input.files?.[0]) void openFile(input.files[0]);
    input.value = "";
  });
  const drop = $("#editor-drop");
  let depth = 0;
  document.addEventListener("dragenter", (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    depth++;
    drop.hidden = false;
  });
  document.addEventListener("dragleave", () => {
    if (--depth <= 0) drop.hidden = true;
  });
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    depth = 0;
    drop.hidden = true;
    const file = e.dataTransfer?.files[0];
    if (file) void openFile(file);
  });

  const name = () => edits.name || defaultName();
  const from = () => (base.kind === "rstheme" ? base.entry?.label ?? base.name : base.name) ?? "a theme";
  $("#editor-vsix").addEventListener("click", () => {
    const ext = packageTheme(theme, { source: `Edited in the theme editor, from ${from()}` });
    download(`${slugify(name())}.vsix`, ext.vsix as Uint8Array<ArrayBuffer>, "application/zip");
  });
  $("#editor-json").addEventListener("click", () => download(`${slugify(name())}-color-theme.json`, JSON.stringify(theme, null, 2), "application/json"));
  $("#editor-rstheme").addEventListener("click", () => {
    if (base.kind !== "rstheme") return;
    const css = base.css.replace(/(\/\*\s*rs-theme-name:\s*)([^*]*?)(\s*\*\/)/, `$1${name()}$3`);
    download(`${slugify(name())}.rstheme`, css + editsCss(edits), "text/css");
  });
  const copy = async (button: HTMLButtonElement, text: string) => {
    await navigator.clipboard.writeText(text);
    const before = button.textContent;
    button.textContent = "Copied";
    setTimeout(() => (button.textContent = before), 1500);
  };
  $<HTMLButtonElement>("#editor-link").addEventListener("click", (e) => {
    // A theme that isn't on the website: the link carries an .rstheme along; a Positron theme is too big
    let url = location.href;
    if (base.kind === "rstheme" && !base.entry) {
      const params = new URLSearchParams(location.hash.slice(1));
      params.set("source", "link");
      params.set("css", encodeText(base.css));
      if (base.name) params.set("name", base.name);
      url = `${location.origin}${location.pathname}#${params}`;
    }
    void copy(e.currentTarget as HTMLButtonElement, url);
  });
  $<HTMLButtonElement>("#editor-copy-settings").addEventListener("click", (e) => void copy(e.currentTarget as HTMLButtonElement, $("#editor-settings-json").textContent ?? ""));
}

async function setUp() {
  catalog = await loadCatalog();
  $<HTMLSelectElement>("#editor-theme").replaceChildren(
    Object.assign(document.createElement("option"), { value: "local", textContent: "Your theme", hidden: true }),
    ...catalog.map((t) => Object.assign(document.createElement("option"), { value: t.file, textContent: t.label })),
  );
  setUpControls();
  setUpPicking();
  const [first, firstEdits] = await initialBase();
  await loadBase(first, firstEdits);
}

void setUp();
