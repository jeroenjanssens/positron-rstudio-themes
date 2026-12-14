// Helpers shared by the website's pages: loading the catalog, the Explore
// data, and themes, and a few DOM utilities.

import { themeSlug, type CatalogEntry } from "../core/catalog.ts";
import type { ColorTheme } from "../core/convert.ts";
import type { ExploreData } from "../core/explore.ts";

/** Generated data (catalog, themes, .rstheme files), copied by scripts/build.js */
export const DATA = "/data";

export const $ = <T extends HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;

const json = <T>(path: string) => fetch(`${DATA}/${path}`).then((r) => r.json() as Promise<T>);

let catalog: Promise<CatalogEntry[]> | undefined;
export const loadCatalog = () => (catalog ??= json<CatalogEntry[]>("catalog.json"));

let explore: Promise<ExploreData> | undefined;
export const loadExplore = () => (explore ??= json<ExploreData>("explore.json"));

const themes = new Map<string, Promise<ColorTheme>>();
/** A generated theme, by its path relative to the data folder */
export function fetchTheme(entry: { path: string }): Promise<ColorTheme> {
  if (!themes.has(entry.path)) themes.set(entry.path, json<ColorTheme>(entry.path));
  return themes.get(entry.path)!;
}

/** The original .rstheme file of a bundled theme */
export const fetchRsTheme = (entry: { file: string }) => fetch(rsThemeUrl(entry)).then((r) => r.text());
export const rsThemeUrl = (entry: { file: string }) => `${DATA}/rstheme/${entry.file.split("/").map(encodeURIComponent).join("/")}`;

/** The page of a bundled theme */
export const themeUrl = (entry: { path: string }) => `/themes/${themeSlug(entry)}.html`;

export const SOURCE_LABELS: Record<string, string> = {
  rstudio: "RStudio",
  rsthemes: "rsthemes",
  "rsthemes-base16": "rsthemes base16",
  community: "Community",
};

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "a, b, and c" as links or buttons, for lists of themes */
export function inlineList(items: Node[]): (Node | string)[] {
  return items.flatMap((item, k) => (k === 0 ? [item] : k === items.length - 1 ? [items.length > 2 ? ", and " : " and ", item] : [", ", item]));
}

export function link(href: string, text: string) {
  return Object.assign(document.createElement("a"), { href, textContent: text });
}

/** 32-bit FNV-1a, with MurmurHash3's finalizer so similar inputs score very differently */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * The theme of the day (a UTC date like "2026-12-13"): the theme with the
 * highest score for that day. Everyone gets the same theme, and adding themes
 * only changes the days a new theme wins (rendezvous hashing).
 */
export function pickOfTheDay<T extends { label: string }>(themes: T[], date: string): T {
  let best = themes[0];
  let bestScore = -1;
  for (const theme of themes) {
    const score = hash(`${date}|${theme.label}`);
    if (score > bestScore) [best, bestScore] = [theme, score];
  }
  return best;
}
