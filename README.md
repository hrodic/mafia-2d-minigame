# Hrodic's Mafia 2D

A top-down 2D mafia turf-war game. Play a syndicate Boss in a procedurally generated
city: capture neighborhoods, earn hourly income, auto-recruit a crew, and eliminate
every rival Boss. Play solo against AI syndicates or host/join a **2–4 player P2P
multiplayer** match where each human controls a rival family.

**Zero-build static game** — plain HTML/CSS/JavaScript, native ES modules, no npm, no
bundler, no server. The GitHub Pages artifact in `docs/` is produced by minifying each
source module with esbuild (no bundling).

**Current version:** `0.23.0` — playable, in active development.

The painted 2.5D city has brick storefronts, vintage cars and a waterfront lit by
streetlamps. Each syndicate has its own characters, with coats in your chosen team
color. To start beside the river and the raised avenue, enter world seed `19819`
in Single Player with the default map settings.

![American Mafia crew on the waterfront at dusk, with the river to the left and the raised avenue above](tests/screenshots/waterfront-0.21.0.webp)

See [Documentation](#documentation) for the capability index, balance reference, AI tactics,
architecture, release plan and contribution rules.

## Learn to play

Open **Field Manual → Watch tutorial** for a chaptered English video, or **I'm new** to practice. The play icon next to session info reopens the video. Solo play pauses while you watch. Multiplayer continues. The video ships with the game and loads only when opened.

## Controls

| Input | Action |
|---|---|
| WASD / Arrows | Move boss; strafing and backpedaling are 25% slower |
| Mouse | Aim/facing; movement never changes facing |
| Left-click street | Attack with the active weapon (knife slash / gun shot) |
| Right-click street / minimap | Move to waypoint (A* pathfinding) |
| Shift or hold Sprint button | Sprint (boss only) |
| LMB / Space or weapon button | Attack with the active weapon; hold LMB with the MP9 for automatic fire |
| E | Cycle knife → Glock 19 → MP9 → Molotov → knife (owned weapons only) |
| C (on owned turf) | Build a Safehouse (2× turf income, 3 ticks, 15%/tick upkeep) |
| B or Buy button | Open the shop at your Safehouse, Armory or Precinct (1 Glock 19 · 2 MP9 · 3 ammo · 4 Molotov · 5 armor) |
| 1 / 2 / 3 / 4 / 5 (shop open) | Buy Glock 19 / MP9 / 20 rounds for the active gun / one molotov bottle / armor |
| G (global orders) | Global stance: 1 Defend · 2 Expand (default Expand) |
| L (local orders) | Local order: 1 Guard · 2 Attack (default Attack) |
| Q or B → 5 | Quick-buy kevlar armor |
| T or B → 3 | Quick-buy 20 rounds of 9mm ammo for the active gun (best owned gun with the knife out) |
| Y or B → 4 | Quick-buy one molotov bottle |
| M or radar button | Expand / collapse the City Radar |
| Crew Management panel | Recruit toggles/caps, Treasury / Income / Expenses summary |
| Single-player setup | Boss name defaults to `Player`; label reads `Boss <Name> (Syndicate)` |
| Spectator match | Single-player setup → **Spectate an AI-only match**; all 2–4 factions run AI and WASD/arrows pan the camera |
| Utility buttons | Music, SFX, Tip me (Ko-fi), New Game |

## Multiplayer

Start a match and choose **Host** to create a room, then share the short code or link. **Join**
with that code on another machine or tab; 2–4 human seats are available and empty seats can be
closed as AI. The host simulates the match and guests stream input/commands, interpolating
snapshots; a disconnected guest's seat is taken over by AI. Cross-machine play uses Trystero
signaling over the web, while same-origin tabs use the local bus. Both peers must run the same
`GAME_VERSION`.

## Run locally

Any static file server works. From the repo root:

```sh
powershell -ExecutionPolicy Bypass -File tools/serve.ps1 -Port 8123
# or use the VS Code Live Server extension, or any static server you already have
```

Open `http://localhost:8123/`. ES modules do not load from `file://`, so a server is required.

### Combat sound

Combat audio uses one fixed sound set: local samples for knife hits/misses, Glock 19 shots, ricochets, Molotov ignition and faction-elimination cues; MP9, Molotov throws and deaths stay synthesized. Rain fades in and out with the weather. The HUD SFX toggle controls rain and combat independently of music.

While the dev server is running, open `http://localhost:8123/tools/audio-explorer.html` for a manual sound explorer that loops each kept combat sound. It is a development tool and is not copied into the Pages artifact.

### Music

Put soundtrack files (`.mp3`, `.ogg`, `.wav`, `.m4a`, `.flac`) in
`docs/assets/music/`. This is the single static asset location: the Pages build
preserves `docs/assets/` and replaces only generated HTML/CSS/JS. `tools/sync-music.ps1`
scans that folder and writes `playlist.json` in natural filename order; both
`tools/serve.ps1` and `tools/build-pages.ps1` run it automatically. Music is OFF by
default; turning it ON plays the playlist in order and loops it until turned OFF.

### Build the Pages artifact

GitHub Pages publishes only `/docs`. Source modules stay in `src/`; the root docs and tests
are not served by the site.

```powershell
powershell -ExecutionPolicy Bypass -File tools/build-pages.ps1
```

The script:

- downloads a local `tools/esbuild.exe` and `tools/tailwindcss.exe` if missing (ignored by git),
- minifies each `src/**/*.js` into `docs/src/` without bundling,
- compiles Tailwind from the markup and JS class strings into a static
  `docs/assets/vendor/tailwind.css` (no browser JIT, no CDN),
- copies `index.html`, `styles.css` and `.nojekyll` into `docs/`,
- regenerates `docs/assets/music/playlist.json` and preserves `docs/assets/` in place,
- does not copy tests or test pages.

Commit `docs/` after rebuilding. **Never hand-edit `docs/`** — it is pure generated output.
GitHub Pages settings: Deploy from a branch, then your published branch, folder `/docs`.
Rebuild and commit `docs/` whenever source changes.

Nothing in the game is fetched from a CDN any more: Tailwind is compiled at build time and
the Trystero 0.27 signaling bundles are vendored under `src/vendor/`
(`tools/vendor-assets.ps1` refreshes both). Single-player and same-origin multi-tab play
work with no network; cross-machine multiplayer still needs internet for the public Nostr
relays, which only carry signaling.

### Windows executable (itch.io)

`tools/package-windows.ps1` wraps the **exact `/docs` artifact** in one executable. It is not
a port: the payload is staged from `docs/` byte-for-byte and embedded, then served over
`http://127.0.0.1:8123/`, because ES modules and the WebRTC secure context need an http
origin, not `file://`.

```powershell
powershell -ExecutionPolicy Bypass -File tools/package-windows.ps1          # package current docs/
powershell -ExecutionPolicy Bypass -File tools/package-windows.ps1 -Build   # rebuild docs/ first
```

Output: `dist/Mafia2D-<GAME_VERSION>-win64.exe` (~30 MB), ignored by git. The version is
read from `src/config/version.js` and stamped into the filename, `--version`, and the
`/_build.json` endpoint, so every release is identifiable. The first run downloads a portable
Go toolchain into `tools/go/` (ignored): nothing is installed system-wide and no MSI, npm or
admin rights are involved.

- Serves only the embedded payload, on `127.0.0.1` only; no repository or filesystem access.
- Opens an Edge/Chrome app window (1680×940). `-browser default` uses your default browser,
  `-browser none` skips launching, `-port 9000` picks another port (it walks to the next free
  one and reports the URL).
- Serves Range requests, so soundtrack seeking streams instead of re-downloading, and
  revalidates against the build stamp so a newer exe never mixes with cached modules.
- Keep its console window open while playing; closing it stops the server.

Because the payload is the Pages artifact, the exe inherits its behaviour: styling and
signaling code are embedded, so single-player and same-machine multi-tab play work with no
network at all. Cross-machine multiplayer still needs internet for the Nostr relays.

For itch.io, zip the executable (`Mafia2D-<version>-win64.exe`) — itch expects a zip, not an
installer, and a zip needs no admin rights to run.

### Release from a tag

This repository tags releases with the bare version (`0.18.0`, `0.17.0`, …). Push such a tag
and `.github/workflows/release.yml` does the whole build on a Windows runner:

1. fails unless the tag equals `GAME_VERSION` in `src/config/version.js` (a `v` prefix is also
   accepted),
2. runs `tools/check.ps1`,
3. runs `tools/package-windows.ps1 -Build -Zip` (its own portable Go, esbuild and Tailwind are
   cached between runs; nothing is installed on the runner),
4. attaches `Mafia2D-<version>-win64.zip` and the bare `.exe` to the GitHub release, with the
   zip holding the executable and a `README.txt` at its root.

A tag that already exists will not re-run the workflow, so use **Actions → Release → Run
workflow** and pass that tag (for example `0.18.0`) to build it. Re-runs replace the attached
assets instead of failing.

The asset URL is stable per tag, which is what an itch.io external file link needs:

```
https://github.com/hrodic/mafia-2d-minigame/releases/download/0.18.0/Mafia2D-0.18.0-win64.zip
```

Locally the same archive is `tools/package-windows.ps1 -Build -Zip` →
`dist/Mafia2D-<version>-win64.zip`. itch.io's creator guidelines prefer direct uploads to
external links, so either upload that zip by hand or point the external file at the release
asset; the zip keeps one file at its root, so the page shows a single download.

## Tests

Zero-dependency browser test suite:

```
http://localhost:8123/tests/tests.html
```

All tests must pass (`PASS` in the page title); golden world-generation hashes guard the
seeded maps. Static sanity check (imports resolve, every suite is registered, no duplicate
DOM ids):

```sh
powershell -ExecutionPolicy Bypass -File tools/check.ps1
powershell -ExecutionPolicy Bypass -File tools/typecheck.ps1
```

The full static gate is:

1. `tools/check.ps1` — source health and generated `docs/` shape.
2. `tools/typecheck.ps1` — native TypeScript compiler against `jsconfig.json`.
3. `tests/tests.html` — runtime tests (`PASS`).
4. `tools/build-pages.ps1` + `/docs/` smoke when source or shell files change.
5. `tests/mp-harness.html` when `sim/`, `net/` or shared state changes.

`tools/typecheck.ps1` downloads the native TypeScript compiler into the ignored
`tools/typescript/` directory on first use, then checks the `jsconfig.json` program. No npm
install or TypeScript build step is added.

Manual checklist: `tests/SMOKE.md`. Deterministic two-tab multiplayer testing (local bus,
no external relays): `tests/mp-harness.html`.

Longer standalone check (not part of the PASS suite): `tests/long-sim.html` runs 120
simulated seconds with a patrolling, auto-shopping player (Glock, ammo, Kevlar, MP9 after
90s, molotov bottles from spare cash). The setup is selectable: grid size, economy tick,
income tier and faction count. Default is **Turbo 10×10**; **Big Turbo 25×25** is the large
stress preset. It reports world/faction/boss sanity and optional perf counters. **Run it at
least once before pushing every MINOR version bump** and confirm `PASS`.

## Tech

- Vanilla JavaScript ES modules, Canvas 2D rendering, Tailwind CSS compiled to a static
  stylesheet at build time (vendored, no runtime CDN).
- Web Audio API synthesis, seeded PRNG world generation, A* pathfinding.
- Multiplayer: vendored Trystero WebRTC signaling (`src/vendor/`, `nostr` with an `mqtt`
  fallback) + same-origin BroadcastChannel/localStorage bus; host simulates, guests stream
  input. Works offline for single-player and same-origin tabs; relays need internet.
- Page-view analytics: GoatCounter, loaded asynchronously and non-blocking.

## Tuning

Gameplay and feel tuning is split by concern:

- **`src/config/balance.js`** — `RANK_STATS` (HP, armor, damage, AI/human speed, radius,
  capture points per tick, cost/upkeep), `UNIT_CAPS`, `SLASH`
  (`humanBoss`/`aiBoss`/`aiMelee`/`aiMeleeByRank`), `PISTOL`/`MP9` (damage, knockback,
  magazine/reload, accuracy bands), `MOLOTOV` (bottle cap/cost, throw range, fire radius,
  duration, damage, burn, rain multipliers, AI thresholds), `ENVIRONMENT_ACCURACY`,
  `RANGED_AGGRO_STEALTH`,
  `POLICE_TUNING`, `CREW_CORRUPTION_MAX_PERCENT`, `TURF_ADMIN_MAX_PERCENT` and
  `INCOME_TIERS`.
- **`src/config/constants.js`** — world/map defaults, sprint tuning, pistol range, hit-flash
  duration, fixed simulation step and catch-up limits.
- **`src/config/organizations.js`** — syndicate names, colors and rank labels.

Presentation feel and AI decision logic stay in their own modules. Balance tables are locked
by `tests/balance.test.js`; update its expected values in the same change when tuning is
intentional.

## Seeds

Every new match has a **world seed** (1–2147483647; `0` is also accepted if typed):

- Single-player and the **host** choose the seed; a blank field generates a random one.
- Guests do **not** choose: they receive the host's seed and build the same city.
- Click the header seed badge (or the setup **Copy** button) to copy the current seed.
- Reuse it to replay the same map; the **Random** button fills a new one.

## Versioning

SemVer (`MAJOR.MINOR.PATCH`) starting at `0.1.0`. The single source is
`src/config/version.js`; the title, HUD/modal labels and multiplayer handshake read it.
Every commit-sized step bumps the version: **PATCH** for fixes/refactors/perf/tests,
**MINOR** for new user-visible capabilities. Docs-only edits do not bump it. `1.0.0` will be
the first stable release.
Multiplayer requires both peers to run the same version.

## Documentation

- [CAPABILITIES.md](CAPABILITIES.md) — shipped capabilities with stable IDs.
- [ARCHITECTURE.md](ARCHITECTURE.md) — layers, modules, data flow, netcode, testing.
- [BALANCE.md](BALANCE.md) — current tuning reference for every gameplay number.
- [TACTICS.md](TACTICS.md) — current AI operational stance, directives and rules of engagement.
- [EVENTS.md](EVENTS.md) — implemented event-bus contract (catalog + subscribers).
- [PERFORMANCE.md](PERFORMANCE.md) — benchmark protocol and optimization log.
- [PLAN.md](PLAN.md) — phased development plan and current status.
- [AGENTS.md](AGENTS.md) — workflow contract for AI/human contributors.
- [tests/SMOKE.md](tests/SMOKE.md) — manual smoke checklist.
- `.opencode/skills/` — task skills auto-discovered by OpenCode (zero-build workflow,
  multiplayer debug, UI design).

## Contributing

Read `AGENTS.md` for branch prefixes, change types, documentation ownership and the
verification loop. Do not edit `master`; keep changes on a type-prefixed branch and run
`tools/check.ps1`, `tools/typecheck.ps1` and `tests/tests.html` before proposing a change.
Player-visible changes also update the owning doc, `CAPABILITIES.md` and the in-game Field
Manual. Docs-only edits do not bump `GAME_VERSION`.

## Support

The in-game **☕ Tip me** button in the top bar opens the Ko-fi popup. If the widget is
unavailable it falls back to [ko-fi.com/hrodic](https://ko-fi.com/hrodic).

