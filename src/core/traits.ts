// Characteristics of a theme, computed from its colors, for filtering and
// for the tags on the website: contrast, colorfulness, background tint, and
// two accessibility checks.

import { contrast, parseColor, toOklab, type Rgba } from "./color.ts";
import { ROLES } from "./explore.ts";

export interface Traits {
  contrast: "soft" | "standard" | "high";
  colors: "muted" | "balanced" | "vivid";
  background: "neutral" | "cool" | "warm" | "black";
  /**
   * Syntax colors reach 4.5:1 against the background (WCAG AA for text);
   * comments, which most themes dim on purpose, 3:1 (WCAG AA for large or
   * less important text)
   */
  readable: boolean;
  /** Key syntax colors stay apart under simulated red-green colorblindness */
  colorblindFriendly: boolean;
}

export const TRAIT_LABELS = {
  contrast: { soft: "soft contrast", standard: "standard contrast", high: "high contrast" },
  colors: { muted: "muted colors", balanced: "balanced colors", vivid: "vivid colors" },
  background: { neutral: "neutral background", cool: "cool tint", warm: "warm tint", black: "pitch black" },
} as const;

/** Short descriptions, e.g. for tags: ["high contrast", "vivid colors", ...] */
export function traitTags(traits: Traits): string[] {
  const tags: string[] = [TRAIT_LABELS.contrast[traits.contrast], TRAIT_LABELS.colors[traits.colors]];
  if (traits.background !== "neutral") tags.push(TRAIT_LABELS.background[traits.background]);
  if (traits.readable) tags.push("readable colors");
  if (traits.colorblindFriendly) tags.push("colorblind-friendly");
  return tags;
}

// Red-green colorblindness (deuteranopia, protanopia), Viénot et al. 1999,
// applied in linear RGB
const SIMULATIONS = [
  [
    [0.29275, 0.70725, 0],
    [0.29275, 0.70725, 0],
    [-0.02234, 0.02234, 1],
  ],
  [
    [0.11238, 0.88762, 0],
    [0.11238, 0.88762, 0],
    [0.00401, -0.00401, 1],
  ],
];

const toLinear = (v: number) => {
  v /= 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function simulate(c: Rgba, m: number[][]): Rgba {
  const v = [toLinear(c.r), toLinear(c.g), toLinear(c.b)];
  const [r, g, b] = m.map((row) => fromLinear(Math.min(1, Math.max(0, row[0] * v[0] + row[1] * v[1] + row[2] * v[2]))));
  return { r, g, b, a: 1 };
}

/** Perceived difference (OKLab distance x 100; about 2 is just noticeable) */
function difference(a: Rgba, b: Rgba): number {
  const [x, y] = [toOklab(a), toOklab(b)];
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

const SYNTAX = ROLES.filter((r) => r.inPie && r.name !== "text").map((r) => r.name);
const minimumContrast = (role: string) => (role === "comment" ? 3 : 4.5);
/** Roles whose colors you need to tell apart while reading code */
const KEY_ROLES = ["keyword", "string", "number", "comment", "function"];

export function themeTraits(palette: Record<string, string>): Traits {
  const background = parseColor(palette.background)!;
  const text = parseColor(palette.text)!;
  const syntax = SYNTAX.map((name) => parseColor(palette[name])!);
  const [lightness, a, b] = toOklab(background);
  const tint = Math.hypot(a, b);
  const hue = (Math.atan2(b, a) * 180) / Math.PI;

  const textContrast = contrast(text, background);
  const colorfulness = syntax.reduce((sum, c) => {
    const [, ca, cb] = toOklab(c);
    return sum + Math.hypot(ca, cb);
  }, 0) / syntax.length;

  // The distinct key colors (themes often give e.g. numbers and keywords the
  // same color on purpose), which must stay apart under both simulations
  const distinct: Rgba[] = [];
  for (const c of KEY_ROLES.map((name) => parseColor(palette[name])!)) {
    if (!distinct.some((d) => difference(d, c) < 8)) distinct.push(c);
  }
  const pairs = distinct.flatMap((x, i) => distinct.slice(i + 1).map((y) => [x, y] as const));
  const worstCase = Math.min(...SIMULATIONS.flatMap((m) => pairs.map(([x, y]) => difference(simulate(x, m), simulate(y, m)))));

  const dark = lightness < 0.5;
  return {
    contrast: textContrast < 7 ? "soft" : textContrast >= 15 ? "high" : "standard",
    colors: colorfulness < 0.08 ? "muted" : colorfulness >= 0.15 ? "vivid" : "balanced",
    background:
      dark && lightness < 0.175
        ? "black"
        : tint >= 0.03 && (hue > 150 || hue < -60)
          ? "cool"
          : tint >= 0.02 && hue > 20 && hue < 110
            ? "warm"
            : "neutral",
    readable: SYNTAX.every((name, i) => contrast(syntax[i], background) >= minimumContrast(name)),
    colorblindFriendly: distinct.length >= 3 && worstCase >= 12,
  };
}
