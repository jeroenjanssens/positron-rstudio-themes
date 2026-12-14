// The home page: send links to the old one-page website to the new pages, and
// show a "theme of the day".

import { POSITRON_HEIGHT, POSITRON_WIDTH, positronPreview } from "./preview/positron.ts";
import { scaleToFit } from "./preview/scale.ts";
import { $, fetchTheme, loadCatalog, pickOfTheDay, themeUrl } from "./shared.ts";

// Old links: /#convert, /#explore, /#theme=rstudio/cobalt.rstheme, ...
const OLD_ANCHORS: Record<string, string> = {
  features: "/",
  install: "/installation.html",
  convert: "/converter.html",
  explore: "/themes.html",
  themes: "/themes.html",
  acknowledgments: "/acknowledgments.html",
};

async function redirectOldLinks() {
  const hash = location.hash.slice(1);
  if (hash.startsWith("theme=")) {
    const file = new URLSearchParams(hash).get("theme");
    const entry = (await loadCatalog()).find((t) => t.file === file);
    location.replace(entry ? themeUrl(entry) : `/converter.html#${hash}`);
    return true;
  }
  const target = OLD_ANCHORS[hash];
  if (target && target !== "/") {
    location.replace(target);
    return true;
  }
  return false;
}

async function themeOfTheDay() {
  const container = document.querySelector<HTMLElement>("#theme-of-the-day");
  if (!container) return;
  const entry = pickOfTheDay(await loadCatalog(), new Date().toISOString().slice(0, 10));
  const theme = await fetchTheme(entry);
  $(".theme-of-the-day-window", container).replaceChildren(scaleToFit(positronPreview(theme), POSITRON_WIDTH, POSITRON_HEIGHT));
  const name = $<HTMLAnchorElement>(".theme-of-the-day-name", container);
  name.textContent = entry.label;
  name.href = themeUrl(entry);
  container.hidden = false;
}

if (!(await redirectOldLinks())) void themeOfTheDay();
