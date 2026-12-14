// Runs in RStudio's window (read as text by rstudio.ts): every icon outside
// the editors (images and background images), with its position, size, image
// as a data URL, and the filter and opacity RStudio gives it.
(async () => {
  const toDataUrl = async (url) => {
    if (url.startsWith("data:")) return url;
    const blob = await (await fetch(url)).blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
  };
  // Opacity and filters apply to an element and everything in it
  const effective = (el) => {
    let opacity = 1;
    const filters = [];
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const s = getComputedStyle(e);
      opacity *= Number(s.opacity);
      if (s.filter !== "none") filters.push(s.filter);
    }
    return { opacity: Math.round(opacity * 100) / 100, filter: filters.reverse().join(" ") || "none" };
  };
  const icons = [];
  for (const el of document.querySelectorAll("#rstudio_container *")) {
    // Not the editors' background images: Ace draws their fold arrows, and themes
    // style them. But their images, like the buttons on R Markdown chunks
    if (el.closest("#rstudio_source_text_editor, #rstudio_console_input") && el.tagName !== "IMG") continue;
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden") continue;
    const b = el.getBoundingClientRect();
    if (b.width < 2 || b.height < 2 || b.right <= 0 || b.bottom <= 0 || b.left >= innerWidth || b.top >= innerHeight) continue;
    let url;
    let position = "0px 0px";
    let size = "auto";
    if (el.tagName === "IMG" && el.currentSrc) {
      url = el.currentSrc;
    } else {
      const match = s.backgroundImage.match(/^url\("?(.*?)"?\)$/);
      if (!match) continue;
      url = match[1];
      position = s.backgroundPosition;
      size = s.backgroundSize;
    }
    // Skip icons that something else covers, like the console's header behind its tabs
    const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    if (!top || !(top === el || el.contains(top) || top.contains(el))) continue;
    const { opacity, filter } = effective(el);
    if (opacity === 0) continue;
    icons.push({
      x: Math.round(b.x * 10) / 10,
      y: Math.round(b.y * 10) / 10,
      w: Math.round(b.width * 10) / 10,
      h: Math.round(b.height * 10) / 10,
      img: el.tagName === "IMG",
      position,
      size: el.tagName === "IMG" ? `${b.width}px ${b.height}px` : size,
      repeat: el.tagName === "IMG" ? "no-repeat" : s.backgroundRepeat,
      opacity,
      filter,
      // Dark themes mirror some, like the toolbar separators
      ...(s.transform !== "none" ? { transform: s.transform } : {}),
      data: await toDataUrl(url),
    });
  }
  return JSON.stringify(icons);
})();
