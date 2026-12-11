// Package a converted theme as a tiny theme-only extension (.vsix), so it can
// be installed with "Extensions: Install from VSIX..." and shows up in the
// regular color theme picker. Works in Node and in the browser.

import { strToU8, zipSync } from "fflate";
import type { ColorTheme } from "./convert.ts";

/** Publisher used for converted themes; they're never published to a marketplace. */
export const CONVERTED_PUBLISHER = "positron-rstudio-themes";
export const CONVERTED_PREFIX = "converted-";

export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\{rsthemes\}/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.slice(0, 60) || "theme";
}

export interface ThemeExtension {
  /** Full extension ID, e.g. positron-rstudio-themes.converted-my-theme */
  id: string;
  /** Label in the color theme picker, which is also the `workbench.colorTheme` value */
  label: string;
  vsix: Uint8Array;
}

const escapeXml = (s: string) =>
  s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);

export function packageTheme(theme: ColorTheme, options: { version?: string; source?: string } = {}): ThemeExtension {
  const name = CONVERTED_PREFIX + slugify(theme.name);
  const label = theme.name;
  // A new version every time, so converting a theme again updates it
  const version = options.version ?? `1.0.${Math.floor(Date.now() / 1000)}`;
  const description = `${label}, converted from an RStudio theme${options.source ? ` (${options.source})` : ""} by RStudio Themes for Positron.`;
  const manifest = {
    name,
    displayName: `${label} (RStudio theme)`,
    description,
    version,
    publisher: CONVERTED_PUBLISHER,
    engines: { vscode: "^1.70.0" },
    categories: ["Themes"],
    extensionKind: ["ui", "workspace"],
    contributes: {
      themes: [{ label, uiTheme: theme.type === "dark" ? "vs-dark" : "vs", path: "./themes/theme.json" }],
    },
  };
  const vsixManifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${name}" Version="${version}" Publisher="${CONVERTED_PUBLISHER}" />
    <DisplayName>${escapeXml(manifest.displayName)}</DisplayName>
    <Description xml:space="preserve">${escapeXml(description)}</Description>
    <Tags>theme,color-theme,rstudio</Tags>
    <Categories>Themes</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${manifest.engines.vscode}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui,workspace" />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="" />
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
  </Assets>
</PackageManifest>
`;
  const contentTypes = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json" /><Default Extension=".vsixmanifest" ContentType="text/xml" /></Types>
`;
  const vsix = zipSync({
    "[Content_Types].xml": strToU8(contentTypes),
    "extension.vsixmanifest": strToU8(vsixManifest),
    "extension/package.json": strToU8(JSON.stringify(manifest, null, 2)),
    "extension/themes/theme.json": strToU8(JSON.stringify(theme, null, 2)),
  });
  return { id: `${CONVERTED_PUBLISHER}.${name}`, label, vsix };
}
