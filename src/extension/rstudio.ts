// Find the user's RStudio configuration: the selected editor theme and any
// custom themes they added (Tools > Global Options > Appearance > Add...).
// See https://docs.posit.co/ide/server-pro/admin/rstudio_pro_sessions/rstudio_configuration_directories.html

import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { readMetadata } from "../core/css.ts";
import { RSTUDIO_DEFAULT_THEME } from "../core/catalog.ts";

export interface InstalledTheme {
  /** rs-theme-name, or the file name if it has none */
  name: string;
  path: string;
}

/** Candidate RStudio user config directories, most specific first. */
export function configDirs(env = process.env, platform = process.platform, home = homedir()): string[] {
  const dirs: string[] = [];
  if (env.RSTUDIO_CONFIG_HOME) dirs.push(env.RSTUDIO_CONFIG_HOME);
  if (env.XDG_CONFIG_HOME) dirs.push(join(env.XDG_CONFIG_HOME, "rstudio"));
  if (platform === "win32") {
    if (env.APPDATA) dirs.push(join(env.APPDATA, "RStudio"));
  } else {
    dirs.push(join(home, ".config", "rstudio"));
  }
  return [...new Set(dirs)];
}

async function readJson(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return undefined;
  }
}

/**
 * The theme selected in RStudio, or undefined if RStudio doesn't seem to be
 * installed for this user. If RStudio is configured but `editor_theme` was
 * never changed, that's RStudio's default theme.
 */
export async function selectedTheme(dirs = configDirs()): Promise<string | undefined> {
  for (const dir of dirs) {
    const prefs = await readJson(join(dir, "rstudio-prefs.json"));
    if (!prefs) continue;
    return typeof prefs.editor_theme === "string" && prefs.editor_theme ? prefs.editor_theme : RSTUDIO_DEFAULT_THEME;
  }
  return undefined;
}

/** Custom themes the user added to RStudio. */
export async function installedThemes(dirs = configDirs(), home = homedir()): Promise<InstalledTheme[]> {
  // RStudio 1.2 stored themes in ~/.R/rstudio/themes
  const themeDirs = [...dirs.map((d) => join(d, "themes")), join(home, ".R", "rstudio", "themes")];
  const seen = new Set<string>();
  const themes: InstalledTheme[] = [];
  for (const dir of themeDirs) {
    let files: string[];
    try {
      files = await readdir(dir);
    } catch {
      continue;
    }
    for (const file of files.filter((f) => f.toLowerCase().endsWith(".rstheme")).sort()) {
      const path = join(dir, file);
      let name = file.replace(/\.rstheme$/i, "");
      try {
        name = readMetadata(await readFile(path, "utf8"))["rs-theme-name"]?.trim() || name;
      } catch {
        continue;
      }
      if (seen.has(name)) continue;
      seen.add(name);
      themes.push({ name, path });
    }
  }
  return themes;
}
