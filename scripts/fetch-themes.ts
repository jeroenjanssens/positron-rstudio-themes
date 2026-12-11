// Download the .rstheme files that ship with RStudio and with rsthemes into
// vendor/. Run with `npm run fetch-themes`; the results are committed, so a
// regular build doesn't need network access.

import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

interface Source {
  dir: string;
  repo: string;
  ref: string;
  paths: string[];
}

const SOURCES: Source[] = [
  {
    dir: "rstudio",
    repo: "rstudio/rstudio",
    ref: "main",
    paths: ["src/cpp/session/resources/themes"],
  },
  {
    dir: "rsthemes",
    repo: "gadenbuie/rsthemes",
    ref: "main",
    paths: ["inst/themes", "inst/themes/base16"],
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

for (const source of SOURCES) {
  const outDir = join("vendor", source.dir);
  await rm(outDir, { recursive: true, force: true });
  const { sha } = (await getJson(
    `https://api.github.com/repos/${source.repo}/commits/${source.ref}`,
  )) as { sha: string };

  let count = 0;
  for (const path of source.paths) {
    const entries = (await getJson(
      `https://api.github.com/repos/${source.repo}/contents/${path}?ref=${sha}`,
    )) as { name: string; type: string }[];
    const subdir = join(outDir, path.split("/").slice(source.paths[0].split("/").length).join("/"));
    await mkdir(subdir, { recursive: true });
    for (const entry of entries) {
      if (entry.type !== "file" || !entry.name.endsWith(".rstheme")) continue;
      const css = await getText(`https://raw.githubusercontent.com/${source.repo}/${sha}/${path}/${entry.name}`);
      await writeFile(join(subdir, entry.name), css);
      count++;
    }
  }
  await writeFile(
    join(outDir, "SOURCE.json"),
    JSON.stringify({ repo: source.repo, commit: sha, fetched: new Date().toISOString().slice(0, 10) }, null, 2) + "\n",
  );
  console.log(`${source.repo}@${sha.slice(0, 7)}: ${count} themes`);
}
