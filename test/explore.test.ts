import { describe, expect, it } from "vitest";
import catalog from "../src/generated/catalog.json";
import explore from "../src/generated/explore.json";
import { parseColor, toOklab } from "../src/core/color.ts";
import { convertRsTheme } from "../src/core/convert.ts";
import { distance, featureVector, pieColors, placeOnMap, ROLES, themePalette, type ExploreData } from "../src/core/explore.ts";

const data = explore as ExploreData;
const byLabel = (label: string) => data.themes.find((t) => t.label === label)!;
const nearest = (label: string, k = 5) => {
  const a = byLabel(label);
  return data.themes
    .filter((b) => b !== a)
    .sort((b, c) => distance(a.v, b.v) - distance(a.v, c.v))
    .slice(0, k)
    .map((t) => t.label);
};

describe("theme colors", () => {
  it("converts to OKLab", () => {
    expect(toOklab(parseColor("#ffffff")!).map((x) => Math.round(x * 1000) / 1000)).toEqual([1, 0, 0]);
    expect(toOklab(parseColor("#000000")!)).toEqual([0, 0, 0]);
  });

  it("extracts a palette with every role and weights the background most", () => {
    const { theme } = convertRsTheme(".ace_editor { background: #002240; color: #fff } .ace_keyword { color: #ff9d00 } .ace_string { color: #3ad900 }");
    const palette = themePalette(theme);
    expect(Object.keys(palette).sort()).toEqual(ROLES.map((r) => r.name).sort());
    expect(palette.keyword).toBe("#ff9d00");
    expect(palette.number).toBe("#ffffff"); // falls back to the text color
    expect(pieColors(palette)).toEqual(["#ffffff", "#ff9d00", "#3ad900"]);
    expect(featureVector(palette)).toHaveLength(ROLES.length * 3 + 2);
    // Changing the background moves a theme more than changing a keyword
    const other = (key: string) => featureVector({ ...palette, [key]: "#808080" });
    expect(distance(featureVector(palette), other("background"))).toBeGreaterThan(distance(featureVector(palette), other("keyword")));
  });
});

describe("the map", () => {
  it("has every bundled theme, inside the map, without overlaps", () => {
    expect(data.themes.map((t) => t.label).sort()).toEqual(catalog.map((t) => t.label).sort());
    for (const t of data.themes) {
      expect(t.x).toBeGreaterThanOrEqual(data.radius);
      expect(t.x).toBeLessThanOrEqual(data.width - data.radius);
      expect(t.y).toBeLessThanOrEqual(data.height - data.radius);
    }
    let closest = Infinity;
    for (let i = 0; i < data.themes.length; i++) {
      for (let j = i + 1; j < data.themes.length; j++) {
        closest = Math.min(closest, Math.hypot(data.themes[i].x - data.themes[j].x, data.themes[i].y - data.themes[j].y));
      }
    }
    expect(closest).toBeGreaterThanOrEqual(2 * data.radius);
  });

  it("puts dark themes on the left and light themes on the right", () => {
    const divider = data.regions[0].width;
    for (const t of data.themes) expect(t.dark ? t.x < divider : t.x > divider).toBe(true);
  });

  it("finds sensible neighbors", () => {
    expect(nearest("RStudio Tomorrow Night")).toContain("RStudio Tomorrow Night 80s");
    expect(nearest("RStudio Textmate")).toContain("RStudio Dreamweaver");
    expect(nearest("rsthemes Solarized Light")).toContain("RStudio Solarized Light");
    // Themes in the same hue are similar, even with different shades per role
    expect(nearest("RStudio Gob", 2)).toContain("rsthemes base16 Green Screen");
  });

  it("places other themes next to the themes most like them", () => {
    const cobalt = byLabel("RStudio Cobalt");
    const { x, y, nearest } = placeOnMap(cobalt.v, data.themes);
    expect(nearest[0].label).toBe("RStudio Cobalt");
    expect(x).toBeLessThan(data.regions[0].width);
    expect(y).toBeGreaterThan(0);
  });
});
