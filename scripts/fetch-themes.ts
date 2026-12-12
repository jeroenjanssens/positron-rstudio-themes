// Download the .rstheme files that ship with RStudio, rsthemes, and a few
// freely licensed community themes into vendor/. Run with
// `npm run fetch-themes`; the results are committed, so a regular build
// doesn't need network access.

import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

interface Source {
  /** Directory under vendor/ */
  dir: string;
  repo: string;
  ref: string;
  /** Directories whose .rstheme files to take, or individual files */
  paths: string[];
  /** License file to keep next to the themes (bundled themes need it) */
  license?: string;
}

const SOURCES: Source[] = [
  { dir: "rstudio", repo: "rstudio/rstudio", ref: "main", paths: ["src/cpp/session/resources/themes"] },
  { dir: "rsthemes", repo: "gadenbuie/rsthemes", ref: "main", paths: ["inst/themes", "inst/themes/base16"], license: "LICENSE.md" },
  // Community themes: popular, MIT or public domain, and not duplicates of the above
  {
    dir: "community/rscodeio",
    repo: "anthonynorth/rscodeio",
    ref: "master",
    paths: ["inst/resources/rscodeio.rstheme", "inst/resources/rscodeio_tomorrow_night_bright.rstheme"],
    license: "LICENSE.md",
  },
  {
    dir: "community/mojave-dark",
    repo: "patrickshox/Mojave-Dark-RStudio-Theme",
    ref: "master",
    paths: ["Mojave Dark.rstheme", "Mojave Dark (Static).rstheme"],
    license: "LICENSE",
  },
  { dir: "community/rscentheme", repo: "florale/rscentheme", ref: "main", paths: ["inst/themes"], license: "LICENSE.md" },
  // Blackout and Whiteout are templates (every color is #000000 or #ffffff)
  {
    dir: "community/benharrap",
    repo: "benharrap/rsthemes",
    ref: "main",
    paths: ["corymbia.rstheme", "ghostgum.rstheme", "knitted.rstheme", "noodle.rstheme", "rosalie.rstheme"],
    license: "LICENSE",
  },
  {
    dir: "community/catppuccin",
    repo: "catppuccin/rstudio",
    ref: "main",
    paths: ["catppuccin-latte.rstheme", "catppuccin-frappe.rstheme", "catppuccin-macchiato.rstheme", "catppuccin-mocha.rstheme"],
    license: "LICENSE",
  },
  { dir: "community/synthwave85", repo: "jnolis/synthwave85", ref: "master", paths: ["Synthwave85.rstheme"], license: "LICENSE" },
  {
    dir: "community/one-dark-pro",
    repo: "johnnybarrels/rstudio-one-dark-pro-theme",
    ref: "master",
    paths: ["OneDarkPro.rstheme"],
    license: "LICENSE",
  },
  { dir: "community/kiss", repo: "rileytwo/kiss", ref: "main", paths: ["rstudio/kiss.rstheme"], license: "LICENSE.txt" },
  {
    dir: "community/pebble-safe",
    repo: "DesiQuintans/Pebble-safe",
    ref: "master",
    paths: ["Pebble-Safe_Dark.rstheme", "Pebble-Safe_Light.rstheme"],
    license: "LICENSE",
  },
];

async function getJson(url: string): Promise<unknown> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${url}: ${res.status} ${res.statusText}`);
  return res.json();
}

async function getText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status} ${res.statusText}`);
  return res.text();
}

const raw = (source: Source, sha: string, path: string) =>
  `https://raw.githubusercontent.com/${source.repo}/${sha}/${path.split("/").map(encodeURIComponent).join("/")}`;

for (const source of SOURCES) {
  const outDir = join("vendor", source.dir);
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  const { sha } = (await getJson(`https://api.github.com/repos/${source.repo}/commits/${source.ref}`)) as { sha: string };

  let count = 0;
  for (const path of source.paths) {
    if (path.endsWith(".rstheme")) {
      await writeFile(join(outDir, path.split("/").at(-1)!), await getText(raw(source, sha, path)));
      count++;
      continue;
    }
    const entries = (await getJson(
      `https://api.github.com/repos/${source.repo}/contents/${path}?ref=${sha}`,
    )) as { name: string; type: string }[];
    // Subdirectories (e.g. rsthemes' base16) keep their name
    const subdir = join(outDir, path === source.paths[0] ? "" : path.split("/").at(-1)!);
    await mkdir(subdir, { recursive: true });
    for (const entry of entries) {
      if (entry.type !== "file" || !entry.name.endsWith(".rstheme")) continue;
      await writeFile(join(subdir, entry.name), await getText(raw(source, sha, path ? `${path}/${entry.name}` : entry.name)));
      count++;
    }
  }
  if (source.license) await writeFile(join(outDir, "LICENSE"), await getText(raw(source, sha, source.license)));
  await writeFile(
    join(outDir, "SOURCE.json"),
    JSON.stringify({ repo: source.repo, commit: sha, fetched: new Date().toISOString().slice(0, 10) }, null, 2) + "\n",
  );
  console.log(`${source.repo}@${sha.slice(0, 7)}: ${count} themes`);
}
