// Put the screenshots of the real apps and of the website's previews side by
// side: per theme, RStudio on top and Positron below, real on the left.
//
//   npm run previews:compose

import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { dirFor, HEIGHT, OUT, slug, themes, WIDTH } from "./config.ts";

const LABEL = 28;
const cell = async (dir: string, theme: (typeof themes)[number]) => {
  const file = join(OUT, dir, `${slug(theme)}.png`);
  if (!existsSync(file)) return sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: "#808080" } }).png().toBuffer();
  return sharp(file).resize(WIDTH, HEIGHT).png().toBuffer();
};
const label = (text: string) =>
  Buffer.from(`<svg width="${WIDTH}" height="${LABEL}"><rect width="100%" height="100%" fill="#222"/><text x="10" y="19" font-family="sans-serif" font-size="15" fill="#fff">${text}</text></svg>`);

const COMPARE = dirFor("compare");
mkdirSync(join(OUT, COMPARE), { recursive: true });
for (const theme of themes) {
  const rows = [
    [dirFor("rstudio"), dirFor("mock-rstudio"), "RStudio"],
    [dirFor("positron"), dirFor("mock-positron"), "Positron"],
  ];
  const composites: OverlayOptions[] = [];
  for (const [i, [real, mock, name]] of rows.entries()) {
    const top = i * (HEIGHT + LABEL);
    composites.push(
      { input: label(`${name}: real (${theme.label})`), left: 0, top },
      { input: label(`${name}: website preview`), left: WIDTH, top },
      { input: await cell(real, theme), left: 0, top: top + LABEL },
      { input: await cell(mock, theme), left: WIDTH, top: top + LABEL },
    );
  }
  const image = await sharp({ create: { width: 2 * WIDTH, height: 2 * (HEIGHT + LABEL), channels: 3, background: "#222" } })
    .composite(composites)
    .png()
    .toBuffer();
  await sharp(image).toFile(join(OUT, COMPARE, `${slug(theme)}.png`));
  // Each app on its own, to look at more closely
  for (const [i, [, , name]] of rows.entries()) {
    await sharp(image)
      .extract({ left: 0, top: i * (HEIGHT + LABEL), width: 2 * WIDTH, height: HEIGHT + LABEL })
      .toFile(join(OUT, COMPARE, `${slug(theme)}-${name.toLowerCase()}.png`));
  }
}
console.log(`Composed ${themes.length} comparisons in ${join(OUT, COMPARE)}`);
