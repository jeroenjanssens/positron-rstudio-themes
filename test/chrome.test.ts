import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { convertRsTheme } from "../src/core/convert.ts";

const css = (file: string) => readFileSync(join(import.meta.dirname, "../vendor", file), "utf8");

describe("RStudio's UI colors", () => {
  it("are found in any context, like the selected tab in rsthemes", () => {
    // `.rstudio-themes-flat .rstudio-themes-default .gwt-TabLayoutPanelTabs .gwt-TabLayoutPanelTab-selected table.rstheme_tabLayoutCenter`
    const nord = convertRsTheme(css("rsthemes/nord-snow-storm.rstheme")).theme.colors;
    expect(nord["tab.activeBackground"]).toBe("#eceff4");
  });

  it("fall back to the editor background where a theme doesn't style the tab", () => {
    const cobalt = convertRsTheme(css("rstudio/cobalt.rstheme")).theme.colors;
    expect(cobalt["tab.activeBackground"]).toBe(cobalt["editor.background"]);
  });
});
