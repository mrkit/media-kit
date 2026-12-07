# Decisions

## 2026-12-06 — One player for every app, taken from Tides

**Chosen.** Tides' player, the most developed of Anthony's players, split into a general core
(this repo) and each app's own layer of hooks. Plain ES modules, no build, no dependencies. Each app
keeps a pinned copy made by `install.sh`, checked by `install.sh --check`.

**Why.** Anthony asked for one master player used by Tides, Lente, Insieme and every other app with
video, with Tides' as the base. A copy per app with a checksum works for pages with no bundler,
for Vite apps, and for Docker builds with no network or deploy keys.

**Considered and rejected.**

- An npm package from GitHub: only the Vite apps could use it.
- A git submodule: easy to forget to update.
- Copying the file into each app by hand, with no version or checksum: the copies drift apart, and a fix
  ends up in one of them.
- Video.js or Plyr: neither has the loop handles, frame steps, choppy-speed marks or queue swipes that
  Tides already has.

## 2026-12-06 — Public repo

**Chosen.** Public on GitHub, as Anthony asked. The code holds no app names, people, addresses or
library details; anything app-specific stays in the app's own layer.
