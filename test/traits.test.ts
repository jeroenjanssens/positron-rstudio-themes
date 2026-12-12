import { describe, expect, it } from "vitest";
import explore from "../src/generated/explore.json";
import type { ExploreData } from "../src/core/explore.ts";
import { themeTraits, traitTags } from "../src/core/traits.ts";

const data = explore as ExploreData;
const traits = (label: string) => data.themes.find((t) => t.label === label)!.traits;
const base = { background: "#ffffff", text: "#000000", comment: "#008000", keyword: "#0000ff", string: "#a31515", number: "#098658", constant: "#0000ff", function: "#795e26", operator: "#000000", parameter: "#001080", selection: "#add6ff", currentLine: "#f5f5f5" };

describe("theme characteristics", () => {
  it("measures contrast, colorfulness, and background", () => {
    expect(themeTraits(base)).toMatchObject({ contrast: "high", background: "neutral" });
    expect(themeTraits({ ...base, text: "#888888" }).contrast).toBe("soft");
    expect(themeTraits({ ...base, background: "#fdf6e3" }).background).toBe("warm");
    expect(themeTraits({ ...base, background: "#002240", text: "#ffffff" }).background).toBe("cool");
    expect(themeTraits({ ...base, background: "#0b0b0b", text: "#ffffff" }).background).toBe("black");
    const gray = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, k === "background" ? v : "#555555"]));
    expect(themeTraits(gray).colors).toBe("muted");
  });

  it("checks readability and colorblindness", () => {
    // A light gray comment on white isn't readable, a dimmed one is fine
    expect(themeTraits({ ...base, comment: "#cccccc" }).readable).toBe(false);
    expect(themeTraits({ ...base, comment: "#8a8a8a" }).readable).toBe(true);
    // ...but other colors need 4.5:1
    expect(themeTraits({ ...base, string: "#8a8a8a" }).readable).toBe(false);
    // Red and green keywords and strings look alike to people with red-green colorblindness
    expect(themeTraits({ ...base, keyword: "#d00000", string: "#00a000", number: "#d00000", function: "#00a000", comment: "#808080" }).colorblindFriendly).toBe(false);
    expect(traitTags(themeTraits(base))).toContain("high contrast");
  });

  it("characterizes the bundled themes sensibly", () => {
    expect(traits("RStudio Cobalt").background).toBe("cool");
    expect(traits("RStudio Solarized Light")).toMatchObject({ background: "warm", contrast: "soft" });
    expect(traits("RStudio Tomorrow Night Bright").background).toBe("black");
    expect(traits("RStudio Gob").background).toBe("black");
    expect(traits("RStudio Cobalt").colors).toBe("vivid");
    expect(traits("RStudio iPlastic").colorblindFriendly).toBe(true);
    expect(traits("Pebble-Safe Dark")).toMatchObject({ readable: true, colorblindFriendly: true });
    // Orange keywords and yellow functions merge for colorblind readers
    expect(traits("RStudio Cobalt").colorblindFriendly).toBe(false);
  });
});
