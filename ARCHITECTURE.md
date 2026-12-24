# Architecture

Hrodic's Mafia 2D is a zero-build static browser game. This document explains how the
code is organized, how the main systems interact, and where to add features safely. The
player-facing capability index with stable IDs is in `CAPABILITIES.md`.

## Hard constraints

- **Zero-build source, no npm install.** Development serves the repository root directly;
  GitHub Pages publishes the generated `docs/` artifact. Everything uses **native ES
  modules** with relative imports that include the `.js` extension. `tools/build-pages.ps1`
  minifies each module with a local esbuild binary (no bundling) and copies `index.html`,
  `styles.css` and `.nojekyll` into `docs/`, and compiles Tailwind into
  `docs/assets/vendor/tailwind.css`.
- Third-party code is vendored, not fetched at runtime: Tailwind is compiled at build time
  and the Trystero 0.27 signaling bundles ship in `src/vendor/`; `tools/vendor-assets.ps1`
  refreshes both. Single-player and same-origin multi-tab play work offline; cross-machine
  multiplayer still needs internet for the Nostr relays.
- The game must stay playable and the test suite green at every commit.

## Directory layout

```
index.html                 markup shell (HUD, canvases, modals, banners)
styles.css                 custom CSS theme layer (hand-written)
tailwind.config.js         Tailwind content scan (index.html + src/**/*.js)
tailwind.input.css         Tailwind entry, compiled at build time
docs/assets/vendor/        generated tailwind.css (static, no runtime JIT)
docs/assets/music/         preserved static soundtrack files + generated playlist.json
docs/assets/video/         preserved offline English tutorial MP4 (loaded on demand)
docs/assets/noir/          preserved WebP sheets for the city and characters
assets-src/noir/           PNG masters, excluded from the runtime payload
src/
  vendor/                  vendored Trystero 0.27 ESM bundles (no CDN at runtime)
  main.js                  thin composition root: net bridge, event wiring, loop, bootstrap
  config/
    constants.js           tile/chunk sizes, tick/sprint/pistol/MP9 tuning
    version.js             GAME_VERSION single source (title/labels/net handshake)
    enums.js               TileType, PropType, Faction, UnitRank
    balance.js             RANK_STATS, UNIT_CAPS, SLASH, PISTOL, MP9, income/cost + police tuning
    tactics.js             global stance / local order codes, aura radii, record factory
    organizations.js       8 organizations, FACTION_META (incl. Police), seat + skin palettes, slot helpers, ensureUniqueOrgs
    tutorial.js            tutorial step metadata, prompts, controls and target setup constants
  core/
    rng.js                 mulberry32, chunk seed hashing, explicit per-chunk RNG
    weather.js             pure day/night + rain schedule shared by sim and render
    state.js               `createGameState()` reset factory, shared `state`, selectors
    fixedStep.js           accumulator: fixed sim steps + catch-up guard
    hiddenSim.js           hidden-tab host simulation fallback (no rendering)
    events.js              synchronous, isolated event bus (sim -> presentation facts)
    spatial.js             chunk buckets for perception + 64 px collision grid for movement
    perf.js                optional zero-cost-when-disabled performance counters
    assetUrl.js            shared base-aware URLs for docs/assets files
  world/
    chunk.js               DistrictChunk: seeded 21×21 blocks, solid mask + car rect cache
    city.js                CityMap: chunk store, tile queries, collision, ring expansion
    landmarks.js           deterministic post-gen Armory/Precinct/Casino/Bank placement
    geometry.js            prop footprints (collision + raycast + drawing source)
    pathfinding.js         A* over tiles: LOS pre-check, binary heap, per-frame budget
  sim/                     headless gameplay logic (no DOM, no audio)
    match.js               initWorld: city/factions/economy/bosses for a new match
    tutorial.js            Learn by Playing sandbox, scripted targets and step validation
    simulation.js          update(dt): headless host/single-player fixed sim step
    ai.js                  NPC perception, attacks, patrol goals, A* steering, capture
    tactics.js             faction command facts: 250 ms boss danger/threat/focus/aura refresh
    movement.js            moveUnit/sprint, collision, remote-human boss, waypoint steering
    units.js               caps, spawning, recruitment, Safehouse spawn queues
    safehouse.js           buildable turf Safehouses, construction, upkeep, spawn gating
    combat.js              damage/armor, slashes, Glock/MP9 raycast, weapon purchases
    fire.js                molotov throw arc, fire puddles, burn ticks, AI escape points
    regen.js               friendly-turf HP regeneration; police regen on neutral turf
    territory.js           capture progress, elimination, victory
    economy.js             upkeep, income, heat decay, hourly tick and auto-recruitment
    police.js              police heat, safe-turf raid targeting and squad cooldowns
    commands.js            dispatchCommand: local + remote action entry point
  net/
    transport.js           vendored Trystero 0.27 loader + curated Nostr relays + local bus
    invite.js              short invite code formatting/parsing + fragment links
    protocol.js            message types, versioned envelope, snapshot encode/decode
    lobby.js               UI-agnostic seats, capacity and roster snapshots
    guest.js               guest join/lobby/snapshot/input controller
    host.js                host lobby/snapshot/input controller
    mpNet.js               composition root for host + guest multiplayer
  render/
    canvas.js              shared canvas/context references (guarded for tests)
    renderer.js            high-DPI canvas, culling, depth sort, layers, ground LRU cache
    art.js                 asynchronous image decoding for the painted city and crew sheets
    streets.js             ground patterns, curb geometry and material transitions
    world.js               building sprite cache, window lights and fallback drawings
    buildings.js           brick facades, roof planes, stone trim and cutaways
    props.js               trees, lamps, parked cars and street furniture
    lighting.js            reusable light pools and textured reflections
    figures.js             front and rear sprite frames, palette cache and cast shadows
    weather.js             day/night lamps, ambient tint, capped noir rain
    characters.js          characters + corpses with faction skin tones and cosmetic silhouettes
    effects.js             blood/decals/tracers/casings/sparks/floating text
    backdrop.js            subtle city pattern outside the playable chunks
    combatFx.js            event subscribers: combat facts -> visual effects
    fireFx.js              molotov bottle arc, fire ground/flames/embers, night glow, aim preview
    recruitFx.js           event subscriber: unit:recruited -> floating text
    territoryFx.js         event subscriber: chunk:captured -> turf text + radar
    minimap.js             cached radar layer + live dots/viewport
    minimapLayout.js       bounds/cell math shared by radar drawing + click mapping
    markerColor.js         boosted faction marker colours + neutral outline rules
    interpolation.js       guest-side position smoothing + animation timer decay
    presentation.js        guest frame step, local aim, camera/spectate, particles
  audio/
    engine.js              AudioContext/master gain, playlist music playback
    rain.js                weather-driven loop, lazy decoding and fades via SFX master
    combatSamples.js       local combat WAV cache, variants and preference
    sfx.js                 spatial routing and synthesized SFX: distance, stereo pan, reverb, formants, crackle
    combatSfx.js           event subscribers: combat facts -> SFX
  ui/
    hud.js                 primary status, crew management, leaderboard
    lobbyUI.js             host/guest lobby renderers (safe DOM, no peer-name innerHTML)
    actionBar.js           bottom combat bar: readiness, cooldowns, costs
    hudCadence.js          presentation cadence (4 Hz HUD refresh) driven by main.js
    version.js             applies GAME_VERSION to title + HUD/modal labels
    tutorial.js            coach card, key/button highlights, arrow and completion actions
    tutorialVideo.js       on-demand chaptered video dialog, solo pause and music suspend
    menus.js               setup modal tabs, crew limits, lobby buttons, toast, map-size controls
    input.js               keyboard/mouse/minimap + HUD action bindings
    commandBridge.js       input boundary: guests stream, host/single dispatch
    support.js             top-bar Tip me -> Ko-fi popup (fallback link)
    factionArt.js          Boss portrait URLs, seat-ring tiles and the inline bust fallback
tests/
  tests.html               zero-dependency test runner page
  harness.js               test/assert helpers + results UI
  *.test.js                suites (config, state, world, sim, render, UI, net-adjacent)
  simulation-integration.test.js  real-map fixed-step integration suites
  mp-harness.html          iframe harness that forces the same-origin local bus
  long-sim.html            standalone 120s headless simulation (configurable setup)
  SMOKE.md                 manual smoke checklist (per commit / per phase)
docs/                      generated GitHub Pages artifact (never hand-edit)
tools/
  serve.ps1                dependency-free PowerShell static server for local dev
  check.ps1                static health check (imports, test registry, duplicate ids)
  typecheck.ps1            native tsc.exe check via jsconfig.json; compiler is ignored
  build-pages.ps1          minify src -> docs with esbuild (no bundling); binary is ignored
.editorconfig              editor whitespace/line-ending rules
jsconfig.json              editor type-check config (checkJs opt-in via // @ts-check)
.nojekyll                  GitHub Pages: serve files untouched
EVENTS.md                  event-bus contract (implemented)
ARCHITECTURE.md            this document
AGENTS.md                  contributor workflow contract
.opencode/skills/          task skills: SKILL.md + references/ (OpenCode discovery)
PLAN.md                    phased refactor plan and status
```

## Layering and dependency direction

```
config → core → world → sim / render / audio / net → ui → main
```

- `sim/` must never import `ui/`, `render/`, `audio/` or `net/`, and must not touch the
  DOM. It mutates `state` and emits events; presentation subscribes in `main.js`.
- `render/` reads state and draws; it does not mutate gameplay state.
- `ui/` owns the DOM and translates input into state changes/commands.
- `net/` owns the multiplayer state machine and drives `sim/match`/`sim/simulation` on
  the host.
- `main.js` is the only place that wires all layers together.

ESM cycles are avoided. If one is unavoidable, cross-module references must only happen
inside functions called after module evaluation (never at top level).

## Composition root and lifecycle

`src/main.js`:

1. Creates the single `CityMap` instance (`state.world`).
2. Sets `state.net = mpNet` (the net bridge; see below).
3. Wires event subscribers and the HUD cadence (`ui/hudCadence.js`).
4. Starts the rAF loop when `state.gameStarted`: fixed `1/120` simulation steps through an
   accumulator (frame delta clamped to `0.25s`, max `8` catch-up steps), then one
   presentation pass (camera/particles) and one render with render dt. Guests skip fixed
   steps and run `updateGuest(renderDt)` once per frame. While the tutorial video dialog
   pauses a solo match (`videoPausesMatch()`), simulation and rendering wait and input keys
   are released; active multiplayer keeps running with a warning.
5. When the tab is hidden, `core/hiddenSim.js` runs host/single-player fixed steps from a
   timer without rendering; rAF resumes and the accumulator resets when visible. Guests
   never simulate. Browsers may still throttle background timers. The timer also skips
   solo matches paused by the tutorial video.
6. Boots UI/input (`applyVersionLabels`, `initMenus`, `initTutorialUI`,
   `initTutorialVideo`, `initInput`) and setup renderers.
7. Reads short invite codes from the URL fragment (`#code=...`) and legacy
   `?room=&secret=` links, then pre-fills the join panel.

### Net bridge

`core/state.js` selectors (`getLocalFaction`, `getLocalBoss`, `isLocalBossAlive`) read
`state.net`. This lets gameplay code work identically in single-player and multiplayer
without importing the net module (which would create a cycle).

### HUD cadence

`ui/hudCadence.js` owns the 4 Hz HUD refresh. `main.js` calls it once per frame after
`update(dt)` and before `render()`. The simulation no longer owns presentation cadence.

Combat, units, economy, territory, match and AI use events for discrete presentation;
`core/runtime.js` has been removed. `sim/simulation.js` is headless; guest smoothing, aim,
camera and particles live in `render/presentation.js`.

### Event bus (Phase 2)

`core/events.js` is a synchronous, isolated bus. `main.js` wires subscribers once; `sim/`
emits and never imports presentation layers. Combat, units, economy, territory and match are
migrated: visuals live in `render/combatFx.js`, `render/recruitFx.js`,
`render/territoryFx.js`; audio in `audio/combatSfx.js`; toasts/HUD/banners/net/match reset in
`main.js`. Benefits, tradeoffs, when to use/skip, and the full performance budget are in
`EVENTS.md`.

`tools/check.ps1` enforces this as a ratchet: `sim/` may not import `render/`, `audio/`,
`ui/` or `net/`. Phase 3 cleared the last allowlist; the check now reports `sim headless`.

The non-negotiable rule: **discrete facts only** — never per-frame or per-NPC-per-frame.
Continuous visuals (positions, HP bars, timers, interpolation) are read from `state` during
render. Events never carry authoritative state or replication; snapshots remain the source
of truth.

## State model

`core/state.js` owns one exported `state` object plus a `createGameState(config)`
factory that is the single source for a fresh match. `config` carries the setup values
(grid, tick, income tier, faction count, org roster, seed, auto-start) and the long-lived
`world`/`net` references. `initWorld` builds that config, copies the fresh values onto the
exported singleton with `Object.assign` — importers keep the same identity, and the
`CityMap`/net bridge survive — then regenerates chunks and spawns bosses.

The match state holds:

- world/entities: `world`, `npcs`, `floatingTexts`, `spatialBuckets`, `nextNpcId`
- factions/economy: `treasuries`, `factionAlive`, `factionKills`, `factionDeaths`,
  `factionKillHeat`, `policeRaids`
- local boss: `player` (unit identity fields `id`/`faction`/`rank`/`control`/`bodyRadius`),
  `camera`, `mouse`, `keys`
- match config: `activeFactions`, `selectedFactionOrgs`, `activeFactionCount`,
  `currentGridSize`, `tickDuration`, `currentIncomeTier`, `currentWorldSeed`
- recruitment: caps + per-faction preferences
- flags/timers: `gameStarted`, `gameOver`, `victoryShown`, `gameHour`, `tickTimer`,
  `hudUpdateTimer`, `minimapCacheTimer`, `isSpectating`, ...
- `net`: the multiplayer module (set by `main.js`)

The local player is a singleton (`state.player`) rather than an entry in `state.npcs`;
both share the same unit shape (`id`/`faction`/`rank`/`control`/`bodyRadius`). Systems that
need every combatant use the explicit `forEachUnit` view or `getUnitById`; NPC-only systems
keep using `state.npcs`, so crew/upkeep/recruitment counts cannot accidentally include the
player. `playerBoss` remains the single player channel on the wire.

`sim/match.js:initWorld` sets the world generation context, builds chunks, spawns rival
bosses and positions the camera. At the end it emits `match:initialized`
(`{ tickDuration, worldSeed }`); `main.js` subscribers reset effects, setup UI, recruit
labels, seed display and HUD.

**Spectator matches** (`initWorld(..., spectatorMode = true)`) keep the normal faction
roster but set `spectatorMode`/`isSpectating`, leave `state.player.alive` false, and spawn
the player-slot boss as a regular NPC. `getLocalBoss`/`isLocalBossAlive` resolve that AI
boss, economy/tactics/boss purchasing treat the slot as AI, `updatePresentation` pans the
camera instead of following, and `ui/commandBridge.js` refuses every command while
spectating. Elimination of the player-slot faction emits `faction:eliminated` (never
`match:defeat`) and the normal victory check names the surviving faction.

## World

- **DistrictChunk** (`world/chunk.js`) generates a 21×21 block with layout v2: a 15×15
  buildable interior holding one guaranteed 7–8 × 9–10 anchor, a 3-lot side strip and
  1–2 end lots, separated by 2–3-tile alleys. Each turf gets 4–6 building footprints,
  a mix of plazas, grass parks, dirt/sand construction lots and parking lots, and four
  facade/roof palettes. Every door sits on a
  reachable sidewalk or alley. Generation is
  deterministic from
  a world seed + chunk coordinates via an explicit `createMulberry32(hashChunkSeed(...))`
  stream (no global `Math.random` mutation), so host and guests build identical cities.
  Connected building
  tiles are grouped into footprints after generation. Each footprint
  gets one shared style and storey count, one south-face entrance and one continuous roof;
  floors are 2-7 (2 floors are rare, 3-6 dominate, no single-floor buildings). Chunks
  precompute a solid mask and static render lists.
- **CityMap** (`world/city.js`) stores chunks, answers tile queries
  (`worldToTile`, `isWalkable`, `isTileNavigable`), does radius collision
  (`canMoveTo`), snaps to nearest walkable points, and expands perimeter rings.
  Each `DistrictChunk` precomputes its static car collision rectangles; `canMoveTo`
  scans two tiles around a unit so a two-tile car rect is always found, and still falls
  back to `getPropFootprint` for synthetic/test chunks.
  `moveUnit` gathers the 3×3 neighbourhood once per step and reuses it for friendly
  push detection and both axis-collision checks. Facing is independent from movement:
  the player Boss faces the mouse, while AI units face their current target even while
  retreating or strafing. Movement uses a **±45° forward cone** at full speed; off-axis
  movement (strafing/backpedaling) is **75%** speed. Friendly NPCs use **half** the
  radius-sum separation, so they fit tighter alleys; human-controlled bosses keep
  full spacing. A moving AI first tries a diagonal/pure side-step around a friendly
  blocker, then pushes. Pushing may chain through up to 3 allies and rolls back
  atomically if any link is blocked. Human-controlled bosses can be pushed by allies
  but are heavier and move less per shove. Pushing does **not** reduce the mover's speed;
  bosses have 1.25 push mass and resist pushes from lighter ranks. A 2 Hz depenetration pass (max 1 px per unit) cleans any stale
  friendly overlaps. `spawnUnitInChunk` adds new units to the spatial bucket
  immediately so same-tick recruits cannot spawn on the same spot.
- **Pathfinding** (`world/pathfinding.js`) is A* over tiles with a per-frame exploration
  budget (`MAX_ASTAR_PER_FRAME`). A fast DDA tile-line pre-check (`hasLineOfSight`) skips A*
  for clear short lines, and the open set is a binary min-heap. Blocked, too-long or
  corner-cutting lines fall back to A*. NPCs cache a valid path until the goal moves more
  than 48 px or the path empties; budget-skipped requests retry on a short staggered timer.
  `core/perf.js` counters and millisecond timers are disabled in normal play and enabled by
  the long-sim harness to report LOS hits, A* searches, explored nodes, collision volume and
  per-system time. It is used by the NPC AI and by waypoint movement (local player and remote
  bosses). Benchmark medians and the before/after optimization log live in `PERFORMANCE.md`.
- **Spatial index** (`core/spatial.js`) keeps two structures:
  - chunk buckets for AI perception (3×3 chunk queries),
  - a 64 px collision grid (`collisionBuckets`) for movement broad-phase.
  `syncAllUnitBuckets` updates only units whose chunk/64 px cell changed, with a cheap
  full reset on spawn/death/list changes, and recycles empty buckets. Collision no longer
  scans whole 990 px chunks.
- **Friendly push probe:** `moveUnit` checks the current and intended ahead position in one
  pass (`isPushingFriendlyAhead`) instead of scanning the ally list twice.
- **Prop geometry** (`world/geometry.js`) is the single source for car/dumpster footprints,
  used by collision (`CityMap.canMoveTo`), bullet raycast (`sim/combat.js`) and drawing
  (`render/world.js`), so the three cannot drift.

## Simulation

`sim/simulation.js` separates simulation from presentation:

- **Host/single `update(SIM_DT)`:** resets the A* budget, rebuilds spatial buckets, ticks
  player timers, handles player input/aim and capture; movement/sprint go through the
  shared `moveUnit`/`updateUnitSprint`. Then for each NPC either updates a remote-human boss
  (`updateHumanControlledRivalBoss`) or runs `updateNpcAi` (perception, armor, attacks,
  patrol, A* steering, capture), then regenerates it on friendly turf; the player regenerates
  after the NPC loop so a same-frame hit suppresses it; then runs the hourly economy tick and
  `net.updateHost`.
- **Guest `updateGuest(renderDt)`:** streams input (`net.updateGuest`), runs guest
  presentation (`stepGuestPresentation`: interpolate `netX/netY`, decay animation timers),
  advances the HUD timer bar, then calls `updatePresentation`.
- **`updatePresentation(renderDt)`:** camera follow/spectate and visual particles. The
  camera uses a 480 px weighted look-ahead, `0.8 × normalized aim + 0.2 × normalized
  movement`, eased at `dt × 2.2`; a 24 px screen-center deadzone clears aim lead and the aim
  weight reaches full at a 500 px cursor radius. Leaving the canvas keeps the last valid
  lead until a valid cursor returns. It runs once per rendered frame on host and guest,
  never inside the fixed sim loop.

`initWorld` builds a fresh match; `update` is the only per-frame simulator entry point.
Per-frame presentation stays state-driven: combat/capture/economy emit discrete events on
transitions only, never positions, timers or per-NPC updates.

### AI
See **`TACTICS.md`** for the current operational stance and rules of engagement.
`sim/tactics.js` owns the faction command layer: every 250 ms it refreshes boss
position/danger, **escort count/isolation** (3 non-boss allies within 360 px), **close
escort/staging** (fewer than 3 within 325 px), threatened owned chunks, the local focus target
and each unit's `inBossAura` flag (325 px enter / 360 px exit for both local orders).
`state.factionTactics[faction]` stores the
selected global stance (Defend/Expand) and local order (Guard/Attack); defaults are
Expand/Attack. Orders travel through `SET_GLOBAL_STANCE` / `SET_LOCAL_ORDER` commands and
compact snapshot codes. This module only reads sim facts; presentation reads the state.
Global **Defend** is applied in `sim/ai.js` and `sim/units.js`: non-boss allies outside the
boss aura pick only owned patrol destinations (threatened block → owned border → nearest
owned), and reinforcements use clean friendly turf near the threatened block, avoiding any
block with a living enemy or active capture. Capture stays automatic; Defend only restricts deliberate
destinations. Local **Guard** is applied in `sim/ai.js` for non-boss allies inside the aura:
Soldiers/Captains hold scattered 50–150 px slots and Underbosses hold scattered 200–300 px
slots in all directions, guards chase the local focus or a self-defense target inside their
normal aggro range up to a 1000 px recall radius, an adjacent threat overrides the shared
focus, and Attack crews collapse into the same ring when the boss is in danger or staging for
a close escort. Ring seats
are capped at **20 per Boss** (**2 Underbosses / 4 Captains / 14 Soldiers**): the nearest
eligible aura units backfill short ranks, incumbents keep their seats, and excess crew follow
their global stance. A unit that
was guarding keeps `guardAssigned` outside the 325/360 aura and returns to its post after
combat instead of falling back to the global stance. When a guard gunner's preferred target
is blocked by an ally, it keeps that target for movement but fires at the nearest clear
secondary enemy while repositioning. Each guard
caches a stable slot and holds inside a 14 px idle deadzone; posts rebuild only when the
250 ms command layer increments its revision, and focus switches debounce for two refreshes.
Blocked/off-map slots fall back to the nearest walkable ring direction that keeps at least
60% of the intended range.
`sim/ai.js`: `scanNearby` (nearest enemy + ally/enemy counts in the 3×3 spatial buckets;
squared distances, and counts are only computed for bosses that use them). The full scan is
cached per unit at **10 Hz**; target position, distance and liveness refresh every fixed step,
so reaction/attack timing stays responsive. Ranged combat reuses one clear-shot trace per
target per step for spacing, knife fallback and firing.
`scanBossThreats`/`computeBossDanger` (threat-aware survival scan: melee 420 px, pistol
600 px, MP9 700 px, ranged threats need ammo and a clear shot line, allies counted within
500 px, best weak non-boss/melee target inside 320 px, refreshed every 200 ms). An unarmored
Boss adds danger at 2+ threats outnumbering support. When unsupported, it holds and returns
fire at any target inside its own weapon range (pistol 600, MP9 700) but never chases beyond
320 px, and it prefers the weak target over a distant Boss/ranged squad.
a one-second boss equipment shop (Glock first with its loaded magazine, armor before ammo/MP9
when threatened, then MP9 once the syndicate has 5 living units and 3 blocks). Equipment is
only sold on an owned active Safehouse, Armory or Precinct; an AI boss that needs gear paths
to the nearest of those while safe. Boss armor purchase,
melee for every rank and
weapon fire for bosses/underbosses/cops from their rank firing band (Boss **180–420 px**,
Underboss **170–380 px**, Cop **160–360 px**, Special Force **200–440 px**) when the bullet
path is clear (`hasClearShot`) and no ally is in the way (`hasFriendlyInShotPath`);
ranged aggro is `(weapon range + 100 px) × stealth` where stealth is **1.0 day clear,
0.8 night clear, 0.9 day rain, 0.7 night rain**; melee aggro stays 500 px;
underbosses fire while backing off toward their band and never knife; police stop at their
band edge and sidestep out of a cop firing lane (**130 px** look-ahead, **24 px** lane,
**70 px** step); bosses are gun-first and only knife when the gun is unusable or a
point-blank shot is blocked; an MP9-equipped boss keeps its 0.1 s automatic cadence through
the shared weapon cooldown; a retreating boss keeps firing with a clear lane, and when
dry/reloading it faces the retreat path so the sprint is forward speed instead of the 75%
backpedal.
`choosePatrolChunk` (nearest non-owned chunk with
a global fallback), `chooseBossPatrolChunk` (when no allies are nearby, nearest friendly
troops then nearest owned turf), `choosePolicePatrolChunk` (nearest living syndicate block;
after all turf is Neutral it hunts the nearest enemy-occupied block), A* path following/steering, obstacle
dodge and capture. Police are excluded from the knife branch and keep firing their pistol/MP9
even at point-blank range. Wounded or
threat-outnumbered bosses buy armor when possible but still sprint to a retreat point while
the danger persists; the retreat destination prefers the turf with the most living friendly
troops, then the nearby turf with the fewest enemies; bosses also enter recovery at **55% HP**
and leave it at **68%**, seeking friendly troops, safe owned turf or an Armory while never
committing to melee. Healthy, non-outnumbered bosses stay gun-first instead of kiting;
blocked gun shooters sidestep their firing lane and back off when both flanks are blocked.
Only a Boss with an unusable gun or a blocked point-blank shot draws the knife; knives never
hit allies. `updateNpcAi(u,
dt)` is headless; remote-human bosses bypass it. `simulation.js` remains the fixed-step
orchestration loop; presentation is separate.

## Systems

### Units and recruitment
`sim/units.js` owns crew support from territory and Safehouses: `1 × owned turf + 3 ×
active Safehouse`, split into ranks at 1 Underboss / 2 Captains / 7 Soldiers per 10 crew.
A one-block family with its HQ supports 4 crew, all Soldiers; full-map ceilings are 31
crew at 5×5, 121 at 10×10, 261 at 15×15 and 661 at 25×25. `getFactionSupportedCaps()` is
the live limit; `getFactionRankLimit()` takes the minimum of that support and the configured
`state.matchUnitCaps` targets. Setup sliders show the full-map ceiling, and the HUD shows
current turf support beside the target caps. Crew corruption still uses the configured
full-map cap as its denominator. Selectable minimums are 0/0/0. Unit stat tables
(inline ternaries today), spawn placement, and recruitment (cost, caps, treasury, cached
counts) stay here. `state.matchUnitCaps` carries the player's ceiling choice into the match
and multiplayer host/guest init. It emits `unit:recruited`; `render/recruitFx.js` draws the
`+RANK ($cost)` text. Rival bosses controlled by a human peer have `humanPeerId`; all bosses
use speed `130` (AI and human), while non-boss AI ranks use their per-rank speeds (`132`
Underboss, `135` Captain, `140` Soldier, `130` Cop, `125` Special Force). Cops and Special
Force are police-only: they are not in `activeFactions`, never count toward crew/upkeep, and
spawn from raids instead of recruitment. Same-faction units may push through each other (boss
included); other factions always collide.

**Match start:** the local Boss is resolved to the nearest walkable tile around the
top-left start point, and every active rival gets one Boss on its corner: `RIVAL_1`
top-right, `RIVAL_2` bottom-left, `RIVAL_3` bottom-right. The 2-faction preset keeps
`PLAYER` + `RIVAL_3`, 3 factions use `PLAYER` + `RIVAL_1` + `RIVAL_2`, and 4 factions use
all slots. Every faction then receives a free opening squad of **four Soldiers**, clamped
by the one-block turf support. The squad costs $1,600 to replace.

**Hourly recruitment:** after income/expenses are applied, each active Safehouse allows up
to **1 Underboss, 2 Captains and 7 Soldiers** per tick. Each pick is the rank with the lowest
`current / effective cap`, skipping ranks whose per-tick budget is spent or whose spawn is
blocked, so the army stays near the cap ratio
instead of filling one rank first. Player and remote humans follow their toggles; AI
factions always want all ranks. Success is charged only when a unit actually spawns;
failure refunds the cost.

**Spawn Safehouse:** only active Safehouse chunks can spawn. `buildSafehouseSpawnQueue`
returns them in map order, and the recruitment budget walks them round-robin. A Safehouse
with a living enemy or active capture is skipped. If a Safehouse is safe but its tiles are
full, `recruitUnit` uses that same block's loose spawn point; if every Safehouse is
contested or none exists, recruitment fails/refunds. There is no arbitrary-turf fallback.

**Safehouses:** `sim/safehouse.js` owns the buildable turf property. Every faction starts
with its corner turf active. The Boss must stand on a secure owned turf and press **C** or
the Crew Management button: **2× the turf's income**, **3 ticks**, and **15% of the turf's
income per tick** upkeep, one project per faction,
limit `min(12, 1 + floor(owned / 15))`. Build cost and upkeep are derived from
`chunk.income`, so they follow the selected economy tier and the center-weighted income
gradient rather than fixed dollars. The HQ counts, and under-construction projects
reserve a slot. Safehouse capture progress is quartered, so taking one takes 4× normal
time. Capturing the turf destroys/disables the Safehouse before the flip; the new owner
must rebuild. Construction continues if the Boss leaves, but the project is cancelled with
no refund if the turf is captured. Safehouse state is snapshotted so guests can render
the minimap border/label and spawn authority remains on the host. The Crew Management
panel warns when recruitment is halted by a missing or contested Safehouse; `main.js`
feeds `safehouse:started/completed/destroyed` facts into the live event feed and toasts the
loss of the local faction's last Safehouse.

**Spawn tile:** chunks lazily cache reachable tile centers (a flood fill from the perimeter
roads excludes enclosed courtyards; perimeter first, then inner sidewalk/plaza/alley).
`spawnUnitInChunk` starts at a rotating index derived from `nextNpcId`, walks the whole
cached list and uses the first position that passes `canOccupyPosition` for the unit's
radius and faction. Spawn placement therefore uses the same friendly half-separation as
movement, checks the living player and nearby units, and immediately indexes the new unit
in the spatial bucket so same-tick recruits cannot stack.

### Combat
`sim/combat.js`: one armor→HP damage pipeline for units and the player
(`damagePlayerBoss` delegates to `applyDamageToNpc`), death/elimination, one
`performSlash` pipeline with player/rival/AI wrappers that share one knockback while
keeping per-rank reach, arc and cooldowns, one weapon-aware gun raycast (Glock 19 and the
boss-only MP9) with distance accuracy/damage bands and night/rain miss-chance penalties,
weapon-specific magazines/reloads (auto at 0 or manual with R; pistol 3 s, MP9 4 s) backed
by finite spare-magazine reserves for bosses (pistol cap 20, MP9 cap 10; reload spends one),
where a reload follows the gun that started it and finishes even while the boss holds the
knife or another gun, active-gun 20-round ammo purchases (the Glock/MP9 purchase itself
includes one loaded magazine and equips immediately), knife/Glock/MP9 cycling over owned
weapons, body-aware bullet hitboxes (three overlapping circles up the drawn sprite: legs,
torso, head, using the rank collision radius; three dot products per unit), friendly fire and ally-aware AI hold-fire, a per-hit critical
roll (5% base, +15% from the rear cone, 2× damage), and point-blank damage falloff, armor
purchases (600 in one purchase, 3-tick cooldown), the one-time Glock/MP9 upgrades and the AI
boss equipment shop. It emits facts
only; `render/combatFx.js` draws blood/corpses/text/arcs/tracers and `audio/combatSfx.js`
plays the combat SFX. The host's `shot:fired` subscriber broadcasts ephemeral tracers to
guests.

`sim/fire.js` owns the boss-only molotov: the cursor throw is clamped to 380px, traced
against buildings only (units/cars/props are flown over), and becomes a delayed fire after a
0.5s prime plus distance-scaled 0.4–1.2s flight. The 12s damage footprint is a constant
rotated oval: 120px cross-axis and 195px along the throw line. An extra flame surface pulses
50% → 100% over the first 2s and back to 50% over the final 2s inside that fixed footprint.
It deals 11 damage every 0.4s through armor, with a 5s burn at
3 damage every 0.4s after leaving, and multiplies ranged miss chance by 1.5 while inside or
burning. Overlaps never stack; rain halves lifetime and burn; water douses the bottle. Fires
live on `state.fires`, tick at 2.5 Hz from `sim/simulation.js`, damage every faction (kills
credit the thrower and normal heat), and seed `findFireEscapePoint` so AI steps out. The first
$50 bottle permanently adds the weapon slot; bottles cap at 3. `unit.molotovCooldown` owns the
3 s throw cadence separately from `attackCooldown`, so a throw never disables the gun or knife.
AI bosses buy bottles after the MP9 and throw at clusters only when no ally is in the blast.
The host snapshots `state.fires`; the throw/ignite facts are broadcast for guest SFX and a
predicted local toss.

### Economy
`sim/economy.js`: income totals from owned chunks, operating costs (crew upkeep and
Safehouse upkeep) paid first, then power-curve turf administration
(`55 × (owned / total)^1.6`, 0–55% of operating income), linear crew corruption (0–50% of
the post-turf-admin remainder against the configured full-map crew cap) and a 30%
citywide legal/administration take from what remains. Percentage layers apply to profit,
so the HUD shows each line and the total instead of a combined overhead row.
Neighborhood income is center-weighted inside its tier: 65% of the roll
comes from map-center proximity and 35% from the seeded PRNG. Police heat uses turf share +
landmark attention heat + capped kill heat, scaled by a grid-invariant precinct shield;
full-map control forces 100%. Owned landmarks add attention heat in bonus order
(Casino +2, Bank +1.5, Armory +1, Precinct +0.5). The hourly tick pays operating costs and
the percentage layers, runs police raids and auto-recruits
underbosses/captains/soldiers within Safehouse spawn capacity. Dead factions are skipped.
`calculateEconomySummary()` is the single snapshot used by the tick and the HUD. It computes
income, upkeep and faction counts in one chunk pass and one unit pass, then caches until
invalidated; `main.js` invalidates on unit death/recruit, capture, elimination, hourly tick
and match initialization, while `processHourlyTick` forces a fresh snapshot. It emits
`hour:tick` with `{ hour, grossIncome, upkeep, safehouseUpkeep, safehouseCount,
activeSafehouseCount, legalAdmin, crewCorruption, turfAdmin, heat, totalExpenses, net,
treasuries }`.
The HUD subscribes.
`sim/police.js` owns raid thresholds (30% → 2 cops per block, scaling by +2 cops per 10%
heat to 16 at 100%), multi-block targeting (`ceil(grid side / 5)` distinct blocks, weighted
random so weak blocks are likely but bait blocks cannot be guaranteed, each receiving the
full cop count), Special Force escalation (1 unit total at 60% heat, then
2/3/4/5 per block from 70/80/90/100%), and per-faction spawn intervals of
**2 × grid side** ticks. Precinct loss sends a single cooldown-protected reprisal only at
30%+ heat. Hordes stack while heat stays at 30%+; existing cops do not block the next spawn.
A raid also broadcasts an ephemeral `POLICE_RAID` event so the targeted remote human can show
the local 10-second police alert. Police never use knives, prefer the faction whose heat
spawned them, regenerate on neutral turf, and switch to an enemy-hunt fallback after all
syndicate turf is Neutral.

### Territory
`sim/territory.js`: capture starts/resets/completes at rank-based points per tick
(Boss/Underboss/Cop 1 → Captain .5 → Soldier .4, scaled by the configured tick length and
stacked across units), blocks capture while living enemies stand on enemy turf, neutralizes
a dead faction's turf, and emits `chunk:captured`, `faction:eliminated`, `match:victory` or
`match:defeat`. Stale capture progress is cleared every 250 ms when the capturing faction
no longer has a living unit on the chunk, so a unit that dies or walks away cannot leave a
stuck capture bar or block Safehouse construction. Police capture takes a syndicate block
to **Neutral** and never claims neutral ground. When the last syndicate unit dies while
police survive, `checkPoliceVictoryCondition` stops the match on **match:police-victory**.
`render/territoryFx.js` draws the turf label/radar refresh; HUD, banners, SFX and toasts
subscribe in `main.js`.

### Balance data
`config/balance.js` is the gameplay tuning surface: `RANK_STATS` (HP, armor, damage,
AI/human speed, radius, capture points per tick, regen per second, cost/upkeep), `UNIT_CAPS`, `CREW_CORRUPTION_MAX_PERCENT`, `TURF_ADMIN_MAX_PERCENT`, `RANGED_AGGRO_STEALTH`, `POLICE_TUNING`, `SLASH`
profiles, `PISTOL`/`MP9` stats + accuracy bands, `ENVIRONMENT_ACCURACY` (night/rain
miss-chance bonuses) and armor purchase/cooldown constants. `config/constants.js` owns world/map defaults, sprint,
pistol/MP9 ranges, hit flash, the fixed sim step and catch-up limits. Non-boss AI ranks use
their rank speed (Underboss `132`, Captain `135`, Soldier `140`, Cop `130`, Special Force
`125`); bosses use `130` for both AI and human control, so sprint is the boss
mobility advantage. Local and remote humans and AI bosses share one `SLASH.humanBoss`/`SLASH.aiBoss`
rule set; crew melee reads `SLASH.aiMeleeByRank` for per-rank reach, arc and cooldown. The local player's HP, damage, speed and
radius derive from `RANK_STATS.BOSS`. Systems read the tables at spawn/attack time and copy
derived stats onto units (state is snapshotted). Presentation feel and AI decision
thresholds are deliberately not here.

## Networking

`net/mpNet.js` (a composition facade; transport, protocol, lobby rules and host/guest
controllers live in their own modules):

- **Transport (`net/transport.js`):** vendored Trystero 0.27 (`src/vendor/trystero-nostr.js`,
  with `mqtt` as a relay-strategy fallback) for cross-machine WebRTC, plus a same-origin
  **BroadcastChannel + localStorage bus** for multi-tab play and embedded iframes. No CDN
  request: the bundles are imported by relative path, so the dev tree and `docs/` resolve
  them identically and an offline session still loads the transport. Trystero uses only
  public Nostr relays for signaling; gameplay traffic stays peer-to-peer. The app id is a
  stable reverse-domain namespace (`io.github.hrodic.mafia2d`); short invite codes are parsed
  by `net/invite.js` and secrets travel in the URL fragment, never the HTTP query.
- **Protocol (`net/protocol.js`):** message type constants, the versioned envelope/version
  gate, and snapshot encode/decode. Snapshots carry `factionKillHeat` beside kills/deaths so
  guest HUD heat stays authoritative; the module has no state mutation or presentation
  imports.
- **Lobby rules (`net/lobby.js`):** UI-agnostic host seat assignment, human capacity,
  roster snapshots and guest seat lookup.
- **Lobby UI (`ui/lobbyUI.js`):** host/guest roster rendering, AI/open-slot controls and
  start-button state. Rows are built with DOM nodes and `textContent`; peer names are never
  parsed as HTML.
- **Guest controller (`net/guest.js`):** join HELLO retry, lobby/init/snapshot/event
  handling, authoritative snapshot application, input/command streaming and host-disconnect
  detection. It derives damage numbers, blood, armor feedback, death text/corpses and slash
  arcs from snapshot HP/armor/timer deltas, so those effects work for every unit (including
  friendly NPCs) without per-hit network messages. It receives channel getters and UI
  callbacks from `mpNet.js` instead of importing it.
- **Host controller (`net/host.js`):** lobby admission/rejection, seats and AI slots, match
  launch and INIT_MATCH, snapshot/event broadcast, remote input/command handling and
  peer-leave AI takeover. It receives channel getters, config and UI callbacks from
  `mpNet.js`.
- **Relays:** an explicit curated `RELAY_URLS` pool (10–12 public relays) replaces
  Trystero's large default pool. All listed relays are used and Trystero fails over when one
  is down. Gameplay does not depend on any single relay.
- **API normalization:** Trystero 0.27 exposes `{ peerId }` callback contexts and
  `{ target }` send options. `transport.js` wraps rooms/actions into the stable shape used by
  `mpNet.js` (`send(data, targetPeerId)`, `receive(cb(data, peerId))`, `selfId`), so the local
  bus and Trystero share one interface. A total relay failure surfaces through `onError`.
- **Lobby:** host creates a room code + secret; guests join by code or invite link.
  Seats map peers to factions; unused seats can be closed as AI. Version gate rejects
  mismatched clients.
- **Channels:** `lobby`, `init` (initial match state), `snap` (snapshots), `input`
  (guest movement/aim ~16 Hz), `cmd` (guest actions: move, slash, shoot, reload, armor,
  molotov throw/buy, recruit prefs, build Safehouse), `event` (e.g. SHOT tracer,
  MOLOTOV throw/ignite broadcast). Chunk snapshots
  carry Safehouse status and construction ready tick so guests render the same radar/labels.
- **Authority:** the host runs the simulation and broadcasts full-state snapshots ~12 Hz;
  guests interpolate positions (`render/interpolation.js`) and send input/commands.
  Peer input older than 500 ms is treated as neutral (no ghost movement). Disconnects
  hand the boss back to AI.
- **Events vs state:** snapshots are authoritative. Events are ephemeral host facts and are
  not replayed on guests; guests derive presentation from snapshots/interpolation. Damage,
  blood, armor, death and slash feedback are reconstructed from snapshot deltas; the SHOT
  event carries the tracer plus miss/impact data for muzzle flashes, casings and MISS text.
  Molotov puddles ride the snapshot (position, angle, base/directional radii, duration,
  remaining, flight delay, faction); the MOLOTOV event only carries the throw arc/ignite for
  SFX and a predicted local toss.
  Never emit per NPC while applying a snapshot.
- **Determinism:** the world seed is sent in `INIT_MATCH`; guests generate the same city.

Known net limitations: full-state snapshots. A hidden host now has a timer-driven fixed-step
fallback, but browsers can still throttle background timers. Snapshot apply uses a
per-snapshot unit index (O(n) lookups). Chunk deltas and NAT/TURN work are tracked in
`PLAN.md` under FUTURE — TO BE DECIDED.

## Rendering

`main.js` starts `render/art.js` during setup. The loader decodes the local WebP
sheets under `docs/assets/noir/` independently of the match. The shared `assetUrl`
helper in `core/assetUrl.js` reads the page's `asset-base` metadata for development
and packaged builds.
Until a sheet decodes, or if it fails, the affected layer uses its canvas fallback.
Where available, the loader decodes each WebP blob into an ImageBitmap before
its first draw. Other browsers use an HTML image. After match setup, browsers
with idle callbacks prepare the active crews' colour variants in short batches
in the existing figure cache. Any missing variant can still be drawn on demand.
Art and cache state stay local to the renderer. The camera, controls and radar use
CSS pixels. The canvas samples up to twice per axis, reducing extra samples above
8,294,400 backing pixels and always keeping at least one sample per CSS pixel.

`render/renderer.js` culls chunks/tiles to the viewport, collects ground/buildings/props
and characters into a depth-sorted list, and draws layers: a subtle world-space city
backdrop (outside the playable chunks), a themed city-limit belt whose four sides are
seed-shuffled among highway, solid building block, river quay, open sea and rail yard
(with a hazard barrier, fence, quay or compound wall at the playable edge), ground +
faction tint (24% opacity on painted ground, 50% on fallback ground), capture bars,
turf income labels at the turf centre with the faction name in parentheses, blood
decals/corpses, molotov scorch/ground glow,
waypoint and muzzle-accurate aim/reticle UI, characters, then effects (slash arcs, muzzle
flashes, tracers, blood, sparks, casings, floating text) and the fire overlay (additive
particle flames, bottles in flight, glass, embers, smoke), with an additive fire glow after
the night/rain atmosphere pass. `render/fireFx.js` pre-renders soft radial flame, scorch and
smoke sprites once at module load and blits them with `drawImage`; it never rebuilds a
gradient per flame per frame. Every block has a two-tile promenade, and
one promenade edge is a painted parking lane of two-tile bays on a seeded side; river/sea
never occupy touching sides. Each building footprint is drawn as one mass: a shared roof
plane, one style, one south-face entrance and one upper-floor window band per storey
(2–7 floors, usually 3–6). The ground floor is 24 px tall and upper floors are 18 px
with two window bays per tile. Non-entrance ground tiles get a shopfront on
commercial styles or ground-floor windows on the residential style instead of extra
doors. The border building block shows doors
and windows only on the north side, while its other orientations are roof-only because
the camera never sees those walls. Any visible unit north of a footprint fades that whole
roof together, not one tile. The largest footprint in a landmark chunk carries a unique
Bank, Casino, Armory or Precinct facade, sign and street-level trim; Bank/Casino are
4-8 floors, Armory/Precinct 3-6. Ground passes add manholes,
curb drains, pavement cracks and litter without touching the existing painted
pedestrian-walk stripes, and those crossings now frame every intersection on both road
axes; concrete slabs, brick/cobble pavers, stained alleys, grass, dirt/sand, asphalt and
flat roofs combine painted textures with procedural detail. Deterministic sidewalk
furniture (hydrants, benches, bins, meters, news boxes) is depth-sorted with the
world and never blocks movement. Ground uses 7×7-tile patches with an 8 px top/left
bleed. The LRU shares a pixel budget equivalent to 48 full patches at 1×. It adjusts
sample density in whole pixels per tile, up to 1.5×, to fit the visible patches.
The cache clears on a density change or when the material sheet loads. Every internal
intersection carries one semaphore facing south-to-north traffic; all of them share one
replicated clock (10 s green, 2 s amber, 10 s red) so they switch together on host and
guests.
Character HP/armor bars and rank/boss labels are drawn as a separate final overlay, so they
stay visible above buildings. Any visible unit can trigger the roof fade: when its body
is north of a building footprint and overlaps the roof, the renderer draws a cached
roof-fade sprite (10% fade, 90% opacity, bright outline, walls intact) instead of making the
whole city transparent. Units beside or south of a building do not trigger the fade.
`render/effects.js` owns blood: directional bullet exit cones and entry back-spatter, wide
knife arcs, airborne mist and droplets that convert into elongated floor decals on impact,
oxidized crimson-to-maroon decals, and ease-out death pools that darken as they coagulate.
Baked soft blood sprites keep hundreds of decals and pools to one `drawImage` each; fire-only
deaths mark the corpse as `noBlood` so no fresh pool appears. Character walk animation is distance-driven: `moveUnit`
and guest interpolation advance `walkPhase`/`isMoving`, and `drawCharacter` uses one sine
per visible moving unit for foot swing and a small body bob (no new timers or per-unit
render state). The active hand weapon is drawn in the character's right hand (the leading
side of the side-view sprite): a knife for the knife, a burning bottle for the molotov, a
Glock 19 or MP9 for armed bosses/underbosses, with a short sleeve and cuff. Melee attacks swing the whole arm and
blade through the exact hit cone, lunge 1.6 px into the strike and leave a faint annular
blade trail; no extra simulation state is added. Boss labels use `formatBossLabel`:
`Title <Name> (Syndicate)`. Single-player uses the setup name (default `Player`);
multiplayer humans default to `Player1`–`Player4` by seat and AI seats to `AI 1`–`AI N`
in non-human seat order (`config/organizations.js` owns the name helpers). Faction identity
uses the chosen `coat` on clothes, `accent` on labels and `badge` on turf, radar and
HUD/lobby swatches. `render/figures.js` selects front or rear paintings by facing,
mirrors the figure for left turns and keeps the shoes anchored to the ground.
It caches up to 96 variants by source frame, palette and hit flash. Armor, hands,
held items and shadows draw separately. Building walls, roofs and roof props share
a 48 MiB RGBA pixel budget across normal and cutaway sprites. The renderer overlays
dynamic window lights in depth order. Render sections have optional perf timers (world, bodies, markers,
collect, sort, objects, labels, effects, atmosphere, minimap) for `PERFORMANCE.md`.
`core/weather.js` owns the authoritative day/night and rain
schedule, and `render/weather.js` draws the capped diagonal rain pass in screen space
whenever that state says rain. Rain is re-decided only when the day/night period flips
(25% day, 50% night); guns lose 10% accuracy at night and 10% more in rain. The same
continuous hour drives the ambient night tint (off 08–21, on 22–07, one-hour fades).
Painted lamps, windows, water and wet surfaces use a separate visual light curve,
rising from 16 to 19 and fading from 07 to 10. This leaves visibility rules unchanged.
`render/minimap.js` caches the faction territory layer, redraws non-boss unit squares into a
separate dot layer at **10 Hz**, and keeps every boss — player, AI or remote human — as the
same live white-glowing circle filled with its faction accent. It also overlays the camera
rect and chunk coordinates; `render/minimapLayout.js` owns the shared bounds/cell/
offset and world<->map mapping (also used by radar clicks). The radar canvas is 168px by
default and expands to 336px.

## Audio

`audio/engine.js` owns the SFX AudioContext and master gain, plus the static soundtrack
player. Music files live directly in `docs/assets/music/`, the single published static asset
location. `tools/sync-music.ps1` generates `playlist.json` there; the Pages build replaces
only generated HTML/CSS/JS and preserves `docs/assets/`, so audio is not duplicated. Music
starts **off**, plays at **50%** volume when enabled, advances in natural filename order on
`ended`, and loops the playlist forever until turned off. `audio/combatSamples.js` decodes the kept local WAVs from `docs/assets/sfx/` once per context: knife hit/miss, Glock and ricochet variants, layered Molotov ignition and the faction-elimination cue. There is one fixed combat sound set with no selector or saved preference. `audio/rain.js` loops the weather-synced rain bed on the SFX master. When a sample is loading or unavailable, and for MP9, Molotov throws, deaths, armor, reload, purchases and victory, `audio/sfx.js` synthesizes
SFX with camera-relative stereo panning, a procedural
concrete slapback reverb, sparse two-second crackle textures cached per AudioContext, and
per-play frequency jitter. Both the reverb impulse and the crackle buffer are cached per
context so repeated sounds stay cheap; the dry/wet send is routed through the engine's
master gain. Reload and purchase foley is filtered to the local player's own boss; AI and
remote-human reloads/purchases are silent. Combat, molotov and death sounds remain
camera-distance attenuated for every unit. `suspendMusic()` pauses the soundtrack while
the tutorial video is open and resumes the current track when it closes if music was on.

## UI

Readable interface copy uses a **zinc-400 floor** (`#a1a1aa`) on the near-black panels; body
copy steps up to zinc-300/200 and primary values stay near-white. Avoid zinc-500/600 for
labels, metadata or empty states.

- `ui/hud.js`: primary boss/economy status, collapsible crew management panel (per-rank
  living counts, caps, recruit costs, Treasury / Income / Expenses widgets), collapsible faction leaderboard
  (turf, kills, deaths, police heat). The leaderboard rebuild is signature-gated, so an
  unchanged board keeps its DOM nodes and keyboard focus.
- `ui/actionBar.js`: bottom-center combat bar. Weapon/sprint/buy show ready/cooling
  states, cooldown overlays, costs and shortcuts; unchanged labels, tips and state attributes
  are not rewritten every frame; the separate **B** shop lists armor,
  20-round active-gun ammo, the Glock 19 and the MP9 with owned/locked/max states. The
  single weapon badge attacks with the active weapon, swaps knife/Glock/MP9 icons, shows
  rounds left and the spare-magazine count, and fills with the active gun reload (3 s
  Glock / 4 s MP9); ammo purchases fall back to the best owned gun while the knife is out.
  The shop stays open across purchases and is locked unless the Boss stands on an owned
  active Safehouse, Armory or Precinct; sprint is boss-only, hold-to-run, and guest input
  includes the held state and held-fire flag.
- `ui/hudCadence.js`: 4 Hz HUD refresh from the main loop.
- `ui/tutorialVideo.js`: Field Manual **Watch tutorial** and HUD play dialog. Opens a
  chaptered English MP4 from `docs/assets/video/` on demand, seeks by chapter, pauses
  music, and pauses solo simulation until closed; active multiplayer keeps running with a
  warning. The setup dialog can launch interactive training or solo play from the video.
- `ui/factionArt.js` resolves Boss portraits from `docs/assets/portraits/` using the shared
  `core/assetUrl.js` helper. The HUD uses its own portraits and inline SVG fallback.
  Orgs ship portrait art through the
  country-based `PORTRAIT_FILES` map (`COSA_NOSTRA` → `american`, `BRATVA` → `russian`,
  `YAKUZA` → `japanese`, `TRIADS` → `chinese`, `NDRANGHETA` → `italian`, `CARTEL` →
  `mexican`, `NIGERIAN_AYE` → `nigerian`); anything absent (Mocro Maffia, Police/Neutral)
  resolves to the fallback without a 404. `portraitTile` draws the zinc-800 frame plus the seat-accent ring, because near-black
  suits vanish on the near-black HUD without it; `setPortraitImage` fills the HUD brand frame
  and the victory/defeat banners.
- `ui/menus.js`: setup modal tabs (Field Manual first, then Single/Host/Join), grid-derived
  crew-limit sliders, lobby buttons, start-game flow, `openSetupMenu`, banners and
  toasts; clipboard writes only report success when the async or fallback copy actually
  succeeds; exports `initMenus`.
- `ui/input.js`: keyboard/mouse/minimap handlers, HUD action buttons; gameplay hotkeys
  ignore text-entry targets, modifier combos and open overlays, and quick-buy keys are edge-
  triggered so holding them does not repeat commands; spectator leaderboard rows activate
  with Enter/Space as well as click; LMB/space attack with
  the active weapon, tracks held LMB for MP9 automatic fire, RMB sets the canvas/minimap
  waypoint, **B**/digits open the shop, **E** cycles owned weapons, and releases
  held keys/fire on blur/visibility loss; exports `initInput`.
- `ui/commandBridge.js`: the only guest/local branch for actions. Guests stream the command
  payload through `state.net.sendCommand`; host/single call `sim/commands.js` directly.
- `ui/support.js`: the top-bar **Tip me** link opens the official Ko-fi popup; the floating
  launcher is hidden in CSS and the link falls back to ko-fi.com/hrodic.
- `sim/commands.js`: `dispatchCommand(faction, payload)` for move, slash, shoot, reload, armor,
  ammo, Glock/MP9 purchases and weapon cycling, plus recruitment preferences;
  recruit prefs. Local input and the host's remote-command receiver share it.

## Testing

- `tests/tests.html` is a zero-dependency runner (no npm). `tests/runner.js` imports all
  `*.test.js` suites; `harness.js` provides assertions and renders results. The page title
  becomes `PASS`/`FAIL`; a watchdog reports module-load failures.
- Tests use the real modules. `tests/tests.html` includes hidden canvases and HUD fixtures
  so render/HUD/menu tests can run headlessly. State is saved/restored per test.
- `tests/mp-harness.html` embeds the game in an iframe to force the local bus; open it in
  two tabs for deterministic host/guest testing without external relays.
- `tests/long-sim.html` is a standalone, slower sanity page: it runs 120 simulated seconds
  (14,400 fixed steps) with a patrolling, auto-shopping player (Glock, ammo, Kevlar, MP9 after
  90 s), and reports unit/faction/boss, world sanity, same-faction overlap pairs, optional
  perf counters and per-system millisecond timings. The setup is
  configurable: grid **5–25**, tick **10–30 s**, income **Low/Mid/High**, and **2–4**
  factions. Default is **Turbo 10×10**; **Big Turbo 25×25** is the large stress preset. It
  is not part of `tests.html`; open it directly to run a longer headless game. Run it at
  least once before pushing each MINOR version bump.
- Coverage includes config/RNG, transport API normalization (Trystero 0.27 vs local bus),
  protocol envelope/version/snapshot encoding, lobby seats/capacity/rosters, lobby DOM
  rendering/safe names, guest handshake/init routing, snapshot apply reuse/create/remove,
  snapshot ordering/sender/malformed guards, unknown-chunk generation, host admission and
  duplicate HELLO, remote command gating, AI takeover, hidden-tab simulation fallback,
  event bus, state selectors, chunk determinism, collision,
  pathfinding (including wall detours and no corner cutting), units/recruitment, economy,
  territory, combat math/accuracy/armor/aim geometry, effects and casings, interpolation,
  match setup, fixed-step accumulation, command dispatch/equivalence, 600-step headless
  simulation, HUD, menus, support link and rendering.
- **Golden tests** (`tests/world-golden.test.js`) pin an FNV-1a hash of each seeded chunk's
  tiles, props, income and faction. They prove that RNG/generation refactors (Phase 2) do
  not alter maps; update the expected hashes only for an intentional generation change.
- **Static health check** (`tools/check.ps1`, no npm): verifies required files exist,
  every relative `.js` import resolves, no bare static imports exist, every `*.test.js`
  suite is registered in `tests/runner.js`, `index.html` has no duplicate ids, each
  `.opencode/skills/<id>/SKILL.md` has valid frontmatter and existing references, the
  `sim/` headless ratchet, and that modules using `canvas.*` import the canvas singleton.
  `tests/runner.js` is the manifest — a new suite that is not imported there silently
  does not run. `tools/typecheck.ps1` downloads an ignored native TypeScript compiler and
  checks the `jsconfig.json` program; only `// @ts-check` modules are type-checked.

## Conventions

- Native ESM, relative `.js` imports, no bare specifiers, no npm.
- Editor type checking uses `jsconfig.json`; clean modules opt in with `// @ts-check` and
  JSDoc. There is no TypeScript build step or transpilation.
- **SemVer:** `GAME_VERSION` in `config/version.js` is the single source. Every
  commit-sized step bumps PATCH (fix/refactor/docs/tests/perf) or MINOR (new capability);
  `1.0.0` is the first stable release. The same value gates multiplayer.
- 2-space indentation in `src/` modules; keep modules focused.
- Gameplay numbers live in `config/balance.js` (rank stats, caps, slash/pistol tables,
  accuracy bands, costs/upkeep). Do not inline gameplay numbers in systems; presentation
  feel and AI decision logic stay in their own modules.
- Never import UI/render/audio/net from `sim/`; emit events and keep presentation in
  subscribers (`main.js`). There are no runtime hooks.
- Keep the game playable and tests green after every change.

## Known limitations / next phases

- **Phase 2:** event bus migration, dedup, balance tables, explicit RNG, AI extraction and
  HUD cadence move are done; `core/runtime.js` is gone.
- Phase 3 complete: player boss shares the unit contract but stays a local singleton
  outside `npcs`; `forEachUnit`/`getUnitById` cover all-combatant systems. One
  damage/slash/movement pipeline, `createGameState()` reset factory, unified command
  dispatcher for local+remote, fixed `1/120` simulation with render-time presentation,
  and seeded headless/command-equivalence tests.
- Phase 4 complete: `transport.js`, `protocol.js`, `lobby.js`, `ui/lobbyUI.js`, `guest.js`
  and `host.js` extracted; safe lobby/HUD peer names; O(n) snapshot apply; hidden-host
  simulation fallback.
- Phase 5 complete: targeted tests and dedup, `jsconfig`/`// @ts-check` typing with
  `tools/typecheck.ps1`, `docs/` deploy guidance and generated-artifact rules.
- **0.11.0 complete:** deterministic landmarks (`world/landmarks.js`), faction-tinted
  marker colours (`render/markerColor.js`), police-aware victory, city-free ending,
  match statistics/summary + same-seed rematch, spectator follow/speed, persistent police
  tracker, live feed, and adaptive AI orders (`sim/tactics.js`).
- No active phase. Deployed Pages validation and optional netcode ideas are tracked under
  FUTURE in `PLAN.md`.

See `PLAN.md` for phase history and future ideas; `AGENTS.md` for the workflow contract.

