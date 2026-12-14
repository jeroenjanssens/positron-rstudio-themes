// Runs in the real app's window (read as text by layout.ts): every visible
// element as one line, indented by depth, with its position, size, font, and
// colors.
(() => {
  // GWT's obfuscated class names change with every RStudio build
  const stable = (c) => c.split(/\s+/).filter((x) => x && !/^G[A-Z0-9]{8,}$/.test(x)).join(".");
  const round = (v) => Math.round(v * 10) / 10;
  const lines = [];
  const walk = (el, depth) => {
    const s = getComputedStyle(el);
    if (s.display === "none") return;
    const b = el.getBoundingClientRect();
    const visible = b.width >= 1 && b.height >= 1 && s.visibility !== "hidden" && b.right > 0 && b.bottom > 0 && b.left < innerWidth && b.top < innerHeight;
    const cls = typeof el.className === "string" ? stable(el.className) : "";
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(" ");
    const parts = [el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (cls ? "." + cls : ""), "[" + [b.x, b.y, b.width, b.height].map(round).join(",") + "]"];
    if (s.backgroundColor !== "rgba(0, 0, 0, 0)") parts.push("bg=" + s.backgroundColor);
    if (s.backgroundImage !== "none") parts.push("bgimg=" + s.backgroundImage.slice(0, 60));
    for (const side of ["Top", "Right", "Bottom", "Left"]) {
      const w = s["border" + side + "Width"];
      if (w !== "0px" && s["border" + side + "Style"] !== "none") parts.push("b" + side[0] + "=" + w + " " + s["border" + side + "Color"]);
    }
    if (s.borderRadius !== "0px") parts.push("radius=" + s.borderRadius);
    if (s.opacity !== "1") parts.push("opacity=" + s.opacity);
    if (own) {
      parts.push('"' + own.slice(0, 50) + '" font=' + s.fontWeight + " " + s.fontSize + "/" + s.lineHeight + " " + s.fontFamily.slice(0, 40) + " color=" + s.color +
        (s.letterSpacing !== "normal" ? " ls=" + s.letterSpacing : "") + (s.textTransform !== "none" ? " " + s.textTransform : "") + (s.fontStyle !== "normal" ? " " + s.fontStyle : ""));
    }
    if (visible && (cls || parts.length > 2 || el.id)) lines.push("  ".repeat(Math.min(depth, 30)) + parts.join(" "));
    for (const child of el.children) walk(child, depth + 1);
  };
  walk(document.body, 0);
  return lines.join("\n");
})();
