// Themes bundled with the extension: RStudio's built-in themes, rsthemes, and
// a few freely licensed community themes.

export type ThemeSource = "rstudio" | "rsthemes" | "rsthemes-base16" | "community";

export interface CatalogEntry {
  /** Label in Positron's color theme picker */
  label: string;
  /** rs-theme-name, as stored in RStudio's `editor_theme` preference */
  rsName: string;
  source: ThemeSource;
  /** For community themes: the collection, e.g. "rscodeio" */
  pack?: string;
  dark: boolean;
  /** Path of the .rstheme file, relative to vendor/ */
  file: string;
  /** Path of the generated theme, relative to the extension root */
  path: string;
}

/** Turn an rs-theme-name into the label used in Positron. */
export function bundledLabel(rsName: string, source: ThemeSource): string {
  const name = rsName
    .replace(/\s*\{rsthemes\}\s*$/, "")
    .replace(/\s*\(default\)\s*$/, "")
    .trim();
  return source === "rstudio" ? `RStudio ${name}` : `rsthemes ${name}`;
}

/** RStudio's default when `editor_theme` isn't set. */
export const RSTUDIO_DEFAULT_THEME = "Textmate (default)";

/** URL slug of a bundled theme's page on the website, e.g. "rstudio-cobalt" */
export function themeSlug(entry: { path: string }): string {
  return entry.path.replace(/^themes\//, "").replace(/\.json$/, "");
}
