// node --test test/: the player's pure rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nearest, seekOffset, stepSpeed, withPoint, choppy, clock, playsDirect, parseSpriteVtt, undoStack } from "../logic.js";
import { searchNote } from "../search.js";

test("nearest snaps within range only", () => {
  assert.equal(nearest([0, 5, 10], 5.2, 0.5), 5);
  assert.equal(nearest([0, 5, 10], 6, 0.5), 6);
});
test("a drag seeks fine at first, faster further out, further for long videos", () => {
  assert.ok(Math.abs(seekOffset(10, 60)) < 1);
  assert.ok(seekOffset(300, 60) > seekOffset(150, 60) * 2);
  assert.ok(seekOffset(300, 3600) > seekOffset(300, 60));
  assert.equal(Math.sign(seekOffset(-50, 60)), -1);
});
test("speed steps through the list and stops at its ends", () => {
  const s = [2, 1, 0.5, 0.25, 0.125];
  assert.equal(stepSpeed(s, 1, -1), 0.5);
  assert.equal(stepSpeed(s, 1, 1), 2);
  assert.equal(stepSpeed(s, 2, 1), 2);
  assert.equal(stepSpeed(s, 0.125, -1), 0.125);
  assert.equal(stepSpeed(s, 3, -1), 0.5);
});
test("loop points keep a minimum length", () => {
  assert.deepEqual(withPoint(null, "in", 4, 10, 0.3), { in: 4, out: 10 });
  assert.deepEqual(withPoint({ in: 4, out: 10 }, "out", 6, 10, 0.3), { in: 4, out: 6 });
  assert.deepEqual(withPoint({ in: 4, out: 6 }, "out", 2, 10, 0.3), { in: 0, out: 2 });
  assert.deepEqual(withPoint({ in: 0, out: 10 }, "in", 10, 10, 0.3), { in: 9.7, out: 10 });
});
test("choppy below 24 pictures a second", () => {
  assert.equal(choppy(60, 0.5), false);
  assert.equal(choppy(60, 0.25), true);
  assert.equal(choppy(240, 0.125), false);
  assert.equal(choppy(120, 0.125), true);
  assert.equal(choppy(0, 0.25), false);
  assert.equal(choppy(30, 1), false);
});
test("clock", () => {
  assert.equal(clock(0), "0:00");
  assert.equal(clock(75.9), "1:15");
  assert.equal(clock(3725), "1:02:05");
});
test("plays direct asks the browser, with PCM judged on the picture", () => {
  const asked = [];
  const can = (t) => { asked.push(t); return t.includes("avc1") ? "probably" : ""; };
  assert.equal(playsDirect({ format: "mov", video_codec: "h264", audio_codec: "aac" }, can), true);
  assert.equal(asked[0], 'video/mp4; codecs="avc1.640028, mp4a.40.2"');
  assert.equal(playsDirect({ format: "mov", video_codec: "h264", audio_codec: "pcm_s16le" }, can), true);
  assert.equal(playsDirect({ format: "mov", video_codec: "hevc" }, can), false);
  assert.equal(playsDirect({ format: "avi", video_codec: "h264" }, can), false);
  assert.equal(playsDirect({ format: "webm", video_codec: "h264" }, can), false);
  assert.equal(playsDirect({ format: "mp4", video_codec: "h264", audio_codec: "weird" }, can), false);
});
test("sprite track parses", () => {
  const cues = parseSpriteVtt("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\ns.jpg#xywh=160,0,160,90\n");
  assert.deepEqual(cues, [{ from: 1, to: 2, x: 160, y: 0, w: 160, h: 90 }]);
});
test("undo and redo", () => {
  const u = undoStack();
  u.reset("a"); u.commit("b"); u.commit("c");
  assert.equal(u.undo(), "b");
  assert.equal(u.redo(), "c");
  assert.equal(u.undo(), "b"); assert.equal(u.undo(), "a"); assert.equal(u.undo(), null);
});
test("the search line says the count, or the app's own note", () => {
  assert.equal(searchNote("dog", { count: 0 }), "Nothing found for “dog”.");
  assert.equal(searchNote("dog", { count: 1 }), "1 match for “dog”.");
  assert.equal(searchNote("dog", { count: 1200 }), "1,200 matches for “dog”.");
  assert.equal(searchNote("dog", { count: 3, note: "Three dogs." }), "Three dogs.");
  assert.equal(searchNote("dog", undefined), "");
});
