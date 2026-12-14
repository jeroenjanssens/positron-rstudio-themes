// Bundle the extension (dist/) and the website's scripts (site/assets/) with
// esbuild, and copy the website's data (site/data/).
// Usage: node scripts/build.js [extension|site] [--watch]
// Run `npm run build:themes` and `npm run build:explore` first; both bundles
// use their output. The website itself is rendered by Quarto (see site/).

import * as esbuild from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// Quarto runs this from site/ as a pre-render step
process.chdir(fileURLToPath(new URL("..", import.meta.url)));

const targets = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const watch = process.argv.includes("--watch");
const want = (name) => targets.length === 0 || targets.includes(name);

if (want("extension")) {
  await esbuild.build({
    entryPoints: ["src/extension/extension.ts"],
    outfile: "dist/extension.cjs",
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    external: ["vscode"],
    minify: true,
    sourcemap: false,
    logLevel: "info",
  });
}

if (want("site")) {
  // The Quarto website (site/) loads these from /assets/ and /data/
  await rm("site/assets", { recursive: true, force: true });
  await rm("site/data", { recursive: true, force: true });
  await mkdir("site/data", { recursive: true });
  await cp("images", "site/images", { recursive: true });
  // RStudio's icons, for the RStudio previews (see src/site/preview/rstudio.ts)
  await cp("src/site/preview/rstudio-icons", "site/assets/rstudio-icons", { recursive: true });
  // Positron's icons, for the Positron previews
  await mkdir("site/assets/codicons", { recursive: true });
  for (const file of ["codicon.css", "codicon.ttf"]) await cp(`node_modules/@vscode/codicons/dist/${file}`, `site/assets/codicons/${file}`);
  await cp("themes", "site/data/themes", { recursive: true });
  // The themes' sources, without the logo's font (scripts/logo.ts)
  await cp("vendor", "site/data/rstheme", { recursive: true, filter: (src) => !src.startsWith("vendor/fonts") });
  await cp("src/generated/catalog.json", "site/data/catalog.json");
  await cp("src/generated/explore.json", "site/data/explore.json");
  const options = {
    entryPoints: ["home", "converter", "themes", "theme", "editor"].map((page) => `src/site/${page}.ts`),
    outdir: "site/assets",
    bundle: true,
    // One file per page, without shared chunks: their names change with every
    // rebuild, and `quarto preview` doesn't copy new files until it renders
    platform: "browser",
    format: "esm",
    target: "es2022",
    minify: !watch,
    sourcemap: watch,
    logLevel: "info",
  };
  if (watch) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
  } else {
    await esbuild.build(options);
  }
}
