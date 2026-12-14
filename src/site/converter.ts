// The Online Converter page: convert a .rstheme file, compare it with RStudio,
// show where it lands on the map, and download it.

import type { CatalogEntry } from "../core/catalog.ts";
import { convertRsTheme, type ConversionResult } from "../core/convert.ts";
import { themePalette } from "../core/explore.ts";
import { themeTraits, traitTags } from "../core/traits.ts";
import { rawUrl } from "../core/url.ts";
import { packageTheme, slugify } from "../core/vsix.ts";
import { renderComparison } from "./compare.ts";
import { setUpExplore } from "./explore.ts";
import { $, download, fetchRsTheme, fetchTheme, inlineList, link, loadCatalog, loadExplore, themeUrl } from "./shared.ts";

interface Loaded {
  css: string;
  origin: string;
  bundled?: CatalogEntry;
}

let catalog: CatalogEntry[] = [];
let loaded: Loaded | undefined;
let result: ConversionResult | undefined;
let explore: ReturnType<typeof setUpExplore> | undefined;

function load(css: string, origin: string) {
  if (!/\.ace_/.test(css)) {
    showError(`${origin} doesn't look like an RStudio theme: it has no .ace_ rules.`);
    return;
  }
  const name = convertRsTheme(css).name;
  loaded = { css, origin, bundled: catalog.find((t) => t.rsName === name) };
  $<HTMLInputElement>("#theme-name").value = name.replace(/\s*\{rsthemes\}$/, "");
  $("#result").hidden = false;
  convert();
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
    const strong = document.createElement("strong");
    strong.append(link(themeUrl(loaded.bundled), loaded.bundled.label));
    note.replaceChildren(
      "This theme is already included in the extension as ",
      strong,
      ". Install the extension and pick it in the color theme picker; no need to convert it.",
    );
  }
  const warnings = $("#warnings");
  warnings.hidden = result.warnings.length === 0;
  warnings.textContent = result.warnings.join(" ");

  const traits = $("#traits");
  traits.textContent = `Characteristics: ${traitTags(themeTraits(themePalette(result.theme))).join(" · ")}`;
  traits.hidden = false;

  renderComparison($("#result .previews"), loaded.css, result.theme, result.isDark);
  showOnMap();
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
  closest.replaceChildren("Closest included themes: ", ...inlineList(nearest.map((t) => link(themeUrl(t), t.label))), ".");
  closest.hidden = false;
}

function showError(message?: string) {
  const error = $("#error");
  error.hidden = !message;
  error.textContent = message ?? "";
}

async function loadBundled(entry: CatalogEntry) {
  load(await fetchRsTheme(entry), `${entry.label} (included in the extension)`);
}

function setUpInputs() {
  const drop = $("#drop");
  const fileInput = $<HTMLInputElement>("#file");
  const readFile = async (file: File) => load(await file.text(), file.name);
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
  // Accept files dropped anywhere on the page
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
  // Open the theme in the Theme Editor: an included one by its file, a converted one handed over
  $("#customize").addEventListener("click", () => {
    if (!loaded) return;
    if (loaded.bundled) {
      location.href = `/editor.html#theme=${loaded.bundled.file}`;
      return;
    }
    sessionStorage.setItem("theme-editor-source", JSON.stringify({ css: loaded.css, name: $<HTMLInputElement>("#theme-name").value.trim() || result?.name }));
    location.href = "/editor.html#source=converter";
  });
  $("#download-json").addEventListener("click", () => {
    if (!result) return;
    download(`${slugify(result.name)}-color-theme.json`, JSON.stringify(result.theme, null, 2), "application/json");
  });
}

async function setUp() {
  setUpInputs();
  const [catalogJson, exploreJson] = await Promise.all([loadCatalog(), loadExplore()]);
  catalog = catalogJson;
  explore = setUpExplore({
    data: exploreJson,
    svg: document.querySelector<SVGSVGElement>("#explore-map")!,
    panel: $("#map .explore-panel"),
    fetchTheme,
    pageUrl: themeUrl,
    onOpen: (theme) => {
      const entry = catalog.find((t) => t.file === theme.file);
      if (!entry) return;
      history.replaceState(null, "", `#theme=${entry.file}`);
      void loadBundled(entry);
    },
  });
  // Links like #theme=rstudio/cobalt.rstheme open a bundled theme
  const openFromHash = () => {
    const file = new URLSearchParams(location.hash.slice(1)).get("theme");
    const entry = catalog.find((t) => t.file === file);
    if (entry) void loadBundled(entry);
    return !!entry;
  };
  if (!openFromHash() && loaded) showOnMap();
  window.addEventListener("hashchange", openFromHash);
}

void setUp();
