// The "Explore" map: every theme as a pie of its colors, laid out so similar
// themes are close together (see scripts/build-explore.ts). Hovering or
// focusing a theme previews it; clicking pins it.

import type { ColorTheme } from "../core/convert.ts";
import type { ExploreData, ExploreEntry } from "../core/explore.ts";
import { distance, featureVector, pieColors, placeOnMap, themePalette } from "../core/explore.ts";
import { traitTags } from "../core/traits.ts";
import { POSITRON_EDITOR, POSITRON_HEIGHT, POSITRON_WIDTH, positronPreview } from "./preview/positron.ts";
import { cropView } from "./preview/scale.ts";

const SVG = "http://www.w3.org/2000/svg";

export interface ExploreOptions {
  data: ExploreData;
  svg: SVGSVGElement;
  panel: HTMLElement;
  fetchTheme: (entry: ExploreEntry) => Promise<ColorTheme>;
  /** Compare a theme with RStudio */
  onOpen: (entry: ExploreEntry) => void;
  /** The page of a theme, for the panel's `.explore-page` link */
  pageUrl?: (entry: ExploreEntry) => string;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

/** A donut: the syntax colors around the edge, the background color in the center. */
function pie(background: string, slices: string[], r: number): SVGGElement {
  const outer = svg("g");
  // Pinned marker, outside the part that grows on hover
  outer.append(svg("circle", { r: r + 4.5, class: "pie-pin" }));
  const g = svg("g", { class: "pie-body" });
  outer.append(g);
  // Ring in the page color, so neighboring donuts stay apart
  g.append(svg("circle", { r: r + 1.5, class: "pie-gap" }));
  if (slices.length === 1) {
    g.append(svg("circle", { r, fill: slices[0] }));
  } else {
    const step = (2 * Math.PI) / slices.length;
    slices.forEach((color, i) => {
      const a0 = -Math.PI / 2 + i * step;
      const a1 = a0 + step;
      const [x0, y0, x1, y1] = [Math.cos(a0) * r, Math.sin(a0) * r, Math.cos(a1) * r, Math.sin(a1) * r];
      g.append(svg("path", { d: `M0 0L${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${step > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}Z`, fill: color }));
    });
  }
  // The background in the center, and a hairline around the edge so very dark
  // or very light themes don't disappear into the page
  g.append(svg("circle", { r: r * 0.55, fill: background, class: "pie-center" }));
  g.append(svg("circle", { r, class: "pie-edge" }));
  return outer;
}

export function setUpExplore({ data, svg: map, panel, fetchTheme, onOpen, pageUrl }: ExploreOptions) {
  const { width, height, radius: r, themes } = data;
  map.setAttribute("viewBox", `0 0 ${width} ${height}`);

  for (const region of data.regions) {
    const label = svg("text", { x: region.x, y: 16, class: "explore-region", "text-anchor": "middle" });
    label.textContent = region.label;
    map.append(label);
  }
  if (data.regions.length > 1) {
    const x = data.regions[0].width;
    map.append(svg("line", { x1: x, x2: x, y1: 28, y2: height - 8, class: "explore-divider" }));
  }

  const layer = svg("g");
  map.append(layer);
  const nodes = themes.map((theme) => {
    const g = pie(theme.background, theme.slices, r);
    g.setAttribute("class", "pie");
    g.setAttribute("transform", `translate(${theme.x} ${theme.y})`);
    layer.append(g);
    return g;
  });
  const userLayer = svg("g");
  const label = svg("text", { class: "explore-label", "text-anchor": "middle" });
  map.append(userLayer, label);

  let visible = themes.map(() => true);
  let hovered: number | undefined;
  let pinned: number | undefined;
  let shown: number | undefined;

  // ---- Preview panel ----------------------------------------------------
  // Every part has a fixed height, so the panel doesn't move while hovering:
  // the name is one line, the details two, and the similar themes three rows
  const title = panel.querySelector<HTMLElement>(".explore-title")!;
  const source = panel.querySelector<HTMLElement>(".explore-source")!;
  const tags = panel.querySelector<HTMLElement>(".explore-tags")!;
  // One view for all themes, so it stays where it was panned to
  const view = cropView(POSITRON_WIDTH, POSITRON_HEIGHT, POSITRON_EDITOR, { pan: true });
  panel.querySelector<HTMLElement>(".explore-preview")!.replaceChildren(view.frame);
  const similar = panel.querySelector<HTMLElement>(".explore-similar-list")!;
  const open = panel.querySelector<HTMLButtonElement>(".explore-open")!;
  const page = panel.querySelector<HTMLAnchorElement>(".explore-page");
  open.addEventListener("click", () => shown !== undefined && onOpen(themes[shown]));

  const SOURCES: Record<string, string> = { rstudio: "RStudio", rsthemes: "rsthemes", "rsthemes-base16": "rsthemes base16", community: "Community" };

  /** A theme's donut from the map, as a small icon */
  function swatch(theme: ExploreEntry) {
    const icon = svg("svg", { viewBox: "-9 -9 18 18", width: 16, height: 16, class: "explore-swatch", "aria-hidden": "true" });
    icon.append(pie(theme.background, theme.slices, 7));
    return icon;
  }

  function show(i: number | undefined) {
    if (i === undefined || i === shown) return;
    shown = i;
    const theme = themes[i];
    title.textContent = theme.label;
    title.title = theme.label;
    source.textContent = `${SOURCES[theme.source] ?? theme.source} · ${theme.dark ? "dark" : "light"}`;
    tags.replaceChildren(...traitTags(theme.traits).map((tag) => Object.assign(document.createElement("span"), { className: "explore-tag", textContent: tag })));
    open.disabled = false;
    if (page && pageUrl) {
      page.href = pageUrl(theme);
      page.hidden = false;
    }
    const nearest = themes
      .map((t, j) => [t, j] as const)
      .filter(([, j]) => j !== i)
      .sort(([a], [b]) => distance(theme.v, a.v) - distance(theme.v, b.v))
      .slice(0, 3);
    similar.replaceChildren(
      ...nearest.map(([t, j]) => {
        const button = Object.assign(document.createElement("button"), { type: "button", className: "explore-similar-item", title: t.label });
        button.append(swatch(t), Object.assign(document.createElement("span"), { textContent: t.label }));
        button.addEventListener("click", () => pin(j));
        const item = document.createElement("li");
        item.append(button);
        return item;
      }),
    );
    void fetchTheme(theme).then((colors) => {
      // Part of the full window; hover to look around the rest of it
      if (shown === i) view.show(positronPreview(colors));
    });
    // Neighbors are likely next
    for (const [t] of nearest) void fetchTheme(t);
  }

  function update() {
    nodes.forEach((node, i) => {
      node.classList.toggle("dimmed", !visible[i]);
      node.classList.toggle("hovered", i === hovered);
      node.classList.toggle("pinned", i === pinned);
    });
    const active = hovered ?? pinned;
    if (active !== undefined) {
      // Draw the active pie on top
      layer.append(nodes[active]);
      const t = themes[active];
      label.textContent = t.label;
      const above = t.y > 40;
      label.setAttribute("x", String(Math.min(width - 60, Math.max(60, t.x))));
      label.setAttribute("y", String(above ? t.y - r - 9 : t.y + r + 17));
      label.style.display = "";
    } else {
      label.style.display = "none";
    }
    show(active);
  }

  function pin(i: number | undefined) {
    pinned = i;
    update();
  }

  // ---- Pointer: the closest theme counts, not just the painted pixels ----
  const toMap = (event: PointerEvent | MouseEvent) => {
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(map.getScreenCTM()!.inverse());
    return { x: point.x, y: point.y };
  };
  const nearestTo = ({ x, y }: { x: number; y: number }, within = r * 2.2) => {
    let best: number | undefined;
    let bestDistance = within;
    themes.forEach((t, i) => {
      if (!visible[i]) return;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < bestDistance) [best, bestDistance] = [i, d];
    });
    return best;
  };
  map.addEventListener("pointermove", (event) => {
    const i = nearestTo(toMap(event));
    if (i !== hovered) {
      hovered = i;
      update();
    }
  });
  map.addEventListener("pointerleave", () => {
    hovered = undefined;
    update();
  });
  map.addEventListener("click", (event) => {
    // A theme pins it; empty space unpins
    pin(nearestTo(toMap(event)));
  });

  // ---- Keyboard: arrows move to the nearest theme in that direction ------
  map.addEventListener("focus", () => {
    if (pinned === undefined) pin(themes.findIndex((_, i) => visible[i]));
  });
  map.addEventListener("keydown", (event) => {
    const directions: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const dir = directions[event.key];
    if (event.key === "Enter" && pinned !== undefined) {
      event.preventDefault();
      onOpen(themes[pinned]);
      return;
    }
    if (!dir || pinned === undefined) return;
    event.preventDefault();
    const from = themes[pinned];
    let best: number | undefined;
    let bestScore = Infinity;
    themes.forEach((t, i) => {
      if (i === pinned || !visible[i]) return;
      const dx = t.x - from.x;
      const dy = t.y - from.y;
      const along = dx * dir[0] + dy * dir[1];
      if (along <= 0) return;
      const across = Math.abs(dx * dir[1] - dy * dir[0]);
      // Prefer themes straight ahead
      const score = along + 2 * across;
      if (score < bestScore) [best, bestScore] = [i, score];
    });
    if (best !== undefined) pin(best);
  });

  return {
    /** Fade the themes that don't match the filters */
    filter(matches: (entry: ExploreEntry) => boolean) {
      visible = themes.map(matches);
      if (hovered !== undefined && !visible[hovered]) hovered = undefined;
      update();
    },
    /** Pin a theme by its label */
    select(label: string) {
      const i = themes.findIndex((t) => t.label === label);
      if (i >= 0) pin(i);
    },
    /** Show a converted theme on the map, next to the themes most like it */
    placeUserTheme(theme: ColorTheme | undefined, name?: string) {
      userLayer.replaceChildren();
      if (!theme) return [];
      const palette = themePalette(theme);
      const { x, y, nearest } = placeOnMap(featureVector(palette), themes);
      const g = pie(palette.background, pieColors(palette), r);
      g.setAttribute("class", "pie user");
      g.setAttribute("transform", `translate(${x} ${y})`);
      const ring = svg("circle", { r: r + 4, class: "user-ring" });
      g.prepend(ring);
      const text = svg("text", { y: -r - 9, class: "explore-label user-label", "text-anchor": "middle" });
      text.textContent = name ? `${name} (yours)` : "Your theme";
      userLayer.append(g, text);
      text.setAttribute("transform", `translate(${Math.min(width - 60, Math.max(60, x))} ${y})`);
      return nearest;
    },
  };
}
