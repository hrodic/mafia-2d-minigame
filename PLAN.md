# PLAN.md — status & next steps

Workflow contract: `AGENTS.md`. Design/module map: `ARCHITECTURE.md`. Event bus:
`EVENTS.md`. Shipped capability index: `CAPABILITIES.md`. This file owns phase status and
the executable plan; do not duplicate the architecture description here.

## Status

- **Phase 0 — DONE:** docs, zero-dependency browser test harness, smoke checklist.
- **Phase 1 — DONE:** full ES-module split; `src/main.js` is a thin composition root.
- **Phase 2 — DONE (`0.4.0`; suite green):**
  - event bus + combat/units/economy/territory/match migration; runtime hooks removed
  - prop/minimap/slot/version dedup; data-driven balance tables
  - explicit worldgen RNG; shareable SP/host seeds
  - AI extracted to `sim/ai.js`
  - HUD cadence moved to `ui/hudCadence.js`
  - UI/UX overhaul: primary status, crew management, action bar, leaderboard + kills
- **Phase 3 — DONE (`0.4.11`):** shared unit contract, commands, fixed timestep, 600-step
  headless smoke + command-equivalence tests. Balance pass: one human slash rule; non-boss
  AI ranks base speed 150; bosses 140 (sprint is their mobility edge). Current speeds:
  Boss 130, Underboss 135, Captain 140, Soldier 150.
- **Phase 4 — DONE (`0.4.19`):** netcode hardening; step 1 split complete; snapshot apply
  is O(n); hidden-host fallback added. Chunk deltas and NAT/TURN work moved to the future
  ideas section.
- **Phase 5 — DONE (`0.4.22`):** quality gates and docs; tests/typecheck/build tooling
  documented and enforced; deploy/smoke guidance refreshed. Deployed Pages validation moved
  to the future ideas section by owner decision.
- **`0.8.0` — DONE:** boss survival priority, no ranged/melee dead zone, Glock/MP9
  shop, economy/music/blood tuning, and the tactical command layer. Command-layer steps
  1–3 are live: faction global/local order state, Orders UI, commands, snapshot sync,
  **Global Defend** (owned-turf patrol + safe reinforcement placement) and **Local Guard**
  (scattered 50–150 px melee / 200–300 px gunner ring, focus debounce, 250 ms post cache,
  Attack danger collapse, self-defense, guard recall). Defaults **Expand + Attack** preserve
  the pre-command behavior. A* quick wins, collision safe passes, chain push, 64 px
  broad-phase collision and depenetration are complete.
- **`0.11.0` — DONE:** landmarks (Armory/Precinct/Casino/Bank), spectator follow-boss
  camera + 1×/2×/4× speed, persistent police tracker + 100-entry live feed, winner-first
  post-match summary with same-seed rematch, police-aware and city-free endings, and adaptive
  AI global/local orders with landmark patrol bias.
- **`0.14.0` — DONE:** neighborhood income is center-weighted inside the selected
  Low/Mid/High band (65% map-center proximity, 35% seeded roll); every block, including a
  starting HQ corner, uses the same generated income. Operating costs are paid first, then
  turf administration, crew corruption and a 30% citywide legal/administration take from
  the remaining profit; the Expenses card shows each line instead of a combined overhead
  row. Owned landmarks add attention heat in bonus order
  (Casino +2, Bank +1.5, Armory +1, Precinct +0.5) before the precinct shield, so
  high-value turf carries police risk without a second money cost. The Long game preset
  now uses Mid income on 20×20, so the larger map and slower tick are the only differences
  from Normal; Low stays a manual hard-mode choice. Safehouse build cost is now 2× the
  underlying turf income, upkeep is 15% of that income per tick, and construction takes 3
  ticks instead of 2, so Safehouses follow the Low/Mid/High economy instead of fixed dollars.
  Stale capture progress now clears when the last capturing unit dies or leaves, so a block
  cannot remain stuck in “being captured”. Unit badges are drawn above buildings, and any
  visible unit north of a building fades that whole roof by 10% (90% opacity); units beside
  or south of a building do not fade it. Every
  block is now 21×21 with a two-tile walkable promenade on all four sides, and one
  promenade edge is a seeded 3–5 bay parking lane (two tiles per bay) with 1–3 parked
  cars in real car colours. The four map sides get a seed-shuffled city limit: highway,
  solid building block, river quay, open sea or rail yard, with no adjacent sides sharing
  a theme and no touching water sides. Visible building walls get one ground-floor door
  and upper-floor windows; the border building block shows doors/windows only on the
  north side. The largest footprint in a landmark chunk carries a unique Bank, Casino,
  Armory or Precinct facade and sign; Bank/Casino are 4–8 floors, Armory/Precinct 3–6.
  Landmarks are never adjacent, and same-type landmarks stay at least 3 chunks apart.
  Street detail adds manholes, drains,
  pavement cracks, litter and deterministic sidewalk furniture while preserving the
  existing pedestrian-walk stripes; painted crossings now frame intersections on both
  road axes. Every internal intersection carries one semaphore facing northbound traffic,
  and all semaphores switch together on a 10 s green / 2 s amber / 10 s red cycle.
  Blocks are now 21×21 tiles; layout v2 fills the 15×15 interior with one guaranteed
  7–8 × 9–10 anchor, a 3-lot side strip and 1–2 end lots, giving 4–6 footprints,
  2-3-tile alleys and a mix of plazas, grass parks, dirt/sand construction lots and parking
  lots. Concrete slabs, brick pavers, grass, dirt/sand, asphalt and roofs carry subtle
  procedural texture. Flood-fill and door-reachability
  tests keep the whole walkable graph connected.
  Connected building tiles now share one footprint: one roof and style (four palettes),
  2–7 floors (2 is
  rare, 1 never appears), one south-face entrance and one window band per upper floor.
  Ground floors are 24 px, upper floors 18 px; entrances are 18 px (24 px on landmarks)
  and windows 13-15 x 8 px, with shopfronts on commercial styles and ground windows on
  the residential style. The whole footprint roof fades when the local Boss stands north of it.
  Crew support is now **1 per owned turf + 3 per active Safehouse**, every faction opens
  with four Soldiers, and each active Safehouse can recruit up to 1 Underboss / 2 Captains /
  7 Soldiers per tick. Full-map ceilings are 31/121/261/436/661 at 5/10/15/20/25.
  Equipment shops are limited to owned active Safehouses, Armories and Precincts; AI bosses
  that need gear path to the nearest of those.
- **`0.23.0` — DONE:** one fixed combat sound set with local samples for knife hits/misses, Glock, ricochet, Molotov ignition and faction elimination, synthesized MP9, Molotov throw and deaths, and weather-synced rain.
- **`0.22.0` — DONE:** offline chaptered English video tutorial in the Field Manual and
  HUD. Opening it loads the 1080p MP4 on demand, pauses music and solo simulation, and
  keeps active multiplayer running with a warning; chapters seek through HTTP Range on
  the dev server, Pages and Windows exe. The setup dialog can start interactive training
  or solo play from the video.
- **`0.21.2` — DONE:** post-merge cleanup. WebP sheets are served as `image/webp`
  by the local and Windows servers, portrait and world asset URLs share a neutral
  `core/assetUrl.js` helper, and tests cover missing-art fallback plus idle crew
  warmup.
- **`0.21.0` — DONE** Painted 2.5D waterfront, streets, buildings and characters.
  The new art follows the existing seed, camera, clock and team colors. High-density
  displays keep the same field of view and the same controls.
- **`0.20.3` — DONE:** interface readability pass. Muted HUD, Field Manual and lobby copy
  moved from the barely visible zinc-500/600 range to a consistent zinc-400 floor on the
  near-black surfaces; setup metadata, crew labels, leaderboard headers, changelog dates,
  empty states and order scopes now clear 4.5:1 contrast without turning secondary text into
  primary white.
- **`0.20.2` — DONE:** feedback and HUD efficiency pass. Clipboard actions use the async
  clipboard with a checked `execCommand` fallback, so seed/invite copy only reports success
  when the write lands; spectator leaderboard rows activate with Enter/Space and keep focus
  because unchanged board HTML is not rebuilt; unchanged action-bar labels, tips and state
  attributes are no longer rewritten every frame.
- **`0.20.1` — DONE:** three new Boss portraits (**Italian** 'Ndrangheta, **Mexican** Cartel
  and **Nigerian** Aye) wired into the HUD, multiplayer lobby and end banners, and all Boss
  portrait assets renamed to country-based files (`american`, `russian`, `japanese`, `chinese`,
  `italian`, `mexican`, `nigerian`; pending `moroccan`). The org id → country filename map lives
  in `src/ui/factionArt.js`; Mocro Maffia and Police keep the inline fallback bust. The same
  patch hardens input and setup: gameplay hotkeys ignore text-entry targets, modifier combos
  and open overlays; held Q no longer repeats armor purchases; invalid explicit seeds are
  rejected before launch; the Host tab keeps its Create Room prompt; and clicking the SFX
  toggle keeps a clean speaker label.
- **`0.17.0` — DONE:** **Molotov cocktail** boss weapon plus an **audio realism pass**.
  Bottles cost $100 (max 4), the first purchase permanently adds the `E` slot, and LMB
  throws at the cursor up to 360 px. The bottle arcs over units/cars/props and only
  buildings block it; water douses it. The landed fire is 100 px / 7 s, deals 12 damage per
  0.5 s **through armor**, refreshes a 4 s burn at 8/s after leaving, never stacks across
  overlaps, and damages every faction including the thrower's crew and Boss. Rain halves
  duration and burn; the map caps 16 live puddles. AI bosses buy bottles after the MP9 and
  throw at clusters when no ally is in the blast; all AI step out of fire. Host-authoritative
  puddles ride the snapshot, guests predict their own toss, and full fire visuals/SFX,
  Field Manual, README and tests are included. The same release rebuilds combat audio with
  camera-relative stereo panning, a procedural concrete slapback reverb, distinct Glock/MP9
  reports, jittered transients, sparse fire/glass crackle, and formant screams/groans with
  a guaranteed agony scream for fire deaths. Reverb and crackle buffers are cached per
  AudioContext; shot facts now carry the firing weapon so guests hear the right gun.
  AI self-defense fixes: a lone boss holds and returns fire at targets inside its gun range
  instead of dropping them, reloading bosses knife at point blank, ally-blocked bosses use a
  clear secondary target, and the molotov cooldown is separate from gun/knife cooldowns.
  Blood now uses directional bullet/knife spray, airborne mist and impact streaks, oxidized
  crimson-to-maroon decals and ease-out expanding death pools; fire deaths skip the pool.
  Budgets raised to 700 decals / 300 corpses / 600 air particles with 90 s corpse life;
  the measured worst-case render rose from ~3.2 ms to ~4.8 ms per frame.
- **`0.16.0` — DONE:** **Learn by Playing** tutorial launched from the Field Manual. A
  controlled 5×5 sandbox with a frozen Training Crew, scripted targets and step validation
  covers movement, sprinting, aiming, melee, right-click pathing, radar open/close, armor,
  the Glock, ammo, shooting, reloading, weapon cycling, turf capture, Safehouse building,
  recruitment, global/local orders and a final kill. The Field Manual now offers separate
  **I'm new — Teach me how to play** and **I know how to play — Let's go!** actions.
- **`0.15.0` — DONE:** two new organizations, **Nigerian Aye** (Axe Head / Chief Priest /
  Chief Butcher / Axemen) and **Mocro Maffia** (De Baas / Rechterhand / Makelaar /
  Uitvoerders); Yakuza renamed **Japanese Yakuza**. Colour is now a per-seat choice from six
  curated palettes in single-player and the MP lobby, with organisations keeping only a
  quick-play default; the host owns multiplayer choices and duplicate picks swap. All
  organizations still carry a population-grounded skin-tone palette (American, Sicilian,
  Slavic, Japanese, Chinese, Mexican, West African, North African and a multi-ethnic Police
  set); each unit picks a stable tone from its faction palette, and corpses keep it. Units
  also carry a faction-specific cosmetic silhouette independent of the selected palette:
  officer/soldier headwear (fedora, ushanka, coppola, headwrap, hood and more), facial hair,
  collar/lapel cut and one chest or mouth prop. The field manual now uses one combined
  faction/rank table with a shared-stats footer and a reserved unique-feature column. Default
  rosters, slot mapping and snapshot shape are unchanged.
- **`0.13.0` — DONE:** territory-supported crew cap (`6 + 0.6 × owned blocks`, max 400)
  replaces the grid-side quota; full-map caps are 21/141/381 at 5/15/25 with a 1/1/4 free
  opening family; setup sliders show the full-map supported ceiling and the HUD shows
  current turf support; crew corruption keeps its configured full-map denominator. Crew
  corruption and turf administration are layered instead of additive; the effective
  overhead is `1 − (1 − corruption) × (1 − administration)` and caps at 77.5%, so
  full-map/full-crew is positive. HUD adds an effective-overhead line. The recruitment
  budget is now `clamp(round(sqrt(owned) × 1.65), 4, 36)`, a 50% larger sub-linear
  production curve. Safehouses are buildable turf properties and the only spawn points:
  $3,000, 2 ticks, $100/tick upkeep, cap `min(12, 1 + owned / 15)`, round-robin spawning,
  4× capture time, capture destroys them, and the HUD/minimap/labels expose their state.
- **`0.12.0` — DONE:** capped Local Guard ring (20 seats: 2 Underbosses /
  4 Captains / 14 Soldiers), stable guard posts/facing, low-health Boss recovery/safe
  retreat, shared ranged spacing, weapon discipline (Underbosses never knife; Boss
  ranged-first, knife only as fallback), police anti-stack spacing, police heat
  hardening: grid-invariant precinct shield, full-map 100% heat floor, +20 kill-heat cap,
  cooldown-protected precinct reprisals, weighted random raid targets, assigned-target
  police pathing and floored HUD heat, plus a Boss escort gate (fewer than 3 nearby crew
  stops solo enemy/neutral expansion; isolated + threatened AI switches to Guard/Defend),
  boss cohesion (holds expansion until 3 escorts are within 325 px and collapsing Attack
  crew into the guard ring), boss threat engagement (unsupported bosses stay inside 320 px,
  prefer weak targets, retreat earlier without armor and buy armor before ammo/MP9), plus a
  10 Hz AI perception cache, single-pass firing LOS reuse, incremental spatial/collision
  bucket sync, one-pass friendly-push probing, NPC path caching, cached economy/HUD
  snapshots, and render-section profiling plus a 10 Hz radar dot cache.
  Performance instrumentation and the optimization baseline live in `PERFORMANCE.md`.
  Gates green: 668 tests, typecheck, Pages build, 10×10 and 25×25 Big Turbo simulations.
- **Previous balance pass — `0.8.2`:** balance pass on armor, corruption, tier-1
  economy/capture/caps, weapon handling and weather accuracy. Kevlar is now +600 on a
  3-tick cooldown; Underboss armor 200 and Captain armor 100; Soldiers cost $400 / $40
  upkeep, have 350 HP, capture 0.4/tick and cap at ×12 grid side. The economy now separates
  crew upkeep, linear crew corruption and power-curve turf administration into a three-widget
  Treasury / Income / Expenses summary. The Glock/MP9
  include one loaded magazine; Glock reload is 3 s; close-range damage multipliers are 90% / 95%; night and rain each add 10% miss chance.
  Spawn pass is in: reachable cached spawn points, boss-nearest fallback when a block is
  full or every clean block is contested, clean-block spawn rules (no enemy or active
  capture) for every stance, free 1/2/12
  opening squads clamped by caps, sub-linear recruitment with a
  `clamp(floor(sqrt(owned) × 1.4), 4, 16)` per-tick budget,
  frontier-first spawn queues (neutral/enemy priority per stance) allocated round-robin,
  faction-aware friendly separation, validated player start, exact corner/fallback tests
  and corrected reinforcement docs. Friendly pushing no longer slows the mover, and
  friendly units can push the boss (1.25 mass keeps him heavier to move). Mouse facing is
  independent from WASD movement; strafing/backpedaling run at 75% speed while AI keeps
  facing its target during retreats and backoffs. Sprint is 1.5× for 4 s with a 6 s
  cooldown. Camera look-ahead weights aim 0.8 / movement 0.2 over a 480 px budget, reaches
  full aim scale at 500 px cursor distance, holds its last aim lead while the cursor is over
  the HUD, and eases in/out at `dt × 2.2`.
  Weapons use one active slot: the knife is the default, **LMB**/**Space** attack with it,
  **RMB** sets canvas/radar waypoints, **E** cycles knife → Glock → MP9 over owned guns,
  purchases auto-equip, and a reload keeps running (and still refills its magazine) after
  switching to the knife. **F** is retired. Bullets hit the visible body (legs, torso, head)
  instead of only the feet circle, and retreating bosses keep knifing/firing while they can;
  when dry or reloading they face the escape path so the sprint is forward speed. The active
  weapon is drawn in the right hand (knife/Glock/MP9) and melee swings the whole arm
  and blade through the hit arc. Boss identity is input in single-player (default
  `Player`); multiplayer human seats default to `Player1`–`Player4` and AI seats to
  `AI 1`–`AI N`. World labels read `Boss <Name> (American Mafia)`.
  **0.8.2 fine-tuning:** reinforcements spawn only on clean owned blocks (no enemy and no
  active capture), falling back one block behind a contested front; turf administration is
  `55 × (owned / total)^1.6`; the recruit budget is
  `clamp(floor(sqrt(owned) × 1.4), 4, 16)`.
  `BALANCE.md`, the field manual and locked tests are updated in the same change.
  Version `0.8.2`.
- **Earlier work — `refactor/0.9.0-anti-snowball`:** anti-snowball pass.
  - **Night/rain stealth:** ranged AI aggro is scaled by **1.0** day clear, **0.8** night
    clear, **0.9** day rain and **0.7** night rain; melee aggro stays 500 px.
  - **Police faction:** non-playable `POLICE` with pistol-armed `COP` units (450 HP, 100
    armor, speed 130, radius 12, 2/s neutral regen, 0.5 capture) and MP9-armed
    `SPECIAL_FORCE` units (450 HP, 300 armor, speed 125, 4/s neutral regen, 0.8 capture,
    more black gear). Neither uses a knife.
  - **Heat:** `base = owned / total map × 100`. Kill heat uses a map-size tempo
    (`sqrt(clamp(15 / gridSide, 0.5, 3))`): gain `+0.1 × tempo` per enemy/police kill and
    decay `−0.5 / tempo` per hourly tick. At 15×15 this is +0.1 / −0.5; 5×5 is +0.173 /
    −0.289 and 25×25 is +0.077 / −0.645. Clamped 0–100 and exposed in the top-bar stats and
    faction leaderboard.
  - **Raids:** at **≥30%** heat send **2 cops per block**, then **+2 per 10%** heat
    (40% → 4, 50% → 6, 60% → 8, 70% → 10, up to 16 at 100%); each raid hits
    **`ceil(grid side / 5)`** distinct owned blocks (**1/2/3/4/5** at 5/10/15/20/25 side),
    each with the full cop count.
  - **Special Force:** 1 unit total at **60%** heat, then **2/3/4/5 per block** at
    70/80/90/100%. At 70% on 10×10 that is 2 × 2 = **4 Special Force**.
    Hordes spawn every **2 × grid side** ticks and stack while heat stays at 30%+; existing
    cops do not block the next spawn. Targets are random among the safest owned blocks.
  - **Police alert:** the targeted human player gets a black-and-white top-center POLICE
    warning for 10 seconds; guests receive it through an ephemeral `POLICE_RAID` event.
  - **Police objective:** neutralize syndicate turf to **Neutral**, then path to the nearest
    living syndicate block. After all turf is Neutral, hunt any surviving enemy unit. If the
    last syndicate unit dies while police survive, stop the match and show **“Police cleaned
    the city!”**. Cops are hostile to every syndicate and cannot be bribed.
  - Snapshots carry `factionKillHeat`; guest HUD heat stays host-authoritative.
  - **Multiplayer FX parity:** guests derive damage numbers, blood, armor feedback, death
    text/corpses and slash arcs from snapshot HP/armor/timer deltas, including friendly NPCs.
    SHOT events now also carry miss/impact data for muzzle flashes, casings and MISS text.
  - **Boss combat posture:** bosses keep their gun and back off from other ranged units
    instead of closing to melee. Melee is a last resort: gun not ready, or a melee enemy
    while supported/allied or on own turf. A boss with no nearby allies patrols toward the
    nearest friendly troops, then the nearest owned turf.
  - **Boss retreat targeting:** retreating bosses now choose the turf with the most living
    friendly troops to regroup; when no allies exist they pick the nearby turf with the
    fewest enemies, preferring a direction away from the threat. Each sprint leg remains
    ~280 px and re-evaluates while danger persists.
  - **Soundtrack:** replaced the two procedural tracks with a static music playlist from
    `docs/assets/music/`. `tools/sync-music.ps1` generates `playlist.json`; the Pages build
    replaces only generated HTML/CSS/JS and preserves `docs/assets/`, so audio is not
    duplicated. Music toggles ON/OFF, auto-advances in natural filename order and loops
    while ON.
  - **Spectator mode:** single-player setup offers **Spectate an AI-only match**. All 2–4
    factions (including the former player slot) run under AI, no player boss spawns, and the
    camera pans with WASD/arrows or minimap right-click. Gameplay controls are hidden and
    command dispatch is blocked; victory and police-victory notices name the winning faction.
  - **Faction palette:** every syndicate now has widely separated coat/accent/badge colors:
    American Mafia lime-green, Russian Bratva ocean blue, Japanese Yakuza crimson, Chinese Triads
    gold, Sicilian Mafia violet, and Mexican Cartel turquoise. Turf tint, minimap swatches,
    lobby/HUD badges and sprite ties/hat bands all use the same faction colors, and armored
    syndicate units keep their coat visible under a translucent neutral vest.
  Version `0.10.1`.

Phases 3–5 are complete and merged. `0.8.x`, `0.9.0`, `0.10.1` and `0.11.0` have
merged and been tagged. `0.12.0` is complete on `refactor/0.12.0-balance-mechanics` and
awaiting merge and tagging. Future ideas and optional tasks are listed below.

## Phase 3 — DONE (`0.4.11`)

Delivered: `createGameState()` reset factory; shared unit contract with the player as a
local singleton outside `state.npcs`; one damage/slash/movement pipeline; unified local +
remote command dispatch; fixed `1/120` timestep with render-time presentation; `sim/`
fully headless; seeded 600-step headless, command-equivalence and fixed-step tests.
Implementation details live in `ARCHITECTURE.md`; step history is in git.

## Phase 4 — DONE (`0.4.19`)

Delivered:

1. **Net split (`0.4.12`–`0.4.17`):** `transport.js`, `protocol.js`, `lobby.js`,
   `ui/lobbyUI.js`, `guest.js`, `host.js`; `mpNet.js` is now a composition facade.
2. **Snapshot apply (`0.4.18`):** one per-snapshot `Map<id, unit>`, object reuse, new-unit
   insertion and set-diff deaths; apply is O(n) instead of O(n²).
3. **Security (`0.4.15`):** lobby and HUD standings build safe DOM; peer names are never
   parsed as HTML. Canvas `fillText` is safe.
4. **Hidden-host resilience (`0.4.19`):** `core/hiddenSim.js` runs fixed steps from a 16 ms
   timer while `document.hidden`; rAF resumes and the accumulator resets when visible.
   Guests never simulate. Browsers may still throttle background timers.
5. **Versioning:** `GAME_VERSION` is bumped for every commit-sized step.

## Phase 5 — DONE (`0.4.22`)

Delivered:

1. **Tests (`0.4.20`):** targeted guest snapshot ordering/sender/malformed checks,
   unknown-chunk generation, duplicate host HELLO and remote command routing. Removed the
   duplicate balance assertions from `config.test.js`; capture rates, caps/clamps,
   elimination/victory and malformed commands were already covered.
2. **Type checking (`0.4.21`):** `jsconfig.json` with `// @ts-check` opt-in, JSDoc on clean
   core/net modules, and `tools/typecheck.ps1` using an ignored native `tsc.exe`. No npm or
   transpilation.
3. **Docs/deploy (`0.4.22`):** README/architecture/deploy/smoke docs refreshed; `docs/` is
   pure esbuild output and never hand-edited; static validation tooling is listed in
   `AGENTS.md`, `README.md` and the zero-build skill.
4. **Closure (no version bump):** deployed Pages validation moved to FUTURE by owner
   decision. Planning/status documentation changes do not require a patch release.

## FUTURE — TO BE DECIDED

These are outside the closed phases and are not scheduled.

### Deployed GitHub Pages validation

- Run after merge with Pages set to the published branch and folder `/docs`.
- Check module MIME/types, relative paths, CDN loading, invite links and multiplayer.
- Confirm `/docs/` loads, `/docs/tests/...` returns 404, no tests/source are served through
  the site, and the console is clean.

### Chunk deltas

- Current: every snapshot carries full chunk state.
- Idea: `INIT_MATCH` full chunks; snapshots only dirty faction/capture state; full resync
  ~5s; guest generates unknown chunks from the seed.
- Revisit after measuring snapshot size/rate on a large map.
- Tradeoffs: bandwidth/CPU win; dirty-tracking and resync complexity; wire change and
  protocol/version bump.

### NAT / TURN connectivity

- Current: Trystero uses STUN only; Nostr relays are signaling only.
- Idea: surface `peer-connect-failed` with a clear message; optional `turnConfig` with no
  default credentials; optional `?netdebug=1` panel for relay sockets, peer connection
  type, RTT and `turnConfigured`.
- Hosted/self-hosted options: Cloudflare Realtime TURN, Metered Open Relay, coturn/eturnal/
  Pion TURN.
- Tradeoffs: helps strict-NAT peers; adds a service, credentials, bandwidth/latency and
  credential-handling risk. Do not commit long-lived TURN credentials to a public page.
- Decision needed before implementation.

## Pitfalls / known bugs

- Hidden host timers can still be throttled by the browser; keep the host tab visible when
  possible. `core/hiddenSim.js` is a mitigation, not a guarantee.
- ESM: relative imports need `.js`; no top-level reads in cycles; modules are deferred;
  `file://` is blocked. Test over http.
- A* uses a linear open list; fine at current node counts; optimize only if profiling says so.
- Prefer no gameplay-number changes during structural refactors unless intentional; lock
  balance changes in `tests/balance.test.js`.

## Out of scope

- No npm/build/bundler/TypeScript transpilation, frameworks or asset pipeline.
- No gameplay rebalancing or new features unless explicitly requested.
- No Web Workers or server infrastructure.
- Keep Tailwind and Trystero vendored and pinned: Tailwind is compiled at build time and
  Trystero ships in `src/vendor/`, so the page never fetches third-party code at runtime.
  Refresh both with `tools/vendor-assets.ps1 -Force`, then rebuild `docs/`.
