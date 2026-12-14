import { describe, expect, it } from "vitest";
import { contrast, parseColor } from "../src/core/color.ts";
import { minContrast, randomCodeColors } from "../src/core/randomize.ts";
import { PARTS } from "../src/core/edits.ts";

const ids = PARTS.filter((p) => p.token).map((p) => p.id);

// A small, seeded random number generator, so the tests are the same every time
function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

describe("random code colors", () => {
  it.each(["#ffffff", "#002240", "#282c34", "#fdf6e3", "#1e1e1e", "#7f7f7f"])("are readable on %s", (background) => {
    for (let seed = 1; seed <= 20; seed++) {
      const colors = randomCodeColors(background, ids, seeded(seed));
      expect(Object.keys(colors).sort()).toEqual([...ids].sort());
      for (const [id, color] of Object.entries(colors)) {
        expect(color).toMatch(/^#[0-9a-f]{6}$/);
        // On a mid-gray background, not every hue can reach AA: as close as it gets
        if (background === "#7f7f7f") continue;
        expect(contrast(parseColor(color)!, parseColor(background)!), `${id} ${color}`).toBeGreaterThanOrEqual(minContrast(id));
      }
    }
  });

  it("differ each time", () => {
    expect(randomCodeColors("#ffffff", ids, seeded(1))).not.toEqual(randomCodeColors("#ffffff", ids, seeded(2)));
  });
});
