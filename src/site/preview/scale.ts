// Show a fixed-size mock-up of an app window scaled to the width of its
// container, so it looks like the real window, only smaller.

export function scaleToFit(content: HTMLElement, width: number, height: number, className = "app-window"): HTMLElement {
  const frame = Object.assign(document.createElement("div"), { className });
  frame.style.aspectRatio = `${width} / ${height}`;
  Object.assign(content.style, { position: "absolute", left: "0", top: "0", width: `${width}px`, height: `${height}px`, transformOrigin: "0 0" });
  frame.append(content);
  const fit = () => {
    const scale = frame.clientWidth / width;
    if (scale > 0) content.style.transform = `scale(${scale})`;
  };
  new ResizeObserver(fit).observe(frame);
  requestAnimationFrame(fit);
  return frame;
}

/** How close to a side of a panning view the pointer shows that side of the window */
const EDGE = 20;

export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Show part of a fixed-size mock-up: `focus` scaled to the container's width.
 * With `pan`, moving the mouse over it slides the whole window into view, the
 * spot under the pointer coming to the front (the left edge at the left, and
 * so on), and it glides back to `focus` when the pointer leaves. show() swaps
 * in another mock-up at the same position.
 */
export function cropView(width: number, height: number, focus: Region, options: { pan?: boolean; className?: string } = {}) {
  const frame = Object.assign(document.createElement("div"), { className: options.className ?? "app-crop" });
  frame.style.aspectRatio = `${focus.w} / ${focus.h}`;
  let content: HTMLElement | undefined;
  let at = { x: focus.x, y: focus.y };

  const place = () => {
    const s = frame.clientWidth / focus.w;
    if (content && s > 0) content.style.transform = `translate(${-at.x * s}px, ${-at.y * s}px) scale(${s})`;
  };
  new ResizeObserver(place).observe(frame);

  if (options.pan) {
    frame.classList.add("app-crop-pan");
    frame.addEventListener("pointermove", (event) => {
      if (event.pointerType === "touch") return; // dragging would get in the way of scrolling
      const box = frame.getBoundingClientRect();
      // Within EDGE pixels of a side already shows that side of the window
      const fx = Math.min(1, Math.max(0, (event.clientX - box.left - EDGE) / (box.width - 2 * EDGE)));
      const fy = Math.min(1, Math.max(0, (event.clientY - box.top - EDGE) / (box.height - 2 * EDGE)));
      // The part of the window that fits, from its left/top edge to its right/bottom edge
      at = { x: fx * (width - focus.w), y: fy * (height - focus.h) };
      frame.classList.add("app-crop-panned"); // no need for the hint anymore
      place();
    });
    // Back to the focus when the pointer leaves
    frame.addEventListener("pointerleave", () => {
      at = { x: focus.x, y: focus.y };
      place();
    });
  }

  return {
    frame,
    /** Show another mock-up, at the same position */
    show(next: HTMLElement) {
      Object.assign(next.style, { position: "absolute", left: "0", top: "0", width: `${width}px`, height: `${height}px`, transformOrigin: "0 0" });
      next.setAttribute("aria-hidden", "true");
      content = next;
      place();
      frame.replaceChildren(next);
    },
  };
}

/** A cropped mock-up that doesn't pan */
export function cropToFit(content: HTMLElement, width: number, height: number, focus: Region, className?: string): HTMLElement {
  const view = cropView(width, height, focus, { className });
  view.show(content);
  requestAnimationFrame(() => view.show(content));
  return view.frame;
}
