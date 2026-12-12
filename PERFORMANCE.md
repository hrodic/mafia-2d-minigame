# PERFORMANCE.md — benchmarks and optimization log

Single source of truth for performance measurements. Every optimization step records its
before/after numbers here so regressions and gains are comparable. Gameplay/design rules live
in `BALANCE.md`, `TACTICS.md` and `ARCHITECTURE.md`.

## Benchmark protocol

Use the same machine, browser and build for every comparison.

1. Start the dev server: `powershell -ExecutionPolicy Bypass -File tools/serve.ps1 -Port 8123`.
2. Open `http://localhost:8123/tests/long-sim.html`.
3. Presets:
   - **10×10:** `Run 120s`, seed `4242`, Turbo `10s`, `HIGH` income, `4` factions, `Expand` + `Attack`.
   - **25×25:** `Big Turbo 25x25`, same seed/tick/income/factions/stance.
4. The harness enables `perf`; read `window.__LONG_SIM_RESULT__` for exact counters and
   `perf` timings.
5. Run **5× 10×10** and **3× 25×25** with perf enabled, keep the median for each metric.
   Close other tabs and keep the tab visible; background throttling invalidates wall time.
6. Run **3× 10×10** and **3× 25×25** with `?noperf=1` for production wall time and steps/sec.
7. For every optimization step, run the previous commit as a **same-session control**
   (stash/worktree), 3× on 25×25, and report step-over-step percentages. Machine speed drift
   across sessions is larger than several of these optimizations.
8. Snapshot payload: after a run, read `JSON.stringify(encodeSnapshot(state)).length` once at
   the end state. Multiply by the host snapshot rate (`1 / 0.085 s`) for per-guest bandwidth.
9. Compare **per-system milliseconds and counters** first, production wall time second.
   Perf-on wall includes instrumentation; no-perf wall is the player-facing number.

Percentage improvement: `(baseline - current) / baseline × 100`.

## Baseline — `0.12.0` Step 1+2

No performance optimization has been applied yet. This is the reference point for Steps 3+.

Medians: 10×10 = 5 perf-on runs + 3 perf-off runs; 25×25 = 3 + 3. Units vary with
`Math.random` AI: perf-on 10×10 ranged 154–175, 25×25 383–385; perf-off 10×10 152–179,
25×25 384–387.

| Metric | 10×10 median | 25×25 median | Notes |
|---|---:|---:|---|
| Units at 120 s | 172 | 384 | perf-on median |
| **Production wall (perf off)** | **5,231 ms** | **5,939 ms** | player-facing baseline |
| **Production steps/sec** | **2,753** | **2,425** | 14,400 fixed steps |
| Wall time (perf on) | 6,740 ms | 8,180 ms | includes timing overhead |
| Steps/sec (perf on) | 2,137 | 1,760 | 14,400 fixed steps |
| NPC loop | 6,330.4 ms | 7,557.5 ms | includes AI + regen |
| AI (`updateNpcAi`) | 5,652.9 ms | 6,692.2 ms | subset of NPC loop |
| Spatial/collision buckets | 246.5 ms | 386.4 ms | full rebuild every step |
| Tactics refresh | 30.9 ms | 35.0 ms | 4 Hz |
| Stale-overlap cleanup | 55.1 ms | 101.3 ms | low-frequency pass |
| Collision checks | 3,325,286 | 4,963,993 | `canOccupyPosition` |
| `canMoveTo` calls | 3,339,677 | 4,990,598 | world collision |
| `moveUnit` calls | 1,951,921 | 2,548,800 | per-unit movement |
| Push checks | 2,947,027 | 4,797,149 | friendly pushing |
| `scanNearby` calls | 1,937,521 | 2,534,400 | per NPC per step |
| A* calls | 42,915 | 19,580 | pathfinding |
| LOS hits | 4,649 | 3,410 | clear straight paths |
| End-state snapshot payload | 17,416 B | 46,980 B | 175 / 385 NPCs |
| Per-guest snapshot bandwidth | ~205 KB/s | ~553 KB/s | at ~11.8 snapshots/s |

**MP early-game reference:** 2 humans + 2 AI, ~6 s after launch, 66 snapshots sent,
714,764 B total, **10,830 B/snapshot**, **~119 KB/s** per guest. This is an early-game
sample; the end-state single-player payloads above are the late-game reference.

### Baseline reading

- **AI is the dominant cost:** ~88% of the NPC loop (5,652.9 / 6,330.4 ms on 10×10;
  6,692.2 / 7,557.5 ms on 25×25).
- **Full bucket rebuilds are small but non-trivial:** 246–386 ms per 120 s run.
- **Collision/movement volume is large:** ~3.3M–5.0M checks and ~2.0M–2.5M `moveUnit` calls.
- **Snapshot bandwidth is a real dimension:** ~205 KB/s per guest on 10×10, ~553 KB/s on 25×25.
- **Production wall baseline:** 5.2 s on 10×10, 5.9 s on 25×25 for 120 simulated seconds.

## Optimization log

Add one row per committed optimization step. Keep the metric set stable. Wall columns are
perf-off medians; AI and counters are perf-on medians.

| Step | Status | 10×10 wall | 25×25 wall | AI 10×10 / 25×25 | Key counters | Change vs baseline |
|---|---|---:|---:|---:|---|---|
| Step 1+2 — instrumentation + boss escort | baseline | 5,231 ms | 5,939 ms | 5,652.9 / 6,692.2 ms | 3.33M / 4.96M collision checks | — |
| Step 3 — AI cadence + LOS reuse | done | 3,909 ms | 4,952 ms | 4,380.7 / 5,388.1 ms | scanNearby 150k / 197k (−92%) | wall −25.3% / −16.6%; AI −22.5% / −19.5% |
| Step 4 — boss cohesion | done | 3,742 ms | 4,943 ms | 4,223.6 / 5,486.8 ms | scanNearby 146k / 196k (−92%) | wall −28.5% / −16.8%; AI/unit −24.0% / −18.9% vs original baseline; perf-neutral vs Step 3 |
| Step 5 — incremental buckets + push reuse | done | 4,376 ms | 5,315 ms | 5,389.6 / 6,023.0 ms | buckets 172 / 203 ms; push 1.65M / 2.49M | same-session 25×25 control: wall −3.2%, buckets −48.4%, push −48.1% |
| Step 6 — boss threat engagement | done | — | 6,914 ms | — / 5,656.8 ms | perf-neutral vs Step 5 control | same-session 25×25: wall −0.2%, AI −0.5%, buckets/push unchanged |
| Step 7 — path + economy cache | done | — | 5,304 ms | — / 6,157.2 ms | A* 19,691→8,600 (−56%); path requests −56%; economy cached call 0.0001 ms | perf-on 25×25 wall −1.0%, AI −1.6%; no-perf wall within run noise |
| Step 8 — renderer profiling + minimap cache | done | — | — | — | render 120 frames 107.7→93.8 ms (−12.9%); minimap 26.8→14.2 ms (−46.8%) | same-session 25×25 late-game camera |
| Step 9 — snapshot reduction | pending | — | — | — | — | — |

**Measurement drift:** the original baseline and early rows were captured in a faster session.
Later sessions ran slower overall. Use the same-session control rows for decisions; the
original baseline remains the historical reference, but cumulative percentages can mix
machine states.

## Step 3 — AI perception cache (done)

What changed:
- `scanNearby` now runs at **10 Hz** per unit instead of every fixed step. Cached target
  position, distance and liveness are refreshed every step, so movement/attack reactions stay
  responsive.
- One `hasClearShot` trace per ranged unit/target per step is reused by spacing, knife fallback
  and firing instead of tracing the same line 2–3 times.

| Dimension | Baseline | Step 3 | Change |
|---|---:|---:|---:|
| Production wall 10×10 | 5,231 ms | 3,909 ms | **−25.3%** |
| Production wall 25×25 | 5,939 ms | 4,952 ms | **−16.6%** |
| Production steps/sec 10×10 | 2,753 | 3,684 | **+33.8%** |
| Production steps/sec 25×25 | 2,425 | 2,908 | **+19.9%** |
| AI ms 10×10 | 5,652.9 | 4,380.7 | **−22.5%** |
| AI ms 25×25 | 6,692.2 | 5,388.1 | **−19.5%** |
| AI ms/unit 10×10 | 32.87 | 24.89 | **−24.3%** |
| AI ms/unit 25×25 | 17.43 | 13.92 | **−20.1%** |
| NPC loop 10×10 | 6,330.4 | 5,070.0 | −19.9% |
| NPC loop 25×25 | 7,557.5 | 6,221.8 | −17.7% |
| `scanNearby` calls 10×10 | 1,937,521 | 149,983 | **−92.3%** |
| `scanNearby` calls 25×25 | 2,534,400 | 196,682 | **−92.2%** |
| Collision checks 10×10 | 3,325,286 | 3,168,814 | −4.7% (noise/unit mix) |
| Collision checks 25×25 | 4,963,993 | 5,007,449 | +0.9% (units +0.8%) |
| A* calls 10×10 | 42,915 | 40,158 | −6.4% (noise) |
| A* calls 25×25 | 19,580 | 19,754 | +0.9% (units +0.8%) |

Context: Step 3 runs had 176 units on 10×10 (baseline 172) and 387 on 25×25 (baseline 384),
so per-unit AI time is the cleanest comparison. Buckets, tactics and cleanup were **not**
changed in this step; their small movement is measurement noise.

## Step 4 — boss cohesion (done)

What changed:
- A boss with 3 escorts but fewer than **3 within 325 px** holds its expansion goal instead
  of outrunning the screen.
- Nearby Attack crew within 360 px collapse into the guard ring while the boss stages; the
  boss resumes when 3 escorts are close.

This is a gameplay step, not an optimization. It was measured to confirm no regression.

| Dimension | Step 3 | Step 4 | Change |
|---|---:|---:|---:|
| Production wall 10×10 | 3,909 ms | 3,742 ms | −4.3% (units 154 → 169) |
| Production wall 25×25 | 4,952 ms | 4,943 ms | −0.2% |
| AI ms/unit 10×10 | 24.89 | 24.99 | +0.4% cost |
| AI ms/unit 25×25 | 13.89 | 14.14 | +1.8% cost |
| `scanNearby` calls 10×10 | 149,983 | 146,377 | −2.4% (noise) |
| `scanNearby` calls 25×25 | 196,682 | 196,498 | −0.1% |

Cumulative vs the original baseline: production wall **−28.5% / −16.8%**, AI per unit
**−24.0% / −18.9%**, `scanNearby` **−92.4% / −92.2%**. Step 4 is effectively performance-neutral.

## Step 5 — incremental buckets + push reuse (done)

What changed:
- `syncAllUnitBuckets` replaces per-step full rebuilds. It does a cheap full reset on
  spawn/death/list changes and otherwise only moves units whose chunk or 64 px collision cell
  changed. Empty buckets return to the reuse pool.
- `moveUnit` uses one `isPushingFriendlyAhead` pass for the current and intended ahead
  position instead of scanning the ally list twice.

Same-session control: previous Step 4 commit, 3× 25×25.

| Dimension | Step 4 control | Step 5 | Change |
|---|---:|---:|---:|
| Production wall 25×25 | 5,491 ms | 5,315 ms | **−3.2%** |
| Production steps/sec | 2,622 | 2,709 | **+3.3%** |
| AI ms 25×25 | 6,064.1 | 6,023.0 | −0.7% |
| Buckets ms 25×25 | 394.0 | 203.4 | **−48.4%** |
| Push checks 25×25 | 4,801,167 | 2,494,167 | **−48.1%** |
| `scanNearby` 25×25 | 195,573 | 195,943 | +0.2% (unchanged) |
| Units | 385 | 386 | +0.3% |

10×10 is more sensitive to random unit counts, so use per-unit numbers there:

| Dimension | Step 4 control/unit | Step 5/unit | Change |
|---|---:|---:|---:|
| Production wall | 24.82 ms/unit | 24.58 ms/unit | −1.0% |
| Buckets | 1.658 ms/unit | 0.921 ms/unit | **−44.5%** |
| Push checks | 16,315/unit | 8,704/unit | **−46.7%** |

The bucket/push improvements are clear and independent of machine drift; 25×25 production
wall improved ~3.2% in the same session.

## Step 6 — boss threat engagement (done)

What changed:
- Unsupported bosses (fewer than 3 escorts or threats outnumbering support) only engage
  inside **320 px** and prefer a weak non-boss/melee target over a distant Boss/ranged squad.
- Unarmored bosses treat **2+ threats outnumbering support** as danger.
- A threatened armed boss buys armor before ammo/MP9; first gun still comes first.

This is a gameplay step. Same-session control: previous Step 5, 3× 25×25 perf runs.

| Dimension | Step 5 control | Step 6 | Change |
|---|---:|---:|---:|
| Production wall 25×25 | 6,930 ms | 6,914 ms | −0.2% |
| Production steps/sec | 2,078 | 2,083 | +0.2% |
| AI ms 25×25 | 5,684.8 | 5,656.8 | −0.5% |
| Buckets ms 25×25 | 185.4 | 183.0 | −1.3% (noise) |
| Push checks 25×25 | 2,499,088 | 2,497,570 | −0.1% |
| `scanNearby` 25×25 | 196,312 | 195,851 | −0.2% |
| Units | 387 | 386 | −0.3% |

Step 6 is performance-neutral. The behavior tests cover the new target choice, 320 px
disengage and low-armor retreat.

## Step 7 — path + economy cache (done)

What changed:
- NPCs keep a valid path until the goal moves more than 48 px or the path empties.
  Budget-skipped path requests retry on a short staggered timer.
- `calculateEconomySummary` computes income, upkeep and counts in one chunk + one unit pass,
  then caches the snapshot until an invalidation event. The HUD reads the cache and no longer
  re-counts chunks/crew itself.
- `main.js` invalidates on unit death/recruit, capture, elimination, hourly tick and match init.

Same-session control: previous Step 6, 3× 25×25 perf runs.

| Dimension | Step 6 control | Step 7 | Change |
|---|---:|---:|---:|
| Production wall (perf on) | 7,631 ms | 7,555 ms | −1.0% |
| AI ms | 6,254.4 | 6,157.2 | −1.6% |
| A* calls | 19,691 | 8,600 | **−56.3%** |
| Path requests | 20,178 | 8,807 | **−56.3%** |
| Budget-skipped requests | 508 | 231 | −54.5% |
| Units | 386 | 388 | +0.5% |

Economy snapshot microbenchmark at 625 chunks / 385 NPCs:

| Call | Time per call |
|---|---:|
| Cached | **0.0001 ms** |
| Forced recompute | **0.0595 ms** |

That is ~550× cheaper for the HUD's 4 Hz reads. The no-perf wall runs were
noisy (+3.5% median across six runs, units roughly equal), so the reliable Step 7 wins are
the A* reduction and economy-cache cost; production wall is treated as neutral/within noise.

## Step 8 — renderer profiling + minimap cache (done)

What changed:
- Render sections now have optional perf timers: world, bodies, markers, collect, sort,
  objects, labels, effects, atmosphere and minimap.
- Non-boss radar dots are drawn into a separate offscreen layer at **10 Hz** and composited
  each frame. Boss dots and the camera reticle stay live.

Render benchmark: 25×25 simulation for 120 s, 392 NPCs, camera at the unit centroid, then
**120 rendered frames** with perf enabled. Same-session control: previous Step 7.

| Dimension | Step 7 control | Step 8 | Change |
|---|---:|---:|---:|
| 120-frame render | 107.7 ms | 93.8 ms | **−12.9%** |
| Per frame | 0.898 ms | 0.782 ms | **−12.9%** |
| Radar layer (120 frames) | 26.8 ms | 14.2 ms | **−46.8%** |
| Radar per frame | 0.223 ms | 0.118 ms | **−46.8%** |

Step 8 sub-timers, 120-frame medians: world 5.4 ms, objects 30.4 ms, effects 10.3 ms,
labels 3.3 ms, atmosphere 1.2 ms, collect 1.1 ms, sort 0.3 ms. The render benchmark is
noisier than the sim benchmark (one Step 8 outlier), so the radar layer comparison is the
clearest signal; total render is treated as ~13% better in this session.

## Step 10 - ground-cache patches (0.14.0, done)

What changed:
- The 16-entry full-chunk ground canvas cache was replaced by 7x7-tile patches with a
  48-patch LRU and an 8 px top/left bleed. Patches are clipped by `drawGroundDirect`'s
  view rect, so parking bays and street crossings that span a patch boundary are drawn
  correctly, and the bleed stops the 4 px sidewalk curb from leaving a seam.
- The cache key includes the world seed, so a new match cannot reuse stale ground.

Measured on a 15x15 city, 1200x900 viewport, camera on an intersection:
- **8 patches / 5.0 MB** active for that view.
- **48-patch ceiling = ~42 MB**, versus the old **16 x 1122^2 x 4 = ~80.5 MB** ceiling.
- A 21-tile chunk would have raised the old full-chunk cache to **~123 MB**; patches keep
  the same ceiling because a 21-tile chunk is exactly 3x3 patches (plus bleed).

Visual check: no seams at patch boundaries, and the existing render smoke tests pass.
This is a render-memory step; sim wall/AI metrics are unchanged.

## Step 11 - 21-tile blocks (0.14.0 Phase 3, checkpoint)

What changed:
- `CHUNK_SIZE` 17 -> 21; `CHUNK_PX` 1122 -> 1386; a 15x15 map is now **20,790 px** across.
- A 21-tile chunk is exactly **3x3 ground patches**, so the patch ceiling stays ~42 MB.
  A 1400x1000 view measured **9 patches / 7.9 MB**.
- World/golden tests updated; sim and AI logic are untouched.

Checkpoint state:
- Layout v2 now fills the 15×15 interior with 4–6 buildings, a guaranteed 7×9 anchor,
  2–3-tile alleys and a mix of plazas and parking lots. Landmarks are never adjacent,
  same-type landmarks are at least 3 chunks apart, and heights are 4–8 for Bank/Casino
  and 3–6 for Armory/Precinct.
- A 25-chunk sample passed flood-fill, door, no-sliver, count and anchor checks.
- MP re-run after the shop-gating pass: 2 humans + 2 AI, host and guest both opened at
  **4/4 crew (cap 261)**, guest moved **+130.1 px**, guest snapshot matched the host, and
  neither tab logged an error.
- 120 s long-sim, 10×10 Turbo, seed 4242, High income, 4 factions: **PASS**, 14,400 steps,
  89 units, 0 invalid units, 0 overlap pairs, max overlap 0 px, 2,267 ms wall time.
- 120 s Big Turbo 25×25, same seed/tick/income/factions: **PASS**, 14,400 steps, 102 units,
  0 invalid units, 0 overlap pairs, max overlap 0 px, 2,268 ms wall time.

## Blood & corpse budget — `0.17.0`

Synthetic in-game stress sample (not the headless long-sim protocol): a live 15x15 match,
perf-instrumented `ms_render` over 100 rendered frames, with all test objects spread across
the viewport. This is deliberately worse than play because every decal/corpse is on screen.

| Load | Decals | Corpses + pools | Air particles | Render ms/frame |
|---|---:|---:|---:|---:|
| Empty effects | 0 | 0 | 0 | 1.07 |
| Previous caps | 400 | 200 | 360 | 3.21 |
| **New caps** | **700** | **300** | **600** | **4.77** |
| Double the new caps | 1,400 | 600 | 1,200 | 6.01 |

At 60 FPS the render budget is 16.7 ms and at 75 Hz it is 13.3 ms, so the new worst case
still leaves most of the frame free. Decals and pools outside the viewport are culled, so a
real match normally renders far fewer. The raised budgets also extend corpse life from 60 s
to **90 s**, droplet spatter from 28–45 s to **40–65 s**, decal drying to **18 s** and pool
drying to **22 s**. Blood particles remain capped at 600 and use pre-baked sprites.

## Targets (to be confirmed by measurements)

- **AI:** reduce per-NPC decision work/cadence; target a measurable drop in `ms_simAi` and
  `scanNearbyCalls` without changing behavior.
- **Buckets:** replace full per-step rebuilds with incremental updates; target lower
  `ms_simBuckets` and less allocation churn.
- **Collision/movement:** reuse candidate lists; target fewer `collisionChecks` /
  `pushChecks` per simulated second.
- **Net:** keep at least the current correctness while reducing snapshot bytes/rate, especially
  on 25×25.
- **Wall time:** treat as secondary because it includes instrumentation overhead.

## Renderer cosmetic pass — `0.15.0`

Synthetic `drawCharacter` micro-benchmark (3×3,000 draws, median, same browser session):

| Variant | Per character |
|---|---:|
| No faction style (rank layers + fallback officer hat) | 73.3 µs |
| Full faction + rank cosmetics | 132.5 µs |
| Incremental cosmetic cost | **~59 µs / visible unit / frame** |

At 30 visible units that is roughly **1.8 ms/frame**; at 100 units roughly **5.9 ms/frame**.
This is not part of the 120 s headless protocol (which measures simulation only). Ground and
building caches still dominate render cost, so normal camera-visible unit counts are fine. If
large late-game fights regress, the first options are caching the static body/head/hat layer per
style+rank+facing, or reducing soldier-only props.

## Static Tailwind stylesheet - `0.18.0`

Measured on the same page revision, replacing the runtime JIT with a compiled sheet:

| | Runtime JIT (before) | Compiled stylesheet (after) |
|---|---:|---:|
| Third-party script bytes | `cdn.tailwindcss.com` = **407,279 B** | **0 B** |
| Stylesheet bytes | generated in the browser after JS parse | **22.9 KB** |
| Load-time work | parse + scan the DOM + build CSS | none |
| Work per DOM change | MutationObserver re-scan (HUD mutates at 4 Hz) | none |

Build cost is a one-time ~2.1 s inside `tools/build-pages.ps1`; runtime cost is zero. Utility
coverage was audited against the built sheet, including classes that exist only inside
`src/ui/*.js` template strings (for example `text-amber-300`, `bg-amber-500/5`, `-mx-1`), so
the content scan reaches JS-built markup.
