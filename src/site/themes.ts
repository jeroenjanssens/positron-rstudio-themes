// The Browse Themes page: every included theme on a map and in a grid, with
// filters, and a dialog that compares a theme in RStudio and Positron.
//
// The filters and the pinned theme are kept in the URL, e.g.
// themes.html#mode=dark&readable=1&theme=rstudio/cobalt.rstheme

import type { CatalogEntry } from "../core/catalog.ts";
import type { Traits } from "../core/traits.ts";
import { traitTags } from "../core/traits.ts";
import { renderComparison } from "./compare.ts";
import { setUpExplore } from "./explore.ts";
import { POSITRON_CODE, POSITRON_HEIGHT, POSITRON_WIDTH, positronPreview } from "./preview/positron.ts";
import { cropToFit } from "./preview/scale.ts";
import { $, fetchRsTheme, fetchTheme, loadCatalog, loadExplore, SOURCE_LABELS, themeUrl } from "./shared.ts";

const SELECTS = { source: "#filter-source", mode: "#filter-mode", contrast: "#filter-contrast", colors: "#filter-colors", background: "#filter-background" };
const CHECKS = { readable: "#filter-readable", colorblind: "#filter-colorblind" };
const QUERY = "#filter-query";

let catalog: CatalogEntry[] = [];
let explore: ReturnType<typeof setUpExplore> | undefined;
const traitsByLabel = new Map<string, Traits>();

const value = (id: string) => $<HTMLSelectElement>(id).value;
const checked = (id: string) => $<HTMLInputElement>(id).checked;

/** The filters, which apply to the map and the grid */
function matchesFilters(theme: { label: string; source: string; dark: boolean }) {
  const query = $<HTMLInputElement>(QUERY).value.trim().toLowerCase();
  const traits = traitsByLabel.get(theme.label);
  const is = (id: string, key: "contrast" | "colors" | "background") => value(id) === "all" || traits?.[key] === value(id);
  return (
    (value(SELECTS.source) === "all" || theme.source === value(SELECTS.source)) &&
    (value(SELECTS.mode) === "all" || (value(SELECTS.mode) === "dark") === theme.dark) &&
    is(SELECTS.contrast, "contrast") &&
    is(SELECTS.colors, "colors") &&
    is(SELECTS.background, "background") &&
    (!checked(CHECKS.readable) || !!traits?.readable) &&
    (!checked(CHECKS.colorblind) || !!traits?.colorblindFriendly) &&
    (!query || theme.label.toLowerCase().includes(query))
  );
}

// ---- URL state ----------------------------------------------------------------

function readHash() {
  const params = new URLSearchParams(location.hash.slice(1));
  for (const [key, id] of Object.entries(SELECTS)) {
    const select = $<HTMLSelectElement>(id);
    const v = params.get(key);
    if (v && [...select.options].some((o) => o.value === v)) select.value = v;
  }
  for (const [key, id] of Object.entries(CHECKS)) $<HTMLInputElement>(id).checked = params.get(key) === "1";
  $<HTMLInputElement>(QUERY).value = params.get("q") ?? "";
  return params.get("theme");
}

function writeHash(theme?: string | null) {
  const params = new URLSearchParams();
  for (const [key, id] of Object.entries(SELECTS)) if (value(id) !== "all") params.set(key, value(id));
  for (const [key, id] of Object.entries(CHECKS)) if (checked(id)) params.set(key, "1");
  const query = $<HTMLInputElement>(QUERY).value.trim();
  if (query) params.set("q", query);
  const current = theme === undefined ? new URLSearchParams(location.hash.slice(1)).get("theme") : theme;
  if (current) params.set("theme", current);
  const hash = params.toString().replace(/%2F/g, "/");
  history.replaceState(null, "", hash ? `#${hash}` : location.pathname);
}

// ---- List -----------------------------------------------------------------------

function render() {
  const grid = $("#gallery");
  const entries = catalog.filter(matchesFilters);
  $("#filter-count").textContent = `${entries.length} theme${entries.length === 1 ? "" : "s"}`;
  explore?.filter(matchesFilters);

  // Render the previews once they scroll into view
  const observer = new IntersectionObserver(
    (items) => {
      for (const item of items) {
        if (!item.isIntersecting) continue;
        observer.unobserve(item.target);
        const card = item.target as HTMLElement;
        const entry = entries[Number(card.dataset.index)];
        void fetchTheme(entry).then((theme) =>
          card.querySelector(".theme-card-preview")!.replaceChildren(cropToFit(positronPreview(theme), POSITRON_WIDTH, POSITRON_HEIGHT, POSITRON_CODE)),
        );
      }
    },
    { rootMargin: "300px" },
  );

  grid.replaceChildren(
    ...entries.map((entry, index) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "theme-card";
      card.dataset.index = String(index);
      card.title = `Compare ${entry.label} with RStudio`;
      const preview = Object.assign(document.createElement("div"), { className: "theme-card-preview" });
      const label = Object.assign(document.createElement("div"), { className: "theme-card-label", textContent: entry.label });
      card.append(preview, label);
      card.addEventListener("click", () => {
        explore?.select(entry.label);
        void compare(entry);
      });
      observer.observe(card);
      return card;
    }),
  );
}

// ---- Comparison dialog ----------------------------------------------------------

async function compare(entry: CatalogEntry) {
  writeHash(entry.file);
  const dialog = $<HTMLDialogElement>("#compare");
  $("#compare-title").textContent = entry.label;
  const traits = traitsByLabel.get(entry.label);
  $("#compare-meta").textContent = [SOURCE_LABELS[entry.source], entry.dark ? "dark" : "light", ...(traits ? traitTags(traits) : [])].join(" · ");
  $<HTMLAnchorElement>("#compare-page").href = themeUrl(entry);
  $<HTMLAnchorElement>("#compare-edit").href = `/editor.html#theme=${entry.file}`;
  const previews = $("#compare .previews");
  previews.replaceChildren();
  if (!dialog.open) dialog.showModal();
  const [css, theme] = await Promise.all([fetchRsTheme(entry), fetchTheme(entry)]);
  if ($("#compare-title").textContent === entry.label) renderComparison(previews, css, theme, entry.dark);
}

function setUpDialog() {
  const dialog = $<HTMLDialogElement>("#compare");
  $("#compare-close").addEventListener("click", () => dialog.close());
  // Close when clicking the backdrop
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
}

async function setUp() {
  const pinned = readHash();
  setUpDialog();
  const [catalogJson, exploreJson] = await Promise.all([loadCatalog(), loadExplore()]);
  catalog = catalogJson;
  for (const t of exploreJson.themes) traitsByLabel.set(t.label, t.traits);
  explore = setUpExplore({
    data: exploreJson,
    svg: document.querySelector<SVGSVGElement>("#explore-map")!,
    panel: $(".explore-panel"),
    fetchTheme,
    pageUrl: themeUrl,
    onOpen: (theme) => {
      const entry = catalog.find((t) => t.file === theme.file);
      if (entry) void compare(entry);
    },
  });
  for (const id of [...Object.values(SELECTS), ...Object.values(CHECKS), QUERY]) {
    $(id).addEventListener("input", () => {
      render();
      writeHash();
    });
  }
  $("#filter-reset").addEventListener("click", () => {
    for (const id of Object.values(SELECTS)) $<HTMLSelectElement>(id).value = "all";
    for (const id of Object.values(CHECKS)) $<HTMLInputElement>(id).checked = false;
    $<HTMLInputElement>(QUERY).value = "";
    render();
    writeHash();
  });
  render();
  // Start the map with the theme from the URL, or RStudio's default theme
  explore.select(catalog.find((t) => t.file === pinned)?.label ?? "RStudio Textmate");
}

void setUp();
