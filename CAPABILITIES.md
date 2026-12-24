# Capabilities

Index of shipped player-facing capabilities for Hrodic's Mafia 2D (`0.21.2`). Every row has a
stable ID (`CAP-01` …) so other documents can reference a capability without restating it.
IDs are stable labels, not a sequence: rows are grouped by area.

This file is the *what* and *where*. It is not a second tuning sheet: `BALANCE.md` owns
numbers, `TACTICS.md` owns AI intent, `ARCHITECTURE.md` owns module flow, `PLAN.md` owns
release history, and `PERFORMANCE.md` owns measurements. Add or change a row in the same
commit as the capability; do not list unshipped ideas here.

## World and match

| ID | Capability | What it covers | Where |
|---|---|---|---|
| CAP-01 | Seeded city generation | Procedural 5×5–25×25 city: 21×21 blocks with promenades, parking lanes, synchronized semaphores, layout-v2 buildings, textured surfaces, a themed city limit, and a seeded layout shared by all peers. | `ARCHITECTURE.md` (World); `src/world/`; `BALANCE.md` (Match & world defaults) |
| CAP-02 | Match setup and presets | Grid size, economy tick, income tier and faction count, plus an AI-only spectator start; setup sliders show the full-map crew ceilings, text fields and sliders keep native keyboard input, and invalid explicit seeds are rejected before launch instead of silently randomizing. The Host tab keeps its Create Room prompt until a room exists. In-game restarts reopen Single Player or the prior multiplayer seat (host/join) instead of the Field Manual. | `BALANCE.md` (Match & world defaults, Setup presets); `src/ui/menus.js`; `src/ui/input.js` |
| CAP-03 | Learn by Playing tutorial | A controlled 5×5 sandbox that teaches movement, sprinting, aiming, melee, right-click pathing, the shop, radar, armor, the Glock, ammo, shooting, reloading, weapon cycling, capture, Safehouses, recruitment, orders and a final kill with step validation. | `ARCHITECTURE.md` (UI); `PLAN.md` (`0.16.0`); `src/ui/menus.js` |
| CAP-04 | Syndicates and identity | Eight organizations with four-rank hierarchies and per-syndicate titles, population-grounded skin palettes, six seat color palettes, faction-specific silhouettes, and a non-playable Police faction. | `BALANCE.md` (Unit ranks); `src/config/organizations.js` |
| CAP-05 | Territory and victory | Block-by-block capture; boss death eliminates a syndicate; victory/defeat with city-free and police-victory endings. | `ARCHITECTURE.md` (Territory); `src/sim/territory.js` |
| CAP-24 | World seeds | Choose, randomize or copy a seed; invalid explicit seeds are rejected before launch instead of silently randomizing, copy actions only report success when the clipboard write lands, guests inherit the host's seed, and same-seed rematches replay the map. | `ARCHITECTURE.md` (World); `src/core/rng.js`; `src/ui/menus.js` |

## Crew, economy and orders

| ID | Capability | What it covers | Where |
|---|---|---|---|
| CAP-06 | Hourly economy | Center-weighted neighborhood income; operating costs, turf administration, crew corruption and the legal/admin take are paid in order; treasury, negative cash and auto-recruitment. | `BALANCE.md` (Economy); `src/sim/economy.js` |
| CAP-07 | Safehouses and recruitment | Safehouses are buildable turf properties and the only recruitment spawn: cost/upkeep/build time, ownership cap, contest and capture rules, round-robin spawning. Crew Management shows the C shortcut and ready/blocked/building/built status colours. | `BALANCE.md` (Safehouses); `src/sim/units.js` |
| CAP-08 | Crew support and caps | Crew support comes from owned turf and active Safehouses; the rank split and the configured full-map denominator drive caps and corruption. | `BALANCE.md` (Rank caps); `ARCHITECTURE.md` (Units and recruitment) |
| CAP-14 | Orders and command layer | Per-faction global Defend/Expand and local Guard/Attack orders, Orders UI, command dispatch and snapshot sync. | `TACTICS.md` (Command layer); `src/sim/tactics.js`; `src/ui/commandBridge.js` |

## Combat

| ID | Capability | What it covers | Where |
|---|---|---|---|
| CAP-09 | Movement and camera | WASD/arrows, A* waypoint movement, friendly pushing and separation, boss sprint, weighted camera look-ahead. | `BALANCE.md` (Movement & facing, Camera look-ahead, Push & separation); `src/sim/movement.js` |
| CAP-10 | Knife and firearms | Knife arc/cleave, Glock 19 and MP9, distance accuracy with night/rain penalties, magazines/reloads/reserves, body-sized hitboxes, friendly fire, critical hits. | `BALANCE.md` (Combat); `src/sim/combat.js` |
| CAP-11 | Molotov and fire | Boss-only thrown fire: $50 bottles capped at 3 with a 3-purchase restock each economy tick, 0.5 s prime plus distance-scaled flight, an expanding/shrinking directional oval, armor-ignoring damage and burn, a ranged miss penalty while burning, rain reduction, AI throws/avoidance, host-synced fires. | `BALANCE.md` (Molotov cocktail); `src/sim/fire.js`; `src/render/fireFx.js` |
| CAP-12 | Shop and loadout | The B shop at an owned active Safehouse, Armory or Precinct, selling Glock, MP9, ammo, Molotov and armor in that order: the MP9 has no Glock prerequisite, while ammo needs an owned gun; rows show the 1–5 menu key plus T/Q/Y quick keys; free Armory stock; E cycles owned weapons. | `BALANCE.md` (Combat); `src/ui/actionBar.js`; `src/sim/combat.js` |
| CAP-13 | Protection and recovery | Kevlar armor, friendly-turf HP regeneration, and night/rain stealth for ranged aggro. | `BALANCE.md` (Armor & sprint, Night & rain accuracy); `src/sim/regen.js` |

## AI and police

| ID | Capability | What it covers | Where |
|---|---|---|---|
| CAP-15 | AI tactics | Adaptive order switching with cooldown, capped guard rings, boss shopping trips, boss survival/retreat, ranged hold bands, target priority and police anti-stack. | `TACTICS.md` (Operational directives); `BALANCE.md` (AI tactics); `src/sim/ai.js` |
| CAP-16 | Police heat and raids | Turf, landmark and kill heat; precinct shield; escalating cop counts and Special Force; weighted target selection, reprisal raids, horde cadence and the POLICE alert. | `BALANCE.md` (Police heat & raids); `src/sim/police.js` |
| CAP-17 | City landmarks | Deterministic Armory, Precinct, Casino and Bank blocks with facades: free Armory gear, heat shield and reprisal, income multipliers and attention heat. | `BALANCE.md` (City landmarks); `src/world/city.js`; `src/sim/police.js` |
| CAP-18 | Police tracker and feed | Living cops/Special Force, police kills, targeted syndicates, and a 100-entry live event feed. | `ARCHITECTURE.md` (UI); `src/ui/hud.js` |

## Presentation and platform

| ID | Capability | What it covers | Where |
|---|---|---|---|
| CAP-19 | HUD and radar | Boss/economy telemetry, crew management, action bar with cooldowns, faction leaderboard, and a 168 px / 672 px city radar with owner-tinted landmark glyphs. HUD and Field Manual muted copy stays at a readable zinc-400 floor on the near-black surfaces. | `ARCHITECTURE.md` (UI); `src/ui/hud.js`; `src/render/minimapLayout.js`; `styles.css` |
| CAP-20 | Match summary and rematch | Winner-first end screen with a per-faction scoreboard and a same-seed rematch. | `ARCHITECTURE.md` (UI); `PLAN.md` (`0.11.0`); `src/ui/menus.js` |
| CAP-21 | Spectator mode | Follow a boss from the leaderboard (click, Enter or Space) or pan to a live-feed event, release with WASD/arrows or right-click, and 1×/2×/4× speed in single-player. | `ARCHITECTURE.md` (Composition root, UI); `src/main.js`; `src/ui/input.js` |
| CAP-22 | Combat presentation and audio | Directional blood, decals, corpses and fire FX; one fixed combat sound set with local samples for knife hits/misses, Glock, ricochet, Molotov ignition and faction elimination, plus synthesized MP9, Molotov throws, deaths, stereo reverb and crackle; static soundtrack playlist. | `ARCHITECTURE.md` (Audio, Rendering); `PERFORMANCE.md` (Blood & corpse budget); `src/audio/`, `src/render/` |
| CAP-23 | Multiplayer | Host-authoritative P2P for 2–4 seats: lobby invite codes/links, human/AI seats, snapshot interpolation, guest-derived combat FX and AI takeover on disconnect. | `ARCHITECTURE.md` (Networking); `tests/mp-harness.html` |
| CAP-25 | Weather and time | Stereo rain ambience follows visible rain. Day/night/rain cycle driving accuracy penalties, ranged aggro stealth and molotov rain reduction. | `BALANCE.md` (Weather & time); `src/core/weather.js` |
| CAP-26 | Offline assets | No third-party code at runtime: Tailwind compiles to a static stylesheet and Trystero ships vendored, so the page and the Windows exe load with no CDN; single-player and same-origin multi-tab play work without network. Cross-machine play still needs the public signaling relays. | `ARCHITECTURE.md` (Architecture summary, Networking); `src/vendor/`; `tools/vendor-assets.ps1`; `tools/build-pages.ps1` |
| CAP-27 | Boss portraits | Seven of eight syndicates ship country-named Boss portraits (American, Russian, Japanese, Chinese, Italian, Mexican, Nigerian) used in the HUD brand frame, the multiplayer lobby seats, and the victory/defeat banners; Mocro Maffia and Police fall back to an inline silhouette, and the seat palette tints the tile ring rather than the portrait. | `ARCHITECTURE.md` (UI); `src/ui/factionArt.js`; `docs/assets/portraits/`; `assets-src/README.md` |
| CAP-28 | Painted city and crews | A 2.5D city with dusk reflections, distinct landmark entrances, period vehicles and front and rear views of all eight syndicates and the police. Coats use the selected team colors. | `ARCHITECTURE.md` (Rendering), `src/render/`, `docs/assets/noir/`, `assets-src/README.md` |
| CAP-29 | Video tutorial | Watch a chaptered walkthrough from the Field Manual or HUD, then practice or start solo play from setup. | `src/ui/tutorialVideo.js`, `docs/assets/video/how-to-play-en.mp4` |

## Keeping the index honest

- One row per capability a player can actually reach in the current build.
- Keep IDs stable once published; add a new ID instead of renumbering.
- Prefer a one-sentence summary plus a pointer, not a copy of the tuning numbers.
- A row change that a player can see also updates the Field Manual summary and changelog.
- When a capability is removed, mark the row **Removed in `x.y.z`** for one release and then
  delete it.
