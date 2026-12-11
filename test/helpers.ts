import { aceTokenForeground } from "../src/core/convert.ts";

const cache = new Map<string, string>();

/** The color RStudio gives an Ace token type, memoized per theme and type. */
export function aceStyle(css: string, type: string): string {
  const key = `${type}\0${css}`;
  if (!cache.has(key)) cache.set(key, aceTokenForeground(css, type));
  return cache.get(key)!;
}
