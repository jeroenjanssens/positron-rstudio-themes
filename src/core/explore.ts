// Colors that characterize a theme, and a similarity between themes, for the
// "Explore" map on the website. Each theme is described by the colors of a
// fixed list of roles (so keywords are compared with keywords), in OKLab, with
// the background weighted more than the rest.

import { flatten, parseColor, toHex, toOklab } from "./color.ts";
import type { ColorTheme } from "./convert.ts";
import { resolveStyle } from "./textmate.ts";
import type { Traits } from "./traits.ts";

export interface Role {
  name: string;
  weight: number;
  /** In the pie chart (syntax colors), or only used for similarity */
  inPie: boolean;
}

export const ROLES: Role[] = [
  { name: "background", weight: 3, inPie: false },
  { name: "text", weight: 1.5, inPie: true },
  { name: "comment", weight: 1, inPie: true },
  { name: "keyword", weight: 1, inPie: true },
  { name: "string", weight: 1, inPie: true },
  { name: "number", weight: 1, inPie: true },
  { name: "constant", weight: 1, inPie: true },
  { name: "function", weight: 1, inPie: true },
  { name: "operator", weight: 1, inPie: true },
  { name: "parameter", weight: 1, inPie: true },
  { name: "selection", weight: 0.5, inPie: false },
  { name: "currentLine", weight: 0.5, inPie: false },
];

// TextMate scopes of Positron's R grammar for each syntax role
const SCOPES: Record<string, string[]> = {
  comment: ["source.r", "comment.line"],
  keyword: ["source.r", "keyword"],
  string: ["source.r", "string.quoted.double"],
  number: ["source.r", "constant.numeric"],
  constant: ["source.r", "constant.language"],
  function: ["source.r", "meta.function-call", "entity.name.function"],
  operator: ["source.r", "keyword.operator"],
  parameter: ["source.r", "meta.bracket", "variable.parameter"],
};

/** The color of each role (opaque hex), as the converted theme shows it. */
export function themePalette(theme: Pick<ColorTheme, "colors" | "tokenColors">): Record<string, string> {
  const c = theme.colors;
  const background = parseColor(c["editor.background"])!;
  const text = c["editor.foreground"];
  const over = (hex: string | undefined, fallback: string) => (hex ? toHex(flatten(parseColor(hex)!, background)) : fallback);
  const palette: Record<string, string> = {
    background: toHex(background),
    text,
    selection: over(c["editor.selectionBackground"], toHex(background)),
    currentLine: over(c["editor.lineHighlightBackground"], toHex(background)),
  };
  for (const [role, scopes] of Object.entries(SCOPES)) palette[role] = resolveStyle(theme, scopes).foreground ?? text;
  return palette;
}

/**
 * Weight of a theme's overall hue: comparing role by role misses that, e.g.,
 * a theme of bright greens and one of bright-to-dark greens are both "green"
 */
export const CHARACTER_WEIGHT = 12;

/**
 * Feature vector: OKLab of every role, scaled by sqrt(weight), so that plain
 * Euclidean distance between vectors is the weighted distance between themes.
 * Plus the theme's character: the average hue and colorfulness (OKLab a and
 * b, not lightness) of its syntax colors.
 */
export function featureVector(palette: Record<string, string>): number[] {
  const roles = ROLES.flatMap((role) => toOklab(parseColor(palette[role.name])!).map((v) => v * Math.sqrt(role.weight)));
  const syntax = ROLES.filter((r) => r.inPie && r.name !== "text").map((r) => toOklab(parseColor(palette[r.name])!));
  const average = (k: number) => syntax.reduce((sum, c) => sum + c[k], 0) / syntax.length;
  return [...roles, average(1) * Math.sqrt(CHARACTER_WEIGHT), average(2) * Math.sqrt(CHARACTER_WEIGHT)];
}

export function distance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum);
}

/** The distinct syntax colors, in role order, for the pie chart. */
export function pieColors(palette: Record<string, string>): string[] {
  return [...new Set(ROLES.filter((r) => r.inPie).map((r) => palette[r.name].toLowerCase()))];
}

export interface ExploreEntry {
  label: string;
  /** .rstheme file, relative to vendor/ (also in the site's rstheme/ folder) */
  file: string;
  /** Generated theme, relative to the site root */
  path: string;
  source: string;
  dark: boolean;
  /** Position in the map, 0-1 */
  x: number;
  y: number;
  background: string;
  slices: string[];
  /** Feature vector, to place other themes on the map */
  v: number[];
  /** Contrast, colorfulness, background tint, accessibility */
  traits: Traits;
}

export interface ExploreData {
  width: number;
  height: number;
  radius: number;
  /** The dark and light halves of the map */
  regions: { label: string; x: number; width: number }[];
  themes: ExploreEntry[];
}

/**
 * Where a theme that isn't on the map would go: the average position of its
 * nearest themes by color.
 */
export function placeOnMap(v: number[], entries: ExploreEntry[], k = 3): { x: number; y: number; nearest: ExploreEntry[] } {
  const nearest = [...entries].sort((a, b) => distance(v, a.v) - distance(v, b.v)).slice(0, k);
  return {
    x: nearest.reduce((s, e) => s + e.x, 0) / nearest.length,
    y: nearest.reduce((s, e) => s + e.y, 0) / nearest.length,
    nearest,
  };
}
