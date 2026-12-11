// Convert the vendored .rstheme files into Positron themes (themes/*.json),
// list them in package.json, and write the catalog used by the extension and
// the website.

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { bundledLabel, type CatalogEntry, type ThemeSource } from "../src/core/catalog.ts";
import { convertRsTheme } from "../src/core/convert.ts";
import { slugify } from "../src/core/vsix.ts";

const SOURCES: { dir: string; source: ThemeSource }[] = [
  { dir: "vendor/rstudio", source: "rstudio" },
  { dir: "vendor/rsthemes", source: "rsthemes" },
  { dir: "vendor/rsthemes/base16", source: "rsthemes-base16" },
];

await rm("themes", { recursive: true, force: true });
await mkdir("themes");

const catalog: CatalogEntry[] = [];
const labels = new Set<string>();
for (const { dir, source } of SOURCES) {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".rstheme")).sort();
  for (const file of files) {
    const css = await readFile(join(dir, file), "utf8");
    const rsName = convertRsTheme(css).name;
    const label = bundledLabel(rsName, source);
    if (labels.has(label)) throw new Error(`Duplicate theme label: ${label}`);
    labels.add(label);
    const result = convertRsTheme(css, { name: label });
    if (result.warnings.length) console.warn(`${file}: ${result.warnings.join(" ")}`);
    const path = `themes/${source}-${slugify(rsName)}.json`;
    await writeFile(path, JSON.stringify(result.theme, null, 2) + "\n");
    catalog.push({ label, rsName, source, dark: result.isDark, file: relative("vendor", join(dir, file)), path });
  }
}

const pkg = JSON.parse(await readFile("package.json", "utf8"));
pkg.contributes.themes = catalog.map((t) => ({ label: t.label, uiTheme: t.dark ? "vs-dark" : "vs", path: `./${t.path}` }));
await writeFile("package.json", JSON.stringify(pkg, null, 2) + "\n");

await mkdir("src/generated", { recursive: true });
await writeFile("src/generated/catalog.json", JSON.stringify(catalog, null, 2) + "\n");
console.log(`Converted ${catalog.length} themes`);
