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
7. Snapshot payload: after a run, read `JSON.stringify(encodeSnapshot(state)).length` once at
   the end state. Multiply by the host snapshot rate (`1 / 0.085 s`) for per-guest bandwidth.
8. Compare **per-system milliseconds and counters** first, production wall time second.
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
| Step 3 — AI cadence + LOS cache | pending | — | — | — | — | — |
| Step 4 — boss cohesion | pending | — | — | — | — | — |
| Step 5 — incremental buckets + candidate reuse | pending | — | — | — | — | — |
| Step 6 — boss threat engagement | pending | — | — | — | — | — |
| Step 7 — path/HUD/economy caching | pending | — | — | — | — | — |
| Step 8 — renderer caching | pending | — | — | — | — | — |
| Step 9 — snapshot reduction | pending | — | — | — | — | — |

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
