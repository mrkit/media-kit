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
