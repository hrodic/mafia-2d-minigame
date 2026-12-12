# AGENTS.md

Rules for AI/human contributors. One source of truth per topic:

- `README.md` — what the game is, controls, run/deploy.
- `CAPABILITIES.md` — shipped player-facing capabilities with stable IDs.
- Field Manual (`index.html`) — player-facing summary; mirrors `BALANCE.md`/`CAPABILITIES.md`, never the authority.
- `ARCHITECTURE.md` — layers, modules, data flow, invariants.
- `BALANCE.md` — tuning numbers and their executable-source map.
- `TACTICS.md` — current AI operational stance, directives and rules of engagement.
- `PLAN.md` — phase status and future ideas. **Current: `0.17.0` Molotov cocktail + audio realism: thrown fire, bottle economy, AI throws/avoidance, MP fire sync, stereo panning, urban reverb, distinct Glock/MP9 reports, formant screams/groans and crackle textures.**
- `PERFORMANCE.md` — benchmark protocol, medians and before/after optimization log.
- `EVENTS.md` — event-bus contract (implemented).
- `tests/SMOKE.md` — manual smoke checklist.
- `.opencode/skills/` — task skills (zero-build workflow, multiplayer debug, UI design).

Precedence: explicit user instruction > this file > other docs. Never invent a path,
command, number or test result; read the file or run the check.

## Hard rules

1. Work on a type-prefixed branch (`feat/...`, `fix/...`, `refactor/...`, `perf/...`,
   `test/...` or `docs/...`). NEVER edit `master` directly.
2. NEVER commit or push unless the owner explicitly asks. Leave changes in the working tree.
3. Pause after each phase/checkpoint so the owner can validate before the next step.
4. Every change MUST leave the game playable, GitHub Pages-deployable, and tests green.
   If a step cannot, split it.
5. The source stays zero-build: no npm install, bundler or asset pipeline in `src/`.
   Native ES modules with relative `.js` imports; third-party runtime code is vendored
   (`src/vendor/` for Trystero, a compiled Tailwind stylesheet), never fetched from a CDN.
   `docs/` is a generated GitHub Pages artifact produced by `tools/build-pages.ps1`, which
   runs a local esbuild binary to minify each module **without bundling**. Never hand-edit
   `docs/`; rebuild it from `src/`.
6. Build tooling is portable and git-ignored, never installed. Every compiler, minifier,
   runtime or packager (esbuild, TypeScript, Go) is a standalone binary or zip unpacked
   into `tools/` and excluded from git; caches and outputs stay inside the repository
   (`tools/.gocache`, `tools/.gomodcache`, `tools/.gopath`, `tools/windows/payload`,
   `dist/`). No MSI, no PATH entry, no admin rights, no npm, no system-wide runtime may be
   required to build, test, package or run the game on a fresh Windows machine.

## Change types

Name each branch and commit by its net effect. A feature branch may still contain
behavior-preserving `refactor:` commits; do not mix hats in one commit.

| Type | Behavior | Required proof | Version |
|---|---|---|---|
| `refactor` | unchanged | same tests pass, golden hashes equal, no new config fields | PATCH |
| `feat` | new capability | new tests + `CAPABILITIES.md` row + Field Manual/README, full interaction chain checked | MINOR |
| `fix` | corrected to intended | regression test + the manual chain; Field Manual when player-visible | PATCH |
| `perf` | unchanged, faster | before/after medians in `PERFORMANCE.md` | PATCH |
| `test` | coverage only | suite `PASS` | PATCH |
| `docs` | no runtime change | static gate | none |
| balance | intentional number change | updated tests + `BALANCE.md`; Field Manual when player-visible | PATCH, or MINOR if user-visible |

"Observable behavior" includes DOM ids, event payloads, snapshot fields and the net
protocol: renaming or reshaping them is a feature or fix, not a refactor.

## Documentation maintenance

Docs are part of the change. Update the owning document in the same commit-sized step; do not
duplicate numbers between documents.

| Document | Audience | Update when it owns | Authority for |
|---|---|---|---|
| `README.md` | players, visitors | status, controls, run/deploy or high-level overview changes | entry point |
| `CAPABILITIES.md` | players, contributors | a player-reachable capability is added, changed or removed | capability index + stable IDs |
| Field Manual (`index.html`) | players | a player-visible mechanic, control, cost or release note changes | summary only |
| `ARCHITECTURE.md` | contributors | module boundaries, layers, data flow or net protocol change | structure |
| `BALANCE.md` | contributors | intentional tuning changes | numbers |
| `TACTICS.md` | contributors | AI stance, directives or rules of engagement change | AI intent |
| `EVENTS.md` | contributors | event type, payload or subscriber map changes | event contract |
| `PERFORMANCE.md` | contributors | a measured optimization or budget change | measurements |
| `PLAN.md` | owner | phase status, roadmap or future ideas change | roadmap/history |
| `tests/SMOKE.md` | testers | a new manual check or smoke path | manual QA |

- **Authority wins over copy.** If a doc disagrees with code or config, fix the doc. Never
  invent a number in README or the Field Manual; read `BALANCE.md`/config first.
- **Player-visible change** (`feat`, user-visible `fix`, balance): update the owning doc,
  add or change the `CAPABILITIES.md` row, and update the Field Manual summary plus one
  changelog entry. README only needs the high-level/run/control change.
- **Internal change** (`refactor`, `perf`, `test`): touch `ARCHITECTURE.md`,
  `PERFORMANCE.md` or test docs only when the change makes them wrong.
- Docs-only edits do not bump `GAME_VERSION`.

### Field Manual (`index.html`)

The Field Manual is the in-game, player-facing summary inside `#setup-panel-manual`. It is
not a second balance sheet.

- Update it when a player can see the difference: controls, costs, timings, weapon behavior,
  new/removed systems, victory/ending rules.
- Keep it summarized and scannable: player language, short bullets, practical numbers; no
  module names, config keys, event names or full balance tables. Reuse the `manual-*`
  classes and keep ids stable.
- Copy only decision-relevant values from `BALANCE.md`/config; the authoritative numbers
  stay there.
- Changelog: prepend one entry per notable release (date, `MAJOR.MINOR`, one player-facing
  sentence) and drop the oldest so the list stays at 10.
- `index.html` changes need `tools/build-pages.ps1` and a `/docs/` smoke; tests may read
  manual ids, so update fixtures with any id change.

## Generated Pages artifact (`docs/`)

`docs/` is **pure output** of `tools/build-pages.ps1` (esbuild minify, no bundling), except
for `docs/assets/`, which is the single preserved static-asset area. Never hand-edit
generated HTML/CSS/JS under `docs/`; never put tests there; never use it for debugging.
Change `index.html`, `styles.css` or `src/`, run the build script, and commit the regenerated
`docs/` directory. If the artifact is wrong, fix the source or build script and rebuild; do
not patch generated files. Soundtrack files live in `docs/assets/music/` and survive rebuilds.

## Static validation tooling

Run these before every commit:

1. `tools/check.ps1` — imports, test registry, DOM ids, skill metadata, `docs/` shape and
   the `sim/` headless ratchet.
2. `tools/typecheck.ps1` — native TypeScript compiler against `jsconfig.json`
   (`// @ts-check` modules only).
3. `tests/tests.html` — browser test suite; title must be `PASS`.
4. `tools/build-pages.ps1` + `http://localhost:8123/docs/` — when `src/`, `index.html` or
   `styles.css` changed.
5. `tests/mp-harness.html` in two tabs — when `sim/`, `net/` or shared state changed.

## Versioning (SemVer)

`GAME_VERSION` in `src/config/version.js` is the single source (`MAJOR.MINOR.PATCH`).

- Every commit-sized step that changes source, tests, config or the shipped artifact bumps
  the version in the same commit.
- Do not bump for intermediate iterations within the same branch/commit-sized change. Bump
  once when the change is ready to commit/merge.
- Planning/status documentation-only edits (`PLAN.md`, `AGENTS.md`, `ARCHITECTURE.md`, README
  wording) do not bump the version.
- **MINOR** for a new user-visible capability; **PATCH** for fixes, refactors, tests,
  performance or internal changes (see Change types).
- Intentional balance tuning updates `tests/balance.test.js` expected values in the same
  commit.
- `1.0.0` is the first stable release; while `0.x`, breaking changes may still land in a
  MINOR.
- Peers must run the same `GAME_VERSION`: it gates the multiplayer handshake.
- **Before pushing a MINOR version bump**, run the standalone 120s headless simulation in
  `tests/long-sim.html` at least once and confirm `PASS`. Default is **Turbo 10×10**; use
  the **Big Turbo 25×25** preset for a larger stress run. It is recommended as the release
  sanity check for each MINOR bump.

## Commands (Windows/PowerShell; `python`/`node` not assumed)

| Task | Command / URL |
|---|---|
| Full static gate | `tools/check.ps1` + `tools/typecheck.ps1` + `tests/tests.html` |
| Static check | `powershell -ExecutionPolicy Bypass -File tools/check.ps1` → `OK: ...` |
| Type check | `powershell -ExecutionPolicy Bypass -File tools/typecheck.ps1` → `Type check OK` |
| Build Pages artifact | `powershell -ExecutionPolicy Bypass -File tools/build-pages.ps1` → `Built docs/: ...` (esbuild + Tailwind compile) |
| Refresh vendored deps | `powershell -ExecutionPolicy Bypass -File tools/vendor-assets.ps1 [-Force]` → `src/vendor/*.js` + licenses |
| Export Boss portraits | `powershell -ExecutionPolicy Bypass -File tools/normalize-portraits.ps1` → 320² PNGs in `docs/assets/portraits/` (masters in `assets-src/portraits/`; see `assets-src/README.md`) |
| Package Windows exe | `powershell -ExecutionPolicy Bypass -File tools/package-windows.ps1` (add `-Build` to rebuild `docs/` first, `-Zip` for the itch archive) → `dist/Mafia2D-<GAME_VERSION>-win64.exe` / `.zip` |
| Cut a release | tag `<GAME_VERSION>` and push it (existing tags: Actions → Release → Run workflow) → `.github/workflows/release.yml` builds and attaches the zip + exe |
| Dev server | `powershell -ExecutionPolicy Bypass -File tools/serve.ps1 -Port 8123` |
| Tests | `http://localhost:8123/tests/tests.html` → title `PASS` |
| Single-player smoke | `http://localhost:8123/` |
| Built artifact smoke | `http://localhost:8123/docs/` |
| Multiplayer smoke | `tests/mp-harness.html` in two tabs |
| 120s headless simulation | `http://localhost:8123/tests/long-sim.html` (grid/tick/income/factions selector) |
| Manual checklist | `tests/SMOKE.md` |

## Verification (after every change)

1. `tools/check.ps1` prints `OK: ...` (imports, runner manifest, DOM ids, skill
   frontmatter, generated `docs/` shape and the `sim/` layering ratchet).
2. `tools/typecheck.ps1` prints `Type check OK` (downloads the ignored native `tsc.exe`).
3. Tests page title is `PASS`; check the browser console, not just the summary.
4. Game loads over http, starts, moves, slashes/shoots; no console errors.
5. If `src/`, `index.html` or `styles.css` changed: run `tools/build-pages.ps1`, confirm
   `Built docs/`, smoke `http://localhost:8123/docs/`, and verify `docs/` contains no tests.
6. If `sim/`, `net/` or shared state changed: two-tab MP check (lobby, launch, guest
   movement/commands, snapshots).
7. Added a test file? Register it in `tests/runner.js`; the check script enforces this.
8. Golden test failed after a refactor? Generation broke. Fix the code; update
   `tests/world-golden.test.js` hashes only for an intentional generation change.
9. Player-visible change? Update the owning doc, the `CAPABILITIES.md` row, and the Field
   Manual summary/changelog; rebuild `docs/` when `index.html` changed.
10. Before pushing a MINOR version bump, run `tests/long-sim.html` (120s headless; default
    Turbo 10×10, optional Big Turbo 25×25) once and confirm `PASS` alongside the normal gates.
11. If `tools/windows/` or `tools/package-windows.ps1` changed: run the packaging script,
    confirm its payload line shows the expected `docs/` file count, then smoke the exe with
    `<exe> -browser none` (`/`, a module, an mp3 Range request and `/_build.json`).

## Where to change what

| Task | Files |
|---|---|
| Player-facing overview / controls / run | `README.md` |
| Shipped capability index | `CAPABILITIES.md` |
| Field Manual player copy + changelog | `index.html` (`#setup-panel-manual`) |
| Tuning reference | `BALANCE.md` |
| Event contract | `EVENTS.md` |
| Release status / future work | `PLAN.md` |
| Manual smoke checklist | `tests/SMOKE.md` |
| Unit stats / costs / caps | `src/config/balance.js`, `src/sim/units.js` |
| Balance tuning (weapons / accuracy / ranks) | `src/config/balance.js` |
| Organizations / faction colors / police meta | `src/config/organizations.js` |
| Player-count slot mapping | `src/config/organizations.js` (`getActiveFactionSlots`) |
| Worldgen / props / collision | `src/world/chunk.js`, `src/world/city.js`, `src/world/geometry.js` |
| AI behavior | `src/sim/ai.js` |
| Ranged aggro stealth (night/rain) | `src/sim/ai.js`, `src/config/balance.js`, `src/core/weather.js` |
| AI operational stance / directives | `TACTICS.md`, `src/sim/ai.js`, `src/config/balance.js` |
| Police heat / raids / cop objective | `src/sim/police.js`, `src/config/balance.js`, `src/core/state.js`, `src/ui/hud.js` |
| Global / local orders | `src/sim/tactics.js`, `src/config/tactics.js`, `src/ui/actionBar.js`, `src/ui/input.js` |
| Combat / weapons / armor | `src/sim/combat.js` |
| Molotov / fire zones / burn | `src/sim/fire.js`, `src/config/balance.js` (`MOLOTOV`), `src/render/fireFx.js` |
| Combat presentation (effects / SFX) | `src/render/combatFx.js`, `src/audio/combatSfx.js` |
| Capture / victory / defeat | `src/sim/territory.js` |
| Territory presentation (turf text / banners / SFX) | `src/render/territoryFx.js`, `src/main.js` |
| Economy / recruitment tick | `src/sim/economy.js`, `src/sim/units.js` |
| Recruitment feedback (floating text) | `src/render/recruitFx.js` |
| Remote-human boss / waypoints | `src/sim/movement.js` |
| HUD | `src/ui/hud.js` |
| Combat action bar / cooldowns | `src/ui/actionBar.js` |
| Setup modal / banners / toasts | `src/ui/menus.js` |
| Keyboard / mouse / HUD buttons | `src/ui/input.js` |
| Local/remote commands | `src/sim/commands.js`, `src/ui/commandBridge.js` |
| Snapshots / lobby / transport | `src/net/*` (`mpNet.js` composition facade) |
| Hidden-host fallback | `src/core/hiddenSim.js`, `src/main.js` |
| World seed (generate / parse / UI) | `src/core/rng.js`, `src/ui/menus.js`, `src/sim/match.js`, `src/net/mpNet.js` |
| Rendering / minimap / effects | `src/render/*` |
| Radar layout math | `src/render/minimapLayout.js` |
| Audio | `src/audio/*` |
| Soundtrack / music playlist | `docs/assets/music/`, `src/audio/engine.js`, `tools/sync-music.ps1` |
| Wiring / hooks / loop | `src/main.js`, `src/ui/hudCadence.js` |
| Match setup reset (effects / UI / labels / HUD) | `src/main.js` (`match:initialized` subscribers) |
| Event bus / presentation events | `src/core/events.js`, `EVENTS.md` |
| GitHub Pages artifact | `docs/` — generated by `tools/build-pages.ps1`; never hand-edit |
| Vendored runtime deps (Trystero, Tailwind CLI/licenses) | `src/vendor/`, `tools/vendor-assets.ps1`, `tailwind.config.js`, `tailwind.input.css` |
| Tailwind utilities / runtime styling | `tailwind.config.js`, `index.html` classes, `src/ui/*.js` class strings |
| Windows executable (embedded `docs/` + loopback server) | `tools/windows/main.go`, `tools/package-windows.ps1` |
| Release automation (tag → zip → GitHub release) | `.github/workflows/release.yml` |
| Portable toolchains / ignored build output | `tools/` (`go/`, `.gocache/`, `windows/payload/`), `dist/` |

## Invariants

- `sim/` is headless: never import `ui/`, `render/`, `audio/` or `net/`; never touch the
  DOM. Emit facts and let subscribers in `main.js` handle presentation; there are no runtime
  hooks. `tools/check.ps1` enforces this ratchet and currently reports `sim headless`; do not
  add new presentation imports to `sim/`.
- Events are discrete cross-layer facts: never emit per frame or per NPC per frame, and
  never route authoritative state or replication through events. Continuous visuals read
  `state`; snapshots stay authoritative. See `EVENTS.md`.
- Event subscribers are presentation-only: no gameplay mutation, no event cascades, no heavy
  work in the simulation frame.
- Host is authoritative. Guests never simulate; they stream input/commands and interpolate
  snapshots.
- Worldgen is deterministic from the seed and uses an explicit per-chunk PRNG; never
  reassign `Math.random` and never call `Math.random()` in `src/world/`.
- `state.net` is the bridge for `core/state.js` selectors; `main.js` sets it before UI init.
- Do not rebalance or change gameplay numbers during refactors unless asked.
- Keep `GAME_VERSION` in `src/config/version.js` as the single source; the title, HUD/modal
  labels and net handshake read it. Never hardcode it elsewhere.
- ESM cycles: never read an imported binding at module top level; pass parameters or use a
  bridge.
- Prefer extending existing helpers/config over inventing new abstractions.

## Pitfalls that cause real bugs

- Background tabs throttle rAF (~1 fps): keep the host tab visible, or use two windows.
- Bulk renames corrupt quoted DOM ids, object keys/shorthands and spreads; audit literals.
- Missing imports often surface only at runtime; always load the game, not just tests.
  `tools/check.ps1` catches unresolved imports and `canvas.*` without the canvas import,
  but also exercise the **guest** flow after extracting/refactoring `net/`.
- Guest stuck/pinned: keys clear on blur/visibilitychange and the host ignores peer input
  older than 500 ms. Keep both behaviors.
- Event subscriptions are global: wire once in `main.js`; keep unsubscribers for
  match-scoped handlers and call `clear()` on a full reset to avoid duplicate effects.
- Audio: cache noise buffers per `AudioContext` (a cross-context buffer breaks Chrome).

## Done

Static check OK, tests `PASS`, smoke clean, owning docs + `CAPABILITIES.md` row updated,
Field Manual updated for player-visible changes, version bumped per policy. Report changed
files and verification results. Do not commit.

