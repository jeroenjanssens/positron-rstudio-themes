import { mkdir, readFile, writeFile } from "node:fs/promises";
import * as vscode from "vscode";
import type { CatalogEntry } from "../core/catalog.ts";
import { convertRsTheme } from "../core/convert.ts";
import { rawUrl } from "../core/url.ts";
import { packageTheme } from "../core/vsix.ts";
import catalogJson from "../generated/catalog.json";
import { stepIndex } from "./cycle.ts";
import { installedThemes, selectedTheme, type InstalledTheme } from "./rstudio.ts";

const catalog = catalogJson as CatalogEntry[];
const WEBSITE = "https://positron-rstudio-themes.jeroenjanssens.com";
const CONVERTER = `${WEBSITE}/converter.html`;
const PENDING_KEY = "pendingTheme";
const WELCOMED_KEY = "welcomed";
const QUARTO_ASKED_KEY = "quartoCellBackgroundAsked";

let context: vscode.ExtensionContext;

export function activate(ctx: vscode.ExtensionContext) {
  context = ctx;
  const register = (id: string, fn: (...args: any[]) => unknown) =>
    ctx.subscriptions.push(vscode.commands.registerCommand(id, (...args) => run(() => fn(...args))));
  register("positronRstudioThemes.useRStudioTheme", useRStudioTheme);
  register("positronRstudioThemes.selectTheme", selectTheme);
  register("positronRstudioThemes.nextTheme", () => stepTheme(1));
  register("positronRstudioThemes.previousTheme", () => stepTheme(-1));
  register("positronRstudioThemes.randomTheme", randomTheme);
  register("positronRstudioThemes.convertTheme", convertTheme);
  register("positronRstudioThemes.convertFile", convertFile);
  register("positronRstudioThemes.openWebsite", () => vscode.env.openExternal(vscode.Uri.parse(CONVERTER)));
  void run(applyPendingTheme).then(() => run(welcome));
}

export function deactivate() {}

async function run(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
  }
}

// ---- Applying themes ----------------------------------------------------

function themeLabels(): Map<string, "dark" | "light"> {
  const labels = new Map<string, "dark" | "light">();
  for (const ext of vscode.extensions.all) {
    for (const theme of ext.packageJSON?.contributes?.themes ?? []) {
      const id = theme.id ?? theme.label;
      if (id) labels.set(id, theme.uiTheme === "vs" || theme.uiTheme === "hc-light" ? "light" : "dark");
    }
  }
  return labels;
}

/** Wait until an extension contributing this theme is registered. */
function waitForTheme(label: string, timeout = 8000): Promise<boolean> {
  if (themeLabels().has(label)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (found: boolean) => {
      listener.dispose();
      clearTimeout(timer);
      resolve(found);
    };
    const listener = vscode.extensions.onDidChange(() => themeLabels().has(label) && done(true));
    const timer = setTimeout(() => done(themeLabels().has(label)), timeout);
  });
}

async function applyTheme(label: string, dark?: boolean) {
  const config = vscode.workspace.getConfiguration("workbench");
  const target = vscode.ConfigurationTarget.Global;
  // With auto-detection on, Positron follows the OS and ignores colorTheme
  if (vscode.workspace.getConfiguration("window").get<boolean>("autoDetectColorScheme")) {
    const type = dark ?? themeLabels().get(label) !== "light";
    await config.update(type ? "preferredDarkColorTheme" : "preferredLightColorTheme", label, target);
  }
  await config.update("colorTheme", label, target);
}

/** Apply a theme the user picked (not a preview). */
async function chooseTheme(label: string, dark?: boolean) {
  await applyTheme(label, dark);
  void offerQuartoCellBackground();
}

/**
 * RStudio shades code chunks; the Quarto extension can do the same with the
 * theme's color (notebook.selectedCellBackground), but only if asked to.
 * Offer that once.
 */
async function offerQuartoCellBackground() {
  if (context.globalState.get(QUARTO_ASKED_KEY) || !vscode.extensions.getExtension("quarto.quarto")) return;
  const quarto = vscode.workspace.getConfiguration("quarto.cells.background");
  if (quarto.inspect("color")?.globalValue !== undefined) return;
  await context.globalState.update(QUARTO_ASKED_KEY, true);
  const choice = await vscode.window.showInformationMessage(
    "Shade Quarto and R Markdown code chunks with the theme's chunk color, like RStudio does?",
    "Use Theme's Chunk Color",
    "No",
  );
  if (choice === "Use Theme's Chunk Color") await quarto.update("color", "useTheme", vscode.ConfigurationTarget.Global);
}

/** Apply a theme from a freshly installed extension, reloading if needed. */
async function applyInstalledTheme(label: string, dark: boolean) {
  if (await waitForTheme(label)) return chooseTheme(label, dark);
  await context.globalState.update(PENDING_KEY, { label, dark });
  const reload = await vscode.window.showInformationMessage(
    `Reload the window to start using “${label}”.`,
    "Reload Window",
  );
  if (reload) await vscode.commands.executeCommand("workbench.action.reloadWindow");
}

async function applyPendingTheme() {
  const pending = context.globalState.get<{ label: string; dark: boolean }>(PENDING_KEY);
  if (!pending) return;
  await context.globalState.update(PENDING_KEY, undefined);
  if (await waitForTheme(pending.label, 3000)) await chooseTheme(pending.label, pending.dark);
}

// ---- Using the RStudio theme -------------------------------------------

const bundledByRsName = (name: string) => catalog.find((t) => t.rsName === name);

async function welcome() {
  if (context.globalState.get(WELCOMED_KEY)) return;
  const colorTheme = vscode.workspace.getConfiguration("workbench").inspect("colorTheme");
  const rsName = await selectedTheme();
  // Only for people who use RStudio and haven't picked a theme in Positron yet
  if (!rsName || colorTheme?.globalValue !== undefined) return;
  await context.globalState.update(WELCOMED_KEY, true);
  const bundled = bundledByRsName(rsName);
  const installed = bundled ? undefined : (await installedThemes()).find((t) => t.name === rsName);
  if (!bundled && !installed) return;
  const choice = await vscode.window.showInformationMessage(
    `You use the “${displayName(rsName)}” theme in RStudio. Use it in Positron too?`,
    "Use Theme",
    "Browse RStudio Themes",
  );
  if (choice === "Use Theme") await useRStudioTheme();
  else if (choice) await selectTheme();
}

const displayName = (rsName: string) => rsName.replace(/\s*\{rsthemes\}$/, "");

async function useRStudioTheme() {
  const rsName = await selectedTheme();
  if (!rsName) {
    const choice = await vscode.window.showWarningMessage(
      "Couldn't find RStudio's settings on this computer. You can still browse the RStudio themes or convert a .rstheme file.",
      "Browse RStudio Themes",
      "Convert RStudio Theme...",
    );
    if (choice === "Browse RStudio Themes") await selectTheme();
    else if (choice) await convertTheme();
    return;
  }
  const bundled = bundledByRsName(rsName);
  if (bundled) {
    await chooseTheme(bundled.label, bundled.dark);
    void vscode.window.showInformationMessage(`Now using “${bundled.label}”, your RStudio theme.`);
    return;
  }
  const installed = (await installedThemes()).find((t) => t.name === rsName);
  if (installed) {
    await convertAndInstall([{ css: await readFile(installed.path, "utf8"), origin: installed.path }]);
    return;
  }
  const choice = await vscode.window.showWarningMessage(
    `RStudio uses “${rsName}”, but its .rstheme file isn't in RStudio's themes folder. Do you have the file somewhere else?`,
    "Convert RStudio Theme...",
  );
  if (choice) await convertTheme();
}

// ---- Browsing the bundled themes -------------------------------------------

interface ThemeItem extends vscode.QuickPickItem {
  entry?: CatalogEntry;
}

async function selectTheme() {
  const rsName = await selectedTheme();
  const config = vscode.workspace.getConfiguration("workbench");
  const original = config.get<string>("colorTheme");
  // Previewing may also change these (see applyTheme), so restore them on cancel
  const keys = ["colorTheme", "preferredDarkColorTheme", "preferredLightColorTheme"];
  const originals = keys.map((key) => config.inspect(key)?.globalValue);
  const groups: [CatalogEntry["source"], string][] = [
    ["rstudio", "RStudio"],
    ["rsthemes", "rsthemes"],
    ["rsthemes-base16", "rsthemes base16"],
    ["community", "Community themes"],
  ];
  const items: ThemeItem[] = [];
  for (const [source, title] of groups) {
    items.push({ label: title, kind: vscode.QuickPickItemKind.Separator });
    for (const entry of catalog.filter((t) => t.source === source)) {
      const tags = [entry.dark ? "dark" : "light"];
      if (entry.rsName === rsName) tags.push("your RStudio theme");
      if (entry.label === original) tags.push("current");
      items.push({ label: entry.label, description: tags.join(" · "), entry });
    }
  }

  const pick = vscode.window.createQuickPick<ThemeItem>();
  pick.title = "RStudio Themes";
  pick.placeholder = "Select a theme (Up/Down keys to preview)";
  pick.matchOnDescription = true;
  pick.items = items;
  const active = items.find((i) => i.entry?.label === original) ?? items.find((i) => i.entry?.rsName === rsName);
  if (active) pick.activeItems = [active];

  let accepted = false;
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  pick.onDidChangeActive(([item]) => {
    clearTimeout(previewTimer);
    // Debounce, so holding down an arrow key doesn't apply every theme
    if (item?.entry) previewTimer = setTimeout(() => applyTheme(item.entry!.label, item.entry!.dark), 150);
  });
  pick.onDidAccept(async () => {
    const entry = pick.selectedItems[0]?.entry;
    if (!entry) return;
    accepted = true;
    clearTimeout(previewTimer);
    pick.hide();
    await chooseTheme(entry.label, entry.dark);
  });
  pick.onDidHide(async () => {
    clearTimeout(previewTimer);
    pick.dispose();
    if (accepted) return;
    for (const [i, key] of keys.entries()) {
      await config.update(key, originals[i], vscode.ConfigurationTarget.Global);
    }
  });
  pick.show();
}

// ---- Cycling through the bundled themes --------------------------------------

/**
 * The themes to cycle through. When Positron follows the OS light/dark mode,
 * a theme of the other kind wouldn't show, so only use themes of the current kind.
 */
function cycleThemes(): CatalogEntry[] {
  if (!vscode.workspace.getConfiguration("window").get<boolean>("autoDetectColorScheme")) return catalog;
  const kind = vscode.window.activeColorTheme.kind;
  const dark = kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast;
  return catalog.filter((t) => t.dark === dark);
}

function currentThemeLabel(): string | undefined {
  const config = vscode.workspace.getConfiguration("workbench");
  if (vscode.workspace.getConfiguration("window").get<boolean>("autoDetectColorScheme")) {
    const kind = vscode.window.activeColorTheme.kind;
    const dark = kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast;
    return config.get<string>(dark ? "preferredDarkColorTheme" : "preferredLightColorTheme");
  }
  return config.get<string>("colorTheme");
}

async function showCycled(entry: CatalogEntry, themes: CatalogEntry[]) {
  await applyTheme(entry.label, entry.dark);
  vscode.window.setStatusBarMessage(`RStudio Themes: ${entry.label} (${themes.indexOf(entry) + 1}/${themes.length})`, 4000);
}

/** Switch to the next (1) or previous (-1) bundled theme, wrapping around. */
async function stepTheme(direction: 1 | -1) {
  const themes = cycleThemes();
  const current = themes.findIndex((t) => t.label === currentThemeLabel());
  await showCycled(themes[stepIndex(current, themes.length, direction)], themes);
}

/** Switch to a random bundled theme, other than the current one. */
async function randomTheme() {
  const themes = cycleThemes();
  const others = themes.filter((t) => t.label !== currentThemeLabel());
  await showCycled(others[Math.floor(Math.random() * others.length)], themes);
}

// ---- Converting -------------------------------------------------------------

interface Source {
  css: string;
  /** File path or URL, for messages */
  origin: string;
}

interface SourceItem extends vscode.QuickPickItem {
  action: () => Promise<Source[] | undefined>;
}

async function convertTheme() {
  const installed = await installedThemes();
  const custom = installed.filter((t) => !bundledByRsName(t.name));
  const items: SourceItem[] = [];
  if (installed.length) {
    items.push({
      label: "$(folder-library) From RStudio...",
      detail: `${installed.length} theme${installed.length === 1 ? "" : "s"} added to RStudio on this computer` +
        (custom.length < installed.length ? ` (${installed.length - custom.length} already included)` : ""),
      action: () => pickInstalled(installed),
    });
  }
  items.push(
    { label: "$(file) From File...", detail: "Choose one or more .rstheme files", action: pickFiles },
    { label: "$(link) From URL...", detail: "Download a .rstheme file, e.g. from GitHub", action: askUrl },
    {
      label: "$(globe) Open Online Converter",
      detail: CONVERTER.replace("https://", ""),
      action: async () => (await vscode.env.openExternal(vscode.Uri.parse(CONVERTER)), undefined),
    },
  );
  const choice = await vscode.window.showQuickPick(items, {
    title: "Convert RStudio Theme",
    placeHolder: "Where is the .rstheme file?",
  });
  const sources = await choice?.action();
  if (sources?.length) await convertAndInstall(sources);
}

async function pickInstalled(installed: InstalledTheme[]): Promise<Source[] | undefined> {
  const picked = await vscode.window.showQuickPick(
    installed.map((t) => {
      const bundled = bundledByRsName(t.name);
      return {
        label: displayName(t.name),
        description: bundled ? `already included as “${bundled.label}”` : undefined,
        detail: t.path,
        theme: t,
      };
    }),
    { title: "Convert Themes from RStudio", placeHolder: "Select the themes to convert", canPickMany: true },
  );
  if (!picked) return undefined;
  return Promise.all(picked.map(async (p) => ({ css: await readFile(p.theme.path, "utf8"), origin: p.theme.path })));
}

async function pickFiles(): Promise<Source[] | undefined> {
  const uris = await vscode.window.showOpenDialog({
    title: "Convert RStudio Theme",
    openLabel: "Convert",
    canSelectMany: true,
    filters: { "RStudio Themes": ["rstheme"], "CSS Files": ["css"], "All Files": ["*"] },
  });
  if (!uris) return undefined;
  return Promise.all(uris.map(readSource));
}

async function readSource(uri: vscode.Uri): Promise<Source> {
  const bytes = await vscode.workspace.fs.readFile(uri);
  return { css: new TextDecoder().decode(bytes), origin: uri.scheme === "file" ? uri.fsPath : uri.toString() };
}

async function askUrl(): Promise<Source[] | undefined> {
  const url = await vscode.window.showInputBox({
    title: "Convert RStudio Theme from URL",
    prompt: "URL of a .rstheme file",
    placeHolder: "https://github.com/user/repo/blob/main/my-theme.rstheme",
    validateInput: (value) => (/^https?:\/\/\S+$/.test(value.trim()) ? undefined : "Enter an http(s) URL"),
  });
  if (!url) return undefined;
  const raw = rawUrl(url.trim());
  const css = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: "Downloading theme..." },
    async () => {
      const res = await fetch(raw);
      if (!res.ok) throw new Error(`Couldn't download ${raw}: ${res.status} ${res.statusText}`);
      return res.text();
    },
  );
  return [{ css, origin: url.trim() }];
}

async function convertFile(uri?: vscode.Uri, selected?: vscode.Uri[]) {
  const uris = selected?.length ? selected : uri ? [uri] : vscode.window.activeTextEditor ? [vscode.window.activeTextEditor.document.uri] : [];
  if (!uris.length) return convertTheme();
  await convertAndInstall(await Promise.all(uris.map(readSource)));
}

function uniqueLabel(label: string, existing: Map<string, unknown>): string {
  if (!existing.has(label)) return label;
  // A theme with this label exists that isn't ours (ours would be replaced)
  return `${label} (RStudio)`;
}

async function convertAndInstall(sources: Source[]) {
  const converted: { label: string; dark: boolean }[] = [];
  const bundled: CatalogEntry[] = [];
  const failed: string[] = [];
  const warnings: string[] = [];
  const labels = themeLabels();
  const ownLabels = new Set(
    vscode.extensions.all
      .filter((e) => e.id.startsWith("positron-rstudio-themes.converted-"))
      .flatMap((e) => (e.packageJSON?.contributes?.themes ?? []).map((t: { label: string }) => t.label)),
  );

  const dir = vscode.Uri.joinPath(context.globalStorageUri, "vsix");
  await mkdir(dir.fsPath, { recursive: true });

  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: "Converting RStudio themes..." },
    async () => {
      for (const source of sources) {
        if (!/\.ace_/.test(source.css)) {
          failed.push(`${source.origin} doesn't look like an RStudio theme`);
          continue;
        }
        const first = convertRsTheme(source.css);
        const match = bundledByRsName(first.name);
        if (match) {
          bundled.push(match);
          continue;
        }
        let label = first.name.replace(/\s*\{rsthemes\}$/, "");
        if (!ownLabels.has(label)) label = uniqueLabel(label, labels);
        const result = convertRsTheme(source.css, { name: label });
        warnings.push(...result.warnings.map((w) => `${label}: ${w}`));
        const ext = packageTheme(result.theme, { source: source.origin });
        const file = vscode.Uri.joinPath(dir, `${ext.id}.vsix`);
        await writeFile(file.fsPath, ext.vsix);
        await vscode.commands.executeCommand("workbench.extensions.installExtension", file);
        converted.push({ label, dark: result.isDark });
      }
    },
  );

  for (const message of failed) void vscode.window.showErrorMessage(message);
  if (warnings.length) void vscode.window.showWarningMessage(warnings.join(" "));

  const available = [...converted, ...bundled.map((b) => ({ label: b.label, dark: b.dark }))];
  if (available.length === 0) return;
  if (available.length === 1) {
    const [theme] = available;
    const message = bundled.length
      ? `“${theme.label}” is already included in RStudio Themes for Positron.`
      : `Converted “${theme.label}”. It's now in the color theme picker.`;
    const choice = await vscode.window.showInformationMessage(message, "Use Theme");
    if (choice) await (bundled.length ? chooseTheme(theme.label, theme.dark) : applyInstalledTheme(theme.label, theme.dark));
    return;
  }
  const choice = await vscode.window.showInformationMessage(
    `Converted ${converted.length} theme${converted.length === 1 ? "" : "s"}` +
      (bundled.length ? `; ${bundled.length} ${bundled.length === 1 ? "was" : "were"} already included.` : "."),
    "Select Color Theme",
  );
  if (choice) await vscode.commands.executeCommand("workbench.action.selectTheme");
}
