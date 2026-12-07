// The player's pure rules: no DOM, no network, so `node --test` can check them.

/** The point nearest t within `within` seconds, or t itself. */
export function nearest(points, t, within) {
  let best = t, gap = within;
  for (const p of points) if (Math.abs(p - t) < gap) { best = p; gap = Math.abs(p - t); }
  return best;
}

/** Seconds a sideways drag of dx pixels moves: fine near the start, faster further out, more for long videos. */
export function seekOffset(dx, duration) {
  const x = Math.abs(dx);
  const reach = Math.min(4, Math.max(0.5, (duration || 0) / 600));
  return Math.sign(dx) * (0.04 * x + 0.0009 * x * x * reach);
}

/** One step through speeds (ordered fastest first): dir < 0 slower, dir > 0 faster. Unknown current counts as 1×. */
export function stepSpeed(speeds, current, dir) {
  let i = speeds.indexOf(current);
  if (i < 0) i = speeds.indexOf(1);
  return speeds[Math.min(speeds.length - 1, Math.max(0, i + (dir < 0 ? 1 : -1)))];
}

/** A loop with its in or out point set to t. A point past the other one sends the other to the clip's end or start. */
export function withPoint(loop, which, t, duration, minLoop) {
  const next = { ...(loop || { in: 0, out: duration }) };
  next[which] = t;
  if (next.out - next.in < minLoop) { if (which === "in") next.out = duration; else next.in = 0; }
  // Still too short (both points at the very start or end): the other point keeps the minimum length.
  if (next.out - next.in < minLoop) {
    if (which === "in") next.in = Math.max(0, next.out - minLoop);
    else next.out = Math.min(duration, next.in + minLoop);
  }
  return next;
}

/** True when frame rate × speed drops below what reads as smooth motion. */
export function choppy(fps, speed, smooth = 24) {
  return !!fps && speed < 1 && fps * speed < smooth;
}

/** m:ss or h:mm:ss. */
export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

/** Undo for an editor. It holds snapshots and never looks inside them. */
export function undoStack(max = 50) {
  let undos = [], redos = [], now = null;
  return {
    reset(state = null) { undos = []; redos = []; now = state; },
    commit(state, merge = false) {
      if (!merge && now != null) { undos.push(now); if (undos.length > max) undos.shift(); }
      redos = [];
      now = state;
    },
    undo() { if (!undos.length) return null; redos.push(now); now = undos.pop(); return now; },
    redo() { if (!redos.length) return null; undos.push(now); now = redos.pop(); return now; },
    get undos() { return undos.length; },
    get redos() { return redos.length; },
  };
}

// ------------------------------------------------------------- which stream

const VIDEO = { h264: "avc1.640028", hevc: "hvc1.1.6.L120.90", h265: "hvc1.1.6.L120.90", av1: "av01.0.08M.08", vp9: "vp09.00.40.08", vp8: "vp8" };
const AUDIO = { aac: "mp4a.40.2", mp3: "mp4a.69", opus: "opus", vorbis: "vorbis", flac: "flac", ac3: "ac-3", eac3: "ec-3" };

/**
 * Can this browser play the file as it is? Asked of the browser, not guessed.
 * file: { format: "mp4"|"mov"|"webm", video_codec, audio_codec }. canPlayType: the browser's, for tests.
 */
export function playsDirect(file, canPlayType) {
  if (!file || !canPlayType) return false;
  const format = (file.format || "").toLowerCase();
  const container = /mp4|mov|m4v/.test(format) ? "video/mp4" : /webm/.test(format) ? "video/webm" : null;
  const v = VIDEO[(file.video_codec || "").toLowerCase()];
  const audio = (file.audio_codec || "").toLowerCase();
  // Camera files often carry uncompressed PCM sound, which has no codec name the browser can be asked
  // about. Those are judged on the picture alone; if the browser refuses, the player moves to the next source.
  const a = !audio || audio.startsWith("pcm_") ? "" : AUDIO[audio];
  if (!container || !v || a === undefined) return false;
  if (container === "video/webm" && !/^(vp|av01)/.test(v)) return false;
  return !!canPlayType(`${container}; codecs="${a ? `${v}, ${a}` : v}"`);
}

/** Parse a WebVTT thumbnail track (sprite#xywh=x,y,w,h cues) into [{from, to, x, y, w, h}]. */
export function parseSpriteVtt(text) {
  const cues = [];
  const sec = (s) => s.split(":").reduce((acc, part) => acc * 60 + parseFloat(part), 0);
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^([\d:.]+)\s+-->\s+([\d:.]+)/);
    const box = m && (lines[i + 1] || "").match(/#xywh=(\d+),(\d+),(\d+),(\d+)/);
    if (box) cues.push({ from: sec(m[1]), to: sec(m[2]), x: +box[1], y: +box[2], w: +box[3], h: +box[4] });
  }
  return cues;
}
