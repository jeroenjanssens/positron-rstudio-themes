// Prepare the website (site/) for Quarto: build the themes and the Explore map
// if needed, bundle the scripts and copy the data (scripts/build.js), and
// generate the theme pages and tables (scripts/build-site.ts).
// Usage: node scripts/prepare-site.js [--watch]
//
// `npm run build:site` and `npm run dev:site` run this before Quarto. (It
// isn't a Quarto pre-render script because Quarto reads the generated
// includes before it runs those.)

import { execSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const run = (command) => execSync(command, { stdio: "inherit" });
if (!existsSync("src/generated/explore.json")) run("npm run build:themes && npm run build:explore");
run("npx tsx scripts/build-site.ts");
if (process.argv.includes("--watch")) {
  // Rebuild the scripts on changes, and let Quarto serve and reload the site
  // Each in its own process group, so stopping them also stops what they
  // started (`quarto` is a shell script that starts Deno)
  const start = (command, args) => spawn(command, args, { stdio: "inherit", detached: true });
  const children = [start("node", ["scripts/build.js", "site", "--watch"]), start("quarto", ["preview", "site"])];
  // Stop both when either stops, or when this script is stopped
  const stop = (code = 0) => {
    for (const child of children) {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // Already stopped
      }
    }
    process.exit(code);
  };
  for (const child of children) child.on("exit", (code) => stop(code ?? 0));
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => stop());
} else {
  run("node scripts/build.js site");
}
