// media-kit slideshow: plays a compilation of photos and video clips full screen.
// Photos hold for a set time with a slow push-in and fade into the next; video clips play
// their trimmed part in the kit's player, with all its keys. Optional music runs under it all.
//
//   playShow(items, { title, photoSeconds, fadeMs, start, music, describe, photoUrl, onClose, toast })
//   items: [{ kind: "photo"|"video", ... }]. For photos photoUrl(item) gives the picture; for videos
//   describe(item) gives what createPlayer needs ({ src or sources, duration, fps, start, end, poster }).
// Keys: ← → previous or next item, Space pause (in a video, the player's keys), Esc close.

import { createPlayer, h, iconButton, icon } from "./player.js";

export function playShow(items, opts = {}) {
  const fadeMs = opts.fadeMs ?? 500;
  const photoSeconds = opts.photoSeconds ?? 3;
  const describe = opts.describe || ((x) => x);
  const photoUrl = opts.photoUrl || ((x) => x.src);
  let k = Math.max(0, Math.min(items.length - 1, opts.start || 0));
  let paused = false, timer = 0, left = 0, startedAt = 0, closed = false;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const layerA = h("div.mk-show-layer"), layerB = h("div.mk-show-layer");
  const videoLayer = h("div.mk-show-layer.mk-show-video");
  let front = null;
  const counter = h("span.mk-show-count");
  const pauseBtn = iconButton("pause", "Pause (Space)", () => toggle());
  const bar = h("div.mk-show-bar",
    iconButton("close", "Close (Esc)", () => close()),
    h("strong", opts.title || ""), counter, h("span.mk-show-spacer"),
    iconButton("back", "Previous (←)", () => step(-1)), pauseBtn, iconButton("forward", "Next (→)", () => step(1)));
  const box = h("div.mk-show", { role: "dialog", "aria-modal": "true", "aria-label": opts.title || "Slideshow" }, layerA, layerB, videoLayer, bar);
  document.body.append(box);
  const music = opts.music ? h("audio", { src: opts.music, loop: true, preload: "auto" }) : null;
  if (music) { music.volume = opts.musicVolume ?? 0.6; box.append(music); music.play().catch(() => {}); }

  const player = createPlayer(videoLayer, {
    queue: false, describe, toast: opts.toast, closeButton: false,
    skipKeys: ["ArrowLeft", "ArrowRight", "Escape"],
    active: () => !closed && items[k]?.kind === "video",
    hooks: {
      ended: () => { step(1); return true; },
      leave: () => close(),
    },
  });

  function paintCount() { counter.textContent = `${k + 1} / ${items.length}`; }
  function swap(to) {
    if (front === to) return;
    to.classList.add("on");
    const old = front;
    front = to;
    if (old) { old.classList.remove("on"); if (old !== videoLayer) setTimeout(() => { if (front !== old) old.replaceChildren(); }, fadeMs); }
  }
  function showItem() {
    clearTimeout(timer);
    const x = items[k];
    paintCount();
    if (x.kind === "video") {
      if (music) music.volume = (opts.musicVolume ?? 0.6) * 0.35;   // the clip's own sound comes first
      player.open([x], 0, { autoplay: !paused });
      swap(videoLayer);
    } else {
      player.pause();
      if (music) music.volume = opts.musicVolume ?? 0.6;
      const back = front === layerA ? layerB : layerA;
      const img = h("img", { alt: "", src: photoUrl(x), decoding: "async" });
      // A slow push-in, from a corner chosen by the item's place, so a run of photos does not all move alike.
      if (!reduce) {
        img.style.transformOrigin = ["30% 30%", "70% 40%", "40% 70%", "60% 60%"][k % 4];
        img.style.animation = `mk-drift ${photoSeconds + fadeMs / 1000}s linear forwards`;
        img.style.animationPlayState = paused ? "paused" : "running";
      }
      back.replaceChildren(img);
      swap(back);
      left = photoSeconds * 1000;
      if (!paused) arm();
    }
    const n = items[k + 1];
    if (n && n.kind !== "video") new Image().src = photoUrl(n);
  }
  function arm() { startedAt = Date.now(); timer = setTimeout(() => step(1), left); }
  function step(d) {
    if (k + d >= items.length) { (opts.toast || (() => {}))("The end."); return close(); }
    k = Math.max(0, k + d);
    showItem();
  }
  function toggle() {
    paused = !paused;
    pauseBtn.replaceChildren(icon(paused ? "play" : "pause"));
    pauseBtn.setAttribute("aria-label", paused ? "Play (Space)" : "Pause (Space)");
    if (music) paused ? music.pause() : music.play().catch(() => {});
    if (items[k].kind === "video") { paused ? player.pause() : player.play(); return; }
    const img = front?.querySelector("img");
    if (img) img.style.animationPlayState = paused ? "paused" : "running";
    if (paused) { clearTimeout(timer); left -= Date.now() - startedAt; } else arm();
  }
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    player.destroy();
    music?.pause();
    document.removeEventListener("keydown", onKey, true);
    box.remove();
    opts.onClose?.(k);
  }
  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || closed) return;
    const video = items[k].kind === "video";
    if (e.key === "Escape") close();
    else if (e.key === "ArrowRight") step(1);
    else if (e.key === "ArrowLeft") step(-1);
    else if (e.key === " " && !video) toggle();
    else return;   // in a video, the player has the rest
    e.preventDefault();
    e.stopPropagation();
  }
  document.addEventListener("keydown", onKey, true);
  // A tap on a photo pauses or plays; the player handles taps on a video itself.
  for (const l of [layerA, layerB]) l.addEventListener("click", () => toggle());
  showItem();
  return { close, step, toggle, get index() { return k; }, get paused() { return paused; }, player };
}
