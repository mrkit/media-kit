# Decisions

## 2026-12-06 — One player for every app, taken from the most developed one

**Chosen.** The most developed of the owner's players, split into a general core (this repo) and each
app's own layer of hooks. Plain ES modules, no build, no dependencies. Each app keeps a pinned copy
made by `install.sh`, checked by `install.sh --check`.

**Why.** One player across every app with video, so a fix or a new control reaches all of them. A copy
per app with a checksum works for pages with no bundler, for Vite apps, and for Docker builds with no
network or deploy keys.

**Considered and rejected.**

- An npm package from GitHub: only the bundled apps could use it.
- A git submodule: easy to forget to update.
- A copy made by hand, with no version or checksum: copies drift apart.
- Video.js or Plyr: neither has the loop handles, frame steps, choppy-speed marks or queue swipes the
  source player already had.

## 2026-12-06 — Public repo

**Chosen.** Public on GitHub. The repo holds no app names, people, addresses or library details;
anything app-specific stays in the app's own layer. The to-do list (NEXT_ACTIONS.md) stays on the
owner's disk and out of git, since it names private apps.

## 2026-12-07 — A photo view and grid keys in the kit

**Chosen.** `photo.js`: `createPhotoView` (fit by default, Space, F, Z or a click for full size at the
pointer, drag to move, double-click left to the app) and `gridKeys` (arrow keys move a highlight through
a grid by on-screen position, Enter opens). Every app that shows photos uses the same keys.

**Why.** The owner asked for photos to behave the same way in every app, as the video player does.
The first version was written inside one app and was about to be copied into a second.

**Considered and rejected.** Stepped zoom levels with + and -: more keys for little over fit and full
size. Arrow keys panning at full size: the arrows already move between photos in every app.

## 2026-12-09 — A search box in the kit; the search itself stays in each app

**Chosen.** `search.js`: `createSearch` draws the box, runs a search on Enter, cancels the one still
running, says the count or the error, "/" to focus and Esc to clear. Each app passes its own `run`,
which calls its own server and fills its own grid.

**Why.** The owner asked for AI search, the kind a photo server offers, in every app that shows a
library. The apps' libraries live in different places: some are in a photo server with its own
embedding search, one is not and needs its own index. What they can share is the box and its keys.

**Considered and rejected.** A search client in the kit that calls a photo server directly: the kit
would need to know about servers and keys, and one app has no such server. Searching on every key:
each search embeds the query with a model.

## 2026-12-12: [ and ] turn a video; the loop handles move to { and }

**Decision.** In the player, [ and ] turn the current video a quarter anticlockwise or clockwise. A host
that keeps turns (Tides) gives `turned`, `decorate` and the new `turn` hook. A host with no store
gets turns kept by the player, by entry id, in the browser's settings store. Choosing a loop handle,
which [ and ] did while a loop was set, moves to { and } (the same keys with Shift).

**Why.** Anthony asked for [ and ] to turn videos in every app with a player, the keys the photo
views already use.

**Considered and rejected.** Keeping [ ] for the loop handles while a loop is set and turning
otherwise: the same key would do two things depending on state nobody sees. Turning only in hosts
that save turns on a server: most hosts have no such store, and a turn kept in the browser is better
than none.

## 2026-12-12 — No play or pause button in the middle of the player

**Chosen.** The round play/pause button in the middle of the controls is gone. A tap or click, Space and K
still play and pause.

**Why.** Anthony asked for the player without the pause icon (2026-12-12). Tides had already dropped its own
middle button on 2026-11-21, for the same tap-anywhere reason.

**Considered and rejected.**

- An option for apps to hide it. Every app that uses the kit is Anthony's, and he wants it gone everywhere.
- Showing it only while paused. He asked for no pause icon, and the play icon would be the same button.

## 2026-12-25: A sign in the middle while a video waits; neighbours load later

**Decision.** A ring with "Buffering…" or "Loading…" shows in the middle whenever an unpaused picture has
stood still for half a second. The player reads this from the video's clock, and also wakes suspended
audio. The moving band on the bar is gone. Neighbouring items load in full only once the current one has
ten seconds ahead.

**Why.** Anthony could not tell a frozen video from a paused one. The band was on the bar, which a mouse
user sees only near the bottom edge. Chrome also stops a video when its audio context is suspended, and
fires no event for it. Neighbours loading early took bandwidth from the video on screen.

**Considered and rejected.**

- Bringing back the pause icon: he had it removed on 2026-12-12, and it would not say that a video is waiting.
- Showing the band wherever the pointer is: a thin line at the edge is easy to miss.
- The browser's `waiting` event alone: it misses the audio case.

## 2026-12-25: Taps do nothing while a video waits; "Paused" shows for a moment

**Decision.** While the waiting sign is up, a tap, Space or K does not pause. A pause shows "Paused" over the time
for under a second, then it fades. `waitSign()` gives a host's own `<video>` the same sign.

**Why.** Anthony clicked frozen videos, which paused them, and they stayed stopped after they had loaded. He
asked for "Paused" to fade quickly.

**Considered and rejected.** "Paused" staying up as long as the video is paused: he chose the short one. Letting a
tap pause during the wait: that is the mistake being fixed.
