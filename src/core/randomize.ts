// Random code colors for the theme editor: hues spread around the color wheel,
// each made readable on the editor's background (WCAG contrast).

import { contrast, parseColor, toHex, type Rgba } from "./color.ts";

/** The contrast a color needs on the background: AA for text, less for comments */
export const minContrast = (id: string) => (id === "comment" ? 3 : 4.5);

function hsl(h: number, s: number, l: number): Rgba {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255), a: 1 };
}

/**
 * A color for each part, with the hue of `hue` (0–360) and saturation `s`,
 * as light (on a dark background) or dark (on a light one) as it takes to
 * have contrast `target` with the background, or as close as it gets
 */
function readable(background: Rgba, hue: number, s: number, target: number): Rgba {
  const dark = contrast(background, { r: 0, g: 0, b: 0, a: 1 }) < contrast(background, { r: 255, g: 255, b: 255, a: 1 });
  // Contrast grows with lightness on a dark background, and shrinks on a light one
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const l = (lo + hi) / 2;
    const enough = contrast(hsl(hue, s, l), background) >= target;
    if (dark === enough) hi = l;
    else lo = l;
  }
  return hsl(hue, s, dark ? hi : lo);
}

/**
 * New colors for these code parts (by id), readable on `background`: hues a
 * golden angle apart from a random start, in a random order, with a random
 * saturation and contrast (comments are grayish). `random` is for tests.
 */
export function randomCodeColors(background: string, ids: string[], random: () => number = Math.random): Record<string, string> {
  const bg = parseColor(background) ?? { r: 255, g: 255, b: 255, a: 1 };
  const start = random() * 360;
  const order = ids.map((id) => ({ id, key: random() })).sort((a, b) => a.key - b.key);
  const colors: Record<string, string> = {};
  order.forEach(({ id }, i) => {
    const hue = (start + i * 137.508) % 360;
    const comment = id === "comment";
    const s = comment ? 0.1 + random() * 0.15 : 0.5 + random() * 0.4;
    const target = minContrast(id) + 0.3 + random() * 2.5;
    colors[id] = toHex(readable(bg, hue, s, target)).slice(0, 7);
  });
  return colors;
}
