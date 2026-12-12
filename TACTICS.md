# Tactics & Operational Stance

**Status: current implementation.** This file is the single source for the
high-level AI posture and rules of engagement. `BALANCE.md` owns tuning numbers,
`ARCHITECTURE.md` owns module flow, `CAPABILITIES.md` indexes the shipped behavior
(CAP-14, CAP-15), and this file owns intent and behavior.

## Bottom line

There is a **faction command layer** for the human player, and AI factions switch their own
global/local orders from danger, police pressure, threatened turf and empire size. Individual
units still act without squad formations; the AI does not mass a front or execute coordinated
multi-squad attacks.

The current command posture defaults to:

> **GLOBAL: EXPAND · LOCAL: ATTACK**

The current grand posture remains:

> **Opportunistic local territorial creep with nearest-enemy skirmishing.**

AI factions still creep opportunistically and skirmish with the nearest enemy, but they now
pull back to **Defend/Guard** when the boss is threatened, police raid pressure stacks up, or a
large empire has contested turf. They return to **Expand/Attack** when threats clear or turf
falls below the comeback threshold.

## Command layer

Each faction carries `state.factionTactics[faction]`:

| Field | Meaning |
|---|---|
| `globalStance` | **1 Defend** · **2 Expand** (default) |
| `localOrder` | **1 Guard** · **2 Attack** (default) |
| `bossInDanger` | Boss HP ≤ 35%, or ≥ 3 actual threats with more threats than nearby allies |
| `threatenedChunks` | Owned chunks containing living enemies |
| `localFocusId` | Nearest enemy on the boss chunk, else nearest within 360 px |
| `updatedAt` | Accumulated simulation seconds of the last refresh |

`sim/tactics.js` refreshes these facts every **250 ms** inside the fixed simulation step. It
also sets per-unit `inBossAura` with hysteresis: **325 px enter / 360 px exit** for both
local orders. The 200-300 px gunner ring stays local.

Scope split:

- **Global stance** governs allies **outside** the boss aura.
- **Local order** governs **non-boss allies inside** the aura.
- The boss itself is never ordered; its own survival and combat logic always wins.

Controls:

- **G** opens the global menu; **1** Defend, **2** Expand.
- **L** opens the local menu; **1** Guard, **2** Attack.
- The shop (**B**) and order menus are mutually exclusive; selecting an order closes it.
- Orders are host-authoritative commands and are mirrored to guests in snapshots.

**Implementation status:** the command layer, UI, commands and snapshot sync are live.
Defaults **Expand + Attack** preserve the pre-command behavior. **Global Defend** and
**Local Guard** are wired. Guard keeps non-boss crews in a scattered ring around the boss:
Soldiers/Captains at **50–150 px** and Underbosses at **200–300 px**, covering all
directions. The ring is capped at **20 guards per Boss**: **2 Underbosses / 4 Captains /
14 Soldiers**, backfilled by the nearest eligible aura units when a rank is short. Incumbent
guards keep their seats; units beyond the cap fall back to their global stance instead of
orbiting. Attack crews collapse into the same guard ring when the boss is in danger.
All other behavior is unchanged.

## AI stance switching (`0.11.0`)

AI-controlled factions now evaluate their own orders on the same **250 ms** tactical refresh,
with a **4 s per-faction cooldown**:

- **Local Guard** — boss in danger, HP below **55%** with nearby enemies, or police raiders
  near the boss.
- **Local Attack** — HP at least **65%**, no danger, no immediate police threat.
- **Global Defend** — danger with 2+ owned chunks, a police raid with 2+ threatened chunks,
  or a large empire (**38%+** turf) with a contested chunk.
- **Global Expand** — threats clear, or turf below **25%**.

`PLAYER` is AI-controlled only in spectator mode. Rival factions are AI unless a human
occupies the seat online. Human-controlled factions keep their manual orders.

AI patrols slightly prefer **unowned neutral landmark blocks**, and a safe boss missing a gun
or armor prefers an owned **Armory**. This is a soft bias; danger and survival still win.

**Boss survival:** below **55% HP** the Boss enters recovery and keeps seeking safe owned
turf, an Armory, or a friendly troop chunk without enemies until **68% HP**. A recovering Boss
does not commit to melee. This is separate from the danger retreat at **35% HP** /
outnumbered 3+:1.

**Ranged spacing:** gun units hold a preferred band instead of charging — Boss 180–420 px,
Underboss 170–380 px, Cop 160–360 px, Special Force 200–440 px. Inside the band they hold;
too close they take a short backstep; too far they advance. A blocked line of sight forces a
move, and a dry Boss with no reserve closes for melee. Only the Boss uses long retreats.

**Molotov:** the Boss buys bottles only after the MP9 and from comfortable spare cash. It
switches to the bottle, throws at a **120–360 px** target when at least **2 enemies** are
within the **100 px** blast and **no ally** is inside it, then switches back to its best gun.
Wall impacts are traced first, so the Boss will not cook itself on a blocked lob. Every AI
unit overrides its other goals to step out of a fire puddle; the escape point is recomputed
at most every **0.4 s**. The 3 s bottle cooldown is separate from gun/knife cooldowns, so
throwing does not leave the boss unable to defend itself. Fire ignores armor and damages all
factions, so friendly placement is the main restraint.

**Police anti-stack:** cops never charge past their firing band. When a cop is directly ahead
in the firing lane, the rear cop sidesteps out of the line (**70 px** step, **130 px**
look-ahead, **24 px** lane), so a squad fans out instead of queueing single-file.

## Operational directives

### 1. Expand — nearest non-owned block

When no enemy is in aggro range, each unit periodically picks a patrol target:

- scans a **7×7 chunk neighborhood** around itself,
- scores chunks where `chunk.faction !== unit.faction` by distance, with a small bonus for
  **unowned neutral landmarks**,
- treats other neutral and enemy turf equally,
- walks to a **random walkable point** inside that chunk,
- captures the chunk on arrival.

If no non-owned chunk exists in that neighborhood, it falls back to an unowned landmark or
the **first non-owned chunk in the global chunk map**, not the nearest one.

Patrol retargeting happens every **1.6–3.4 s**.

There is no preference for:

- neutral over enemy turf outside the landmark bonus,
- high-income non-landmark neighborhoods,
- weakly defended blocks,
- blocks adjacent to the current front,
- or any other strategic objective.

### 2. Defend — owned turf only

Global **Defend** changes destination selection for **non-boss allies outside the boss aura**.
It does not change combat, pathing, retreat or capture.

When no enemy is in aggro range:

- if owned blocks are threatened, the nearest threatened owned block is the destination,
- otherwise the nearest **owned border block** (an owned block with a non-owned neighbor),
- otherwise the nearest owned block,
- if the faction owns no turf, the unit holds position.

Defend units **never choose neutral or enemy turf as a patrol destination**.

Borders are destination-only: pathing, backoff, flanking, retreat and pursuit may still cross
into non-owned turf. Automatic capture is untouched, so a Defend unit that chases an enemy
across a border or happens to stand on neutral turf still captures it. **Defend prevents
deliberate expansion, not accidental capture.**

Inside the boss aura the local order still wins, so a **Defend + Attack** faction keeps
expanding around the boss while distant crews hold turf.

### 3. Guard — screen the boss

Local **Guard** applies to non-boss allies inside the local aura. It replaces patrol
selection with a scattered defensive ring around the boss.

- **Soldiers and Captains** hold a scattered post between **50 and 150 px** from the boss.
- **Underbosses** default to a scattered post between **200 and 300 px** and fire from
  there; if a target is out of gun range they may step in, then return.
- Slots are deterministic per unit: a golden-angle direction with a small jitter plus a
  hashed distance. There is **no rear bias**; the result covers all directions without
  forming a perfect ring.
- If a slot points into a wall or off the map, the post searches the walkable ring and keeps
  at least **60%** of the intended distance instead of collapsing onto the boss.
- Each guard caches a **stable slot**; when it reaches the post it stands still inside a
  **14 px idle deadzone** instead of micro-correcting or orbiting the boss.
- The local focus enemy is the shared **priority** target. It is not the only target:
  without a valid focus, guards still engage the nearest enemy in their own aggro range.
- Guards may chase the focus or a self-defense target inside their normal aggro range, up to
  **1000 px** from the boss. They keep their guard assignment while outside the local aura
  and return to their post once the fight ends.
- A focus outside the **360 px** local focus radius is dropped and the guard returns to its
  post unless a nearer enemy is engaging it.
- If a gunner's preferred target is blocked by the boss or an ally, it keeps the primary
  target for movement but fires at the nearest **other** enemy with a clear line while it
  repositions. It never shoots through the blocker.
- Guard units do not patrol for new blocks. Automatic capture still runs if they happen to
  stand on non-owned turf.
- The boss itself is never ordered; its own survival and combat logic remain in control.

The local aura is **325 px enter / 360 px exit** for **both** Guard and Attack. The same
units stay under the local order when you switch; only the order changes.

**Self-defense:** an enemy inside the guard's immediate reach always overrides the shared
focus. Melee guards answer an adjacent attacker first; Underbosses answer a close threat
inside **180 px** first. Without a valid focus, guards still engage the nearest enemy in
their normal aggro range instead of standing idle.

**Guard assignment / recall:** a unit that was guarding keeps `guardAssigned` state while it
chases outside the 325/360 bubble. It does not fall back to the global stance during the
fight. After the target is gone it returns to its scattered post. The assignment clears when:

- the boss is farther than **1000 px**,
- the local order changes to Attack and the boss is not in danger,
- the boss dies or the faction is eliminated.

If the player switches to Attack while guards are outside the bubble, they resume the global
stance until they re-enter the local aura.

**Focus debounce:** acquiring the first focus and dropping a lost focus are immediate. A
switch to a different enemy must survive **two 250 ms refreshes (~0.5 s)** before it commits,
so two equidistant enemies cannot swing the ring back and forth.

**CPU cadence:** guard posts are rebuilt only when the 250 ms command layer publishes a new
revision, not every simulation frame. Between refreshes guards reuse the cached post.

**Attack + boss danger:** when the boss is in danger, Attack crews temporarily behave like
Guard and collapse into the same scattered ring. Normal Attack resumes when the danger
clears.

### 4. Engage — nearest enemy only

A unit engages when an enemy is inside its aggro range:

- ranged ranks: **(weapon range + 100 px) × stealth** (pistol **700 px**, MP9 **800 px**);
  stealth is **1.0** day clear, **0.8** night clear, **0.9** day rain, **0.7** night rain
- melee ranks: **500 px**, unaffected by night or rain

It always targets the **nearest** enemy. It does not prioritize:

- the enemy boss,
- low-HP enemies,
- shooters,
- capturers,
- or units threatening owned turf.

There is no focus fire between allies.

### 5. Capture — stand on the block

Capture progress advances while a non-retreating unit stands on a non-owned chunk.

- **Neutral turf never resists**, even if enemies are standing on it.
- **Enemy turf requires the chunk to be clear of living enemy units.**
- Multiple friendly units stack capture points.
- Capture points per tick: Boss/Underboss/Cop **1**, Captain **0.5**, Soldier **0.4**.
- A retreating boss does not capture.
- Units can keep capturing while fighting on the same chunk if the capture rule allows it.
- Police capture neutralizes a syndicate block to **Neutral** instead of claiming it, and
  police never capture neutral turf.

### 6. Survive — boss only

Only the boss has a survival directive.

Danger is:

- **HP ≤ 35%**, or
- **≥ 3 actual threats with more threats than nearby allies**:
  - melee enemies within **420 px**,
  - pistol enemies within **600 px**,
  - MP9 enemies within **700 px**,
  - ranged threats need ammo and a clear shot line,
  - allies are counted within **500 px**.

Turf ownership does not decide danger; it only biases the retreat destination. The AI boss refreshes its danger check every **200 ms**.

- Against other ranged units the boss keeps its gun and backs off below **180 px** toward its
  firing band; it does not voluntarily close to melee.
- **Escort gate:** fewer than **3 living non-boss allies within 360 px** means the boss is
  isolated. It will not choose an enemy or neutral expansion target; it regroups to the
  nearest friendly troops, owned Armory, or owned turf, and holds if none exists. Normal
  expansion resumes once the escort reaches **3**.
- **Cohesion leash:** with 3 escorts but fewer than **3 within 325 px**, the boss holds its
  expansion and nearby Attack crew collapse into the guard ring until the close escort
  reaches 3. The boss never sprints ahead of its screen.
- **Unsupported engagement:** with fewer than 3 escorts, or when threats outnumber support,
  the boss never chases beyond **320 px**. It prefers a nearby weak non-boss/melee target,
  but it holds position and returns fire at any target inside its own weapon range
  (**600 px** pistol, **700 px** MP9) instead of ignoring incoming fire. Danger retreat still
  overrides.
- **Low armor:** an unarmored boss treats **2+ threats outnumbering support** as danger and
  retreats earlier; an armored boss keeps the normal 3-threat / 35% HP triggers.
- **Armor-first shopping:** a threatened armed boss buys armor before ammo/MP9. The first
  gun still comes before armor.
- When isolated with a local threat, the AI faction prefers **Local Guard** and
  **Global Defend** so the crew rallies instead of letting the boss fight alone.

When in danger:

- the boss retreats for **2.2 s** in a **~280 px** leg,
- **destination priority:** the turf with the most living friendly troops, so the boss can
  regroup; if no friendly troops exist anywhere, the nearby turf with the fewest enemies,
  preferring a direction away from the current threat and friendly/neutral turf,
- the chosen turf sets the direction; each sprint leg stays short and re-commits while the
  danger persists,
- uses the boss sprint,
- **armor does not cancel the retreat**.

When healthy and not outnumbered:

- the Boss keeps its gun and firing band instead of committing to melee,
- a loaded Boss fires at point blank rather than knifing,
- the knife is only a fallback: unusable gun (no gun, dry with no reserve, recovering) or a
  blocked point-blank shot.

Underbosses, captains, soldiers and cops never use the knife.

### 7. Buy — boss only

Only boss-rank units shop. Shopping requires friendly turf.

AI boss equipment shop, once per second:

1. **Glock 19** first; it arrives with one loaded 10-round magazine.
2. Buy **20 reserve rounds** when the active gun is dry and the reserve is empty, then reload.
3. **MP9** after **5 living units** and **3 owned blocks** if $4,000 is available; it arrives loaded.

Armor is a separate purchase: **Kevlar** when missing/low, affordable and off cooldown
(**3 ticks**).

Underbosses, captains, soldiers and cops never shop.

### 8. Reinforce — safe owned block

Every faction starts with a free **1 Underboss / 1 Captain / 4 Soldiers** opening family,
clamped by one-block turf support. Each hourly tick then spends up to
`clamp(round(sqrt(owned blocks) × 1.65), 4, 36)` recruits, picking the most under-filled
rank relative to its cap.

Only **active Safehouses** can spawn recruits. The queue is active Safehouses in map
order, allocated round-robin. A Safehouse with a living enemy or active capture is
skipped. If a Safehouse is safe but its tiles are full, use its loose same-block spawn
point. If every Safehouse is contested or none exists, recruitment waits/refunds; there
is no arbitrary-turf fallback. After spawning, the unit immediately follows the same
independent patrol/engage directive.

Safehouse build: Boss stands on a secure owned turf, presses **C** or the Crew Management
button, pays **2× the turf's income**, waits **3 ticks**, and pays **15% of the turf's
income per tick** as upkeep. The cap is
`min(12, 1 + floor(owned / 15))`, the starting HQ counts, and one project is allowed at a
time. Safehouse turf takes **4× normal capture time**. Capturing it destroys/disables the
Safehouse; the new owner must rebuild.

The Expand/Defend stance now changes where the spawned unit patrols and fights, not which
block produces it. There is still no “send reinforcements to the front” or “defend this
block” order.

### Police raids — hostile to everyone

Police are a non-playable faction. There is no bribe; cops leave only when killed.

- **Heat:** `base = owned / total map × 100`. Kill heat uses a map-size tempo:
  `tempo = sqrt(clamp(15 / grid side, 0.5, 3))`, gain **+0.1 × tempo** per enemy/police
  kill, decay **−0.5 / tempo** per hourly tick, capped at **+20** and clamped to **0–100**.
  At 15×15 that is the familiar +0.1 / −0.5; 5×5 is +0.173 / −0.289 and 25×25 is
  +0.077 / −0.645. Killing cops adds heat until the +20 cap, but cannot spiral forever.
- **Precincts:** the heat shield uses the owned share of all precincts:
  `0.75 ^ (owned / totalPrecincts × 2)`. Owning every precinct is always **0.5625×** and
  owning half is always **0.75×**, on every grid size. The whole map always forces **100 heat**
  regardless of precincts.
- **Trigger:** at **≥30%** heat an hourly tick sends **2 cops per block**. Every +10% adds
  2 more: **40% → 4**, **50% → 6**, **60% → 8**, **70% → 10**, up to **100% → 16**.
  The HUD floors heat, so 29.9% shows 29% and matches the raid thresholds.
- **Cadence:** after a horde spawns, the next one waits **2 × grid side** ticks:
  **5×5 → 10**, **10×10 → 20**, **15×15 → 30**, **20×20 → 40**, **25×25 → 50**.
  Existing cops do not block the next horde. If the syndicate stays at 30%+ heat, police
  keep stacking until dealt with or the heat drops.
- **Alert:** the targeted human player sees a black-and-white **POLICE** alert for 10 seconds.
- **Targets:** the raid hits **`ceil(grid side / 5)`** distinct owned blocks:
  **1** at 5×5 or less, **2** at 6×6–10×10, **3** at 11×11–15×15, **4** at 16×16–20×20 and
  **5** at 21×21–25×25. Selection is weighted random: empty uncontested blocks are most
  likely, defenders add weight **4** and enemies weight **2**, but every owned block can be
  chosen. Each selected block gets the full cop count, so 70% heat on 10×10 sends
  10 × 2 = **20 cops**; 15×15 sends **30**, 20×20 **40** and 25×25 **50**.
- **Precinct reprisal:** losing a precinct at **≥30%** heat sends one immediate reprisal;
  it consumes the normal cooldown and starts its own reprisal cooldown. Losing one while
  cold does not summon free police, reprisals cannot chain through other precincts, and they
  are skipped while a police squad is already alive.
- **Special Force:** 450 HP, **200 armor**, speed 135, radius 12, 0 regen, **MP9** with free
  reloads and **1.0 capture**. Starts at **60% heat** with **1 unit total**. From **70%** it
  scales per selected block: **70% → 2 per block**, **80% → 3**, **90% → 4**, **100% → 5**.
  At 70% on 10×10 that is 2 × 2 blocks = **4 Special Force**.
- **Engagement:** police units are hostile to every syndicate and the player. They never use
  the knife; they keep firing their pistol/MP9 even at point-blank range. Cops have a pistol
  with free AI reloads, 100 armor, 450 HP, speed 130, **2/s neutral-turf regen** and
  **0.5 capture**. Special Force wears more black tactical gear and a helmet, has 300 armor,
  speed 125, **4/s neutral-turf regen**, **0.8 capture** and an MP9.
- **Objective:** capture a syndicate block to **Neutral**, prefer the assigned target's turf,
  then the nearest living syndicate block, and repeat. After all syndicate turf is Neutral,
  police hunt any surviving enemy unit anywhere on the map. If the last syndicate unit dies
  while police survive, the match stops with **“Police cleaned the city!”**.

### 9. Garrison defense — incidental only

Global Defend changes **where distant allies go and where reinforcements spawn**, but there is
still no reactive defense system.

Units do not:

- respond to an enemy capturing owned turf,
- regroup to protect the boss,
- guard chokepoints or buildings,
- prioritize threatened blocks,
- or return home to defend.

Defense happens only when an enemy happens to enter a unit's local aggro range.

## Per-rank directives

| Rank | Primary posture | Engagement | Survival | Shopping / armor |
|---|---|---|---|---|
| **AI Boss** | Expand locally once escorted; regroup when isolated; survive when in danger | Gun-first at its 180–420 px band; keeps range against ranged enemies; knife only when the gun is unusable or a point-blank shot is blocked; molotov at 2+ clustered enemies with no ally in the blast | Retreats while HP ≤ 35% or threat-aware outnumbered; recovery at ≤ 55% until 68%; armor does not cancel; steps out of fire | Glock (loaded) → reserve ammo when dry → MP9 → molotov bottles; buys armor |
| **AI Underboss** | Expand locally; ranged skirmisher | Gun-first at its 170–380 px band; fires while backing off; never knifes | None | None |
| **AI Captain** | Expand locally; melee | Knife only; 48 px, 2 targets | None | None |
| **AI Soldier** | Expand locally; melee | Knife only; 46 px, 1 target | None | None |
| **Cop** | Police raid; neutralize syndicate turf | Pistol at any range; never knife; hostile to all | Neutral-turf regen 2/s | None |
| **Special Force** | Police raid; neutralize syndicate turf | MP9 at any range; never knife; hostile to all | Neutral-turf regen 4/s | None |
| **Local human Boss** | Player-controlled | Player aim and fire; point-blank allowed | Player decides | Manual shop |
| **Remote human Boss** | Player-controlled over the network | Guest input; AI takes over on disconnect | Player decides | Manual shop |

The non-boss rows describe **Expand** outside the aura and **Attack** inside it. Under Global
Defend, patrol destinations outside the aura are restricted to owned turf as described in
directive 2. Under Local Guard, inside-aura units hold a screen around the boss as described
in directive 3; combat behavior is otherwise unchanged.

## Rules of engagement

- **Target selection:** nearest enemy only.
- **Ranged stealth:** ranged aggro ×1.0 day clear, ×0.8 night clear, ×0.9 day rain,
  ×0.7 night rain; melee aggro unchanged.
- **Defend destinations:** owned turf only (threatened, then border, then nearest owned); capture stays automatic.
- **Guard ring:** Soldiers/Captains **50–150 px**; Underbosses **200–300 px**; scattered all-around slots.
- **Guard posts:** stable slot; **14 px** idle deadzone; chase up to **1000 px** from the boss, then return.
- **Guard recall:** an assigned guard stays Guard outside the 325/360 bubble and returns after combat.
- **Boss escort gate:** **3** living non-boss allies within **360 px**; below that the boss
  never picks enemy/neutral expansion and holds or regroups instead.
- **Boss cohesion:** with 3 escorts but fewer than **3 within 325 px**, the boss holds and
  Attack crew within 360 px collapse into the guard ring until the close escort catches up.
- **Local aura:** **325 px** enter / **360 px** exit for both Guard and Attack.
- **Self-defense:** guards always engage the nearest enemy in their own aggro range, even without a focus.
- **Self-defense priority:** an adjacent melee threat or a <180 px ranged threat overrides the shared focus.
- **Blocked shot:** the gunner flanks and may fire at the nearest clear secondary target; it never shoots through allies.
- **Focus debounce:** first focus and loss immediate; switches commit after **~0.5 s**.
- **Attack danger collapse:** boss in danger → nearby Attack crews use the same Guard ring.
- **Ranged fire band:** Boss **180–420 px**, Underboss **170–380 px**, Cop **160–360 px**,
  Special Force **200–440 px**.
- **Police anti-stack:** cops stop at the band edge rather than charging, and a rear cop
  sidesteps **70 px** when another cop is directly ahead in the firing lane (**130 px**
  look-ahead, **24 px** lane).
- **Facing while moving:** units keep facing their target while strafing or backing off;
  off-axis movement is **75%** speed. A retreating boss faces the target only while it can
  still fight it (a loaded gun in range); when dry or reloading it faces the escape path so
  the sprint runs forward.
- **Underboss close range:** back off toward the 170–380 px band and keep firing; never knife.
- **Boss close range:** keeps its gun and backs off toward the 180–420 px band. The knife is
  a fallback only when the gun is unusable or a point-blank shot is blocked.
- **Boss support:** when no allies are nearby, the boss patrols toward the nearest friendly
  troops; if none exist, toward the nearest owned turf; normal patrol only if neither exists.
- **Boss survival:** threat-aware danger (melee 420 / pistol 600 / MP9 700, clear line; allies within 500) overrides melee commitment and kiting.
- **Retreat fire:** a retreating boss does not go silent; it keeps shooting with a clear lane.
  When it is dry or reloading, it turns away from the enemy and sprints forward instead of
  stopping to knife or backpedal.
- **Knife:** Boss-only fallback inside actual melee reach; other gun ranks never use it.
- **Friendly fire:** AI holds gun fire when an ally is in the bullet path; knives never hit
  allies. Human players can still hit allies with guns.
- **Firing line:** a blocked gun shooter sidesteps 90 px for 0.9 s; if both sides are
  blocked, it backs off 72 px.
- **Pathing:** A* to the goal, with a perpendicular dodge attempt when movement is blocked.

## What is intentionally absent

These are not implemented today and are the natural next iteration points:

- AI stance director (AI factions do not choose Defend or Guard on their own),
- bodyguard angle assignment and sprint exceptions,
- squad formation and cohesion,
- advanced bodyguard roles (cover, escort assignments),
- cross-squad focus fire and target priority,
- scouting and shared vision,
- front-line or chokepoint control,
- crew regroup, healing and cover-seeking outside Boss recovery,
- coordinated multi-unit flanking,
- role assignment (scout, guard, skirmisher, etc.),
- unit-to-unit communication,
- strategic target value (income, adjacency, threat, defenses).

## Code map

| Area | File |
|---|---|
| Perception, patrol, engagement, retreat, flank, backoff | `src/sim/ai.js` |
| Movement, sprint, human-controlled rival boss | `src/sim/movement.js` |
| Boss shop, armor, friendly-fire path checks, search-terrain shooting | `src/sim/combat.js` |
| Faction command layer (stances, aura, danger, threats, focus) | `src/sim/tactics.js` |
| Tactics constants (`AI_TACTICS`, MP9 thresholds) | `src/config/balance.js` |
| Command codes, aura radii, record factory | `src/config/tactics.js` |
| Capture rules and progress | `src/sim/territory.js` |
| Recruitment, Safehouse build and reinforcement spawn location | `src/sim/units.js`, `src/sim/safehouse.js` |
| AI behavior tests | `tests/ai.test.js`, `tests/combat.test.js` |
| Command-layer tests | `tests/tactics.test.js` |
| Longer integration sanity | `tests/simulation-integration.test.js`, `tests/long-sim.html` |

## Iteration rule

Change the intended directive here **first**, then update constants/logic, tests and any
affected docs in the same change. Keep this file as the high-level source of truth so the
tactics can be reviewed without reverse-engineering `ai.js`.
