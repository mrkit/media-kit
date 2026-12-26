// media-kit player. One video player for every app: a queue of items in three stacked
// slots (previous, current, next), each a still and a <video>. The next item is loaded
// before the swipe, so it starts when the finger lifts.
//
// The player knows nothing about where items come from. The host describes each item
// (describe) and adds what only it knows through hooks: rating, a details card, saving
// loops, extra buttons and keys. See README.md for the full contract.
//
// Gestures on the picture:
//   tap                  pause or play; the controls show for a few seconds
//   hold still           the host's details card (hooks.hold), if there is one
//   up/down, one side    next or previous item (queue on), or leave (queue off)
//   up/down, other side  volume; up turns the sound on
//   sideways             seek, fine near the start of the drag and faster further out
// With a mouse: click plays or pauses, double-click is full screen.

import { nearest, seekOffset as seekBy, stepSpeed as nextSpeed, withPoint, choppy, clock, parseSpriteVtt } from "./logic.js";

export { clock };

const HOLD_RING_MS = 200;     // the ring starts filling this long into a hold
const DOUBLE_TAP_MS = 300;    // the mouse only: a double click is full screen
const WAIT_MS = 500;          // a picture stopped this long, unpaused, shows the waiting sign
const EDGE = 28;              // px at the top and bottom edges left to iOS's own swipes
const VOLUME_SPAN = 0.6;      // a drag over this share of the height goes from silent to full
const REST_MS = 120;          // a finger still this long before it lifts was held, so its drag has no speed
const PARTIAL_SWIPE = 24;     // px a slow vertical drag must cover, let go short, to count as asking for the controls
const LOOP_COUNTS = [1, 2, 3, 5, Infinity];   // swipe on the loop button steps through these
export const SPEEDS = [2, 1, 0.5, 0.25, 0.125];
export const SPEED_LABEL = { 2: "2×", 1.5: "1.5×", 1: "1×", 0.5: "½×", 0.25: "¼×", 0.125: "⅛×" };
const MIN_LOOP = 0.3;         // seconds; shorter than this is a slip of the thumb
const SPRING = { k: 260, c: 32 };   // close to critically damped: settles without a bounce
const NEAR_BOTTOM = 140;      // the mouse: the bar shows while the pointer is this near the bottom
const CLUSTER = 150;          // px from the bottom safe area to just over the speed chips (player.css)

/** The keys every host gets. Hosts add their own rows with options.keys. */
export const PLAYER_KEYS = [
  ["Space or K", "Play or pause"], ["J  L", "Back or forward 3 s"], ["K with J or L", "One frame back or forward"],
  ["← →", "Back or forward 7 s"], ["↑ ↓", "Previous or next video"], [", .", "One frame back or forward"],
  ["Shift-,  Shift-.", "Slower or faster"], ["I  O", "Loop start and end"], ["X", "Clear the loop"],
  ["/", "Play from the loop start"], ["{  }", "Choose the start or end handle; Option-, Option-. move it a frame"],
  ["[  ]", "Turn the video a quarter left or right"],
  ["+ −", "Volume"], ["M", "Sound on or off"], ["F", "Full screen"], ["?", "This list"],
];

// ------------------------------------------------------------- small DOM kit

const SVG = "http://www.w3.org/2000/svg";
/** h("div.a.b", {props}, ...kids). Props starting with "on" are listeners; null and false kids are skipped. */
export function h(spec, props, ...kids) {
  const [tag, ...classes] = spec.split(".");
  const svg = tag === "svg" || tag === "path" || tag === "circle";
  const el = svg ? document.createElementNS(SVG, tag) : document.createElement(tag || "div");
  if (classes.length) el.setAttribute("class", classes.join(" "));
  if (props && (props instanceof Node || typeof props !== "object" || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") el.style.cssText = v;
    else if (!svg && k in el) el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// Icons: 24 px grid, 1.75 px strokes.
const PATHS = {
  play: "M8 5.5v13l11-6.5z|fill",
  pause: "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z|fill",
  sound: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11",
  muted: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5",
  back: "M15 5l-7 7 7 7",
  forward: "M9 5l7 7-7 7",
  close: "M6 6l12 12M18 6L6 18",
  full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  loop: "M17 2.5l3 3-3 3M4 11.5v-2a4 4 0 0 1 4-4h12M7 21.5l-3-3 3-3M20 12.5v2a4 4 0 0 1-4 4H4",
  bookmark: "M6.5 4h11v16l-5.5-4.2L6.5 20z",
  more: "M5 12h.01M12 12h.01M19 12h.01|dots",
};
/** An icon from the kit's set, or a host icon passed as { d: "path", fill: true }. */
export function icon(name, size = 24) {
  const spec = typeof name === "object" ? `${name.d}|${name.fill ? "fill" : ""}` : PATHS[name];
  const [d, mode] = spec.split("|");
  const p = h("path", { d });
  if (mode === "fill") p.setAttribute("fill", "currentColor");
  else {
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", mode === "dots" ? "2.6" : "1.75");
    p.setAttribute("stroke-linecap", "round");
    p.setAttribute("stroke-linejoin", "round");
  }
  return h("svg", { viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": "true", class: "mk-icon" }, p);
}
/** An icon button with a 44 pt target and a spoken label. */
export function iconButton(name, label, onclick, extra = "") {
  return h("button.mk-iconbtn" + (extra ? "." + extra : ""), { type: "button", "aria-label": label, title: label, onclick }, icon(name));
}

// Defaults for hosts that bring no toast or sheet of their own.
let toastEl = null, toastTimer = 0;
function defaultToast(text, action, onAction, ms = 4000) {
  if (!toastEl) { toastEl = h("div.mk-toast", { role: "status" }); document.body.append(toastEl); }
  clearTimeout(toastTimer);
  toastEl.replaceChildren(h("span", text));
  if (action) toastEl.append(h("button", { type: "button", onclick: () => { toastEl.classList.remove("on"); onAction(); } }, action));
  void toastEl.offsetWidth;
  toastEl.classList.add("on");
  toastTimer = setTimeout(() => toastEl.classList.remove("on"), ms);
}
function defaultSheet(title, build, { onclose } = {}) {
  const body = h("div.mk-sheet-body");
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    wrap.remove();
    document.removeEventListener("keydown", onKey, true);
    onclose?.();
  };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  const wrap = h("div.mk-sheet-wrap", h("div.mk-sheet-back", { onclick: close }),
    h("div.mk-sheet", { role: "dialog", "aria-modal": "true", "aria-label": title },
      h("div.mk-sheet-head", h("h2", title), iconButton("close", "Close", close)), body));
  document.body.append(wrap);
  document.addEventListener("keydown", onKey, true);
  build(body, close);
  return { el: wrap, body, close };
}
/** Settings kept per device in localStorage, which can throw in private windows. */
function localSettings(key = "media-kit") {
  let store = {};
  try { store = JSON.parse(localStorage.getItem(key) || "{}"); } catch { /* private window */ }
  return {
    get: (k) => store[k],
    set: (k, v) => { store[k] = v; try { localStorage.setItem(key, JSON.stringify(store)); } catch { /* ignore */ } },
  };
}
const DEFAULTS = { tapShowMs: 4000, pausedHideMs: 5000, holdMs: 500, volume: 1, volumeSide: "right", volumeShare: 0.5, controlsInBars: true };

// ------------------------------------------------------------- the player

/**
 * createPlayer(root, options) -> player. See README.md.
 * options.describe(entry) -> { id, sources, poster, duration, fps, width, height, start, end, title,
 *                              markers, snaps, cues, sprite }
 */
function waitBox() {
  const text = h("span");
  return { el: h("div.mk-wait", { role: "status" }, h("i", { "aria-hidden": "true" }), text), text };
}

/** The player's waiting sign for a plain <video> of the host's, such as a Live Photo's moving part. Put the
 *  returned `el` in the box around the video, and call `stop()` when the video goes. */
export function waitSign(video, { loading = "Loading…", buffering = "Buffering…" } = {}) {
  const { el, text } = waitBox();
  let at = video.currentTime, movedAt = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    if (video.paused || video.ended || video.error || video.currentTime !== at) { at = video.currentTime; movedAt = now; }
    const on = now - movedAt >= WAIT_MS;
    const words = !on ? "" : video.readyState >= 2 || at > 0 ? buffering : loading;
    if (text.textContent !== words) text.textContent = words;
    el.classList.toggle("on", on);
  }, 150);
  return { el, stop() { clearInterval(timer); el.remove(); } };
}

export function createPlayer(root, options = {}) {
  const o = options;
  const hooks = o.hooks || {};
  const store = o.settings || localSettings(o.storageKey);
  const setting = (k) => store.get(k) ?? DEFAULTS[k];
  const toast = o.toast || defaultToast;
  const sheet = o.sheet || defaultSheet;
  const describe = o.describe || ((e) => e);
  // Turning (Anthony, 2026-12-12: [ and ] turn a video in every app). A host that keeps its own turns gives
  // hooks.turned, hooks.decorate (setting data-rot) and hooks.turn; with none, the player keeps them in the
  // settings store, by entry id, in this browser.
  const ownTurns = !hooks.turned;
  const keptTurns = () => store.get("turns") || {};
  const turnedOf = (entry) => {
    if (!entry) return 0;
    if (!ownTurns) return hooks.turned(entry) || 0;
    const id = describe(entry).id;
    return id == null ? 0 : keptTurns()[id] || 0;
  };
  const markTurn = (el, entry) => {
    if (!ownTurns) return;
    const deg = turnedOf(entry);
    if (deg) el.dataset.rot = String(deg); else delete el.dataset.rot;
  };
  const sourcesOf = (entry) => {
    const d = describe(entry);
    return hooks.sources?.(entry) || d.sources || (d.src ? [{ kind: "direct", url: d.src }] : []);
  };
  const queueOn = o.queue !== false;
  const skipKeys = new Set(o.skipKeys || []);
  const SKIP = o.skip ?? 7, SKIP_JL = o.skipJL ?? 3;
  const smoothFps = o.smoothFps ?? 24;
  const speeds = o.speeds || SPEEDS;

  root.classList.add("mk");
  const state = { list: null, index: 0, muted: o.muted ?? true, open: false, visible: true, y: 0, raf: 0, wasPlaying: false };
  let loop = null;          // { in, out, id, done, dirty, speed }; out is null while armed
  let loopCount = Infinity;
  let loopRaf = 0;
  let speed = 1;
  let speedOpen = false;
  let modal = 0;            // sheets and croppers open over the player: its keys wait

  // --- slots
  function makeSlot() {
    const img = h("img.mk-poster", { alt: "", decoding: "async", draggable: false });
    const video = h("video", { playsInline: true, preload: "auto", muted: true, disablePictureInPicture: o.pip !== true });
    video.setAttribute("playsinline", "");
    if (o.airplay !== true) { video.setAttribute("x-webkit-airplay", "deny"); video.disableRemotePlayback = true; }
    const msg = h("p.mk-slot-msg");
    const slot = { el: h("div.mk-slot", img, video, msg), img, video, msg, entry: null, sources: [], si: 0, offset: 0, kind: "", seekable: true, seekTo: null };
    video.addEventListener("loadedmetadata", () => {
      if (slot === cur) fitBars();
      if (slot.seekTo != null) { try { video.currentTime = slot.seekTo; } catch { /* not seekable yet */ } slot.seekTo = null; }
    });
    video.addEventListener("loadeddata", () => slot.el.classList.add("ready"));
    video.addEventListener("playing", () => {
      if (slot !== cur || !state.visible) {
        // Only the current slot plays. A neighbour was started to make the browser buffer it.
        video.pause();
        const start = startOf(slot.entry);
        if (slot.seekable && Math.abs(video.currentTime - start) > 0.05) { try { video.currentTime = start; } catch { /* ignore */ } }
        return;
      }
      paint();
    });
    video.addEventListener("pause", () => { if (slot === cur) { paint(); hooks.pause?.(cur.entry, api); } });
    video.addEventListener("timeupdate", () => { if (slot === cur) tick(); });
    video.addEventListener("progress", () => { if (slot === cur) paintBuffered(); });
    video.addEventListener("ended", () => { if (slot === cur) ended(); });
    video.addEventListener("error", () => {
      if (!slot.entry || !video.error) return;
      const at = slot === cur ? timeOf(slot) : startOf(slot.entry);
      // A dropped connection: the same source again, at the same second, up to twice.
      // Only a file the browser cannot decode moves on to the next source.
      if (video.error.code === MediaError.MEDIA_ERR_NETWORK && (slot.retries || 0) < 2) {
        slot.retries = (slot.retries || 0) + 1;
        const entry = slot.entry;
        setTimeout(() => {
          if (slot.entry !== entry) return;
          setSource(slot, at);
          if (slot === cur && state.visible) play();
        }, 1000 * slot.retries);
        return;
      }
      slot.retries = 0;
      if (slot.si < slot.sources.length - 1) {
        slot.si++;
        setSource(slot, at);
        if (slot === cur && state.visible) play();
      } else {
        slot.msg.textContent = o.text?.failed || "This one will not play here.";
        slot.el.classList.add("failed");
        if (slot === cur) failedAhead(slot);
      }
    });
    return slot;
  }

  const startOf = (entry) => (entry ? describe(entry).start || 0 : 0);
  const timeOf = (slot) => slot.offset + (slot.video.currentTime || 0);
  const durationOf = (slot) => {
    const d = slot.entry && describe(slot.entry).duration;
    return d || (isFinite(slot.video.duration) ? slot.offset + slot.video.duration : 0);
  };
  const fpsOf = (entry) => Math.round((entry && describe(entry).fps) || 0);

  function setSource(slot, at) {
    const src = slot.sources[slot.si];
    if (!src) return;
    slot.kind = src.kind || "direct";
    slot.seekable = src.seekable !== false;
    slot.el.classList.remove("ready", "failed");
    slot.msg.textContent = "";
    if (!slot.seekable) {
      // A live transcode cannot seek. The server starts it at ?start=, and the player adds that offset to every time it shows.
      slot.offset = at > 0.5 ? Math.floor(at) : 0;
      slot.seekTo = null;
      slot.video.src = src.url + (slot.offset ? `${src.url.includes("?") ? "&" : "?"}start=${slot.offset}` : "");
    } else {
      slot.offset = 0;
      slot.seekTo = at > 0.5 ? at : null;
      slot.video.src = src.url;
    }
    slot.video.load();
    if (slot === cur) hooks.source?.(cur.entry, api);
  }

  function load(slot, entry) {
    if (slot.entry === entry && entry) return;
    slot.entry = entry || null;
    slot.retries = 0;
    slot.endDone = false;
    slot.el.classList.toggle("empty", !entry);
    slot.el.classList.remove("ready", "failed");
    slot.cues = undefined;
    if (!entry) {
      slot.video.removeAttribute("src");
      slot.video.load();
      slot.img.removeAttribute("src");
      return;
    }
    const d = describe(entry);
    if (d.poster) slot.img.src = d.poster; else slot.img.removeAttribute("src");
    hooks.decorate?.(slot.el, entry);
    markTurn(slot.el, entry);
    slot.sources = sourcesOf(entry);
    slot.si = 0;
    slot.video.muted = true;
    // Neighbours load only their headers until the item on screen has enough ahead (watch), so they do not
    // take its share of the connection.
    slot.primed = false;
    slot.video.preload = slot === cur ? "auto" : "metadata";
    setSource(slot, startOf(entry));
  }

  function seek(slot, t) {
    t = clamp(t, 0, Math.max(0, durationOf(slot) - 0.05));
    if (!slot.seekable) {
      const playing = !slot.video.paused;
      setSource(slot, t);
      if (playing && slot === cur) play();
    } else {
      try { slot.video.currentTime = t; } catch { /* metadata not loaded */ }
    }
    hooks.seek?.(slot.entry, t, api);
    paintProgress(t);
  }

  /** iOS loads little until play() is called. A muted play, stopped by the "playing" handler, makes the
   *  next and previous items buffer their start. With mobileData on, only the next one. */
  function primeNeighbours() {
    for (const s of setting("mobileData") ? [next] : [next, prev]) {
      if (!s?.entry || s.primed || s === cur) continue;
      s.primed = true;
      s.video.preload = "auto";
      s.video.play().catch(() => {});
    }
  }

  const slots = [makeSlot(), makeSlot(), makeSlot()];
  let [prev, cur, next] = slots;
  const pager = h("div.mk-pager", slots.map((s) => s.el));
  function place() {
    prev.el.style.transform = "translate3d(0,-100%,0)";
    cur.el.style.transform = "translate3d(0,0,0)";
    next.el.style.transform = "translate3d(0,100%,0)";
  }
  function setY(y) { state.y = y; pager.style.transform = `translate3d(0,${y}px,0)`; }

  // --- controls
  const title = h("h1");
  const sub = h("p");
  // Sound is a choice for the whole visit. When the browser refuses sound on an item that started
  // without a tap, it plays silently and the choice is kept: the next touch brings sound back.
  let soundWaiting = false;
  const muteBtn = iconButton("muted", "Turn sound on", () => setMuted(soundWaiting || volume === 0 ? false : !state.muted), "mk-mutebtn");
  const timeEl = h("span.mk-time");
  const pausedTag = h("span.mk-pausedtag", { "aria-hidden": "true" }, "Paused");
  const fullBtn = iconButton("full", "Full screen", () => fullscreen(), "mk-fullbtn");
  const loopNum = h("span.mk-count", "∞");
  const loopBtn = h("button.mk-loopbtn", { type: "button", "aria-label": "Loop", title: "Loop the whole video, then drag the start and end on the bar. Tap again to stop. Swipe up or down for the number of repeats." }, icon("loop"), loopNum);
  const loopNote = h("span.mk-loopnote");
  const saveBtn = hooks.saveLoop ? iconButton("bookmark", "Save loop", () => saveLoop(), "mk-savebtn") : null;
  const speedBtn = h("button.mk-speedbtn", { type: "button", "aria-label": "Speed", onclick: () => { speedOpen = !speedOpen; paintSpeed(); show(true); } }, "1×");
  const fpsEl = h("span.mk-fps");
  const speedChips = speeds.map((s) => h("button.mk-chip", { type: "button", onclick: () => setSpeed(s) }, SPEED_LABEL[s] || `${s}×`, h("small", "choppy")));
  const speedsEl = h("div.mk-speeds", fpsEl, speedChips);
  const appFull = o.appFullscreen || null;   // { toggle(), active() }: a native shell that fills the window itself
  const inAppFull = () => !!appFull?.active();
  const canFull = !!appFull || (!!(root.requestFullscreen || root.webkitRequestFullscreen) && (document.fullscreenEnabled || document.webkitFullscreenEnabled));
  const topExtra = h("span.mk-extra");
  const bottomExtra = h("span.mk-extra");
  const hud = h("div.mk-hud",
    h("div.mk-top",
      o.closeButton !== false && hooks.leave ? iconButton(o.closeIcon || "back", o.closeLabel || "Close", () => hooks.leave("button")) : null,
      h("div.mk-titles", title, sub),
      muteBtn, topExtra,
      hooks.hold ? iconButton("more", "More", () => openHold()) : null),
    h("div.mk-mid"),   // no play or pause button in the middle: a tap, Space or K plays and pauses (Anthony, 2026-12-12)
    speedsEl,
    h("div.mk-bottom", pausedTag, timeEl, loopNote, bottomExtra, saveBtn, speedBtn, loopBtn, canFull && fullBtn));
  const played = h("div.mk-played");
  const buffered = h("div.mk-buffered");
  const marks = h("div.mk-marks");
  const knob = h("div.mk-knob");
  const range = h("div.mk-looprange");
  const handleIn = h("div.mk-handle");
  const handleOut = h("div.mk-handle");
  const bar = h("div.mk-bar", { role: "slider", "aria-label": "Position", tabIndex: -1 },
    h("div.mk-track", buffered, range, played, marks), knob, handleIn, handleOut);
  const previewImg = h("div.mk-preview-img");
  const previewTime = h("span");
  const previewHint = h("small.mk-hint", "Slide up to fine-tune");
  const preview = h("div.mk-preview", previewImg, previewTime, previewHint);
  // One-frame steps for the loop point last touched. They sit over that handle.
  const nudgeBack = iconButton("back", "One frame earlier", () => nudge(-1), "mk-nudgebtn");
  const nudgeOn = iconButton("forward", "One frame later", () => nudge(1), "mk-nudgebtn");
  const nudgeLabel = h("button.mk-nudgewhich", { type: "button", onclick: () => { if (loop?.out != null) { nudgeWhich = nudgeWhich === "in" ? "out" : "in"; paintLoop(); show(true); } } });
  const nudgeBox = h("div.mk-nudge", nudgeBack, nudgeLabel, nudgeOn);
  const volFill = h("div.mk-vol-fill");
  const volIcon = h("span.mk-vol-icon");
  const volPct = h("span.mk-vol-pct");
  const vol = h("div.mk-vol", { "aria-hidden": "true" }, volPct, h("div.mk-vol-track", volFill), volIcon);
  const ring = h("div.mk-holdring", { "aria-hidden": "true" },
    h("svg", { viewBox: "0 0 64 64", width: 64, height: 64 }, h("circle", { cx: 32, cy: 32, r: 26, class: "bg" }), h("circle", { cx: 32, cy: 32, r: 26, class: "fg" })));
  const empty = h("div.mk-empty");
  const { el: waiting, text: waitText } = waitBox();
  root.append(pager, waiting, vol, ring, hud, preview, nudgeBox, bar, empty);
  place();

  let hideTimer = 0;
  let scrubbing = false;
  const tapShowMs = () => clamp(Number(setting("tapShowMs")) || 4000, 1000, 30000);
  /** paused: what the video is about to be, when the caller has just asked it to play or pause. */
  function show(on = true, paused = cur.video.paused) {
    hud.classList.toggle("on", on);
    root.classList.toggle("mk-controls", on);
    clearTimeout(hideTimer);
    if (on) {
      const wait = paused ? Number(setting("pausedHideMs") ?? 5000) : tapShowMs();
      if (wait > 0) hideTimer = setTimeout(() => {
        if (scrubbing || modal || (loop && loop.out == null)) return;
        if (cur.video.paused === paused) show(false); else show(true);
      }, wait);
    }
  }
  const shown = () => hud.classList.contains("on");

  function paint() {
    const paused = cur.video.paused;
    root.classList.toggle("mk-paused", paused);
    if (!paused) pausedTag.classList.remove("on");
  }
  function paintMeta() {
    const d0 = cur.entry ? describe(cur.entry) : {};
    title.textContent = d0.title || "";
    sub.textContent = d0.subtitle || state.list?.label || "";
    marks.replaceChildren();
    const d = durationOf(cur);
    for (const m of d0.markers || []) {
      if (!d || m.at >= d) continue;
      const left = `left:${(m.at / d) * 100}%`;
      const width = m.end != null ? `;width:${((Math.min(d, m.end) - m.at) / d) * 100}%` : "";
      // A stretch (a saved loop, a high point) shows as a band; a plain marker as a tick.
      if (m.kind === "high" || m.kind === "peak") marks.append(h("u" + (m.kind === "peak" ? ".peak" : ""), { style: left + width }));
      else if (m.end != null) marks.append(h("b", { style: left + width }));
      else marks.append(h("i", { style: left }));
    }
    paintLoop();
    paintProgress(startOf(cur.entry));
    buffered.style.transform = "scaleX(0)";
    hooks.paint?.(cur.entry, api);
  }
  function paintProgress(t) {
    const d = durationOf(cur);
    const ratio = d ? clamp(t / d, 0, 1) : 0;
    played.style.transform = `scaleX(${ratio})`;
    knob.style.transform = `translate3d(${ratio * bar.clientWidth}px,0,0)`;
    timeEl.textContent = d ? `${clock(t)} / ${clock(d)}` : "";
    bar.setAttribute("aria-valuetext", timeEl.textContent);
  }
  function paintBuffered() {
    const v = cur.video, d = durationOf(cur);
    if (!d || !v.buffered.length) return;
    let end = 0;
    for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 0.5) end = Math.max(end, v.buffered.end(i));
    buffered.style.transform = `scaleX(${clamp((cur.offset + end) / d, 0, 1)})`;
  }
  // --- waiting. The picture has stopped though nobody paused it: the network is behind, a seek has not
  // landed, or the browser suspended the audio the video is timed by. Read from the clock, since the last
  // of these fires no event.
  let watched = null, watchedAt = -1, movedAt = 0, wokeAt = 0;
  function watch() {
    const v = cur.video, now = performance.now();
    const wants = cur.entry && state.visible && !v.ended && (!v.paused || v.seeking) && !cur.el.classList.contains("failed");
    if (!wants || watched !== cur.entry || v.currentTime !== watchedAt) {
      // A seek moves the clock at once and the picture later, so it does not take the sign away.
      if (!(wants && v.seeking && watched === cur.entry)) setBuffering(false);
      watched = cur.entry; watchedAt = v.currentTime; movedAt = now;
    } else if (now - movedAt >= WAIT_MS) {
      setBuffering(true);
      if (now - wokeAt > 1000) { wokeAt = now; wakeAudio(); }
    }
    if (wants && !v.paused && enoughAhead(v)) primeNeighbours();
  }
  function setBuffering(on) {
    const text = !on ? "" : cur.el.classList.contains("ready") ? o.text?.buffering || "Buffering…" : o.text?.loading || "Loading…";
    if (waitText.textContent !== text) waitText.textContent = text;
    waiting.classList.toggle("on", on);
    root.classList.toggle("mk-buffering", on);
  }
  /** Ten seconds loaded past this point, or the rest of the video, or as much as the browser will hold. */
  function enoughAhead(v) {
    if (v.readyState < 3) return false;
    if (v.networkState === HTMLMediaElement.NETWORK_IDLE) return true;
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= v.currentTime + 0.1 && v.buffered.end(i) >= Math.min(v.currentTime + 10, (v.duration || Infinity) - 0.2)) return true;
    }
    return false;
  }
  const watchTimer = setInterval(watch, 150);

  function paintMute() {
    const m = state.muted || soundWaiting || volume === 0;
    muteBtn.replaceChildren(icon(m ? "muted" : "sound"));
    muteBtn.setAttribute("aria-label", m ? "Turn sound on" : "Mute");
    muteBtn.title = m ? "Turn sound on" : "Mute";
    muteBtn.classList.toggle("is-muted", m);
  }
  function setMuted(m, quiet = false, showHud = true) {
    state.muted = m;
    soundWaiting = false;
    if (!m && volume === 0) setVolume(0.5);
    if (!m) wakeAudio();
    cur.video.muted = m || speed < 1;
    // Turned on by a tap: let the other two players make sound later without a tap of their own.
    // iOS allows it per player once a tap has started it.
    if (!m && !quiet) for (const s of slots) {
      if (s === cur || !s.video.getAttribute("src")) continue;
      s.video.muted = false;
      s.video.play()?.catch(() => {});
      s.video.pause();
      s.video.muted = true;
    }
    paintMute();
    hooks.muted?.(m);
    if (!quiet && showHud) show(true);
  }
  root.addEventListener("pointerdown", () => {
    wakeAudio();
    if (!soundWaiting || state.muted) return;
    soundWaiting = false;
    cur.video.muted = speed < 1;
    paintMute();
  }, true);

  async function play() {
    if (!cur.entry || !state.visible) return;
    cur.video.muted = state.muted || speed < 1;
    wakeAudio();
    if (cur.video.playbackRate !== speed) cur.video.playbackRate = speed;
    try {
      await cur.video.play();
    } catch (e) {
      if (e.name === "NotAllowedError" && !state.muted) {
        // The browser wants a tap before sound. Play silently; the choice stays on.
        soundWaiting = true;
        cur.video.muted = true;
        paintMute();
        cur.video.play().catch(() => paint());
      } else if (e.name !== "AbortError") paint();
    }
  }
  function toggle() {
    if (stuck()) return;
    if (cur.video.paused) { play(); show(false); } else { cur.video.pause(); show(true); flashPaused(); }
  }
  /** The waiting sign is up on a video that is meant to be playing. A tap then would pause it unseen, and it
   *  would stay stopped once loaded, so taps, Space and K do nothing until it moves. */
  const stuck = () => !cur.video.paused && root.classList.contains("mk-buffering");
  /** "Paused" over the time, gone in under a second. */
  function flashPaused() {
    pausedTag.classList.remove("on");
    void pausedTag.offsetWidth;   // starts the fade again
    pausedTag.classList.add("on");
  }

  let kHeld = false;   // K held with J or L steps a frame, as in editing programs

  function tick() {
    const t = timeOf(cur);
    if (!scrubbing) paintProgress(t);
    hooks.tick?.(cur.entry, t, api);
    // An item with an end (a trimmed clip) ends there once; seeking back before the end arms it again.
    const end = cur.entry ? describe(cur.entry).end : null;
    if (end != null && !loop) {
      if (t < end - 0.05) cur.endDone = false;
      else if (!cur.endDone) { cur.endDone = true; cur.video.pause(); ended(); }
    }
  }
  function ended() {
    if (loop?.out != null) return loopEnd();   // a loop that runs to the last frame
    if (hooks.ended?.(cur.entry, api) === true) return;
    if (!go(1, 0, false)) { cur.video.pause(); show(true); }
  }

  // --- the queue
  const entries = () => (Array.isArray(state.list) ? state.list : state.list?.entries) || [];
  let failTimer = 0;
  function failedAhead(slot) {
    const entry = slot.entry;
    const extra = hooks.failed?.(entry, api);   // [label, action] for the toast
    toast(o.text?.failedToast || "This video will not play here.", extra?.[0], extra?.[1]);
    clearTimeout(failTimer);
    if (!queueOn) return;
    failTimer = setTimeout(() => { if (cur === slot && cur.entry === entry && state.visible && !modal) go(1, 0, false); }, 3000);
  }
  function activate() {
    loop = null;
    nudgeWhich = null;
    loopCount = Infinity;
    speed = 1;
    speedOpen = false;
    paintSpeed();
    paintMeta();
    fitBars();
    cur.video.playbackRate = 1;
    cur.video.preload = "auto";
    setBuffering(false);
    hooks.current?.(cur.entry, api);
    if (cur.entry && o.autoplay !== false) play();
    if (cur.el.classList.contains("failed")) failedAhead(cur);
    else if (offerBack && offerBack.entry === cur.entry) {
      const { entry, t } = offerBack;
      toast(`Back to ${clock(t)}?`, "Go back", () => { if (cur.entry === entry) seek(cur, t); }, 4000);
    }
    offerBack = null;
    paint();
    topUp();
  }
  // A swipe away by mistake: swiping straight back offers the second it left.
  let left = null;
  function deactivate() {
    const v = cur.video;
    const t = timeOf(cur);
    hooks.leaveItem?.(cur.entry, t, api);
    left = cur.entry && t > 15 && (!durationOf(cur) || t < durationOf(cur) - 10) ? { entry: cur.entry, t } : null;
    v.pause();
    v.muted = true;
    // Coming back to an item through the queue starts it from its start again.
    if (cur.entry && (cur.seekable ? v.currentTime > 0.3 : cur.offset > 0)) {
      if (!cur.seekable) setSource(cur, 0); else { try { v.currentTime = startOf(cur.entry); } catch { /* ignore */ } }
    }
  }
  function topUp() {
    const l = state.list;
    if (l && !Array.isArray(l) && l.more && !l.done && state.index >= entries().length - 3) l.more().catch(() => {});
  }

  /** Move one item on (1) or back (-1). Returns false at either end of the queue. */
  function go(dir, velocity = 0, animate = true) {
    const target = state.index + dir;
    if (target < 0 || target >= entries().length) {
      if (animate) springHome(velocity);
      const l = state.list;
      if (dir > 0 && l && !Array.isArray(l) && l.more && !l.done && !l.loading) {
        l.more().then(() => { if (state.index + 1 < entries().length && state.visible) go(1, 0, false); })
          .catch(() => toast("Could not load more. Swipe again to retry."));
      }
      return false;
    }
    deactivate();
    const back = left;
    const h0 = root.clientHeight;
    state.index = target;
    if (dir > 0) {
      [prev, cur, next] = [cur, next, prev];
      load(cur, entries()[target]);
      place();
      load(next, entries()[target + 1]);
    } else {
      [prev, cur, next] = [next, prev, cur];
      load(cur, entries()[target]);
      place();
      load(prev, entries()[target - 1]);
    }
    // The stack has been re-dealt one place along. Shift the pager by a screen so nothing appears to move, then let the spring bring it home.
    if (animate && !reducedMotion()) { setY(state.y + dir * h0); springHome(velocity); }
    else { stopSpring(); setY(0); }
    offerBack = lastLeft && lastLeft.entry === entries()[target] ? lastLeft : null;
    lastLeft = back;
    activate();
    if (!shown()) show(false);
    return true;
  }
  let offerBack = null, lastLeft = null;
  let released = false;

  function stopSpring() { cancelAnimationFrame(state.raf); state.raf = 0; }
  function springHome(v0 = 0) {
    stopSpring();
    if (reducedMotion()) { setY(0); return; }
    let v = v0 * 1000, y = state.y, last = performance.now();
    const step = (now) => {
      let dt = Math.min(0.064, (now - last) / 1000);   // fixed small steps keep the spring stable when a frame is late
      last = now;
      while (dt > 0) {
        const s = Math.min(dt, 0.004);
        v += (-SPRING.k * y - SPRING.c * v) * s;
        y += v * s;
        dt -= s;
      }
      if (Math.abs(y) < 0.5 && Math.abs(v) < 20) { setY(0); state.raf = 0; return; }
      setY(y);
      state.raf = requestAnimationFrame(step);
    };
    state.raf = requestAnimationFrame(step);
  }

  function jump(i, { autoplay = true } = {}) {
    stopSpring(); setY(0);
    if (cur.entry) deactivate();
    state.index = clamp(i, 0, Math.max(0, entries().length - 1));
    const e = entries();
    load(cur, e[state.index]);
    load(prev, queueOn ? e[state.index - 1] : null);
    load(next, queueOn ? e[state.index + 1] : null);
    place();
    empty.classList.toggle("on", !e.length);
    if (!e.length) {
      empty.replaceChildren(h("p", o.text?.empty || "Nothing to play here."),
        hooks.leave ? h("button.mk-btn", { type: "button", onclick: () => hooks.leave("empty") }, o.text?.emptyAction || "Close") : null);
      paintMeta();
      return;
    }
    if (autoplay) activate();
    else { paintMeta(); paint(); }
  }

  function listChanged() {
    hooks.arrange?.(state.list, state.index + 2, api);
    const e = entries();
    const i = cur.entry ? e.indexOf(cur.entry) : -1;
    if (i >= 0) state.index = i;
    else if (cur.entry || e.length) return jump(state.index, { autoplay: state.visible });
    if (released || !queueOn) return;
    if (prev.entry !== (e[state.index - 1] || null)) load(prev, e[state.index - 1]);
    if (next.entry !== (e[state.index + 1] || null)) load(next, e[state.index + 1]);
  }

  /** Play a list (an array, or { entries, more(), done, loading, listeners: Set, label }) from index. */
  async function open(list, index = 0, { start = false, autoplay = true } = {}) {
    if (start) state.wasPlaying = true;
    if (state.list?.listeners) state.list.listeners.delete(listChanged);
    if (cur.entry) deactivate();
    for (const s of slots) load(s, null);
    state.list = list;
    state.open = true;
    empty.classList.remove("on");
    if (!entries().length && !Array.isArray(list) && list.more) {
      try { await list.more(); } catch {
        empty.replaceChildren(h("p", o.text?.unreachable || "Cannot reach the library."),
          h("button.mk-btn", { type: "button", onclick: () => open(list, index) }, "Try again"));
        empty.classList.add("on");
        return;
      }
    }
    if (state.list !== list) return;
    list.listeners?.add(listChanged);
    hooks.arrange?.(list, index + 1, api);
    jump(index, { autoplay });
    show(false);
  }

  // --- the host's card (details, people, settings), on a hold, the More button or Enter
  function openHold() {
    if (!cur.entry || modal || !hooks.hold) return;
    hooks.hold(cur.entry, api);
  }
  /** Open a sheet over the player: it pauses, keys wait, and closing it plays on if it was playing. */
  function openSheet(titleText, build, { resume = true, onclose } = {}) {
    const slot = cur, entry = cur.entry;
    const wasPlaying = !cur.video.paused;
    if (wasPlaying) cur.video.pause();
    show(true);
    modal++;
    return sheet(titleText, build, { onclose: () => {
      modal = Math.max(0, modal - 1);
      onclose?.();
      if (resume && wasPlaying && cur === slot && cur.entry === entry) { play(); show(false); } else show(true);
    } });
  }

  // --- slow motion
  // A speed is smooth while the item's own frame rate, slowed, still gives 24 pictures a second.
  // Slower than that is allowed and marked as choppy.
  function paintSpeed() {
    const fps = fpsOf(cur.entry);
    speedBtn.textContent = SPEED_LABEL[speed] || `${speed}×`;
    speedBtn.classList.toggle("on", speed !== 1);
    fpsEl.textContent = [fps ? `${fps} fps` : "", speed < 1 ? "sound off" : ""].filter(Boolean).join(" · ");
    speeds.forEach((s, i) => {
      speedChips[i].classList.toggle("on", s === speed);
      speedChips[i].classList.toggle("choppy", choppy(fps, s, smoothFps));
      speedChips[i].setAttribute("aria-pressed", String(s === speed));
    });
    speedsEl.classList.toggle("open", speedOpen || !!loop);
  }
  function setSpeed(s) {
    // A host can swap in a better source for slow motion (a light copy capped at 60 fps, a transcode).
    if (s < 1 && hooks.slow) {
      const alt = hooks.slow(cur.entry, cur.kind, api);
      if (alt === false) return;
    }
    if (s < 1 && !cur.seekable) { toast("Slow motion needs the original file. This one only plays here as a transcode."); return; }
    speed = s;
    cur.video.playbackRate = cur.video.defaultPlaybackRate = s;
    cur.video.muted = state.muted || s < 1;   // slowed sound is a drone at these speeds
    if (loop) loop.dirty = loop.dirty || loop.speed !== s;
    paintSpeed();
    paintLoop();
    show(true);
  }

  // --- loops
  const tenths = (t) => `${clock(t)}.${Math.floor((t % 1) * 10)}`;
  const hundredths = (t) => `${clock(t)}.${String(Math.floor((t % 1) * 100)).padStart(2, "0")}`;
  // Fine-tuning a point: sliding the finger up from the bar slows the drag. Each level is how many seconds one full width covers.
  const FINE = [
    { above: 0, label: "", span: (d) => d },
    { above: 48, label: "Slow", span: (d) => Math.min(d / 4, 60) },
    { above: 104, label: "Slower", span: (d) => Math.min(d / 16, 10) },
    { above: 160, label: "Fine", span: (d) => Math.min(d, 2) },
  ];
  const fineLevel = (above) => FINE.reduce((lvl, f, i) => (above >= f.above ? i : lvl), 0);
  let nudgeWhich = null;
  let nudgeTimer = 0;

  /** Times a loop point may snap to: the ends, markers' starts and ends, and the host's snaps (cut points). */
  function snapPoints() {
    const d0 = cur.entry ? describe(cur.entry) : {};
    const pts = [0, durationOf(cur)];
    for (const m of d0.markers || []) {
      if (m.snap === false || (loop?.id != null && m.id === loop.id)) continue;
      pts.push(m.at);
      if (m.end != null) pts.push(m.end);
    }
    return pts.concat(d0.snaps || []);
  }
  const snap = (t, within) => nearest(snapPoints(), t, within);

  function paintLoop() {
    const d = durationOf(cur);
    const w = bar.clientWidth;
    const on = !!loop && d > 0;
    root.classList.toggle("mk-loop-armed", on && loop.out == null);
    root.classList.toggle("mk-looping", on && loop.out != null);
    handleIn.style.transform = on ? `translate3d(${(loop.in / d) * w}px,0,0)` : "";
    handleOut.style.transform = on && loop.out != null ? `translate3d(${(loop.out / d) * w}px,0,0)` : "";
    handleOut.hidden = !on || loop.out == null;
    const nt = on && nudgeWhich ? loop[nudgeWhich] : null;
    root.classList.toggle("mk-nudging", nt != null);
    if (nt != null) {
      nudgeLabel.textContent = nudgeWhich === "in" ? "Start" : "End";
      nudgeLabel.setAttribute("aria-label", `Moving the ${nudgeLabel.textContent.toLowerCase()}. Tap to move the other point.`);
      const r = bar.getBoundingClientRect(), rr = root.getBoundingClientRect(), half = nudgeBox.offsetWidth / 2 || 80;
      const above = speedsEl.classList.contains("open") ? speedsEl.getBoundingClientRect().top : hud.querySelector(".mk-bottom")?.getBoundingClientRect().top || r.top;
      nudgeBox.style.bottom = `${Math.max(0, rr.bottom - above + 8)}px`;
      nudgeBox.style.transform = `translate3d(${clamp(r.left - rr.left + (nt / d) * w, half + 8, root.clientWidth - half - 8) - half}px,0,0)`;
    }
    range.style.transform = on && loop.out != null ? `translateX(${(loop.in / d) * 100}%) scaleX(${(loop.out - loop.in) / d})` : "scaleX(0)";
    loopNum.textContent = loopCount === Infinity ? "∞" : String(loopCount);
    speedsEl.classList.toggle("open", speedOpen || !!loop);
    const turn = on && loop.out != null && loopCount !== Infinity && loopCount > 1 ? ` · ${Math.min(loop.done + 1, loopCount)} of ${loopCount}` : "";
    const fmt = nudgeWhich ? hundredths : tenths;   // loops are often a second or two long, so their times show tenths
    loopNote.textContent = !on ? "" : loop.out == null ? `from ${fmt(loop.in)}` : `${fmt(loop.in)}–${fmt(loop.out)}${turn}`;
    if (saveBtn) {
      const saved = on && loop.id != null && !loop.dirty;
      saveBtn.classList.toggle("is-saved", !!saved);
      saveBtn.setAttribute("aria-label", saved ? "Remove saved loop" : "Save loop");
      saveBtn.title = saved ? "Remove saved loop" : "Save loop";
    }
    loopBtn.setAttribute("aria-label", !on ? "Loop the whole video" : "Stop looping");
    hooks.loop?.(cur.entry, loop, api);
  }
  function clearLoop() {
    loop = null;
    nudgeWhich = null;
    clearTimeout(nudgeTimer);
    cancelAnimationFrame(loopRaf);
    paintLoop();
  }
  /** Seeking out of the loop by hand ends it. */
  function leftLoop() {
    if (loop?.out == null) return;
    const t = timeOf(cur);
    if (t < loop.in - 0.25 || t > loop.out) clearLoop();
  }
  function startLoop(from) {
    loop.done = 0;
    seek(cur, from ?? loop.in);
    play();
    cancelAnimationFrame(loopRaf);
    loopRaf = requestAnimationFrame(watchLoop);
    paintLoop();
  }
  function loopEnd() {
    loop.done++;
    if (loopCount !== Infinity && loop.done >= loopCount) {
      clearLoop();
      if (!go(1, 0, false)) { cur.video.pause(); show(true); }
      return;
    }
    seek(cur, loop.in);
    if (cur.video.paused) play();
    paintLoop();
  }
  // timeupdate fires about four times a second, too coarse for a clean loop point. While a loop is on, the time is checked every frame.
  function watchLoop() {
    if (loop?.out == null) return;
    if (!trim && !cur.video.paused && !cur.video.seeking && timeOf(cur) >= loop.out) loopEnd();
    if (loop?.out != null) loopRaf = requestAnimationFrame(watchLoop);
  }
  // One tap loops the whole video, with handles at the two ends of the bar; drag them in to narrow it. A second tap ends it.
  function loopTap() {
    if (!cur.entry || !durationOf(cur)) return;
    if (!loop) {
      loop = { in: 0, out: durationOf(cur), id: null, done: 0 };
      startLoop(timeOf(cur));
    } else clearLoop();
    paintLoop();
    show(true);
  }
  // Swipe up or down on the loop button for the number of repeats.
  let countDrag = null;
  loopBtn.addEventListener("pointerdown", (e) => {
    countDrag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from: LOOP_COUNTS.indexOf(loopCount), moved: false, axis: null };
    loopBtn.setPointerCapture(e.pointerId);
  });
  loopBtn.addEventListener("pointermove", (e) => {
    if (!countDrag || e.pointerId !== countDrag.id) return;
    const dx = e.clientX - countDrag.x0, dy = countDrag.y0 - e.clientY;
    if (!countDrag.axis) {
      if (Math.hypot(dx, dy) < 10) return;
      countDrag.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      countDrag.moved = true;
    }
    if (countDrag.axis === "x") return;
    const steps = Math.round(dy / 18);
    const n = LOOP_COUNTS[clamp(countDrag.from + steps, 0, LOOP_COUNTS.length - 1)];
    if (n !== loopCount) {
      loopCount = n;
      if (loop) loop.done = 0;
      paintLoop();
      show(true);
    }
  });
  loopBtn.addEventListener("pointercancel", () => { countDrag = null; });
  loopBtn.addEventListener("pointerup", () => { setTimeout(() => { countDrag = null; }, 0); });
  loopBtn.addEventListener("click", () => { if (!countDrag?.moved) loopTap(); });

  /** S or the bookmark: save the loop through the host, or remove it when it is saved and unchanged. */
  async function saveLoop() {
    const entry = cur.entry, mine = loop;
    if (!entry || mine?.out == null || !hooks.saveLoop) return;
    try {
      const removing = mine.id != null && !mine.dirty;
      const r = await hooks.saveLoop(entry, { in: mine.in, out: mine.out, id: mine.id, speed, remove: removing }, api);
      if (removing) mine.id = null;
      else { mine.id = r?.id ?? mine.id ?? true; mine.speed = speed; mine.dirty = false; }
    } catch { toast(o.text?.saveFailed || "Could not save the loop."); }
    if (cur.entry === entry) paintMeta();
  }

  // Dragging a handle trims the loop. The picture shows the frame under the handle. Points snap; holding still a moment turns that off.
  let trim = null;
  function grabHandle(e) {
    if (!loop) return false;
    const r = bar.getBoundingClientRect(), d = durationOf(cur);
    const x = e.clientX - r.left;
    const near = [["in", loop.in], ["out", loop.out]].filter(([, t]) => t != null)
      .map(([which, t]) => ({ which, gap: Math.abs((t / d) * r.width - x) }))
      .sort((a, b) => a.gap - b.gap)[0];
    if (!near || near.gap > 24) return false;
    const at = loop[near.which];
    trim = { id: e.pointerId, which: near.which, wasPlaying: !cur.video.paused, sought: 0, free: false, x: e.clientX, still: 0,
             offset: at - clamp(x / r.width, 0, 1) * d, t: at, lastX: e.clientX, level: 0, rel: false };
    clearTimeout(nudgeTimer);
    cur.video.pause();
    bar.setPointerCapture(e.pointerId);
    scrubbing = true;
    root.classList.add("mk-scrubbing", "mk-trimming");
    show(true);
    wantSprite();
    trimTo(e);
    return true;
  }
  function trimTo(e) {
    const r = bar.getBoundingClientRect(), d = durationOf(cur);
    const level = fineLevel(r.top - e.clientY);
    if (level !== trim.level) {
      trim.level = level;
      root.classList.toggle("mk-finescrub", level > 0);
      if (level > 0) trim.rel = true;
    }
    let t;
    if (!trim.rel) {
      if (Math.abs(e.clientX - trim.x) > 4 || !trim.still) {
        trim.x = e.clientX;
        clearTimeout(trim.still);
        trim.still = setTimeout(() => { if (trim) { trim.free = true; root.classList.add("mk-nosnap"); } }, 450);
      }
      t = clamp((e.clientX - r.left) / r.width, 0, 1) * d + trim.offset;
      if (!trim.free) t = snap(t, (10 / r.width) * d);
    } else {
      clearTimeout(trim.still);
      t = trim.t + ((e.clientX - trim.lastX) / r.width) * FINE[level].span(d);
    }
    trim.lastX = e.clientX;
    if (trim.which === "in") t = clamp(t, 0, (loop.out ?? d) - MIN_LOOP);
    else t = clamp(t, loop.in + MIN_LOOP, d);
    loop[trim.which] = t;
    trim.t = t;
    loop.dirty = true;
    paintLoop();
    showPreviewFrame(t);
    previewTime.textContent = trim.rel ? `${hundredths(t)}${FINE[level].label ? ` · ${FINE[level].label}` : ""}` : tenths(t) + (trim.free ? " · free" : "");
    const half = preview.offsetWidth / 2;
    const px = r.left + (t / d) * r.width;
    preview.style.transform = `translate3d(${clamp(px, half + 8, root.clientWidth - half - 8) - half}px,0,0)`;
    if (cur.seekable && e.timeStamp - trim.sought > (trim.rel ? 40 : 80)) {
      trim.sought = e.timeStamp;
      try { cur.video.currentTime = t; } catch { /* ignore */ }
      hooks.seek?.(cur.entry, t, api);
    }
  }
  function trimEnd() {
    const done = trim;
    clearTimeout(done.still);
    trim = null;
    scrubbing = false;
    root.classList.remove("mk-scrubbing", "mk-trimming", "mk-nosnap", "mk-finescrub");
    nudgeWhich = done.which;
    replayLoop(done.wasPlaying);
    show(true);
  }
  function replayLoop(wasPlaying) {
    if (!loop) return;
    if (loop.out == null) { seek(cur, loop.in); if (wasPlaying) play(); }
    // After moving the end, play the last moment before it, to see the join.
    else startLoop(nudgeWhich === "out" ? Math.max(loop.in, loop.out - 1.5) : loop.in);
    paintLoop();
  }
  /** Moves the last-touched point by one frame, shows that frame, and replays the loop once the taps stop. */
  function nudge(dir) {
    if (!loop || !cur.entry) return;
    if (!nudgeWhich) nudgeWhich = loop.out != null ? "out" : "in";
    const d = durationOf(cur), step = 1 / (fpsOf(cur.entry) || 30);
    let t = loop[nudgeWhich] + dir * step;
    t = nudgeWhich === "in" ? clamp(t, 0, (loop.out ?? d) - MIN_LOOP) : clamp(t, loop.in + MIN_LOOP, d);
    loop[nudgeWhich] = t;
    loop.dirty = true;
    cur.video.pause();
    seek(cur, t);
    paintLoop();
    show(true);
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => replayLoop(true), 1200);
  }

  // --- scrub previews: a sprite sheet and its WebVTT track (describe().cues and .sprite)
  function wantSprite() {
    const slot = cur;
    if (!slot.entry || slot.cues !== undefined) return;
    slot.cues = null;
    const d = describe(slot.entry);
    if (!d.cues || !d.sprite) return;
    fetch(d.cues).then((r) => (r.ok ? r.text() : "")).then((text) => {
      const cues = text ? parseSpriteVtt(text) : [];
      slot.cues = cues.length ? cues : null;
      if (slot.cues) new Image().src = d.sprite;
    }).catch(() => {});
  }
  function showPreviewFrame(t) {
    const d = durationOf(cur);
    const cue = cur.cues?.find((c) => t >= c.from && t < c.to) || (cur.cues && t >= d - 1 ? cur.cues.at(-1) : null);
    preview.classList.toggle("has-img", !!cue);
    if (cue) previewImg.style.cssText = `width:${cue.w}px;height:${cue.h}px;background:url("${describe(cur.entry).sprite}") -${cue.x}px -${cue.y}px no-repeat`;
  }

  // --- gestures on the picture
  let g = null;
  let lastClick = 0;
  let pendingSound = false;   // a volume swipe up asked for sound; it is turned on inside touchend

  function skip(dir, by = SKIP) {
    seek(cur, timeOf(cur) + dir * by);
    leftLoop();
  }

  const holdMs = () => clamp(Number(setting("holdMs")) || 500, 300, 3000);
  function ringOn(x, y, ms) {
    const r = root.getBoundingClientRect();
    ring.style.left = `${x - r.left}px`;
    ring.style.top = `${y - r.top}px`;
    ring.style.setProperty("--fill", `${Math.max(0, ms)}ms`);
    ring.classList.remove("on");
    void ring.offsetWidth;
    ring.classList.add("on");
  }
  const ringOff = () => ring.classList.remove("on");

  pager.addEventListener("pointerdown", (e) => {
    // A first finger coming down while a gesture is still open means that gesture never got its end. End it, so the player cannot stay deaf to touch.
    if (g && e.isPrimary && e.pointerType !== "mouse" && e.pointerId !== g.id) endLost(g.id);
    if (g || (e.pointerType === "mouse" && e.button !== 0)) return;
    stopSpring();
    const r = root.getBoundingClientRect();
    g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, base: state.y, t0: e.timeStamp, axis: null, x: 0, y: 0, vx: 0, vy: 0, t: e.timeStamp, held: false, type: e.pointerType,
          vol: onVolumeSide(e.clientX), edge: e.clientY - r.top < EDGE || e.clientY > r.bottom - EDGE };
    pager.setPointerCapture(e.pointerId);
    if (hooks.hold) {
      const ms = holdMs();
      g.ring = setTimeout(() => { if (g && !g.axis) ringOn(e.clientX, e.clientY, ms - HOLD_RING_MS); }, HOLD_RING_MS);
      g.hold = setTimeout(() => {
        if (!g || g.axis) return;
        g.held = true;
        ringOff();
        openHold();
      }, ms);
    }
  });
  pager.addEventListener("pointermove", (e) => {
    if (!g || e.pointerId !== g.id || g.held) return;
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    const dt = Math.max(1, e.timeStamp - g.t);
    g.vx = 0.7 * ((dx - g.x) / dt) + 0.3 * g.vx;
    g.vy = 0.7 * ((dy - g.y) / dt) + 0.3 * g.vy;
    g.x = dx; g.y = dy; g.t = e.timeStamp;
    if (!g.axis) {
      if (Math.hypot(dx, dy) < 10) return;
      clearTimeout(g.hold);
      clearTimeout(g.ring);
      ringOff();
      // The axis is fixed once for the whole gesture: up and down is the queue or the volume, by the side the finger came down on; sideways is seeking.
      g.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (g.axis === "y" && g.edge && g.type !== "mouse") { g.axis = "none"; return; }
      if (g.axis === "y" && g.vol && o.volumeGesture !== false) {
        g.axis = "vol";
        g.vol0 = state.muted ? 0 : volume;
        vol.classList.add("on");
      }
      if (g.axis === "x") {
        if (!cur.entry || !durationOf(cur)) { g.axis = "none"; return; }
        g.from = timeOf(cur);
        g.sought = 0;
        scrubbing = true;
        root.classList.add("mk-scrubbing", "mk-seeking");
        wantSprite();
      }
    }
    if (g.axis === "y") {
      let y = g.base + dy;
      // At either end of the queue (or with no queue) the stack resists instead of stopping dead.
      const blocked = !queueOn || (y > 0 && state.index === 0) || (y < 0 && state.index >= entries().length - 1);
      if (blocked) y *= 0.3;
      setY(y);
    } else if (g.axis === "vol") volumeDrag(g, dy);
    else if (g.axis === "x") dragSeek(g, dx, e.timeStamp, false);
  });

  const seekOffset = (dx) => seekBy(dx, durationOf(cur));
  function dragSeek(gg, dx, stamp, final) {
    const d = durationOf(cur);
    const cancelled = Math.abs(dx) < 8;   // back at the start point cancels the seek
    let t = cancelled ? gg.from : clamp(gg.from + seekOffset(dx), 0, Math.max(0, d - 0.2));
    if (loop?.out != null) t = clamp(t, loop.in, Math.max(loop.in, loop.out - 0.1));   // with a loop on, the drag stays inside it
    const delta = t - gg.from;
    paintProgress(t);
    showPreviewFrame(t);
    previewTime.textContent = cancelled ? `${clock(t)} · cancel` : `${clock(t)}  ${delta < 0 ? "−" : "+"}${clock(Math.abs(delta))}`;
    preview.style.transform = `translate3d(${(root.clientWidth - preview.offsetWidth) / 2}px,0,0)`;
    if (final) {
      if (!cancelled || Math.abs(timeOf(cur) - gg.from) > 0.3) seek(cur, t);
    } else if (cur.seekable && stamp - gg.sought > 120) {
      gg.sought = stamp;
      if (cur.video.fastSeek) cur.video.fastSeek(t); else { try { cur.video.currentTime = t; } catch { /* ignore */ } }
      hooks.seek?.(cur.entry, t, api);
    }
  }
  function release(e) {
    if (!g || e.pointerId !== g.id) return;
    const done = g;
    g = null;
    clearTimeout(done.hold);
    clearTimeout(done.ring);
    ringOff();
    if (done.held) return;
    if (done.axis === "vol") return volumeEnd(done, e);
    if (done.axis === "y") {
      const H = root.clientHeight;
      // The speed is the last move's. A finger that rested before lifting has none.
      const y = state.y, v = e.timeStamp - done.t > REST_MS ? 0 : done.vy;
      // A flick is enough, whatever the distance; so is dragging a fifth of the height.
      const dir = !queueOn ? 0 : y < -H * 0.2 || (v < -0.4 && y < 0) ? 1 : y > H * 0.2 || (v > 0.4 && y > 0) ? -1 : 0;
      if (e.type === "pointercancel" || !dir || !go(dir, v)) springHome(v);
      if (!queueOn && e.type === "pointerup" && (done.y > H * 0.15 || (v > 0.5 && done.y > PARTIAL_SWIPE)) && hooks.leave) return hooks.leave("swipe");
      // A short drag that changed nothing asks for the controls; downward, it also leaves full screen or, by finger with no full screen, leaves.
      if (e.type === "pointerup" && !dir && Math.abs(done.y) >= PARTIAL_SWIPE) {
        if (done.y > 0 && isFull()) fullscreen();
        else if (done.y > 0 && done.type !== "mouse" && hooks.leave && queueOn) return hooks.leave("swipe");
        show(true);
      }
      return;
    }
    if (done.axis === "x") {
      dragSeek(done, e.type === "pointercancel" ? 0 : done.x, e.timeStamp, true);
      scrubbing = false;
      root.classList.remove("mk-scrubbing", "mk-seeking");
      if (shown()) show(true);
      return;
    }
    if (done.axis === "none" || e.type === "pointercancel") return;
    tap(done, e);
  }
  pager.addEventListener("pointerup", release);
  pager.addEventListener("pointercancel", release);
  function endLost(id) {
    if (g && g.id === id) release({ pointerId: id, type: "pointercancel", timeStamp: performance.now(), clientX: g.x0 + g.x, clientY: g.y0 + g.y });
  }
  pager.addEventListener("lostpointercapture", (e) => endLost(e.pointerId));
  // A tap shows the controls, and the browser would then deliver its click to the button that just appeared under the finger. Cancel it.
  // iOS lets sound start only inside a touch, and touchend is one; pointerup may not be.
  pager.addEventListener("touchend", (e) => {
    if (e.cancelable) e.preventDefault();
    wakeAudio();
    if (pendingSound) { pendingSound = false; setMuted(false, false, false); }
  });

  function tap(done, e) {
    if (done.type === "mouse") {
      const double = lastClick && e.timeStamp - lastClick < DOUBLE_TAP_MS;
      toggle();
      if (double) { fullscreen(); lastClick = 0; } else lastClick = e.timeStamp;
      return;
    }
    // A finger's tap also shows the controls for a few seconds, playing or paused, so loop and speed stay in reach.
    if (stuck()) return show(true, false);
    const willPause = !cur.video.paused;
    if (willPause) { cur.video.pause(); flashPaused(); } else play();
    show(true, willPause);
  }

  // --- volume, on one side of the picture
  const volumeOnRight = () => setting("volumeSide") !== "left";
  const volumeShare = () => clamp(Number(setting("volumeShare")) || 0.5, 0.2, 0.8);
  function onVolumeSide(x) {
    if (!queueOn) return true;   // with no queue, up and down is always the volume (except a downward swipe, which leaves)
    const r = root.getBoundingClientRect(), share = volumeShare();
    const at = (x - r.left) / (r.width || 1);
    return volumeOnRight() ? at > 1 - share : at < share;
  }
  const paintVolumeSide = () => root.classList.toggle("mk-vol-right", volumeOnRight());
  paintVolumeSide();
  // iOS does not let a page set a video's volume, so the level is set on a Web Audio gain the three players
  // are routed through, once the level first goes below full. The device's own volume is the ceiling.
  let volume = clamp(Number(setting("volume") ?? 1), 0, 1);
  let audio = null;
  let audioFailed = false;
  function route() {
    if (audio || audioFailed) return !!audio;
    const C = window.AudioContext || window.webkitAudioContext;
    try {
      if (!C) throw new Error("no Web Audio");
      try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* older Safari */ }
      const ctx = new C();
      const gain = ctx.createGain();
      gain.gain.value = volume;
      gain.connect(ctx.destination);
      for (const s of slots) ctx.createMediaElementSource(s.video).connect(gain);
      audio = { ctx, gain };
    } catch { audioFailed = true; }
    return !!audio;
  }
  function wakeAudio() { if (audio && audio.ctx.state !== "running") audio.ctx.resume().catch(() => {}); }
  function setVolume(v, keep = true) {
    volume = clamp(v, 0, 1);
    if ((volume < 1 || audio) && route()) audio.gain.gain.value = volume;
    if (keep) store.set("volume", Math.round(volume * 100) / 100);
    paintMute();
  }
  function volumeDrag(gg, dy) {
    // With no queue, a downward drag on the picture is a swipe to leave, not the volume.
    const v = clamp(gg.vol0 - dy / (root.clientHeight * VOLUME_SPAN), 0, 1);
    gg.volTo = v;
    if (!audioFailed) setVolume(v, false);
    volFill.style.transform = `scaleY(${audioFailed ? (dy < 0 ? 1 : 0) : v})`;
    volIcon.replaceChildren(icon((audioFailed ? dy >= 0 : v === 0) ? "muted" : "sound", 20));
    volPct.textContent = audioFailed ? (dy < 0 ? "On" : "Off") : `${Math.round(v * 100)}`;
  }
  function volumeEnd(done, e) {
    setTimeout(() => vol.classList.remove("on"), 600);
    if (e.type === "pointercancel" || done.volTo == null) { if (!audioFailed) setVolume(done.vol0, false); return; }
    // No queue: a long or quick downward swipe leaves instead of changing the volume.
    if (!queueOn && hooks.leave && done.y > root.clientHeight * 0.25) {
      if (!audioFailed) setVolume(done.vol0, false);
      return hooks.leave("swipe");
    }
    const up = done.y < 0;
    if (!audioFailed) setVolume(done.volTo);
    const wantSound = audioFailed ? up : done.volTo > 0;
    if (wantSound && (state.muted || soundWaiting)) {
      if (done.type === "mouse") setMuted(false, false, false);
      else pendingSound = true;
    } else if (audioFailed && !up && !state.muted) setMuted(true, false, false);
    wakeAudio();
  }
  if (volume < 1) route();
  root.addEventListener("mousemove", (e) => {
    const r = root.getBoundingClientRect();
    root.classList.toggle("mk-nearbottom", e.clientY > r.bottom - NEAR_BOTTOM);
    if (e.movementX || e.movementY) show(true);
  });
  root.addEventListener("mouseleave", () => root.classList.remove("mk-nearbottom"));

  // --- the bar
  let scrub = null;
  function scrubTo(e, final) {
    const r = bar.getBoundingClientRect();
    const t = clamp((e.clientX - r.left) / r.width, 0, 1) * durationOf(cur);
    paintProgress(t);
    showPreviewFrame(t);
    previewTime.textContent = clock(t);
    const half = preview.offsetWidth / 2;
    const rr = root.getBoundingClientRect();
    preview.style.transform = `translate3d(${clamp(e.clientX - rr.left, half + 8, root.clientWidth - half - 8) - half}px,0,0)`;
    // The picture follows the finger where seeking is cheap; a transcode seeks once, on release.
    if (final) seek(cur, t);
    else if (cur.seekable && e.timeStamp - scrub.sought > 150) {
      scrub.sought = e.timeStamp;
      if (cur.video.fastSeek) cur.video.fastSeek(t); else { try { cur.video.currentTime = t; } catch { /* ignore */ } }
      hooks.seek?.(cur.entry, t, api);
    }
  }
  bar.addEventListener("pointerdown", (e) => {
    if (scrub || !cur.entry || !durationOf(cur)) return;
    if (grabHandle(e)) return;
    scrub = { id: e.pointerId, sought: 0 };
    scrubbing = true;
    bar.setPointerCapture(e.pointerId);
    root.classList.add("mk-scrubbing");
    show(true);
    wantSprite();
    scrubTo(e, false);
  });
  bar.addEventListener("pointermove", (e) => {
    if (trim && e.pointerId === trim.id) trimTo(e);
    else if (scrub && e.pointerId === scrub.id) scrubTo(e, false);
  });
  const scrubEnd = (e) => {
    if (trim && e.pointerId === trim.id) return trimEnd();
    if (!scrub || e.pointerId !== scrub.id) return;
    if (e.type === "pointerup") { scrubTo(e, true); leftLoop(); }
    scrub = null;
    scrubbing = false;
    root.classList.remove("mk-scrubbing");
    show(true);
  };
  bar.addEventListener("pointerup", scrubEnd);
  bar.addEventListener("pointercancel", scrubEnd);

  // "Controls in the black bars": when the picture leaves bands above and below it, the bar and the buttons
  // sit in the lower band, just under the picture, and the picture is not covered.
  function fitBars() {
    const on = setting("controlsInBars") !== false;
    const d = cur.entry ? describe(cur.entry) : {};
    let vw = cur.video.videoWidth || d.width, vh = cur.video.videoHeight || d.height;
    if (turnedOf(cur.entry) % 180 === 90) [vw, vh] = [vh, vw];
    const W = root.clientWidth, H = root.clientHeight;
    let band = 0;
    if (on && vw && vh && W && H) band = Math.max(0, (H - vh * Math.min(W / vw, H / vh)) / 2);
    const need = CLUSTER + Math.max(0, (parseFloat(getComputedStyle(bar).bottom) || 2) - 2);
    const fits = band >= need;
    root.classList.toggle("mk-in-bars", fits);
    root.style.setProperty("--mk-lift", fits ? `${Math.round(band - need)}px` : "0px");
  }
  const onResize = () => fitBars();
  addEventListener("resize", onResize);

  // --- keyboard, wheel, full screen
  const isFull = () => inAppFull() || !!(document.fullscreenElement || document.webkitFullscreenElement);
  function fullscreen() {
    if (!canFull) return;
    if (appFull) return appFull.toggle();
    const el = document.fullscreenElement || document.webkitFullscreenElement;
    if (el) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
  }
  /** I or O: set the loop's start or end at the current second, without starting playback. */
  function setPoint(which) {
    if (!cur.entry || !durationOf(cur)) return;
    const t = timeOf(cur), d = durationOf(cur);
    loop = Object.assign(loop || { id: null, done: 0 }, withPoint(loop, which, t, d, MIN_LOOP));
    loop.dirty = true;
    loop.done = 0;
    cancelAnimationFrame(loopRaf);
    loopRaf = requestAnimationFrame(watchLoop);
    paintLoop();
    show(true);
  }
  function stepSpeed(dir) {
    const n = nextSpeed(speeds, speed, dir);
    if (n !== speed) setSpeed(n);
  }
  function frameStep(dir) {
    if (!cur.entry) return;
    cur.video.pause();
    seek(cur, timeOf(cur) + dir / (fpsOf(cur.entry) || 30));
    show(true);
  }
  function volumeKey(dir) {
    if (state.muted && dir > 0) setMuted(false, true, false);
    setVolume(Math.round((volume + dir * 0.1) * 10) / 10);
    toast(`Volume ${Math.round(volume * 100)}%`);
  }
  function fromIn() {
    if (!cur.entry) return;
    seek(cur, loop ? loop.in : 0);
    if (loop) loop.done = 0;
    play();
    show(false);
  }
  /** [ and ] turn the current video a quarter anticlockwise (-1) or clockwise (+1). */
  async function turnCurrent(dir) {
    const entry = cur.entry;
    if (!entry) return;
    let deg;
    if (hooks.turn) {
      try { deg = await hooks.turn(entry, dir, api); } catch { return toast("Could not save the turn."); }
      if (typeof deg !== "number") deg = turnedOf(entry);
    } else if (ownTurns) {
      const id = describe(entry).id;
      if (id == null) return;
      deg = (turnedOf(entry) + (dir > 0 ? 90 : 270)) % 360;
      const all = { ...keptTurns() };
      if (deg) all[id] = deg; else delete all[id];
      store.set("turns", all);
    } else return;
    api.redecorate();
    toast(deg ? `Turned ${deg}°` : "Upright");
  }
  function keysSheet() {
    if (modal) return;
    const rows = [...PLAYER_KEYS.filter(([k]) => !(o.hideKeys || []).includes(k)), ...(o.keys || [])];
    openSheet("Keys", (body) => body.append(h("dl.mk-keys", ...rows.flatMap(([k, what]) => [h("dt", k), h("dd", what)]))));
  }
  const typing = (e) => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable;
  const active = () => state.visible && state.open && (o.active ? o.active() : true);

  function onKey(e) {
    if (!active() || modal || typing(e)) return;
    // The host's keys come first, so it can claim any key (and the keys below can be turned off with skipKeys).
    if (hooks.key?.(e, api) === true) { e.preventDefault(); return; }
    if (e.altKey && !e.metaKey && (e.code === "Comma" || e.code === "Period") && loop) { e.preventDefault(); return nudge(e.code === "Comma" ? -1 : 1); }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (skipKeys.has(k)) return;
    // Keys act at once, with no slide: they are pressed many times in a row.
    if (k === "k" || k === "K") { if (!e.repeat) { kHeld = true; toggle(); } }
    else if ((k === "j" || k === "l") && kHeld) frameStep(k === "j" ? -1 : 1);
    else if (k === "j" || k === "l") skip(k === "j" ? -1 : 1, SKIP_JL);
    else if (k === " ") toggle();
    else if ((k === "ArrowDown" || k === "n") && queueOn) go(1, 0, false);
    else if ((k === "ArrowUp" || k === "p") && queueOn) go(-1, 0, false);
    else if (k === "ArrowRight") skip(1);
    else if (k === "ArrowLeft") skip(-1);
    else if (k === "m") setMuted(!state.muted);
    else if (k === "f") fullscreen();
    else if (k === "i") setPoint("in");
    else if (k === "o") setPoint("out");
    else if (k === "x") { if (loop) { clearLoop(); show(true); } }
    else if (k === "<") stepSpeed(-1);
    else if (k === ">") stepSpeed(1);
    else if (k === "/") fromIn();
    else if (k === "," || k === ".") frameStep(k === "," ? -1 : 1);
    else if (/^[0-5]$/.test(k) && hooks.rate) hooks.rate(cur.entry, Number(k), api);
    else if (k === "Enter" && hooks.hold) openHold();
    else if (k === "s" && hooks.saveLoop) saveLoop();
    else if (k === "+" || k === "=") volumeKey(1);
    else if (k === "-" || k === "_") volumeKey(-1);
    else if (k === "?") keysSheet();
    else if ((k === "{" || k === "}") && loop) { nudgeWhich = k === "{" || loop.out == null ? "in" : "out"; paintLoop(); show(true); }
    else if ((k === "[" || k === "]") && (hooks.turn || ownTurns)) { if (!e.repeat) turnCurrent(k === "[" ? -1 : 1); }
    else if (k === "Escape" && inAppFull()) appFull.toggle();
    else if (k === "Escape" && !document.fullscreenElement && hooks.leave) hooks.leave("escape");
    else return;
    e.preventDefault();
  }
  const onKeyUp = (e) => { if (e.key === "k" || e.key === "K") kHeld = false; };
  const onBlur = () => { kHeld = false; };
  document.addEventListener("keydown", onKey);
  document.addEventListener("keyup", onKeyUp);
  addEventListener("blur", onBlur);
  let wheelAt = 0;
  root.addEventListener("wheel", (e) => {
    if (!queueOn) return;
    e.preventDefault();
    if (Math.abs(e.deltaY) < 30 || e.timeStamp - wheelAt < 500) return;
    wheelAt = e.timeStamp;
    go(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });

  // The lock screen and Control Centre show the host's name, never an item's title, unless told otherwise.
  if (o.mediaTitle && "mediaSession" in navigator && window.MediaMetadata) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: o.mediaTitle, artist: "", album: "" });
  }

  setMuted(state.muted, true);

  const api = {
    el: root,
    open,
    jump,
    go,
    play,
    pause() { state.wasPlaying = false; cur.video.pause(); },
    toggle,
    seek: (t) => seek(cur, t),
    skip,
    frameStep,
    show,
    toast,
    sheet: openSheet,
    keysSheet,
    fullscreen,
    setMuted,
    setVolume,
    setSpeed,
    stepSpeed,
    setPoint,
    clearLoop,
    /** Loop a stretch: { in, out, id, speed }. */
    loopStretch(l) { loop = { in: l.in, out: l.out, id: l.id ?? null, done: 0, dirty: false, speed: l.speed }; startLoop(); if (l.speed && speeds.includes(l.speed)) setSpeed(l.speed); },
    saveLoop,
    /** Replace the current item's sources (a light copy or full quality) and carry on from the same second. */
    setSources(list) {
      if (!cur.entry) return;
      const at = timeOf(cur), playing = !cur.video.paused;
      cur.sources = list;
      cur.si = 0;
      setSource(cur, at);
      cur.video.playbackRate = cur.video.defaultPlaybackRate = speed;
      if (playing) play();
    },
    /** Hold the player's keys while something else is on top (a cropper, an editor). */
    hold(on) { modal = Math.max(0, modal + (on ? 1 : -1)); },
    /** Repaint the title, markers and loop after the host changed the current item. */
    refresh: () => paintMeta(),
    redecorate() { for (const s of slots) if (s.entry) { hooks.decorate?.(s.el, s.entry); markTurn(s.el, s.entry); } fitBars(); },
    turn: turnCurrent,
    listChanged,
    settingChanged(key) { if (key === "controlsInBars") fitBars(); else if (key === "volumeSide") paintVolumeSide(); },
    configure(conf) { if ("muted" in conf) setMuted(conf.muted, true); },
    setVisible(v, { release = false } = {}) {
      if (v !== state.visible) {
        if (!v) { state.wasPlaying = !cur.video.paused; state.visible = false; cur.video.pause(); }
        else { state.visible = true; if (state.wasPlaying) play(); }
      }
      if (!v && release && !released) {
        released = true;
        for (const s of [prev, next]) load(s, null);
      } else if (v && released) {
        released = false;
        const e = entries();
        if (queueOn) { load(prev, e[state.index - 1]); load(next, e[state.index + 1]); }
      }
    },
    /** Drop every video and the queue, so nothing is left in memory or on screen. */
    unload() {
      if (cur.entry) hooks.leaveItem?.(cur.entry, timeOf(cur), api, { unload: true });
      if (state.list?.listeners) state.list.listeners.delete(listChanged);
      state.list = null;
      state.open = false;
      cur.video.pause();
      for (const s of slots) load(s, null);
      title.textContent = sub.textContent = "";
      clearLoop();
    },
    destroy() {
      api.unload();
      clearInterval(watchTimer);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("keyup", onKeyUp);
      removeEventListener("blur", onBlur);
      removeEventListener("resize", onResize);
      root.replaceChildren();
      root.classList.remove("mk");
    },
    /** Add host controls: where "top" (beside the sound button) or "bottom" (before the speed). */
    addControls(where, ...els) { (where === "top" ? topExtra : bottomExtra).append(...els); },
    get list() { return state.list; },
    get index() { return state.index; },
    get entry() { return cur.entry; },
    get video() { return cur.video; },
    get slot() { return cur.el; },
    get kind() { return cur.kind; },
    get seekable() { return cur.seekable; },
    get time() { return timeOf(cur); },
    get duration() { return durationOf(cur); },
    get speed() { return speed; },
    get loop() { return loop; },
    get muted() { return state.muted; },
    get modal() { return modal > 0; },
    get visible() { return state.visible; },
    get scrubbing() { return scrubbing; },
    speeds,
  };
  return api;
}
