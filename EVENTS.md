# Events — event-bus contract

Status: the bus is implemented in `src/core/events.js` with tests in
`tests/events.test.js`. Phase 2/3 migration is complete: combat, units, economy, territory,
police, match and AI emit facts, `core/runtime.js` is gone, and `sim/` is fully headless.
Presentation, guest smoothing and particles live in `render/`; commands use `sim/commands.js`.

## Bus API

```js
// src/core/events.js (implemented)
export function on(type, handler) {}   // subscribe; returns an idempotent unsubscribe
export function off(type, handler) {}
export function emit(type, payload) {} // synchronous dispatch
export function clear() {}             // tests / full match reset: remove all subscribers
```

Rules:

- Handlers are synchronous and isolated: a throwing subscriber is caught and logged, and
  never interrupts the simulation or other subscribers.
- Dispatch uses a snapshot: subscribing or unsubscribing during `emit` affects the next
  emit, not the current one.
- Events are **facts** (past tense). Emit them after the state mutation that produced them.
- Subscribers must not mutate gameplay state, emit cascades, or do heavy work; they only
  render/play/send/log.
- `sim/` emits events and must not import subscribers (`render/`, `audio/`, `ui/`, `net/`).
- Emit only discrete transitions. Never emit per frame or per NPC per frame; continuous
  visuals (positions, HP, timers) are read from state.
- Keep payloads small. Entity references are fine during the call; do not retain them.

Naming: `domain:pastTense` (`unit:damaged`, `chunk:captured`, `match:victory`).

## Event catalog

| Event | Payload | Emitted by |
|---|---|---|
| `match:initialized` | `{ tickDuration, worldSeed }` | match setup (new match built, even when autoStart is false) |
| `unit:damaged` | `{ unit, amount, absorbed, remaining, isKill, isPlayer, isCrit, hitAngle, textColor, suffix, source }` | combat (`source: 'bullet' \| 'melee' \| 'fire'`) |
| `unit:died` | `{ unit, faction, rank, x, y, facing, fallAngle, isBoss, isPlayer }` | combat |
| `faction:eliminated` | `{ faction }` | territory |
| `chunk:captured` | `{ chunk, faction }` | territory |
| `slash:performed` | `{ x, y, facing, arc, color, hitCount, isPlayer }` | combat |
| `shot:started` | `{ shooter, shooterX, shooterY, muzzleX, muzzleY, angle, shooterFaction, isPlayerShooter }` | combat |
| `shot:fired` | `{ shooterFaction, isPlayerShooter, weapon, x1, y1, x2, y2, color, missed, targetX, targetY, impact: { blocked, x, y } }` | combat |
| `molotov:thrown` | `{ x1, y1, x2, y2, flightTime, faction, isPlayer, water }` | fire |
| `molotov:ignited` | `{ x, y, radius, faction }` | fire (after the 1 s flight) |
| `molotov:extinguished` | `{ x, y, reason: 'expired' \| 'limit' }` | fire |
| `weapon:reloadStarted` | `{ unit, faction, weapon, x, y }` | combat |
| `weapon:dryFire` | `{ unit, faction, x, y, isPlayer }` | combat |
| `shop:purchase` | `{ unit, faction, item, cost, x, y }` | combat (human purchases drive the confirmation SFX) |
| `armor:equipped` | `{ unit, amount, faction, isPlayer, textOffset }` | combat |
| `armor:broken` | `{ unit, isPlayer }` | combat |
| `unit:recruited` | `{ unit, faction, rank, cost }` (silent recruits do not emit) | units/economy |
| `hour:tick` | `{ hour, grossIncome, upkeep, safehouseUpkeep, safehouseCount, activeSafehouseCount, legalAdmin, crewCorruption, turfAdmin, heat, totalExpenses, net, treasuries }` | economy |
| `safehouse:started` | `{ chunk, faction, cost, readyTick }` | safehouse |
| `safehouse:completed` | `{ chunk, faction }` | safehouse |
| `safehouse:destroyed` | `{ chunk, faction, reason }` | safehouse / territory |
| `police:raid` | `{ faction, cops, perTurf, specialForces, specialPerTurf, turfs, heat, x, y }` | police |
| `police:squad:cleared` | `{ faction }` | police |
| `police:raid:alert` | `{ faction, cops, turfs, specialForces }` | guest controller (targeted local alert) |
| `match:victory` | `{ faction, blocks, totalBlocks, cash, crew }` | territory |
| `match:defeat` | `{ faction }` | territory |
| `match:police-victory` | `{ faction }` | territory (no syndicate units remain) |
| `match:city-free` | `{}` | territory (every active Boss is dead; orphan crews/police leave) |
| `ui:toast` | `{ message }` | any sim system |

`shot:started` and `shot:fired` are split deliberately: cosmetic casing randomness runs
synchronously in `shot:started` at the same point it did before the migration, preserving
the simulation RNG sequence.

## Subscriber map (wired once in `main.js`)

| Subscriber | Listens to | Action |
|---|---|---|
| `render/combatFx.js` | `unit:damaged`, `unit:died`, `armor:*`, `slash:performed`, `shot:started`, `shot:fired` | blood/sparks, corpses, floating text, arcs, tracers/casings/muzzle flash; fire damage uses embers instead of blood |
| `render/fireFx.js` | `molotov:thrown`, `molotov:ignited` | bottle arcs, glass, flames, embers/smoke, night glow; also reads `state.fires` |
| `audio/combatSfx.js` | `unit:died`, `armor:equipped`, `slash:performed`, `shot:started`, `shot:fired`, `molotov:thrown`, `molotov:ignited`, `weapon:reloadStarted`, `weapon:dryFire`, `shop:purchase` | synthesized combat/fire SFX; reload and purchase foley only for the local boss |
| `render/recruitFx.js` | `unit:recruited` | `+RANK ($cost)` floating text |
| `render/territoryFx.js` | `chunk:captured` | `SHORT TURF` floating text + minimap refresh |
| `main.js` → `updateHUD` | `chunk:captured`, `faction:eliminated`, `armor:equipped` (player), `hour:tick`, `safehouse:started`, `safehouse:completed`, `safehouse:destroyed`, `match:defeat` | refresh HUD |
| `main.js` → `showToast` | `ui:toast` | toast text |
| `main.js` → `showPoliceRaidAlert` | `police:raid`, `police:raid:alert` | black-and-white 10 s raid warning for the targeted human |
| `main.js` → `showPoliceVictoryNotice` | `match:police-victory` | persistent “Police cleaned the city!” notice |
| `main.js` → `showCityFreeNotice` | `match:city-free` | persistent “Syndicates retreat!” city-free notice |
| `main.js` (presentation) | `faction:eliminated`, `match:victory`, `match:defeat`, `match:city-free` | elimination SFX/toast; victory/defeat/city-free end screens |
| `main.js` (match setup) | `match:initialized` | reset effects, setup UI, recruit labels, HUD |
| `net/mpNet.js` (host, wired in `main.js`) | `shot:fired`, `molotov:thrown`, `molotov:ignited`, `police:raid`, `match:police-victory`, `match:city-free`, `match:victory` | broadcast ephemeral SHOT / MOLOTOV / POLICE_RAID / POLICE_VICTORY / CITY_FREE / MATCH_VICTORY to guests |

Snapshot state still comes from the host; events are only for ephemeral presentation.

## Migration status

Migration is complete: combat, units, economy, territory, match and AI emit facts;
`sim/` is fully headless; HUD cadence lives in `ui/hudCadence.js` and is called from the main
loop. Tests: `tests/events.test.js` covers subscribe/emit/unsubscribe, throw isolation,
snapshot dispatch and `clear()`.

## Testing

- Subscribe in a test, perform the action, assert payloads and ordering.
- Assert a throwing subscriber does not break `emit` or the caller.
- Existing mechanics tests (combat/economy/territory/units) should keep passing unchanged;
  events are additive until hooks are removed.

## Benefits

- **Headless simulation.** All of `sim/` imports only sim/core/config modules and emits
  facts; `render/combatFx.js`, `render/recruitFx.js`, `render/territoryFx.js` and
  `audio/combatSfx.js` subscribe. `tools/check.ps1` reports `sim headless`.
- **One-to-many facts.** One `unit:damaged` can drive floating text, blood, SFX, HUD
  invalidation and an optional network effect without editing the damage function.
- **One wiring point.** Subscribers are registered once in `main.js`, not scattered across
  combat/territory/units/economy.
- **Behavior-level tests.** Assert emitted facts and payloads without mocking audio/canvas.
- **Swappable presentation.** Canvas, a replay viewer or a future renderer can change
  without touching gameplay code.
- **Fewer cycles.** Cross-layer imports disappear; module load order matters less.

## Tradeoffs and mitigations

| Tradeoff | Mitigation |
|---|---|
| Indirection: the effect is no longer at the call site | Stable `domain:pastTense` names, the catalog below, one subscriber map, tests |
| Untyped payloads in JavaScript | Keep payloads small, test them, treat the catalog as the contract |
| Double effects during migration (hook + event) | Migrate one system per commit; delete the old hook in the same change |
| Global subscriptions can leak | Wire once at startup; keep/return unsubscribe; `clear()` on full reset; tests call `clear()` |
| Synchronous dispatch adds frame cost | Discrete events only, cheap handlers, batch HUD/DOM work |
| Hidden ordering/cascades | Subscribers must not emit events or mutate gameplay state |
| Events mistaken for state | Snapshots/state remain authoritative; events are ephemeral facts |
| Overhead on a tiny codebase | Use direct calls inside `sim/`; reserve events for cross-layer boundaries |

## When to use events

Use them for **discrete, cross-layer facts**:

- damage, death, armor break, recruit, capture, hourly tick, victory/defeat;
- one action several independent systems care about (effects + audio + HUD + net);
- behavior assertions in tests;
- optional analytics/replay hooks.

## When NOT to use events

- **Per-frame or per-NPC-per-frame updates** (position, timers, HP bars, animation state).
  Render these from `state` every frame instead.
- **Authoritative state or replication.** Snapshots are the source of truth; never rely on
  event delivery for correctness or late joiners.
- **Input/commands.** Use `sim/commands.js`; events are not requests.
- **Command-style events** such as “refresh the HUD now”. Subscribe to the fact that caused
  it (`armor:equipped`, `chunk:captured`) instead; one fact can drive several subscribers.
- **Intra-simulation control flow/AI communication.** Direct calls and data are simpler.
- **Request/response** where a return value is needed.
- **Expensive or async work** (network serialization, layout, file I/O) inside a handler.
- **Ordering-critical gameplay logic.** Make the order explicit in code.
- **High-frequency loops.** If event rate grows with `NPCs × frames`, redesign.

## Performance budget: many NPCs + multiplayer

The bus is synchronous and copies the handler set per `emit` (`Array.from`). That is
negligible for dozens to low hundreds of discrete events per second and wrong for
thousands. The rule is:

> **Event rate must scale with discrete actions, not with entity count × frame rate.**

Hot-path shape:

```js
update(dt):
  for (const npc of state.npcs) {
    // AI/movement/combat mutate state
    // emit only on transitions: attack, damage, death, capture
  }
  // HUD refresh on its existing cadence/dirty flag

render():
  // read positions, HP, timers and animation state directly from `state`
```

Rules:

- **No movement/position/timer events.** Continuous visuals are state-driven.
- **No HUD writes per event.** Set a dirty flag; refresh at the existing cadence (~4 Hz in
  `ui/hudCadence.js`), not on every damage tick.
- **Cap and cull effects.** Limit floating damage numbers, tracers, casings and corpses;
  skip off-screen effects. At high NPC counts, merge multi-hit numbers.
- **Throttle audio.** Do not create many overlapping synth nodes in one frame; the SFX layer
  already distance-culls—keep it that way.
- **Keep handlers cheap.** No layout reads/writes, DOM queries or serialization in the
  simulation frame. Queue expensive work or run it on the HUD cadence.
- **No cascades.** Subscribers must not `emit` or mutate gameplay state; depth stays 1.
- **Payloads are live references.** Do not retain entity objects after the handler returns
  unless you copy the fields you need.

### Multiplayer specifics

- **Host emits gameplay facts; guests do not simulate.** Guests must not emit combat,
  capture or economy events.
- **Snapshots are the transport.** Do not turn routine events into network messages; they
  duplicate state and break late joiners. Only broadcast ephemeral facts that snapshots
  cannot express (e.g. a tracer), and throttle/coalesce them.
- **Guest combat FX are state-derived.** Guests compare HP/armor deltas and slash flags
  between snapshots to show damage numbers, blood, armor feedback, death text/corpses and
  slash arcs for every unit, including friendly NPCs. The SHOT event is the exception for
  per-shot timing: it carries the tracer plus miss/impact data for muzzle flashes, casings
  and MISS text.
- **Never emit per NPC while applying snapshots.** Guest presentation is derived from
  snapshotted state and interpolation, not from a replay of host events.
- **Keep the host frame budget.** `emit` is inline: a slow subscriber delays the simulation
  and therefore the snapshot rate. Prefer batching/queueing in `net/` over synchronous sends.
- **Measure.** If event count or handler time grows with NPC count or snapshot rate, move
  that concern back to state-driven rendering.

If profiling ever shows the bus itself is hot, optimize in this order: skip emits with no
subscribers (already done), avoid `Array.from` when the handler set is not mutated, then
copy-on-write per-type arrays. Do not optimize before measuring.
