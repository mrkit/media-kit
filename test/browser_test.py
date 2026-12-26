"""The player in headless Chrome, on generated clips (demo/make-media.sh).

    python3 test/browser_test.py

Needs Playwright for Python and Google Chrome installed (channel="chrome").
"""
import functools, http.server, os, socketserver, subprocess, sys, threading, time

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
subprocess.run([os.path.join(ROOT, "demo", "make-media.sh")], check=True, capture_output=True)

RATE = [None]      # bytes a second for videos; None is as fast as it goes
SENT = {}          # bytes sent per file

class Quiet(http.server.SimpleHTTPRequestHandler):
    """Static files with byte ranges, which a browser needs to seek in a video."""
    def log_message(self, *a): pass

    def send_head(self):
        rng = self.headers.get("Range")
        path = self.translate_path(self.path)
        if not rng or not os.path.isfile(path):
            return super().send_head()
        size = os.path.getsize(path)
        a, _, b = rng.replace("bytes=", "").partition("-")
        start = int(a) if a else size - int(b)
        end = int(b) if a and b else size - 1
        end = min(end, size - 1)
        f = open(path, "rb")
        f.seek(start)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        self._left = end - start + 1
        return f

    def copyfile(self, src, dst):
        left = getattr(self, "_left", None)
        if left is None:
            return super().copyfile(src, dst)
        name = os.path.basename(src.name)
        while left > 0:
            chunk = src.read(min(8192 if RATE[0] else 65536, left))
            if not chunk:
                break
            try:
                dst.write(chunk)
            except (BrokenPipeError, ConnectionResetError):
                break
            left -= len(chunk)
            SENT[name] = SENT.get(name, 0) + len(chunk)
            rate = RATE[0]
            if rate: time.sleep(len(chunk) / rate)

socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{srv.server_address[1]}/demo/index.html"

failures = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail and not ok else ""))
    if not ok: failures.append(name)

with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome", args=["--autoplay-policy=no-user-gesture-required"])
    page = b.new_page(viewport={"width": 1280, "height": 720})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and "missing.mp4" not in m.text and "404" not in m.text and errors.append(m.text))
    page.goto(BASE)
    js = page.evaluate
    page.wait_for_function("player.time > 1", timeout=15000)
    check("falls back past a missing source and plays", js("player.kind") == "direct" and js("!player.video.paused"))

    t = js("player.time"); page.keyboard.press("l"); page.wait_for_timeout(150)
    check("L skips forward 3 s", 2.5 < js("player.time") - t < 4, js("player.time") - t)
    t = js("player.time"); page.keyboard.press("j"); page.wait_for_timeout(150)
    check("J skips back 3 s", -3.6 < js("player.time") - t < -2.4, js("player.time") - t)

    page.keyboard.press("k"); page.wait_for_timeout(100)
    check("K pauses", js("player.video.paused"))
    t = js("player.time"); page.keyboard.press("."); page.wait_for_timeout(250)
    check("period steps one frame at 60 fps", abs(js("player.time") - t - 1 / 60) < 0.01, js("player.time") - t)
    page.keyboard.down("k"); page.keyboard.press("j"); page.keyboard.up("k"); page.wait_for_timeout(250)
    check("K held with J steps back a frame", abs(js("player.time") - t) < 0.01, js("player.time") - t)

    page.keyboard.press("Shift+Period"); page.wait_for_timeout(50)
    check("> goes to 2x", js("player.speed") == 2)
    page.keyboard.press("Shift+Comma"); page.keyboard.press("Shift+Comma"); page.wait_for_timeout(50)
    check("< twice goes to half speed, sound off", js("player.speed") == 0.5 and js("player.video.muted"))
    check("60 fps at a quarter is marked choppy, at half is not",
          js("[...document.querySelectorAll('.mk-chip')].map(c => c.classList.contains('choppy')).join()") == "false,false,false,true,true")

    js("player.seek(2)"); page.wait_for_timeout(200); page.keyboard.press("i")
    js("player.seek(4)"); page.wait_for_timeout(200); page.keyboard.press("o")
    lp = js("player.loop")
    check("I and O set a loop", lp and abs(lp["in"] - 2) < 0.1 and abs(lp["out"] - 4) < 0.1, lp)
    page.keyboard.press("s"); page.wait_for_timeout(100)
    check("S saves the loop through the host", js("mkLog.some(l => l[0] === 'saveLoop')") and js("player.loop.id") == "loop-1")
    page.keyboard.press("Shift+BracketRight"); page.wait_for_timeout(50)
    check("} chooses the loop's end handle, [ ] no longer do", js("player.slot.dataset.rot") is None)
    page.keyboard.press("x")
    check("X clears the loop", js("player.loop") is None)

    page.keyboard.press("]"); page.wait_for_timeout(100)
    check("] turns the video a quarter clockwise", js("player.slot.dataset.rot") == "90")
    check("the turn is kept by entry id in this browser", js("JSON.parse(localStorage.getItem('media-kit')).turns.a") == 90)
    box = js("[player.video.offsetWidth, player.video.offsetHeight]")
    check("a quarter turn swaps the picture's box, then turns it", box == [720, 1280] and js("getComputedStyle(player.video).transform").startswith("matrix(0"), box)
    page.keyboard.press("["); page.wait_for_timeout(100)
    check("[ turns it back upright", js("player.slot.dataset.rot") is None and "a" not in js("JSON.parse(localStorage.getItem('media-kit')).turns"))
    page.keyboard.press("["); page.keyboard.press("["); page.wait_for_timeout(100)
    check("[ twice is 180", js("player.slot.dataset.rot") == "180")
    page.keyboard.press("]"); page.keyboard.press("]"); page.wait_for_timeout(100)

    js("player.addControls('bottom', Object.assign(document.createElement('button'), {id: 'extra', textContent: 'Extra'}))")
    js("player.show(false)"); page.wait_for_timeout(300)
    check("a host's control hides with the controls", js("getComputedStyle(document.getElementById('extra')).opacity") == "0")
    js("player.show(true)"); page.wait_for_timeout(300)
    check("and shows with them", js("getComputedStyle(document.getElementById('extra')).opacity") == "1")
    page.keyboard.press("3")
    check("number keys rate through the host", js("JSON.stringify(mkLog.filter(l => l[0] === 'rate'))") == '[["rate","a",3]]')

    page.keyboard.press("Enter"); page.wait_for_timeout(100)
    check("Enter opens the host's card", js("!!document.querySelector('.mk-sheet')"))
    page.keyboard.press("j")
    check("player keys wait while a card is open", js("player.modal"))
    page.keyboard.press("Escape"); page.wait_for_timeout(100)
    check("Escape closes the card", not js("!!document.querySelector('.mk-sheet')") and not js("player.modal"))

    page.mouse.move(640, 700); page.wait_for_timeout(100)
    bar = page.locator(".mk-bar").bounding_box()
    page.mouse.move(bar["x"] + bar["width"] * 0.5, bar["y"] + bar["height"] / 2)
    page.mouse.down(); page.mouse.move(bar["x"] + bar["width"] * 0.6, bar["y"] + bar["height"] / 2, steps=4); page.wait_for_timeout(300)
    check("scrubbing shows a sprite frame", js("document.querySelector('.mk-preview').classList.contains('has-img')"))
    page.mouse.up(); page.wait_for_timeout(200)
    check("letting go seeks to the point", abs(js("player.time") - 7.2) < 0.4, js("player.time"))

    page.keyboard.press("ArrowDown"); page.wait_for_timeout(600)
    check("down arrow moves to the next item", js("player.entry.id") == "b" and js("player.index") == 1)
    page.wait_for_function("player.time > 0.3", timeout=8000)
    check("the next item plays", not js("player.video.paused"))
    page.keyboard.press("ArrowUp"); page.wait_for_timeout(300)
    check("up arrow goes back", js("player.entry.id") == "a")
    page.keyboard.press("f"); page.wait_for_timeout(300)
    check("F asks for full screen", js("!!document.fullscreenElement"))
    page.keyboard.press("Escape"); page.wait_for_timeout(300)
    page.screenshot(path=os.path.join(ROOT, "test", "last-run.png"))

    # Embedded: one item in a box, no queue.
    page.goto(BASE + "?embed")
    page.wait_for_function("player.time > 0.5", timeout=15000)
    page.keyboard.press("ArrowDown"); page.wait_for_timeout(200)
    check("embedded: no queue, down arrow does nothing", js("player.index") == 0)
    page.keyboard.press("Escape")
    check("embedded: Escape asks the host to leave", js("mkLog.some(l => l[0] === 'leave' && l[1] === 'escape')"))
    # Waiting: a link too slow for the video, then audio the browser suspended.
    sign = "(() => { const w = document.querySelector('.mk-wait'), c = getComputedStyle(w); return c.visibility === 'visible' && +c.opacity > 0.9 ? w.textContent : ''; })()"
    check("no waiting sign while playing", js(sign) == "")
    RATE[0] = os.path.getsize(os.path.join(ROOT, "demo", "media", "a.mp4")) / 12 * 0.35
    SENT.clear()
    page.goto(BASE + "?twice"); page.mouse.move(640, 200)
    page.wait_for_function("player.time > 0.2 && " + sign + " === 'Buffering…'", timeout=15000)
    check("a slow link shows Buffering while unpaused", not js("player.video.paused"))
    page.screenshot(path=os.path.join(ROOT, "test", "last-wait.png"))
    page.wait_for_timeout(2500)
    check("the next video leaves the link to this one", SENT.get("a2.mp4", 0) < SENT["a.mp4"] / 2, SENT)
    page.wait_for_function(sign + " === 'Buffering…'", timeout=8000)
    page.keyboard.press("k"); page.keyboard.press("Space"); page.mouse.click(640, 200); page.wait_for_timeout(100)
    check("K, Space and a click do not pause a waiting video", not js("player.video.paused"))
    RATE[0] = None
    page.wait_for_function("player.time > 3 && " + sign + " === ''", timeout=15000)
    check("the sign goes when the picture moves", True)
    tag = "(() => { const c = getComputedStyle(document.querySelector('.mk-pausedtag')); return c.visibility === 'visible' ? +c.opacity : 0; })()"
    page.keyboard.press("k"); page.wait_for_timeout(200)
    check("a pause shows Paused", js("player.video.paused") and js(tag) == 1, js(tag))
    page.screenshot(path=os.path.join(ROOT, "test", "last-paused.png"))
    page.wait_for_timeout(1000)
    check("which fades, with no waiting sign", js("player.video.paused") and js(tag) == 0 and js(sign) == "")
    page.keyboard.press("k"); page.wait_for_timeout(200)
    check("playing again shows neither", not js("player.video.paused") and js(tag) == 0)
    page.wait_for_function("(() => { const v = [...document.querySelectorAll('video')].find((x) => x.src.endsWith('a2.mp4')); return v.buffered.length && v.buffered.end(0) > 3; })()", timeout=8000)
    check("the next video loads once this one has enough", True)
    page.evaluate("() => { const C = AudioContext.prototype, g = C.createGain; C.createGain = function () { window.ctx = this; return g.call(this); }; player.setMuted(false); player.setVolume(0.5); player.seek(1); }")
    page.wait_for_timeout(500)
    page.evaluate("() => { ctx.realResume = ctx.resume; ctx.resume = () => Promise.reject(new Error('not yet')); return ctx.suspend(); }")
    page.wait_for_function(sign + " === 'Buffering…'", timeout=5000)
    check("suspended audio stops the picture and shows the sign", js("ctx.state") == "suspended")
    t = js("player.time"); page.evaluate("() => { ctx.resume = ctx.realResume; }")
    page.wait_for_function(f"player.time > {t} + 0.3 && " + sign + " === ''", timeout=5000)
    check("the player wakes the audio and plays on", js("ctx.state") == "running")

    # The same sign on a host's own <video>.
    RATE[0] = 4000
    page.evaluate('''async () => { const { waitSign } = await import("../player.js"); const v = document.createElement("video"); v.muted = true; v.src = "media/a.mp4?plain";
      const box = document.createElement("div"); box.style.cssText = "position:fixed;inset:0;z-index:99;color:#fff"; window.plain = waitSign(v); box.append(v, plain.el); document.body.append(box); v.play().catch(() => {}); }''')
    page.wait_for_timeout(900)
    check("a plain video shows Loading", js("plain.el.textContent") == "Loading…" and js("getComputedStyle(plain.el).visibility") == "visible")
    js("plain.stop()"); RATE[0] = None
    check("and the sign can be taken away", not js("plain.el.isConnected"))

    # Slideshow: a still, a trimmed clip in the player, a still, then it closes.
    page.goto(BASE + "?show")
    page.wait_for_timeout(300)
    check("slideshow: starts on the first still", js("show.index") == 0 and js("!!document.querySelector('.mk-show-layer.on img')"))
    page.wait_for_function("show.index === 1", timeout=5000)
    page.wait_for_function("show.player.time > 2.2", timeout=8000)
    check("slideshow: the clip starts at its trim start", 2 <= js("show.player.time") < 4)
    page.wait_for_function("show.index === 2", timeout=8000)
    check("slideshow: the clip ends at its trim end and the show moves on", True)
    page.keyboard.press("ArrowLeft"); page.wait_for_timeout(200)
    check("slideshow: left arrow goes back", js("show.index") == 1)
    page.keyboard.press("Escape"); page.wait_for_timeout(200)
    check("slideshow: Escape closes it", not js("!!document.querySelector('.mk-show')") and js("mkLog.some(l => l[0] === 'closed')"))
    # Photo view and grid keys (photo.js), on demo/photo.html.
    page.goto(BASE.rsplit("/", 1)[0] + "/photo.html"); page.wait_for_timeout(500)
    page.keyboard.press("ArrowRight"); page.keyboard.press("ArrowRight")
    check("grid: arrows move the highlight", js("document.activeElement.dataset.i") == "1" and js("document.activeElement.hasAttribute('data-mk-current')"))
    page.keyboard.press("ArrowDown")
    below = js("(() => { const a = document.querySelector('[data-mk-current]').getBoundingClientRect(), b = document.querySelector('.tile[data-i=\"1\"]').getBoundingClientRect(); return a.top > b.bottom - 2; })()")
    check("grid: down goes to the next row", below)
    page.keyboard.press("Enter"); page.wait_for_timeout(400)
    fitted = "(() => { const b = document.getElementById('photo').getBoundingClientRect(), i = view.img.getBoundingClientRect(); return Math.abs(b.width - i.width) < 2 && Math.abs(b.height - i.height) < 2; })()"
    check("photo: Enter opens it, fitted to its box", not js("viewer.hidden") and js(fitted))
    page.keyboard.press("d"); page.wait_for_timeout(200)
    check("photo: still fitted with a side panel open", js(fitted))
    page.mouse.move(400, 300); page.keyboard.press("Space"); page.wait_for_timeout(300)
    check("photo: Space goes to full size", js("view.zoomed") and js("view.img.offsetWidth === view.img.naturalWidth"))
    s0 = js("document.getElementById('photo').scrollLeft")
    page.mouse.down(); page.mouse.move(250, 250, steps=8); page.mouse.up(); page.wait_for_timeout(300)
    check("photo: dragging moves around", js("document.getElementById('photo').scrollLeft") - s0 > 100 and js("view.zoomed"))
    page.keyboard.press("f"); page.wait_for_timeout(200)
    check("photo: F goes back to fit", not js("view.zoomed") and js(fitted))
    page.mouse.click(400, 300); page.wait_for_timeout(450)
    check("photo: a click goes to full size", js("view.zoomed"))
    page.mouse.dblclick(400, 300); page.wait_for_timeout(450)
    check("photo: a double-click is left to the app", js("view.zoomed"))
    page.keyboard.press("f"); page.wait_for_timeout(200)
    page.evaluate("open(2)"); page.wait_for_timeout(400)   # photo 2 names a sharper copy that is missing
    page.mouse.move(400, 300); page.keyboard.press("z"); page.wait_for_timeout(600)
    check("photo: a missing sharper copy falls back to the one showing", js("at % 3") == 2 and js("view.zoomed") and js("view.img.naturalWidth > 0 && view.img.offsetWidth === view.img.naturalWidth"))
    page.keyboard.press("Escape"); page.wait_for_timeout(200)
    check("grid: closing puts the highlight back", js("document.activeElement.hasAttribute('data-mk-current')"))
    check("no page errors", not errors, errors[:3])
    b.close()

srv.shutdown()
print(f"\n{len(failures)} failed" if failures else "\nall checks passed")
sys.exit(1 if failures else 0)
