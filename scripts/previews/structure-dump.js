// Runs in RStudio's window (read as text by rstudio.ts): the element tree of
// each pane, as tags, ids, and stable classes, to mirror it in the preview so
// that themes' selectors like `.windowframe > div:last-child > div` apply.
(() => {
  const stable = (c) => (typeof c === "string" ? c : "").split(/\s+/).filter((x) => x && !/^G[A-Z0-9]{8,}/.test(x)).join(".");
  const lines = [];
  const walk = (el, depth, max) => {
    if (depth > max || getComputedStyle(el).display === "none") return;
    const cls = stable(el.className);
    const b = el.getBoundingClientRect();
    lines.push("  ".repeat(depth) + el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (cls ? "." + cls : "") + " [" + [b.x, b.y, b.width, b.height].map(Math.round).join(",") + "]");
    for (const child of el.children) walk(child, depth + 1, max);
  };
  const container = document.querySelector("#rstudio_container");
  // From the container down to the panes, then each pane in depth
  let el = container;
  const path = [];
  walk(container, 0, 3);
  for (const frame of document.querySelectorAll(".windowframe")) {
    lines.push("---- " + (frame.id || "windowframe"));
    const ancestors = [];
    for (let p = frame.parentElement; p && p !== container; p = p.parentElement) ancestors.unshift(p.tagName.toLowerCase() + (p.id ? "#" + p.id : "") + (stable(p.className) ? "." + stable(p.className) : ""));
    lines.push("ancestors: " + ancestors.join(" > "));
    walk(frame, 0, 11);
  }
  // Each kind of tab in full: the editor's, and a pane's selected and other tabs
  const tabs = [
    document.querySelector("#rstudio_Source_pane .gwt-TabLayoutPanelTab-selected"),
    document.querySelector("#rstudio_workbench_tab_console"),
    document.querySelector("#rstudio_workbench_tab_terminal"),
  ];
  for (const tab of tabs) {
    if (!tab) continue;
    lines.push("---- tab " + (tab.id || "source"));
    const full = (el, depth) => {
      const cls = stable(el.className);
      const b = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      const attrs = [...el.attributes].filter((a) => !["class", "id", "style"].includes(a.name)).map((a) => a.name + "=" + a.value.slice(0, 40)).join(" ");
      lines.push("  ".repeat(depth) + el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (cls ? "." + cls : "") + " [" + [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 10) / 10).join(",") + "]" +
        (s.display === "none" ? " display:none" : "") + (s.padding !== "0px" ? " pad=" + s.padding : "") + (attrs ? " " + attrs : "") +
        ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) ? ' "' + el.textContent.trim().slice(0, 30) + '"' : ""));
      for (const child of el.children) full(child, depth + 1);
    };
    full(tab, 0);
  }
  return lines.join("\n");
})();
