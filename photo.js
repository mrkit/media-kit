// media-kit photo view and grid keys: one way to look at a photo and move through a grid, for every app.
//
// createPhotoView(root, opts) shows one photo in root, fitted to whatever room root has (a side panel opening
// or closing changes the fit with it). Space, F or Z, or a click, switches to full size at the spot under the
// pointer; drag with the mouse, or scroll, to move around, and the same again goes back to fit. A double-click
// is left to the app (a heart, say): the single click waits for it.
//
//   const view = createPhotoView(box, { active: () => viewerOpen });
//   view.show(url, { alt, fullSrc });   // fullSrc: a sharper copy to load when going to full size
//   view.toggle(); view.fit(); view.full(); view.clear(); view.zoomed
//
// gridKeys(container, opts) moves a highlight between the items of a grid with the arrow keys, by where they
// sit on screen, so it works for square tiles and for rows of mixed widths. Enter opens the highlighted item.
//
//   const grid = gridKeys(document.getElementById("grid"), { item: ".tile", active: () => !viewerOpen });
//   grid.mark(tileElement);   // put the highlight back on an item, e.g. the one last open in a viewer
//
// Both leave ← → to the app while a photo is open (previous and next), and both ignore keys while someone
// is typing. A key either handles calls preventDefault, so an app's own handler can check defaultPrevented.

const typing = () => {
  const t = document.activeElement;
  return !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
};
const modified = (e) => e.metaKey || e.ctrlKey || e.altKey;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const PHOTO_KEYS = [["Space, F or Z", "Fit or full size"], ["Click", "Full size at that spot, or back to fit"], ["Drag", "Move around at full size"]];
export const GRID_KEYS = [["← → ↑ ↓", "Move between pictures"], ["Enter", "Open"]];

export function createPhotoView(root, opts = {}) {
  const keys = opts.keys || ["f", "z", " "];
  const active = opts.active || (() => root.isConnected && !root.closest("[hidden]"));
  const clickToZoom = opts.clickToZoom !== false;
  root.classList.add("mk-photo");
  const img = document.createElement("img");
  img.className = "mk-photo-img";
  img.draggable = false;
  img.decoding = "async";
  let zoomed = false, fullSrc = null, fitSrc = null, pointer = null;

  function set(z) {
    zoomed = z;
    root.classList.toggle("mk-zoomed", z);
    opts.onChange?.(z);
  }

  /** Where on the picture a screen point falls, as shares of its width and height (fit mode only). */
  function shareAt(at) {
    if (!at || !img.naturalWidth) return [0.5, 0.5];
    const r = img.getBoundingClientRect(), s = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
    const w = img.naturalWidth * s, h = img.naturalHeight * s;
    const x0 = r.left + (r.width - w) / 2, y0 = r.top + (r.height - h) / 2;
    const c = (v) => Math.min(1, Math.max(0, v));
    return [c((at.x - x0) / w), c((at.y - y0) / h)];
  }
  /** Scroll so the share (fx, fy) of the picture sits under the screen point at, or the middle. */
  function place(fx, fy, at) {
    const box = root.getBoundingClientRect();
    const ax = at ? at.x - box.left : box.width / 2, ay = at ? at.y - box.top : box.height / 2;
    root.scrollLeft = img.offsetLeft + fx * img.offsetWidth - ax;
    root.scrollTop = img.offsetTop + fy * img.offsetHeight - ay;
  }

  function full(at = pointer) {
    if (zoomed || !img.getAttribute("src")) return;
    const [fx, fy] = shareAt(at);
    set(true);
    const go = () => requestAnimationFrame(() => place(fx, fy, at));
    if (fullSrc && img.getAttribute("src") !== fullSrc) {
      const keep = img.getAttribute("src"), want = fullSrc;
      const done = () => { img.removeEventListener("load", done); img.removeEventListener("error", failed); go(); };
      const failed = () => {   // the sharper copy would not load: stay on the one already showing
        img.removeEventListener("load", done); img.removeEventListener("error", failed);
        if (fullSrc === want) fullSrc = null;
        img.src = keep;
        img.addEventListener("load", go, { once: true });
      };
      img.addEventListener("load", done);
      img.addEventListener("error", failed);
      img.src = want;
    }
    go();
  }
  function fit() {
    if (!zoomed) return;
    set(false);
    root.scrollLeft = root.scrollTop = 0;
  }
  const toggle = (at) => (zoomed ? fit() : full(at));

  // Pointer: remember where it is (keys zoom there), drag to pan at full size, click to switch.
  let pan = null, clickTimer = 0;
  root.addEventListener("pointermove", (e) => {
    pointer = { x: e.clientX, y: e.clientY };
    if (!pan || e.pointerId !== pan.id) return;
    const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 4) return;
    if (!zoomed) return;
    if (!pan.moved) { pan.moved = true; root.setPointerCapture(e.pointerId); root.classList.add("mk-panning"); }
    root.scrollLeft = pan.l - dx;
    root.scrollTop = pan.t - dy;
  });
  root.addEventListener("pointerleave", () => { if (!pan) pointer = null; });
  root.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch" || e.button !== 0 || e.target !== img) return;
    pan = { x: e.clientX, y: e.clientY, l: root.scrollLeft, t: root.scrollTop, moved: false, id: e.pointerId };
  });
  const end = (e) => {
    if (!pan) return;
    const p = pan;
    pan = null;
    root.classList.remove("mk-panning");
    if (clickToZoom && e.type === "pointerup" && !p.moved && e.detail < 2) {
      const at = { x: e.clientX, y: e.clientY };
      clearTimeout(clickTimer);
      clickTimer = setTimeout(() => toggle(at), 260);   // a second click within this is the app's double-click
    }
  };
  root.addEventListener("pointerup", end);
  root.addEventListener("pointercancel", end);
  root.addEventListener("dblclick", () => clearTimeout(clickTimer));
  root.addEventListener("dragstart", (e) => e.preventDefault());   // the browser's image drag would cancel the pan

  const onKey = (e) => {
    if (modified(e) || e.defaultPrevented || typing() || !img.getAttribute("src") || !active()) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!keys.includes(k)) return;
    e.preventDefault();
    toggle();
  };
  document.addEventListener("keydown", onKey);

  return {
    root, img,
    /** Show a photo, fitted. fullSrc, if given, loads when going to full size. */
    show(src, o = {}) {
      clearTimeout(clickTimer);
      set(false);
      root.scrollLeft = root.scrollTop = 0;
      fitSrc = src; fullSrc = o.fullSrc || null;
      img.alt = o.alt || "";
      img.src = src;
      if (!img.isConnected) root.append(img);
    },
    clear() { clearTimeout(clickTimer); set(false); img.removeAttribute("src"); img.remove(); fitSrc = fullSrc = null; },
    fit, full, toggle,
    get zoomed() { return zoomed; },
    get src() { return fitSrc; },
    destroy() { document.removeEventListener("keydown", onKey); clearTimeout(clickTimer); },
  };
}

export function gridKeys(container, opts = {}) {
  const sel = opts.item || "[data-mk-item]";
  const active = opts.active || (() => !container.closest("[hidden]"));
  // Only items on the page: an app may keep other views in the page, hidden.
  const items = () => [...container.querySelectorAll(sel)].filter((el) => el.getClientRects().length > 0);
  let current = null;

  function mark(el, { scroll = true } = {}) {
    if (!el) return;
    if (current && current !== el) current.removeAttribute("data-mk-current");
    current = el;
    el.setAttribute("data-mk-current", "");
    if (!el.matches("a[href], button, input, select, textarea, [tabindex]")) el.tabIndex = 0;
    el.focus({ preventScroll: true });
    if (scroll) el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduced() ? "auto" : "smooth" });
  }

  /** The item to move to from index at, by the key, or -1. Up and down pick the nearest centre in the next row. */
  function next(list, at, key) {
    if (key === "ArrowRight") return at + 1 < list.length ? at + 1 : -1;
    if (key === "ArrowLeft") return at - 1;
    const dir = key === "ArrowDown" ? 1 : -1, here = list[at].getBoundingClientRect(), cx = here.left + here.width / 2;
    let rowTop = null, best = Infinity, to = -1;
    for (let j = at + dir; j >= 0 && j < list.length; j += dir) {
      const r = list[j].getBoundingClientRect();
      if (dir > 0 ? r.top < here.bottom - 2 : r.bottom > here.top + 2) continue;   // still on this row
      const top = dir > 0 ? r.top : r.bottom;
      if (rowTop === null) rowTop = top;
      else if (Math.abs(top - rowTop) > 2) break;                                  // past the next row
      const d = Math.abs(r.left + r.width / 2 - cx);
      if (d < best) { best = d; to = j; }
    }
    return to;
  }

  const onKey = (e) => {
    if (modified(e) || e.defaultPrevented || typing() || !active()) return;
    const list = items();
    if (!list.length) return;
    if (e.key === "Enter" && current && list.includes(current) && document.activeElement === current) {
      if (!current.matches("a[href], button")) { e.preventDefault(); (opts.open ? opts.open(current) : current.click()); }
      return;   // a button or link opens on its own
    }
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    let at = list.indexOf(document.activeElement);
    if (at < 0) at = current ? list.indexOf(current) : -1;
    if (at < 0) {   // nothing highlighted yet: the first item on screen
      const top = container.getBoundingClientRect().top;
      at = Math.max(0, list.findIndex((el) => el.getBoundingClientRect().bottom > Math.max(0, top)));
      return mark(list[at]);
    }
    const to = next(list, at, e.key);
    if (to < 0) {
      if ((e.key === "ArrowDown" || e.key === "ArrowRight") && opts.more) opts.more();
      return;
    }
    mark(list[to]);
  };
  document.addEventListener("keydown", onKey);
  container.addEventListener("click", (e) => { const el = e.target.closest?.(sel); if (el && container.contains(el)) mark(el, { scroll: false }); });

  return {
    mark,
    get current() { return current && current.isConnected ? current : null; },
    destroy() { document.removeEventListener("keydown", onKey); },
  };
}
