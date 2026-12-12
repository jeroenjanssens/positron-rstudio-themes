import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { configDirs, installedThemes, selectedTheme } from "../src/extension/rstudio.ts";

describe("RStudio config", () => {
  it("knows where RStudio keeps its config", () => {
    expect(configDirs({}, "darwin", "/home/u")).toEqual(["/home/u/.config/rstudio"]);
    expect(configDirs({ XDG_CONFIG_HOME: "/xdg" }, "linux", "/home/u")).toEqual(["/xdg/rstudio", "/home/u/.config/rstudio"]);
    expect(configDirs({ APPDATA: "C:\\AppData" }, "win32", "C:\\Users\\u")).toEqual([join("C:\\AppData", "RStudio")]);
    expect(configDirs({ RSTUDIO_CONFIG_HOME: "/custom" }, "linux", "/home/u")[0]).toBe("/custom");
  });

  it("reads the selected theme and custom themes", async () => {
    const home = await mkdtemp(join(tmpdir(), "rstudio-"));
    const dir = join(home, ".config", "rstudio");
    expect(await selectedTheme([dir])).toBeUndefined();

    await mkdir(join(dir, "themes"), { recursive: true });
    await writeFile(join(dir, "rstudio-prefs.json"), JSON.stringify({ font_size_points: 12 }));
    expect(await selectedTheme([dir])).toBe("Textmate (default)");

    await writeFile(join(dir, "rstudio-prefs.json"), JSON.stringify({ editor_theme: "My Theme" }));
    expect(await selectedTheme([dir])).toBe("My Theme");

    await writeFile(join(dir, "themes", "mine.rstheme"), "/* rs-theme-name: My Theme */\n.ace_editor {}");
    await writeFile(join(dir, "themes", "Unnamed.rstheme"), ".ace_editor {}");
    await writeFile(join(dir, "themes", "notes.txt"), "");
    await mkdir(join(home, ".R", "rstudio", "themes"), { recursive: true });
    await writeFile(join(home, ".R", "rstudio", "themes", "old.rstheme"), "/* rs-theme-name: My Theme */");
    const themes = await installedThemes([dir], home);
    expect(themes.map((t) => t.name)).toEqual(["Unnamed", "My Theme"]);
  });
});

describe("cycling through themes", async () => {
  const { stepIndex } = await import("../src/extension/cycle.ts");
  it("wraps around, and starts at either end from a theme that isn't ours", () => {
    expect(stepIndex(0, 3, 1)).toBe(1);
    expect(stepIndex(2, 3, 1)).toBe(0);
    expect(stepIndex(0, 3, -1)).toBe(2);
    expect(stepIndex(-1, 3, 1)).toBe(0);
    expect(stepIndex(-1, 3, -1)).toBe(2);
  });
});
