---
name: mafia-zero-build-workflow
description: "Use for change work in Hrodic's Mafia 2D (vanilla ES-module, zero-build game): classify the change type, align docs/CAPABILITIES and the Field Manual, then apply strangler module extraction, behavior-preserving dedup, PowerShell line surgery, golden tests and GitHub Pages constraints."
---

# Zero-build workflow

Read `AGENTS.md` first: owner rules, change types and verification loop. This skill is the
working procedure for refactors, features and fixes.

## Classify first

- `refactor`: behavior frozen. Existing tests, golden hashes and config stay equal; a
  changed expected value means generation or behavior broke.
- `feat`/`fix`: behavior changes. Add tests and docs/Field Manual, and check the whole
  interaction chain.
- Preparatory extraction inside a feature branch is still a behavior-preserving commit.
- "Behavior" includes DOM ids, event payloads, snapshot shape and the net protocol.

## Before editing

1. Read `ARCHITECTURE.md` (layers) and `PLAN.md` > Status (current phase).
2. Run `git status` and `git branch --show-current`; work on a branch, never `master`.
3. Baseline: `tools/check.ps1` and `tests/tests.html` must be green.
4. Behavior-preserving work: write a characterization test first. Worldgen is locked by
   `tests/world-golden.test.js`; hashes must stay equal unless the change is intentional.

## Strangler rules

- Move code intact first, then extract one cohesive subsystem per step.
- Dependency direction: `config -> core -> world -> sim/render/audio/net -> ui -> main`.
- `sim/` never imports `ui/`, `render/`, `audio/`, `net/`; it emits events and never
  touches presentation.
- Events are discrete cross-layer facts only. Never emit per frame or per NPC per frame,
  never route state/replication through them, and keep subscribers cheap. Continuous
  visuals read `state`. The full rules and performance budget are in `EVENTS.md`.
- Shared mutable state lives on the single `state` object (`core/state.js`). Importers read
  `state.x` for reassigned primitives; exported `let` bindings cannot be reassigned.
- Keep gameplay numbers unchanged unless the task is a balance change.
- One subsystem per commit-sized step; the game must stay playable after each.
- `tools/check.ps1` enforces a layering ratchet: `sim/` cannot import `render/`, `audio/`,
  `ui/` or `net/`. The debt allowlist is empty; keep `sim/` headless.
- Migrating a system to events: emit facts in `sim/`, add handlers in
  `render/combatFx.js`-style modules, wire them in `main.js`, and delete the old direct
  calls/legacy hooks in the same step. Test the emitted payloads.

## Scripted extraction

Assert source lines, write UTF-8 without BOM, and remove ranges bottom-up. Full pattern,
bulk-rename hazards and ESM-cycle rules: `references/powershell-extraction.md`.
Testing harness details (fixtures, singleton state, audio, characterization tests):
`references/testing-harness.md`.

## Release artifact

GitHub Pages publishes `docs/`, not the repo root. After changing `src/`, `index.html` or
`styles.css`, run:

```powershell
powershell -ExecutionPolicy Bypass -File tools/build-pages.ps1
```

It minifies each module into `docs/src/` with a local `tools/esbuild.exe` (ignored by git)
without bundling, then copies `index.html`, `styles.css` and `.nojekyll`. Tests are never
copied. Do not hand-edit `docs/`; rebuild it and smoke `http://localhost:8123/docs/`.

## Documentation and Field Manual

Docs ship with the change. Before reporting:

1. Pick the owning document from `AGENTS.md` > Documentation maintenance and update it in
   the same step. Authority wins: if a doc disagrees with code/config, fix the doc.
2. Player-visible change: add or update the `CAPABILITIES.md` row and the Field Manual
   summary; README only needs the high-level/run/control change.
3. Internal change: update `ARCHITECTURE.md`, `PERFORMANCE.md` or test docs only when the
   change makes them wrong.
4. Field Manual lives in `index.html` (`#setup-panel-manual`): player language, short
   bullets, practical numbers, no module/config/event names. Copy decision-relevant values
   from `BALANCE.md`; never paste balance tables. Prepend one changelog entry (date,
   `MAJOR.MINOR`, one sentence) and drop the oldest to keep 10.
5. `index.html` changes need `tools/build-pages.ps1` and a `/docs/` smoke; keep manual ids
   stable or update the test fixtures. Docs-only edits do not bump `GAME_VERSION`.

## Behavioral verification

Green tests prove modules, not a playable interaction. After each step:

1. Clear the console delta: fix the first new error before continuing. Compare against the
   error set you had before the change; silence alone is not "unchanged".
2. Walk the whole chain, not the first visible hop: cause -> intermediate state -> outcome.
   Slash -> target HP drops -> death -> decal + kill count; molotov -> bottle count drops ->
   puddle spawns -> burn ticks through armor -> puddle expires; recruit -> cost deducted ->
   unit spawns at a Safehouse; capture -> progress clears when the capturer leaves -> the
   block changes hands and income follows.
3. Change one variable per attempt when tuning (distance, timing, frames) and reload or
   rematch with the same seed between scenarios. Do not validate two features in one dirty
   session; `match:initialized` is the reset for effects, HUD, labels and menus.
4. Prefer the existing deterministic paths: drive `update(SIM_DT)` in a test or
   `tests/long-sim.html`, and dump `state` from devtools. Do not ship `window.advanceTime` or
   `window.render_game_to_text`; a temporary hook belongs in the test harness, not `src/`.
5. Screenshots are the source of truth for visuals: capture the canvas, HUD and banners
   before/after and inspect them. A unit test cannot see a missing puddle or a clipped HUD.

## Verify and report

Run the `AGENTS.md` loop: static check -> type check -> tests -> game smoke -> MP check when
`sim/`/`net/`/state changed, plus the behavioral pass above. Report files + results; do not
commit. The type checker is a downloaded, git-ignored native `tsc.exe`; no npm or build step
is added.
