// The page that scripts/previews/mocks.ts screenshots: one of the website's
// previews at full size, for ?app=rstudio|positron&theme=<path>&file=<rstheme>.

import type { ColorTheme } from "../../src/core/convert.ts";
import { decodeEdits, editsCss, editTheme } from "../../src/core/edits.ts";
import { positronPreview } from "../../src/site/preview/positron.ts";
import { rstudioDocument } from "../../src/site/preview/rstudio.ts";

const params = new URLSearchParams(location.search);
const app = params.get("app");
let [theme, css] = await Promise.all([
  fetch(`/${params.get("theme")}`).then((r) => r.json() as Promise<ColorTheme>),
  fetch(`/vendor/${params.get("file")}`).then((r) => r.text()),
]);
// With edits from the theme editor (?e=...), the edited theme
const edits = params.get("e") ? decodeEdits(params.get("e")!) : undefined;
if (edits) {
  theme = editTheme(css, edits).theme;
  css += editsCss(edits);
}
if (app === "positron") {
  // ?state=current-line: the theme editor's other state
  document.body.append(positronPreview(theme, params.get("state") === "current-line" ? "current-line" : "selection"));
} else {
  const iframe = Object.assign(document.createElement("iframe"), { srcdoc: rstudioDocument(css, theme.type === "dark") });
  Object.assign(iframe.style, { width: "1200px", height: "800px", border: "0", display: "block" });
  document.body.append(iframe);
  await new Promise((r) => iframe.addEventListener("load", r));
}
await document.fonts.ready;
document.body.dataset.ready = "true";
