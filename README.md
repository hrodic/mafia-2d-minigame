# Hrodic's Mafia 2D

A top-down 2D mafia turf-war game. Play a syndicate Boss in a procedurally generated
city: capture neighborhoods, earn hourly income, auto-recruit a crew, and eliminate
every rival Boss. Play solo against AI syndicates or host/join a **2–4 player P2P
multiplayer** match where each human controls a rival family.

**Zero-build static game** — plain HTML/CSS/JavaScript, native ES modules, no npm, no
bundler, no server. The GitHub Pages artifact in `docs/` is produced by minifying each
source module with esbuild (no bundling).

## Features

- Procedural city of 5×5–25×25 district blocks (seeded, so multiplayer peers match).
  Every block is 21×21 tiles with a two-tile promenade; one promenade edge is a seeded
  3–5 bay parking lane (two tiles per bay) with 1–3 parked cars in real car colours.
  Internal intersections carry synchronized semaphores (10 s green, 2 s amber, 10 s red).
  Layout v2 fills each 15×15 interior with 4–6 buildings, a guaranteed 7×9 anchor,
  2-3-tile alleys and a mix of plazas, grass parks, dirt/sand construction lots and parking
  lots. Concrete, pavers, grass, dirt, asphalt and roofs carry subtle procedural texture.
  Connected building tiles render as
  one footprint with 2–7 floors and one
  entrance each.
- **Learn by Playing tutorial:** the Field Manual now opens with two choices. New players
  can enter a controlled 5×5 sandbox that teaches movement, sprinting, aiming, melee, the
  shop, the radar, turf capture, Safehouses, recruitment, orders and a final kill with
  highlighted controls and step-by-step validation. Experienced players can jump straight
  into match setup.
- 8 syndicate organizations, 2-4 per match, 4-rank hierarchy (Boss / Underboss /
  Captain / Soldier) with per-syndicate titles (Boss, Pakhan, Sottocapo, De Baas …) and
  per-rank costs, upkeep, caps and weapons. Each organization carries a population-grounded
  skin-tone palette (American, Sicilian, Slavic, Japanese, Chinese, Mexican, West African,
  North African and multi-ethnic Police), so units vary within their syndicate. Each seat
  can also choose from six curated colour palettes in single-player and the MP lobby; the
  host controls multiplayer choices and duplicate picks are swapped automatically. Units
  keep a faction-specific cosmetic identity independent of colour: headwear, facial hair,
  collar cut and one chest prop (fedora, ushanka, coppola, headwrap, hood and more). A
  non-playable Police faction adds pistol-armed cops and MP9-armed Special Force units.
- Hourly economy: neighborhood income; crew and Safehouse upkeep are paid first, then
  turf administration, linear crew corruption and a 30% citywide legal/administration take
  from the remaining profit. Negative cash, auto-recruitment and treasury.
- Reinforcements start with four free Soldiers, then each tick can add up to
  **1 Underboss / 2 Captains / 7 Soldiers per active Safehouse**.
- Safehouses are the only recruitment spawn points. Build one with **C** while the Boss
  stands on a secure owned turf: **2× the turf's income**, 3 ticks, **15% of the turf's
  income per tick** upkeep. The cap is
  `min(12, 1 + floor(owned blocks / 15))`; the starting HQ counts. One project at a time;
  capturing the turf destroys the Safehouse, and Safehouse capture takes 4× normal time.
  Active Safehouses spawn recruits round-robin;
  a crowded but safe Safehouse may use loose same-block spacing, while contested
  Safehouses are skipped. No arbitrary-turf fallback. The HUD warns when recruitment is
  halted by missing/contested Safehouses, and the event feed reports construction,
  completion and loss.
- Crew support comes from territory and Safehouses: **1 crew per owned turf + 3 per active
  Safehouse**. A full 5×5 town supports 31 crew, a 10×10 121, a 15×15 261 and a 25×25
  metropolis 661. The split is **1 Underboss / 2 Captains / 7 Soldiers per 10 crew**, so
  the opening four crew are Soldiers. The full-map setup ceilings are 22/6/3, 85/24/12,
  183/52/26, 306/87/43 and 463/132/66 (Soldiers/Captains/Underbosses). Crew corruption is
  still measured against that full-map configured cap.
- Friendly pushing separates units without slowing the mover; friendly units can push the
  boss too, but his 1.25 mass makes each shove slower.
- Combat: the knife is the default active weapon (arc, up to 3 targets), plus a
  purchasable Glock 19 9mm for bosses (underbosses carry it), distance-based accuracy with
  night/rain penalties, a 10-round magazine, 3s reload, body-sized bullet hitboxes, friendly
  fire, distance falloff, kevlar armor, and critical hits (5% base, 20% from behind, 2× damage).
- Blood: directional bullet exit spray and entry back-spatter, wide knife-cut arcs, airborne
  mist and droplets that leave elongated floor spatter, oxidized crimson-to-maroon decals,
  and death pools that expand with an ease-out curve and darken as they coagulate. Fire-only
  deaths leave a charred corpse without a fresh blood pool.
- Night and rain stealth: ranged AI aggro shrinks to 80% at night, 90% in daytime rain and
  70% at night in rain. Melee aggro is unchanged, so knives still close at full range.
- Boss-only MP9 SMG upgrade ($4,000, after the Glock): 20 rounds, 0.1s automatic fire
  while left mouse is held, 700px reach (30% hit in the last 100px), same damage.
- **Molotov cocktail** (boss only, $100 per bottle, max 4): aim at the cursor up to 360px
  and throw. The bottle arcs over units, cars and props; only buildings stop it, and water
  douses it. The 100px puddle burns for 7s, dealing 12 damage every 0.5s **through armor**
  and refreshing a 4s burn at 8/s after a unit leaves. Overlapping fires never stack.
  Friendly fire is on for every faction, including your own crew and Boss; rain halves the
  puddle and burn. The 3 s throw cooldown is independent of the gun/knife cooldown, so
  throwing does not silence your weapon. The first bottle permanently adds the molotov slot.
- Buy menu (**B**): $2,000 armor (+600, 3-tick cooldown), $20 for 20 rounds of
  active-weapon ammo, $1,000 Glock 19 (one loaded magazine), $4,000 MP9 (one loaded
  magazine) and $100 molotov bottles. Boss-only shop, only at your own active Safehouse,
  Armory or Precinct; Armory purchases are free, Casinos/Banks/plain turf are locked.
  Purchases keep the menu open. Buying a gun equips it immediately. Finite boss magazine
  reserves (20 pistol / 10 MP9); **E** cycles knife → Glock → MP9 → Molotov → knife using
  only owned weapons.
- Friendly-turf HP regeneration (Boss 5, Underboss 4, Captain 2, Soldier 1 per second)
  while not taking damage.
- Boss-only sprint (1.5× for 4 s, 6 s cooldown).
- Weighted camera look-ahead: 0.8× aim + 0.2× movement, scaled to full at a 500 px cursor
  radius, capped at 480 px, and holding its last aim lead while the cursor is over the HUD.
- Boss identity: single-player defaults to `Player`, multiplayer humans to `Player1`–`Player4`
  and AI seats to `AI 1`–`AI N`; world labels read `Boss <Name> (American Mafia)` or
  `Patrón <Name> (Mexican Cartel)`.
- Territory capture block by block; boss death eliminates a syndicate; victory/defeat
  with spectator mode. Single-player can also start as an AI-only spectator match.
- **Spectator controls:** click a faction leaderboard row to follow that Boss; `WASD`/arrows
  or right-click releases the lock. Single-player spectating supports **1× / 2× / 4×** speed.
- **City landmarks:** deterministic Armory, Police Precinct, Casino and Bank blocks.
  Each landmark chunk gets a distinctive south-facing frontage and sign. Owned Armories
  make Boss gear free; Precincts use the owned share of all precincts for a
  grid-invariant heat shield (all precincts = 0.5625× heat), and losing one at 30%+ heat
  triggers one cooldown-protected reprisal raid. Casinos pay 4× income and Banks 2×.
  Landmarks also add attention heat in bonus order: **Casino +2, Bank +1.5, Armory +1,
  Precinct +0.5** each. Same-type landmarks stay at least 2 blocks apart; HQ corners are excluded.
- **Police tracker & live feed:** a persistent collapsible police card shows living cops,
  Special Force, police kills and targeted syndicates. The collapsible/scrolling live feed
  keeps the last 100 boss kills, eliminations, raids, cleared raids and turf/landmark flips.
- **Winner-first match summary:** the end screen names the winning syndicate, shows a
  “You won / You lost / Spectating” line and a full per-faction scoreboard (turf, peak,
  kills, deaths, earned cash, raids, status), plus **Rematch (Same Seed)**.
- **City-free ending:** if every Boss dies, the syndicates retreat, orphan units leave and
  the city is free. If police wipe out every syndicate unit first, police win.
- **Adaptive AI orders:** AI factions switch Global Expand/Defend and Local Attack/Guard
  from danger, police pressure, threatened turf and empire size with a 4 s cooldown; human
  orders are never overwritten.
- **Capped guard ring:** Local Guard keeps at most **20 guards per Boss**
  (2 Underbosses / 4 Captains / 14 Soldiers); excess crew keep their global orders instead
  of clustering.
- **Boss shopping:** AI bosses that need a gun, armor, ammo, the MP9 or molotov bottles
  head for the nearest owned Safehouse, Armory or Precinct; Casinos/Banks/plain turf are
  not shops.
- **Boss survival:** solo/low-health Bosses enter recovery at 55% HP, seek safe friendly or
  owned turf (Armory preferred) and keep retreating until 68% HP instead of stopping near
  the threat; recovering Bosses stay ranged. A Boss with fewer than **3 nearby crew** is
  isolated and will not expand into enemy or neutral turf — it regroups or holds until the
  escort arrives. With 3 escorts but fewer than 3 within 325 px, it holds while Attack crew
  collapse into the guard ring. Unsupported Bosses never chase beyond **320 px**, prefer weak
  targets over distant Bosses/ranged squads, but hold and return fire at anything inside
  their gun range, retreat earlier when unarmored and outnumbered, and buy armor before
  ammo/MP9 when threatened.
- **Ranged spacing:** gun units keep a hold band (Boss 180–420 px, Underboss 170–380 px,
  Cop 160–360 px, Special Force 200–440 px) instead of charging into melee. A blocked shot
  forces them to move, and gun ranks never fall back to the knife — only a dry or blocked
  Boss draws it.
- **Police anti-stack:** cops stop at their band edge and sidestep out of a cop’s firing
  lane instead of queueing up behind each other.
- Neighborhood income is center-weighted inside its tier: 65% of the roll comes from
  map-center proximity and 35% from the seeded PRNG, so downtown blocks pay more than
  corners without leaving the selected Low/Mid/High band. Starting HQ corners use the same
  generated roll as any other turf.
- Police heat: every syndicate's turf share, owned-landmark attention heat and kill heat is
  shown in the HUD. Kill heat is
  map-size scaled: at 15×15 it is **+0.1 per kill** and **−0.5 per hour**; smaller maps gain
  more and cool slower, larger maps gain less and cool faster. Kill heat is capped at **+20**
  so killing police raises heat without creating an endless spiral. Precincts use the owned
  share of all precincts: owning every precinct is always **0.5625×** heat on any grid, owning
  half is **0.75×**. Owning the whole map always forces **100% heat**, precincts or not.
  Raids scale with heat: **2 cops per block at 30%**, **4 at 40%**, **6 at 50%**, **8 at 60%**,
  **10 at 70%**, up to **16 at 100%**. Each raid also hits one owned block per 5 grid-side
  steps: **1 block at 5×5**, **2 at 10×10**, **3 at 15×15**, **4 at 20×20** and **5 at 25×25**,
  with every selected block receiving the full cop count. Target blocks are weighted random —
  empty blocks are likely, but no player can guarantee a raid spawns on a bait block. From
  **60% heat** the raid also sends **Special Force** units (300 armor, MP9): one at 60%, then
  one more per 10% per selected turf from 70% onward. Police units never use a knife — they
  keep firing their pistol/MP9. Cops regenerate **2/s** and Special Force **4/s** while
  standing on neutral turf. Police are hostile to every syndicate, neutralize captured turf
  back to Neutral and then move to the next syndicate block, preferring the faction whose
  heat spawned them. Losing a precinct at 30%+ heat sends one reprisal raid, with its own
  cooldown so it cannot double-spawn, chain, or stack on a live squad. If every syndicate
  unit dies while police survive, the match ends with **“Police cleaned the city!”**. Hordes
  keep arriving every
  **2 × grid side** ticks (5×5 → 10, 10×10 → 20, 15×15 → 30, 20×20 → 40, 25×25 → 50) while
  heat stays at 30%+; existing cops do not block the next horde. The targeted human player
  gets a short black-and-white **POLICE** alert. There is no bribe mechanic.
- Boss/economy HUD, crew management, bottom combat bar with cooldowns and a faction
  leaderboard (turf, kills, deaths, police heat).
- City radar minimap with a 168px default view and a 672px expanded view (capped by the
  viewport); landmark glyphs are tinted by the owning faction.
- Synthesized Web Audio SFX with camera-relative stereo panning, a procedural concrete
  slapback reverb, per-shot micro-variation, sparse fire/glass crackle, formant-filtered
  death groans and distinct Glock/MP9 reports; reload and shop-purchase foley is local-player
  only, so AI and other peers never broadcast it (on by default, 100% master) plus a static soundtrack playlist
  from `docs/assets/music/` (off by default; 50% volume, auto-advances and loops while ON).
- Host-authoritative P2P multiplayer with lobby, short invite codes/links, human/AI
  seats, snapshot interpolation, guest-derived combat FX (damage numbers, blood, corpses,
  slash arcs) and AI takeover on disconnect.

Full tuning surface: [`BALANCE.md`](BALANCE.md). Performance benchmarks and optimization
log: [`PERFORMANCE.md`](PERFORMANCE.md).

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
| B or Buy button | Open the shop at your Safehouse, Armory or Precinct (1 armor · 2 ammo · 3 Glock 19 · 4 MP9 · 5 Molotov) |
| 1 / 2 / 3 / 4 / 5 (shop open) | Buy armor / 20 rounds for the active gun / Glock 19 / MP9 / one molotov bottle |
| G (global orders) | Global stance: 1 Defend · 2 Expand (default Expand) |
| L (local orders) | Local order: 1 Guard · 2 Attack (default Attack) |
| Q or B → 1 | Quick-buy kevlar armor |
| T or B → 2 | Quick-buy 20 rounds of 9mm ammo for the active gun (best owned gun with the knife out) |
| M or radar button | Expand / collapse the City Radar |
| Crew Management panel | Recruit toggles/caps, Treasury / Income / Expenses summary |
| Single-player setup | Boss name defaults to `Player`; label reads `Boss <Name> (Syndicate)` |
| Spectator match | Single-player setup → **Spectate an AI-only match**; all 2–4 factions run AI and WASD/arrows pan the camera |
| Utility buttons | Music, SFX, Tip me (Ko-fi), New Game |

## Run locally

Any static file server works. From the repo root:

```sh
python -m http.server 8000
# or use the VS Code Live Server extension, or:
powershell -ExecutionPolicy Bypass -File tools/serve.ps1 -Port 8123
```

Open `http://localhost:8000/` (or the port you chose). ES modules do not load from
`file://`, so a server is required.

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

- downloads a local `tools/esbuild.exe` if missing (ignored by git),
- minifies each `src/**/*.js` into `docs/src/` without bundling,
- copies `index.html`, `styles.css` and `.nojekyll` into `docs/`,
- regenerates `docs/assets/music/playlist.json` and preserves `docs/assets/` in place,
- does not copy tests or test pages.

Commit `docs/` after rebuilding. **Never hand-edit `docs/`** — it is pure generated output.
GitHub Pages settings: Deploy from a branch, then your published branch, folder `/docs`.
Rebuild and commit `docs/` whenever source changes.
published branch → `/docs`**. Rebuild and commit `docs/` whenever source changes.

The game needs network access for the Tailwind CDN and, for cross-machine multiplayer, the
Trystero signaling CDN; same-origin multi-tab play works offline via the local bus.

## Tests

Zero-dependency browser test suite:

```
http://localhost:8000/tests/tests.html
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
90s, molotov bottles from spare cash). The setup is selectable: grid size, economy tick, income tier and faction count.
Default is **Turbo 10×10**; **Big Turbo 25×25** is the large stress preset. It reports
world/faction/boss sanity and optional perf counters. **Run it at least once before
pushing every MINOR version bump** and confirm `PASS`.

## Tech

- Vanilla JavaScript ES modules, Canvas 2D rendering, Tailwind CSS via CDN.
- Web Audio API synthesis, seeded PRNG world generation, A* pathfinding.
- Multiplayer: Trystero WebRTC signaling (`nostr`/`mqtt` from CDN) + same-origin
  BroadcastChannel/localStorage fallback; host simulates, guests stream input.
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

- [ARCHITECTURE.md](ARCHITECTURE.md) — layers, modules, data flow, netcode, testing.
- [TACTICS.md](TACTICS.md) — current AI operational stance, directives and rules of engagement.
- [EVENTS.md](EVENTS.md) — implemented event-bus contract (catalog + subscribers).
- [PLAN.md](PLAN.md) — phased development plan and current status.
- [AGENTS.md](AGENTS.md) — workflow contract for AI/human contributors.
- `.opencode/skills/` — task skills auto-discovered by OpenCode (zero-build workflow,
  multiplayer debug, UI design).

## Support

The in-game **☕ Tip me** button in the top bar opens the Ko-fi popup. If the widget is
unavailable it falls back to [ko-fi.com/hrodic](https://ko-fi.com/hrodic).

