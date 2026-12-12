// Bundle the extension (dist/) and the website (site-dist/) with esbuild.
// Usage: node scripts/build.js [extension|site] [--serve]
// Run `npm run build:themes` first; both bundles use its output.

import * as esbuild from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";

const targets = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const serve = process.argv.includes("--serve");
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
  await rm("site-dist", { recursive: true, force: true });
  await mkdir("site-dist");
  await cp("src/site/index.html", "site-dist/index.html");
  await cp("src/site/style.css", "site-dist/style.css");
  await cp("themes", "site-dist/themes", { recursive: true });
  await cp("vendor", "site-dist/rstheme", { recursive: true });
  await cp("src/generated/catalog.json", "site-dist/catalog.json");
  await cp("src/generated/explore.json", "site-dist/explore.json");
  const options = {
    entryPoints: ["src/site/main.ts"],
    outfile: "site-dist/main.js",
    bundle: true,
    platform: "browser",
    format: "esm",
    target: "es2022",
    minify: !serve,
    sourcemap: serve,
    logLevel: "info",
  };
  if (serve) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
    const { port } = await ctx.serve({ servedir: "site-dist", port: 8123 });
    console.log(`Serving http://localhost:${port}`);
  } else {
    await esbuild.build(options);
  }
}
