// Convert the vendored .rstheme files into Positron themes (themes/*.json),
// list them in package.json, and write the catalog used by the extension and
// the website.

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { bundledLabel, type CatalogEntry, type ThemeSource } from "../src/core/catalog.ts";
import { convertRsTheme } from "../src/core/convert.ts";
import { slugify } from "../src/core/vsix.ts";

interface Source {
  dir: string;
  source: ThemeSource;
  pack?: string;
  /** Label in Positron's theme picker, from the rs-theme-name */
  label?: (rsName: string) => string;
}

// Community themes get their collection's name as a prefix, like "RStudio" and
// "rsthemes", so they're easy to find and don't clash with other themes
const SOURCES: Source[] = [
  { dir: "vendor/rstudio", source: "rstudio" },
  { dir: "vendor/rsthemes", source: "rsthemes" },
  { dir: "vendor/rsthemes/base16", source: "rsthemes-base16" },
  {
    dir: "vendor/community/rscodeio",
    source: "community",
    pack: "rscodeio",
    label: (n) => (n === "rscodeio" ? n : `rscodeio ${n.replace(/\s*\(rscodeio\)$/, "")}`),
  },
  { dir: "vendor/community/mojave-dark", source: "community", pack: "Mojave Dark", label: (n) => n },
  { dir: "vendor/community/rscentheme", source: "community", pack: "rscentheme", label: (n) => `rscentheme ${n.replace(/\s*rscentheme$/, "")}` },
  { dir: "vendor/community/benharrap", source: "community", pack: "benharrap", label: (n) => `benharrap ${n}` },
  {
    dir: "vendor/community/catppuccin",
    source: "community",
    pack: "Catppuccin",
    // The official VS Code extension has themes named "Catppuccin Mocha" etc.
    label: (n) => {
      const flavor = n.replace(/^catppuccin-/, "");
      const names: Record<string, string> = { latte: "Latte", frappe: "Frappé", macchiato: "Macchiato", mocha: "Mocha" };
      return `Catppuccin ${names[flavor] ?? flavor} (RStudio)`;
    },
  },
  { dir: "vendor/community/synthwave85", source: "community", pack: "Synthwave85", label: (n) => n },
  // VS Code themes with these exact names exist, and labels must be unique
  { dir: "vendor/community/one-dark-pro", source: "community", pack: "One Dark Pro", label: (n) => `${n} (RStudio)` },
  { dir: "vendor/community/kiss", source: "community", pack: "Kiss", label: (n) => `${n} (RStudio)` },
  { dir: "vendor/community/pebble-safe", source: "community", pack: "Pebble-Safe", label: (n) => n },
];

await rm("themes", { recursive: true, force: true });
await mkdir("themes");

const catalog: CatalogEntry[] = [];
const labels = new Set<string>();
for (const { dir, source, pack, label: labelFor } of SOURCES) {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".rstheme")).sort();
  for (const file of files) {
    const css = await readFile(join(dir, file), "utf8");
    const rsName = convertRsTheme(css).name;
    const label = labelFor ? labelFor(rsName) : bundledLabel(rsName, source);
    if (labels.has(label)) throw new Error(`Duplicate theme label: ${label}`);
    labels.add(label);
    const result = convertRsTheme(css, { name: label });
    if (result.warnings.length) console.warn(`${file}: ${result.warnings.join(" ")}`);
    // Community labels already start with their collection's name
    const path = `themes/${source}-${slugify(source === "community" ? label : rsName)}.json`;
    await writeFile(path, JSON.stringify(result.theme));
    catalog.push({ label, rsName, source, ...(pack && { pack }), dark: result.isDark, file: relative("vendor", join(dir, file)), path });
  }
}

const pkg = JSON.parse(await readFile("package.json", "utf8"));
pkg.contributes.themes = catalog.map((t) => ({ label: t.label, uiTheme: t.dark ? "vs-dark" : "vs", path: `./${t.path}` }));
await writeFile("package.json", JSON.stringify(pkg, null, 2) + "\n");

await mkdir("src/generated", { recursive: true });
await writeFile("src/generated/catalog.json", JSON.stringify(catalog, null, 2) + "\n");
console.log(`Converted ${catalog.length} themes`);
