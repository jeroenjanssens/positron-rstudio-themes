// The comparison of a theme in RStudio and in Positron, used by the
// converter, the Browse Themes page, and the theme pages: both apps' windows,
// built to look like the real ones (see src/site/preview/).

import type { ColorTheme } from "../core/convert.ts";
import { POSITRON_HEIGHT, POSITRON_WIDTH, positronPreview } from "./preview/positron.ts";
import { RSTUDIO_HEIGHT, RSTUDIO_WIDTH, rstudioDocument } from "./preview/rstudio.ts";
import { scaleToFit } from "./preview/scale.ts";

/** Fill a `.previews` element with both windows. */
export function renderComparison(container: HTMLElement, css: string, theme: ColorTheme, dark: boolean) {
  const iframe = Object.assign(document.createElement("iframe"), { title: "The theme in RStudio" });
  iframe.setAttribute("sandbox", "");
  iframe.setAttribute("tabindex", "-1");
  iframe.srcdoc = rstudioDocument(css, dark);
  iframe.style.border = "0";

  container.replaceChildren(
    figure("In RStudio", scaleToFit(iframe, RSTUDIO_WIDTH, RSTUDIO_HEIGHT)),
    figure("In Positron", scaleToFit(positronPreview(theme), POSITRON_WIDTH, POSITRON_HEIGHT)),
  );
}

function figure(caption: string, content: HTMLElement) {
  const node = document.createElement("figure");
  node.append(Object.assign(document.createElement("figcaption"), { textContent: caption }), content);
  return node;
}
