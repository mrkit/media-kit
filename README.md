# media-kit

One video player, one slideshow and one photo view for every app. Plain ES modules with no build and no
dependencies, so a page with no bundler and a Vite app use the same files.

- `player.js`, `player.css`: the player. A queue of videos in three stacked slots, with the next one
  loaded before you swipe to it. Gestures for touch, keys for a keyboard, loops, slow motion,
  frame steps, scrub previews and fallback between sources.
- `slideshow.js`, `slideshow.css`: plays a compilation of photos and trimmed clips full screen, with
  optional music. Clips play in the player, so every key works inside them.
- `photo.js`, `photo.css`: a photo fitted to its box, full size to drag around, and arrow keys
  that move a highlight through a grid of pictures.
- `search.js`, `search.css`: a search box. The app answers each search with its own engine (an AI image
  search, say) and shows the results in its own grid.
- `logic.js`: the pure rules (seek curve, loop points, speeds, codec check), tested under node.

## Put it in an app

Each app keeps a pinned copy, never edited in place:

```sh
~/Desktop/Coding/media-kit/install.sh path/to/app/static/vendor/media-kit
~/Desktop/Coding/media-kit/install.sh --check path/to/app/static/vendor/media-kit   # in the app's tests
```

`install.sh` refuses to run from uncommitted changes. It writes `MEDIA-KIT.txt` with the version
and a checksum per file, which `--check` verifies. To change the player, change it here, test,
tag, push, then install into each app.

## The player

```js
import { createPlayer } from "./vendor/media-kit/player.js";

const player = createPlayer(document.getElementById("player"), {
  queue: true,                 // up/down swipes and ↑ ↓ move through the list; false for one item in a box
  describe: (entry) => ({      // what the player needs to know about an entry of yours
    id, title, subtitle,
    sources: [{ kind: "light", url }, { kind: "direct", url }, { kind: "transcode", url, seekable: false }],
    // or src: "url" for a single source
    poster, duration, fps, width, height,
    start, end,                // play only this part (a trim), or start at a resume point
    markers: [{ at, end, kind, id, snap }],   // ticks and bands on the bar; kind "high"/"peak" draws in the accent; snap: false keeps loop handles off it
    snaps: [seconds],          // extra points loop handles snap to
    cues, sprite,              // WebVTT thumbnail track and its sprite sheet, for scrub previews
  }),
  hooks: { /* see below */ },
  settings,                    // { get(key), set(key, value) }; default localStorage "media-kit"
  toast, sheet,                // your own toast(text, action, onAction, ms) and sheet(title, build, {onclose})
  keys: [["H", "Hide"]],       // your rows for the ? sheet
  skipKeys: ["ArrowLeft"],     // player keys to leave to you
  mediaTitle: "App name",      // shown on the lock screen instead of the item's title
  appFullscreen,               // { toggle(), active() } for a native shell that fills its own window
  active: () => true,          // the player's keys listen only while this is true
});
player.open(listOrEntries, index);
```

A list is an array, or `{ entries, more(), done, loading, listeners: Set, label }` for paging.

**Hooks** (all optional; each gets the player as its last argument):

| Hook | When |
|---|---|
| `current(entry)` | an item becomes current |
| `tick(entry, t)`, `seek(entry, t)`, `pause(entry)` | progress, for play counts and resume points |
| `leaveItem(entry, t)` | the player moves away from an item |
| `ended(entry)` | an item ends; return `true` to handle it, else the queue moves on |
| `rate(entry, n)` | number keys 0–5 |
| `hold(entry)` | a long press, the More button or Enter; open a card with `player.sheet()` |
| `saveLoop(entry, { in, out, id, speed, remove })` | S or the bookmark button; return `{ id }` |
| `slow(entry, kind)` | before slow motion; swap sources with `player.setSources()`, or return `false` |
| `failed(entry)` | no source plays; return `[label, action]` for the toast |
| `key(e)` | any key, before the player's; return `true` to claim it |
| `decorate(slotEl, entry)` | a slot is loaded (rotation, labels) |
| `turned(entry)` | degrees the host has turned the picture, for fitting controls |
| `turn(entry, dir)` | [ or ] (dir −1 or 1): save the turn, return the new degrees. With no `turned` hook, the player keeps turns itself, by entry id, in the settings store |
| `arrange(list, from)` | reorder what comes after `from` (for example by orientation) |
| `leave(why)` | Escape, the back button, or a swipe down with no queue |
| `source(entry)`, `loop(entry, loop)`, `paint(entry)`, `muted(m)` | repaint your own controls |

**The player object:** `open, jump, go, play, pause, toggle, seek, skip, frameStep, show, toast,
sheet, keysSheet, fullscreen, setMuted, setVolume, setSpeed, stepSpeed, setPoint, clearLoop,
loopStretch, saveLoop, setSources, hold(on), refresh, redecorate, turn(dir), listChanged, settingChanged,
setVisible, unload, destroy, addControls(where, ...els)`, and the getters `entry, index, list, video,
slot, kind, seekable, time, duration, speed, loop, muted, modal, visible, scrubbing`.

### Keys

| Key | Does |
|---|---|
| Space or K | Play or pause |
| J L | Back or forward 3 s |
| K held with J or L, or , . | One frame back or forward |
| ← → | Back or forward 7 s |
| ↑ ↓ | Previous or next video (with a queue) |
| Shift-, Shift-. | Slower or faster: 2×, 1×, ½×, ¼×, ⅛×; below 1× the sound is off |
| I O | Loop start and end; X clears; / plays from the start |
| { } then Option-, Option-. | Choose a loop handle, move it one frame |
| [ ] | Turn the video a quarter left or right |
| 0–5 | Rate (through `hooks.rate`) |
| S | Save the loop (through `hooks.saveLoop`) |
| Enter | The host's card (through `hooks.hold`) |
| + − M | Volume, sound on or off |
| F | Full screen |
| ? | All keys |

A speed is marked "choppy" when frame rate × speed falls under 24 pictures a second.

### Gestures

Tap pauses or plays and shows the controls. Sideways drags seek, fine at first and faster further
out. Up and down on one side changes the volume (through Web Audio, since iOS ignores a page's
volume); on the other side it moves through the queue. A long press opens the host's card.
Dragging the bar scrubs with sprite previews. A loop's handles snap to markers; holding still
turns snapping off, and sliding up from the bar slows the drag for fine trims.

### Waiting

When the picture stops and nobody paused it, a ring and "Buffering…" ("Loading…" before the first frame)
show in the middle after half a second, whether or not the controls are up. It goes when the picture
moves. While it shows, a tap, Space or K does nothing, so a frozen video cannot be paused by
mistake. A pause shows "Paused" over the time for under a second. The words are `text.buffering` and `text.loading`. The next and
previous items load only their headers until the current one has ten seconds ahead.

For a plain `<video>` of your own, `waitSign(video)` gives the same sign: put its `el` in the box around the video
and call `stop()` when the video goes. Start the video with `play()`: with `autoplay` alone the browser calls it
paused until it has loaded, and no sign shows.

### Theme

Set `--mk-accent`, `--mk-on-accent`, `--mk-text`, `--mk-muted` on the player or a parent. Set
`--mk-top`, `--mk-bottom`, `--mk-left` and `--mk-right` to `0px` when the player sits inside a page
rather than filling the screen.

## The slideshow

```js
import { playShow } from "./vendor/media-kit/slideshow.js";
playShow(items, { title, photoSeconds: 3, fadeMs: 500, start: 0, music: "song.m4a",
  photoUrl: (x) => x.src, describe: (x) => ({ src, duration, fps, start: x.in, end: x.out }),
  onClose: (index) => {} });
```

Photos hold with a slow push-in and fade into the next. Clips play their trimmed part. ← → move,
Space pauses, Esc closes.

## Tests

```sh
node --test test/logic.test.mjs
uv run --with playwright python test/browser_test.py   # headless Chrome, generated clips only
```

`demo/make-media.sh` makes the test clips with ffmpeg. Open `demo/index.html` through any server
that answers range requests; `?embed` shows one item in a box, `?show` a slideshow.

## The photo view and grid keys

```js
import { createPhotoView, gridKeys, PHOTO_KEYS, GRID_KEYS } from "./vendor/media-kit/photo.js";

const view = createPhotoView(box, {
  active: () => viewerIsOpen,   // keys only act while this is true
  onChange: (zoomed) => {},     // fit (false) or full size (true)
});
view.show(url, { alt, fullSrc });   // fitted; fullSrc, if given, loads when going to full size
view.toggle(); view.fit(); view.full(); view.clear(); view.zoomed;

const grid = gridKeys(container, { item: ".tile", active: () => !viewerIsOpen, more: loadMore });
grid.mark(tile);   // put the highlight on an item, e.g. the one last open
```

- **Fit** fills the box with the photo's shape kept. The box is the app's: size it with the layout
  (beside a side panel, say) and the fit follows.
- **Space, F or Z**, or a click, switches to full size at the spot under the pointer. Drag with the
  mouse or scroll to move around; the same again goes back to fit. A double-click is left to the app:
  a single click waits for it.
- **Grid keys**: ← → ↑ ↓ move the highlight by where items sit on screen, so square tiles and rows
  of mixed widths both work. Enter opens. The highlight is `[data-mk-current]`, drawn in
  `--mk-accent`, and stays while a viewer is open over the grid.
- ← → are left to the app while a photo is open. Keys are ignored while someone types, and a key
  either one handles is `preventDefault`ed, so the app's own handler can check `defaultPrevented`.
- `PHOTO_KEYS` and `GRID_KEYS` hold the keys for an app's help sheet.

## The search box

```js
import { createSearch, SEARCH_KEYS } from "./vendor/media-kit/search.js";

const box = createSearch(document.getElementById("search"), {
  placeholder: "What is in it: a dog on a beach, a red car",
  run: async (q, { signal }) => {          // the app's own search; pass signal on to fetch
    const hits = await (await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal })).json();
    showResults(hits);
    return { count: hits.length };         // or { note: "any line of your own" }
  },
  clear: () => showEverything(),           // the box was emptied after a search
  active: () => !viewerOpen,               // "/" focuses the box only while this is true
});
box.search("sunset"); box.clear(); box.note("text"); box.focus(); box.value;  // value: the last search
```

- Searches run on Enter, not on every key: a search that embeds the query with a model costs more than
  a keystroke. A new search cancels the one still running.
- "/" from anywhere puts the cursor in the box, unless someone is typing elsewhere or `active()` is
  false. The player also uses "/" (play from the loop start), so pass `active` when both are on a page.
- Esc in the box clears it, and so does the browser's own clear button.
- The line under the box says "Searching…", then the count or the app's note, or the error.
- The input carries the attributes that keep password managers from offering a login.
- Theme: `--mk-accent`, `--mk-on-accent`, `--mk-bad`.
