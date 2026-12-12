import type { CatalogEntry } from "../core/catalog.ts";
import { convertRsTheme, type ColorTheme, type ConversionResult } from "../core/convert.ts";
import { rawUrl } from "../core/url.ts";
import { packageTheme, slugify } from "../core/vsix.ts";
import { themePalette, type ExploreData } from "../core/explore.ts";
import { themeTraits, traitTags, type Traits } from "../core/traits.ts";
import { setUpExplore } from "./explore.ts";
import { positronPreview, rstudioDocument } from "./preview.ts";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

interface Loaded {
  css: string;
  origin: string;
  bundled?: CatalogEntry;
}

let catalog: CatalogEntry[] = [];
let loaded: Loaded | undefined;
let result: ConversionResult | undefined;
let explore: ReturnType<typeof setUpExplore> | undefined;
const traitsByLabel = new Map<string, Traits>();

// ---- Converter --------------------------------------------------------------

function load(css: string, origin: string) {
  if (!/\.ace_/.test(css)) {
    showError(`${origin} doesn't look like an RStudio theme: it has no .ace_ rules.`);
    return;
  }
  const name = convertRsTheme(css).name;
  loaded = { css, origin, bundled: catalog.find((t) => t.rsName === name) };
  $<HTMLInputElement>("#theme-name").value = name.replace(/\s*\{rsthemes\}$/, "");
  convert();
  $("#result").hidden = false;
  $("#result").scrollIntoView({ behavior: "smooth", block: "start" });
}

function convert() {
  if (!loaded) return;
  const name = $<HTMLInputElement>("#theme-name").value.trim() || undefined;
  result = convertRsTheme(loaded.css, { name });
  showError();

  $("#result-origin").textContent = loaded.origin;
  const note = $("#bundled-note");
  note.hidden = !loaded.bundled;
  if (loaded.bundled) {
    note.innerHTML = "";
    note.append(
      "This theme is already included in the extension as ",
      Object.assign(document.createElement("strong"), { textContent: loaded.bundled.label }),
      ". Install the extension and pick it in the color theme picker; no need to convert it.",
    );
  }
  const warnings = $("#warnings");
  warnings.hidden = result.warnings.length === 0;
  warnings.textContent = result.warnings.join(" ");

  showOnMap();
  const traits = $("#traits");
  traits.textContent = `Characteristics: ${traitTags(themeTraits(themePalette(result.theme))).join(" · ")}`;
  traits.hidden = false;

  const iframe = $<HTMLIFrameElement>("#rstudio-preview");
  iframe.srcdoc = rstudioDocument(loaded.css, result.isDark);
  $("#positron-preview").replaceChildren(positronPreview(result.theme));
}

/** Pin a bundled theme on the map, or place a converted one next to its closest themes. */
function showOnMap() {
  const closest = $("#closest");
  closest.hidden = true;
  if (!explore || !loaded || !result) return;
  if (loaded.bundled) {
    explore.placeUserTheme(undefined);
    explore.select(loaded.bundled.label);
    return;
  }
  const nearest = explore.placeUserTheme(result.theme, result.name);
  closest.replaceChildren(
    "Closest included themes: ",
    ...nearest.flatMap((t, k) => {
      const button = Object.assign(document.createElement("button"), { type: "button", className: "link", textContent: t.label });
      button.addEventListener("click", () => {
        explore?.select(t.label);
        $("#explore").scrollIntoView({ behavior: "smooth", block: "start" });
      });
      return k ? [", ", button] : [button];
    }),
    " (see where yours lands on the map below).",
  );
  closest.hidden = false;
}

function showError(message?: string) {
  const error = $("#error");
  error.hidden = !message;
  error.textContent = message ?? "";
}

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function readFile(file: File) {
  load(await file.text(), file.name);
}

function setUpConverter() {
  const drop = $("#drop");
  const fileInput = $<HTMLInputElement>("#file");
  drop.addEventListener("click", () => fileInput.click());
  drop.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), fileInput.click()));
  fileInput.addEventListener("change", () => fileInput.files?.[0] && readFile(fileInput.files[0]));
  for (const type of ["dragenter", "dragover"]) {
    drop.addEventListener(type, (e) => {
      e.preventDefault();
      drop.classList.add("dragging");
    });
  }
  for (const type of ["dragleave", "drop"]) drop.addEventListener(type, () => drop.classList.remove("dragging"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    const file = (e as DragEvent).dataTransfer?.files[0];
    if (file) void readFile(file);
  });
  // Also accept files dropped anywhere on the page
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files[0];
    if (file) void readFile(file);
  });

  $("#url-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>("#url");
    const url = rawUrl(input.value);
    const button = $<HTMLButtonElement>("#url-form button");
    button.disabled = true;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      load(await res.text(), input.value.trim());
    } catch (error) {
      showError(`Couldn't download ${url} (${error instanceof Error ? error.message : error}). If the server doesn't allow it, download the file and drop it here instead.`);
    } finally {
      button.disabled = false;
    }
  });

  $("#paste-form").addEventListener("submit", (e) => {
    e.preventDefault();
    load($<HTMLTextAreaElement>("#paste").value, "Pasted CSS");
  });

  let timer: ReturnType<typeof setTimeout>;
  $("#theme-name").addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(convert, 250);
  });

  $("#download-vsix").addEventListener("click", () => {
    if (!result) return;
    const ext = packageTheme(result.theme, { source: loaded?.origin });
    download(`${slugify(result.name)}.vsix`, ext.vsix as Uint8Array<ArrayBuffer>, "application/zip");
  });
  $("#download-json").addEventListener("click", () => {
    if (!result) return;
    download(`${slugify(result.name)}-color-theme.json`, JSON.stringify(result.theme, null, 2), "application/json");
  });
}

// ---- Gallery ----------------------------------------------------------------

const themeCache = new Map<string, Promise<ColorTheme>>();
const fetchTheme = (entry: { path: string }) => {
  if (!themeCache.has(entry.path)) themeCache.set(entry.path, fetch(entry.path).then((r) => r.json()));
  return themeCache.get(entry.path)!;
};

/** The filters above the map, which apply to the map and the list */
function matchesFilters(theme: { label: string; source: string; dark: boolean }) {
  const value = (id: string) => $<HTMLSelectElement>(id).value;
  const checked = (id: string) => $<HTMLInputElement>(id).checked;
  const query = $<HTMLInputElement>("#filter-query").value.trim().toLowerCase();
  const traits = traitsByLabel.get(theme.label);
  const is = (id: string, key: "contrast" | "colors" | "background") => value(id) === "all" || traits?.[key] === value(id);
  return (
    (value("#filter-source") === "all" || theme.source === value("#filter-source")) &&
    (value("#filter-mode") === "all" || (value("#filter-mode") === "dark") === theme.dark) &&
    is("#filter-contrast", "contrast") &&
    is("#filter-colors", "colors") &&
    is("#filter-background", "background") &&
    (!checked("#filter-readable") || !!traits?.readable) &&
    (!checked("#filter-colorblind") || !!traits?.colorblindFriendly) &&
    (!query || theme.label.toLowerCase().includes(query))
  );
}

function renderGallery() {
  const grid = $("#gallery");
  const entries = catalog.filter(matchesFilters);
  $("#filter-count").textContent = `${entries.length} theme${entries.length === 1 ? "" : "s"}`;
  explore?.filter(matchesFilters);

  const observer = new IntersectionObserver(
    (items) => {
      for (const item of items) {
        if (!item.isIntersecting) continue;
        observer.unobserve(item.target);
        const card = item.target as HTMLElement;
        const entry = entries[Number(card.dataset.index)];
        void fetchTheme(entry).then((theme) => card.querySelector(".card-preview")!.replaceChildren(positronPreview(theme, { compact: true })));
      }
    },
    { rootMargin: "300px" },
  );

  grid.replaceChildren(
    ...entries.map((entry, index) => {
      const card = document.createElement("button");
      card.className = "card";
      card.dataset.index = String(index);
      card.title = `Open ${entry.label} in the converter`;
      const preview = Object.assign(document.createElement("div"), { className: "card-preview" });
      const label = Object.assign(document.createElement("div"), { className: "card-label", textContent: entry.label });
      card.append(preview, label);
      card.addEventListener("click", () => {
        history.replaceState(null, "", `#theme=${entry.file}`);
        void loadBundled(entry);
      });
      observer.observe(card);
      return card;
    }),
  );
}

async function loadBundled(entry: CatalogEntry) {
  const css = await fetch(`rstheme/${entry.file}`).then((r) => r.text());
  load(css, `${entry.label} (included in the extension)`);
}

async function setUpGallery() {
  const [catalogJson, exploreJson] = await Promise.all([
    fetch("catalog.json").then((r) => r.json()),
    fetch("explore.json").then((r) => r.json() as Promise<ExploreData>),
  ]);
  catalog = catalogJson;
  for (const t of exploreJson.themes) traitsByLabel.set(t.label, t.traits);
  explore = setUpExplore({
    data: exploreJson,
    svg: document.querySelector<SVGSVGElement>("#explore-map")!,
    panel: $("#explore .explore-panel"),
    fetchTheme,
    onOpen: (theme) => {
      const entry = catalog.find((t) => t.file === theme.file);
      if (!entry) return;
      history.replaceState(null, "", `#theme=${entry.file}`);
      void loadBundled(entry);
    },
  });
  for (const id of ["#filter-source", "#filter-mode", "#filter-contrast", "#filter-colors", "#filter-background", "#filter-readable", "#filter-colorblind", "#filter-query"]) {
    $(id).addEventListener("input", renderGallery);
  }
  renderGallery();
  // Links like #theme=rstudio/cobalt.rstheme open a bundled theme
  const file = new URLSearchParams(location.hash.slice(1)).get("theme");
  const entry = catalog.find((t) => t.file === file);
  if (entry) void loadBundled(entry);
  // Start the map with RStudio's default theme
  else explore.select("RStudio Textmate");
}

setUpConverter();
void setUpGallery();
