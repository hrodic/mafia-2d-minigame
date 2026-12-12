# BALANCE.md — current tuning reference

Current snapshot for **0.17.0**. The executable source of truth is
`src/config/balance.js` + `src/config/constants.js`; this file exists so the full
stat surface can be read and compared in one place. Update it in the same commit as
any intentional tuning change. Shipped capability index: `CAPABILITIES.md`
(CAP-06 through CAP-18).

## Match & world defaults

| Value | Current |
|---|---|
| Grid range | 5×5 to 25×25 |
| Default setup | **Normal**: 15×15, 15s tick, Mid income |
| Engine fallback tick | 10s |
| Start cash | $5,000 |
| Start hour | 19:00 |
| Active factions | 4 |
| Tile size | 66 px |
| Chunk size | 15×15 tiles |
| Chunk pixel size | 990 px |
| Simulation step | 1/120 s |
| Max frame delta | 0.25 s |
| Max catch-up steps | 8 |

## Unit ranks

The table uses canonical rank names. In-game, each syndicate uses its own titles (Boss →
Pakhan / Oyabun / Shan Chu / Capofamiglia / Patrón); the field manual lists them.
“Blade” is the per-hit melee damage range. “Capture/tick” is chunk progress per game
tick, scaled automatically by the configured tick length; points from multiple units stack.
Boss armor is bought separately; Underboss, Captain, Cop and Special Force start with armor.

| Rank | HP | Armor | Blade dmg | Speed | Capture/tick | Regen/s | Radius | Hire | Upkeep/hr | Cap |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Boss | 800 | 0 → 600 | 30–40 | 130 | 1 | 5 | 13.5 | — | — | 1 |
| Underboss | 800 | 200 | 25–35 | 132 | 1 | 4 | 12.8 | $2,000 | $300 | 1/15 of support |
| Captain | 600 | 100 | 20–30 | 135 | 0.5 | 2 | 12 | $1,250 | $150 | 2/15 of support |
| Soldier | 350 | 0 | 15–25 | 140 | 0.4 | 1 | 11 | $400 | $40 | 12/15 of support |
| Cop | 450 | 100 | 20–30 | 130 | 0.5 | 2 | 12 | — | — | police raids only |
| Special Force | 450 | 300 | 20–30 | 125 | 0.8 | 4 | 12 | — | — | police raids only |

Regen only runs while a unit is standing on its own faction's turf, is below max HP,
and is not in the hit-flash window after taking damage. It is integrated into the existing
per-unit simulation loop and reuses `hitFlashTimer`, so there is no extra timer or pass.

Derived notes:

- Capture alone: Boss/Underboss 1 tick · Special Force 1.25 ticks · Captain 2 ticks ·
  Soldier 2.5 ticks · Cop 2 ticks. At a 15s default tick that is 15 / 18.75 / 30 / 37.5 /
  30 seconds.
- Enemy turf cannot be captured while any living enemy unit stands on it; neutral turf
  (including a defeated faction's former turf) never resists.
- Capture progress belongs to the capturing faction. If its last living unit dies or leaves
  the block, the progress and capture bar clear instead of staying stuck.
- Cops and Special Force are non-playable police units: they never appear in recruitment,
  cost no upkeep and are hostile to every syndicate. They never use a knife; they keep
  firing their pistol/MP9. Cops regenerate **2/s** and Special Force **4/s** on neutral turf.
  Police capture flips a syndicate block to **Neutral** instead of claiming it for the police.
- HP per $1,000 hire: Soldier 875 · Captain 480 · Underboss 400.
- Upkeep as % of hire per hour: Soldier 10% · Captain 12% · Underboss 15%.

## Rank caps

Crew support scales with **controlled turf**, not the grid side:

```text
supported crew = min(400, 6 + 0.6 × owned neighborhoods)
```

The family base is 1 Underboss, 1 Captain and 2 Soldiers; extra slots follow the
1 : 2 : 12 ratio. A one-block family is therefore **1 / 1 / 4**. Minimum targets are
**1 Underboss / 1 Captain / 4 Soldiers**. The Boss is always **1** and is not part of
the crew cap.

Full-map ceilings (the setup slider maximums):

| Grid | Underboss max | Captain max | Soldier max | Full-map crew cap |
|---|---:|---:|---:|---:|
| 5×5 | 2 | 3 | 16 | 21 |
| 10×10 | 5 | 9 | 52 | 66 |
| 15×15 | 10 | 19 | 112 | 141 |
| 20×20 | 17 | 33 | 196 | 246 |
| 25×25 | 26 | 51 | 304 | 381 |

Crew Limits let the player lower each maximum inside that range. Changing grid size
resets the sliders to the full ceiling. Human and AI factions both start with the same
1/1/4 family; lowering the sliders is an explicit choice. The HUD shows the supported
crew from the faction's current turf separately from the configured target.

### Recruitment & reinforcement tempo

Matches start with the Boss plus a free opening family: **1 Underboss, 1 Captain and
4 Soldiers**, clamped independently by each faction's one-block turf support. The family
costs **$4,850** to replace, roughly the **$5,000** opening treasury. It is free and does
not emit recruit text.

On every hourly tick, after income and expenses:

- the per-tick recruitment budget is **`clamp(round(sqrt(owned blocks) × 1.65), 4, 36)`**;
  16 blocks → 7, 40 → 10, 100 → 17, 225 → 25, 400 → 33, and 529+ blocks hit the 36 cap,
- each pick is the rank with the lowest **current count / effective cap**,
- the budget stops when cash, caps or spawn space run out,
- blocked ranks are skipped so a cheap Soldier can still be recruited if an expensive
  Underboss fails,
- player and remote-human factions follow their auto-recruit toggles; AI always recruits
  every rank.

This keeps armies near the cap ratio (1 Underboss : 2 Captains : 12 Soldiers) instead of
filling one rank at a time.

Spawn location:

- **Safehouse only:** only active Safehouse chunks can spawn recruits.
- **Round-robin:** the budget walks the active Safehouse queue in map order.
- A Safehouse with a living enemy or active capture progress is skipped.
- If a Safehouse is safe but its tiles are full, use its **loose same-block spawn point**.
- If every Safehouse is contested or none exists, recruitment fails/refunds. There is no
  arbitrary-turf fallback.

## Safehouses

A Safehouse is a buildable turf property, separate from landmarks. It can coexist with a
Bank, Casino, Armory or Precinct. Every faction's starting corner turf is active, and the
HQ counts toward the limit.

```text
limit       = min(12, 1 + floor(owned blocks / 15))
build cost  = 2 × the underlying turf's income
build time  = 3 hourly ticks
upkeep      = 15% of the underlying turf's income per active tick (rounded)
```

For example, a Casino turf paying $2,500/hr costs **$5,000** to build and **$375/tick**
upkeep. A plain $500 turf costs $1,000 and $75/tick. Cost and upkeep therefore follow the
selected Low/Mid/High economy and the center-weighted turf income instead of using a fixed
dollar amount.

- The Boss must stand on a secure owned turf to start construction.
- Secure: no living enemy on the block and no active capture progress. Enemy-adjacent
  turf is allowed.
- One project per faction; under-construction Safehouses reserve a limit slot.
- The Boss may leave after starting; construction continues.
- Capturing a Safehouse turf takes **4× normal capture time** (capture progress is quartered).
- If the turf is captured during construction, the project is cancelled with no refund.
- Capturing an active Safehouse destroys/disables it; the new owner must rebuild.
- Safehouses provide spawn only: no separate income, defense, healing or heat reduction.
  Their build cost and upkeep are derived from the turf's normal income.
- Construction is visible as a dashed minimap border and `Safehouse (building)` label.

## Combat

### Movement & facing

Facing is independent of movement. The player Boss faces the mouse cursor; AI units face
their current enemy while moving, retreating or backing off. WASD/path movement never
turns the unit.

- Full speed inside a **±45° forward cone** (90° total).
- Outside that cone — side-stepping, backpedaling and other off-axis movement — speed is
  **75%** of normal.
- Applies to every unit, including player Boss, AI Boss and crew.
- Sprint remains a Boss-only burst on top of the movement multiplier.

### Camera look-ahead

The camera follows a weighted look-ahead target:

```text
aim lead     = normalized aim × aimScale
aimScale     = clamp((cursorDistance − 24 px) / (500 px − 24 px), 0, 1)
offset       = 480 px × (0.8 × aim lead + 0.2 × normalized movement)
camera       += (target − camera) × min(1, dt × 2.2)
```

- Aim comes from the Boss facing (mouse on host, streamed facing on guest).
- Aim lead grows smoothly with cursor distance: near the player it is short; at **500 px
  or more** from the screen center it reaches the full 0.8 weight. This is
  resolution-independent.
- Movement comes from the local Boss's frame-to-frame displacement.
- Aim within **24 px** of screen center is a valid “no lead” state and eases the camera
  back to center.
- Moving the cursor out of the canvas (for example onto HUD buttons) keeps the last valid
  aim lead; returning a valid cursor eases to the new lead.
- With no aim and no movement, the target is the Boss position.
- Maximum offset is 480 px.

### Knife slash

| Unit | Reach | Targets | Arc | Knockback | Cooldown |
|---|---:|---:|---:|---:|---:|
| Boss (human + AI) | 52 px | 3 | 150° | 10 | 0.8 s |
| Underboss | 50 px | 3 | 120° | 10 | 1.0 s |
| Captain | 48 px | 2 | 100° | 10 | 1.2 s |
| Soldier | 46 px | 1 | 90° | 10 | 1.5 s |

`arc` is stored as a fraction of 180° (a 150° cone is `150 / 360`). The cone is centered on
facing and always applies at any distance inside reach: there is no point-blank
forgiveness, so an enemy behind the attacker is never hit. Positioning and aim decide a
melee fight. AI units turn to face their target before swinging. The residual slash arc
drawn on screen uses the same per-rank value, so the visible sweep matches the hit cone.

Targets are sorted nearest-first and only the first `maxTargets` are damaged, so bosses and
underbosses cleave up to 3, captains up to 2, and soldiers hit 1.

The knife is the **default active weapon** for every boss. **LMB**, **Space** or the action-bar
weapon button attacks with it. AI bosses are gun-first and only pick the knife as a fallback
when the gun is unusable or a point-blank shot is blocked; the active-slot cycle does not
change AI behavior.

### Glock 19 9mm

Base damage **50–80**, knockback **10–15**, max range **600 px**.
**Underbosses and cops** carry it by default; **Special Force** carries the MP9 instead.
**Bosses start with the knife and must buy it for $1,000** (buy menu **B** → **3**); the
purchase includes **one loaded 10-round magazine** and equips it immediately. Fire with **LMB**, **Space** or the weapon button on a **0.2 s**
cadence from a **10-round** magazine. Reloading takes **3 s**; pressing **R** reloads early
and discards the remaining rounds. Captains and soldiers are knife-only and carry no ammo
at all. Rounds can hit **same-faction units**; AI shooters hold fire when a building, prop
or ally is in the bullet path. Knives never hit allies.

Human bosses spend one **spare magazine** from a reserve on every reload (cap **20**).
Bosses start with **0** spare magazines, so reserve ammo must be bought before the loaded
magazine can be replaced. A reload is tied to the gun that started it: switching to the
knife or another gun does not cancel it, lose the magazine or discard the spare.

| Distance | Damage | Hit chance |
|---|---:|---:|
| ≤ 100 px | 90% | 90% |
| ≤ 200 px | 95% | 80% |
| ≤ 300 px | 100% | 70% |
| ≤ 400 px | 100% | 60% |
| ≤ 500 px | 100% | 50% |
| ≤ 600 px | 100% | 40% |
| > 600 px | 0% | 0% |

**Bullet hitbox:** shots test three overlapping circles up the drawn sprite (legs, torso,
head) at the rank collision radius, so the visible body is hittable instead of only the
feet. The ground footprint used for movement and separation is unchanged, and the test is
three dot products per unit. A shot well above the hat still misses.

### MP9 submachine gun

**Boss-only** one-time upgrade bought from the action bar for **$4,000** after the Glock 19.
Underbosses, captains and soldiers can never equip it, and **E** cycles knife → Glock → MP9 →
Molotov → knife using only owned weapons. **Special Force** police units also carry the MP9.
The purchase includes **one loaded 20-round magazine** and equips it immediately.

| Value | Current |
|---|---|
| Damage | **50–80** (same as pistol) |
| Knockback | **10–15** (same as pistol) |
| Magazine | **20 rounds** |
| Fire cadence | **0.1 s automatic** while LMB is held |
| Reload | **4 s** (R reloads early and discards the magazine) |
| Range | **700 px** |
| Accuracy 0–600 px | same bands as the pistol |
| Accuracy 600–700 px | **30% hit**, no damage falloff |
| > 700 px | 0% |
| Spare-magazine cap | **10** |
| Included on purchase | **1 loaded magazine**, 0 spare |

Hold left mouse to keep firing at the 0.1 s cadence; a single click still fires one round.
Pistol friendly fire applies unchanged, but AI shooters hold fire when an ally blocks the
line. Buying it auto-equips the MP9; an in-progress reload of the other gun keeps running in
the background and still refills its magazine.

### Molotov cocktail

**Boss-only** thrown weapon. Bottles cost **$100** each with a cap of **4**; the first
purchase permanently adds the Molotov slot. **LMB** throws at the cursor up to **360 px**;
the bottle arcs for **1 s** over units, cars and props, and only buildings or water stop it.
Water douses the bottle without leaving fire. The **3 s** throw cooldown is independent of the
gun/knife cooldown, so throwing does not silence the active weapon.

| Value | Current |
|---|---|
| Cost / cap | **$100** per bottle, **4** max |
| Throw range / flight | **360 px**, **1 s** arc |
| Puddle | **100 px** radius, **7 s** |
| Puddle damage | **12** every **0.5 s**, ignores armor |
| Burn after leaving | **4 s**, **8/s** (4 every 0.5 s) |
| Rain | puddle and burn duration **×0.5** |
| Overlap | never stacks; max **16** live puddles map-wide |
| Friendly fire | damages every faction, including the thrower and crew |
| AI | buys toward 2 bottles at $2,500+; throws at clusters of 2+ within 120–360 px when no ally is in the blast |

Fire is host-authoritative and rides the snapshot; guests predict their own toss. Fire deaths
leave a charred corpse and no blood pool. All affected AI step out of live fire.

| Value | Current |
|---|---|
| Glock 19 price | **$1,000** (includes 1 loaded magazine) |
| MP9 price | **$4,000** (requires Glock; includes 1 loaded magazine) |
| Molotov bottle | **$100** each, cap **4**; first purchase adds the slot |
| Kevlar armor | **$2,000** for +600, once every **3 ticks** |
| 9mm ammo | **$20 for 20 rounds** |
| Glock reserve cap | **20 magazines** |
| MP9 reserve cap | **10 magazines** |
| Starting Glock reserve | **0 magazines** |
| Reload cost | **1 spare magazine** |
| Ammo purchase | **active gun**, or the best owned gun while the knife is active |
| Shop access | **boss rank only**, standing on an owned active **Safehouse**, **Armory** or **Precinct** (Armory stock is free) |
| Shop menu | **B** toggles; purchases keep it open, any other key closes it |
| Glock ammo bundle | **+2 magazines** (20 rounds) |
| MP9 ammo bundle | **+1 magazine** (20 rounds) |
| Full reserve | purchase disabled; no cash is spent |

The action-bar weapon badge shows **rounds left** and the **spare-magazine count**
(`×3`) for the active weapon. Reloading subtracts one. Buying ammo fills the **active gun**:
Glock gets 2 magazines, MP9 gets 1. With the knife active it fills the best owned gun
instead. If the gun's current magazine is empty, the purchase also starts the reload.
Quick keys: **Q** buys armor, **T** buys ammo; the B menu exposes the same purchases as 1-5.

### Critical hits

| Value | Current |
|---|---|
| Base chance | **5%** |
| Back-hit bonus | **+15%** (20% total) |
| Back cone | rear **120°** of the victim's facing |
| Multiplier | **2×** damage |
| Applies to | every melee and gun hit, rolled per victim |

Roll order: hit chance (pistol/MP9) → base damage roll → distance falloff → critical
roll → armor → HP. A miss can never crit. Each target of a cleave rolls separately. The
back check uses the victim's facing against the incoming strike direction and costs one
cosine per hit; it adds no raycast or allocation.

### Night & rain accuracy

Every gun, at every range, adds a flat miss-chance penalty:

| Condition | Miss chance |
|---|---:|
| Clear day (08:00–21:00) | +0% |
| Night (22:00–07:00) | +10% |
| Rain | +10% |
| Night rain | +20% |

The penalty is added to the band's base fail chance and clamped at **100% miss (0% hit)**.
Out-of-range shots stay at 0% hit. The field manual and HUD use the clear-weather band
labels; the actual roll includes the current environment. Rain is authoritative simulation
state (`core/weather.js`), re-decided only when the day/night period flips, and synced to
guests in snapshots.

### AI tactics

See **`TACTICS.md`** for the full operational stance, directives and rules of engagement.

| Value | Current |
|---|---|
| Boss retreat HP | **≤ 35%** |
| Boss retreat trigger | **HP ≤ 35%** or **≥ 3 actual threats with more threats than nearby allies** (armor does **not** cancel retreat) |
| Boss threat scan | melee **420 px**, pistol **600 px**, MP9 **700 px**; ranged threats need ammo and a clear shot line; allies count within **500 px**; refreshed every **200 ms** |
| Boss retreat | **2.2 s** sprint legs of **~280 px**; targets the turf with the most friendly troops, or the nearby turf with fewest enemies when no allies exist; repeats while danger persists |
| Boss retreat fire | keeps firing with a clear lane; when dry or reloading, faces the escape path so the sprint is forward speed |
| Gun flank | **90 px** lateral sidestep, committed for **0.9 s** |
| Flank fallback | back off 72 px when both sides are blocked |
| Ranged fire band | Boss **180–420 px**, Underboss **170–380 px**, Cop **160–360 px**, Special Force **200–440 px** |
| Ranged aggro | **weapon range + 100 px** (pistol **700 px**, MP9 **800 px**), multiplied by the stealth factor; unarmed ranks use melee aggro |
| Ranged aggro stealth | **×1.0** day clear · **×0.8** night clear · **×0.9** day rain · **×0.7** night rain; ranged shooters only |
| Melee aggro | **500 px** |
| Underboss close-range gun | below **170 px** it fires while backing off toward the **170–380 px** band; it never knifes |
| Boss ranged priority | always keep its band and fire against other ranged units; backs off inside **180 px** instead of closing to melee |
| Police anti-stack | advances only to the **160–360 px** band edge; sidesteps **70 px** when another cop is ahead within a **24 px** lane and **130 px** |
| Boss melee | knife fallback only when the gun is unusable (no gun, dry with no reserve, recovering) or a point-blank shot is blocked |
| Boss support | when no allies are nearby, patrols toward the nearest friendly troops; if none exist, the nearest owned turf; normal patrol only when neither is available |
| Boss survival priority | low HP or outnumbered: retreat even with armor; recovery never commits to melee |
| Melee handoff | only a Boss with an unusable gun or blocked point-blank shot draws the knife; other gun ranks keep firing |
| Close range | knives never hit allies; bosses fire at point blank unless the shot is blocked |
| AI shop cadence | once per second |
| AI Glock | **first purchase** whenever affordable ($1,000); arrives with one loaded magazine |
| AI ammo | buys 20 reserve rounds when the active gun is dry and the reserve is empty, then reloads |
| AI MP9 | after **5 living units** and **3 owned blocks**, if $4,000 is available; arrives loaded |
| Armor | boss buys armor when missing/low and affordable; retreat still triggers while in danger |

Gun shooters hold fire while any ally is in the bullet path. They sidestep to re-open the
lane, then fire as soon as it is clear.

### Push & separation

| Value | Current |
|---|---|
| Friendly NPC spacing | **half** the radius sum |
| Human boss spacing | full radius sum |
| Push slowdown | **none** — pushing does not reduce movement speed |
| Boss push mass | **1.25**; all other ranks **1.0** |
| Bosses | pushable by friendly units; heavier, so each shove moves them less |
| Push chain | up to **3** allies; full rollback if any link is blocked |
| Side-step | AI tries diagonal then pure side before pushing |
| Depenetration | **2 Hz**, max **1 px** per unit per pass |
| Human bosses | never pushed by allies |

### Armor & sprint

| Value | Current |
|---|---|
| Boss armor purchase | $2,000 |
| Boss armor amount | 600 |
| Armor cooldown | **3 ticks** |
| Underboss starting armor | 200 |
| Captain starting armor | 100 |
| Sprint multiplier | 1.5× |
| Sprint duration | 4.0 s |
| Sprint cooldown | 6.0 s |
| Sprint access | Boss only (player, AI boss, remote-human boss) |

## Economy

### Income tiers

| Tier | Income per neighborhood per hour |
|---|---:|
| Low | $250-$500 |
| Mid | $500-$1,000 |
| High | $1,000-$1,500 |

Rolls are **center-weighted**: 65% of the roll comes from how close the block is to
the map center and 35% from the seeded PRNG. Downtown blocks sit near the top of their
tier and fringe blocks near the bottom, so location matters without leaving the band:

```text
center bias = 1 − distance to center / distance to corner
roll        = 0.65 × center bias + 0.35 × rng()
income      = min + floor(roll × (max − min + 1))
```

On a 15×15 Mid map that is roughly **$825–$1,000 downtown**, **$660–$840 mid-ring** and
**$500–$675 at the corners**. Every block, including a starting HQ corner, uses this same
generated roll; there is no special income floor. Landmarks multiply that location-adjusted
base, so a downtown Casino is worth more than a fringe Casino without using a fixed value.

Income is paid every tick/hour. Crew and Safehouse upkeep are paid first, then turf
administration, crew corruption and citywide legal/administration are charged on the
remaining profit. Net can push the treasury **negative**. Negative cash does not block
movement, but all purchases and auto-recruitment require enough cash for their cost.

### Income and expenses

The economy summary is three widgets in Crew Management:

| Widget | Shows |
|---|---|
| **Treasury** | Current cash in hand |
| **Income** | Owned turf / map turf, gross income, net income |
| **Expenses** | Living crew / current turf support, configured full-map cap, crew upkeep, Safehouse upkeep, turf administration %, crew corruption %, legal & administration %, total |

```text
gross income        = sum of owned neighborhood income
crew upkeep         = Σ hired crew upkeep
safehouse upkeep    = Σ active Safehouse turf upkeep
operating costs     = crew upkeep + safehouse upkeep
operating income    = max(0, gross income − operating costs)
turf admin %        = 55 × (owned turf / total map turf)^1.6 (0% → 55%)
turf admin $        = round(operating income × turf admin % / 100)
after turf admin    = operating income − turf admin $
crew corruption %   = 50 × living crew / configured full-map cap (0% → 50%)
crew corruption $   = round(after turf admin × crew corruption % / 100)
after corruption    = after turf admin − crew corruption $
legal/admin $       = round(after corruption × 30%)
total expenses      = operating costs + turf admin $ + crew corruption $ + legal/admin $
net                 = gross income − total expenses
```

The layers are charged in this order: **crew and Safehouse upkeep**, then **turf
administration**, then **crew corruption**, then **legal & administration**. Percentage
layers apply to the profit that is left, not to gross revenue, so the Expenses card
shows each line and the total instead of a single combined overhead row.

Crew means hired Soldiers, Captains and Underbosses; the Boss is not counted and is not
part of the crew cap. Crew corruption is linear; turf administration is a power curve:
**10% map = 1.4%**, **50% map = 18%**, **75% map = 35%**, **full map = 55%**.

Examples on the default 15×15 map (225 turf, 141 crew at the full turf support):

- one owned block → **6 crew support** (1 / 1 / 4)
- half the map → **18%** turf admin
- full map → **55%** turf admin
- half the full-map cap → **25%** crew corruption
- full configured cap → **50%** crew corruption
- 15×15 LOW full map + full crew + 12 Safehouses → about $83,200 gross, $11,100 operating
  costs, $39,700 turf admin, $16,200 crew corruption, $4,900 legal/admin and
  **+$11,300 net**

On a 25×25 map the full ceilings are **625 turf** and **381 crew**; the same
30% tax / 50% corruption / 55% administration limits apply.

### Police heat & raids

Every syndicate carries a visible **heat** percentage in the faction leaderboard and the
player's top-bar stats.

```text
heat tempo        = sqrt(clamp(15 / grid side, 0.5, 3))
base heat         = owned turf / total map turf × 100
landmark heat     = Σ owned landmark heatContribution
                    (Casino +2, Bank +1.5, Armory +1, Precinct +0.5)
kill heat         = +0.1 × tempo per enemy or police kill, −0.5 / tempo per hour (floor 0)
kill heat cap     = +20 heat maximum
precinct multiplier = 0.75 ^ (ownedPrecincts / totalPrecincts × 2)
total heat        = clamp((base heat + landmark heat + kill heat) × precinct multiplier, 0, 100)
full-map control  = 100 heat, ignoring precincts
```

| Grid | Tempo | Kill heat gain | Hourly decay |
|---|---:|---:|---:|
| 5×5 | 1.732 | +0.173 | −0.289 |
| 10×10 | 1.225 | +0.122 | −0.408 |
| 15×15 | 1.000 | +0.100 | −0.500 |
| 20×20 | 0.866 | +0.087 | −0.577 |
| 25×25 | 0.775 | +0.077 | −0.645 |

Base heat is already a percentage of map ownership, so it needs no map-size factor. Kill
heat uses the tempo so the steady-state contribution stays roughly map-neutral: smaller maps
produce fewer kills but each kill matters more; larger maps produce more kills but each kill
matters less and cools faster. Kill heat from rivals **and police** is capped at **+20**, so a
long defensive fight can raise heat but cannot spiral into permanent 100%.

Owned landmarks add a small amount of **attention heat** on top of the turf share, in bonus
order: **Casino +2, Bank +1.5, Armory +1, Precinct +0.5** each. This makes high-value turf
risky without adding a second money cost — the existing crew corruption and turf
administration already tax landmark revenue. Landmark heat is added before the precinct
multiplier, so owning Precincts still helps suppress it.

Precincts use the **owned share of all precincts**, not the raw count. Owning every precinct
on any grid is always `0.75² = 0.5625×` heat (43.75% reduction); owning half is always
`0.75×`. That keeps the maximum precinct shield identical on 5×5 and 25×25 and prevents six
large-map precincts from making a faction immune.

**Full map control always forces 100 heat**, no matter how many precincts or how low the kill
heat. The whole city is never tolerated.

- Police have **no bribe mechanic**; a squad can only be removed by killing all its cops.
- **Raid trigger:** on an hourly tick, a living syndicate at **≥ 30%** heat whose cooldown is
  ready gets **2 cops per block**. Every additional 10% adds 2 cops: **40% → 4**,
  **50% → 6**, **60% → 8**, **70% → 10**, up to **100% → 16**.
- **HUD:** displayed heat is floored (`29.9` shows **29%**, not 30%), so the visible number
  matches the raid-step thresholds.
- **Cadence:** after a horde spawns, that syndicate's next horde waits **2 × grid side**
  hourly ticks: **5×5 → 10**, **10×10 → 20**, **15×15 → 30**, **20×20 → 40**,
  **25×25 → 50**. Existing cops do not block the next spawn, so unresolved 30%+ heat keeps
  stacking police until the syndicate cools down or dies.
- **Alert:** the targeted human player sees a small black-and-white **POLICE** alert for
  **10 seconds**.
- **Targets:** a raid hits **`ceil(grid side / 5)`** distinct owned blocks. Target selection
  is weighted random: empty uncontested blocks are most likely, defenders add weight **4** and
  enemies weight **2**, but every owned block has a chance. A player cannot park exactly R
  empty bait blocks and guarantee every horde spawns there. Every selected block receives the
  full cop count.
- **Precinct reprisal:** losing a precinct while at **≥ 30%** heat triggers one immediate
  reprisal raid; it consumes the normal raid cooldown and starts its own reprisal cooldown, so
  it cannot double-spawn or chain through other precincts. It is also skipped while an
  existing police squad is still alive. Losing a precinct while cold does **not** summon a
  free horde.

  | Grid | Blocks hit per raid |
  |---|---:|
  | 5×5 or less | 1 |
  | 6×6 – 10×10 | 2 |
  | 11×11 – 15×15 | 3 |
  | 16×16 – 20×20 | 4 |
  | 21×21 – 25×25 | 5 |

  At 70% heat that is **10 cops per block**: 20 total on 10×10, 30 on 15×15, 40 on 20×20
  and 50 on 25×25. At 100% heat it is 16 per block.
- **Cops:** 450 HP, 100 armor, speed 130, radius 12, **2/s regen on neutral turf**, pistol
  with free AI reloads and **0.5 capture**. Never uses the knife. Black uniform with minimal
  white trim. Hostile to every syndicate and to the player.
- **Special Force:** 450 HP, **300 armor**, speed 125, radius 12, **4/s regen on neutral
  turf**, **MP9** with free AI reloads and **0.8 capture**. Never uses the knife. More black
  tactical gear and helmet. Starts at **60% heat** with **1 unit total**. From **70%** the
  tier scales per selected block: **70% → 2 per block**, **80% → 3**, **90% → 4**,
  **100% → 5**. At 70% on 10×10 that is 2 × 2 blocks = **4 Special Force**.
- **Neutralize:** police capture flips syndicate turf to **Neutral**. Once the block is
  neutral and clear, the squad paths to the nearest living syndicate block and repeats.
- **Cleanup fallback:** after every syndicate turf is Neutral, police hunt any surviving
  enemy unit anywhere on the map. If the last syndicate unit dies while police survive, the
  match stops and shows **“Police cleaned the city!”**.

### City landmarks

Landmarks are assigned after normal chunk generation with a dedicated seeded PRNG
(`hashChunkSeed(seed, 999, 999)`). HQ corners are excluded, one landmark per block, and
same-type landmarks keep Chebyshev distance **≥ 2**. Placement is deterministic per seed.

| Landmark | Ratio | Income | Heat | Effect |
|---|---:|---:|---:|---|
| Armory | 1% | 1× | +1 | Boss gear is free on a friendly owned Armory |
| Police Precinct | 1% | 1× | +0.5 | Grid-invariant heat shield: owning all precincts is always 0.5625×; losing one while at ≥30% heat triggers one reprisal raid (cooldown-protected) |
| Casino | 2% | 4× | +2 | 4× neighborhood income |
| Bank | 4% | 2× | +1.5 | 2× neighborhood income |

`chunk.baseIncome` keeps the generated tier value; `chunk.setLandmark(type)` applies the
multiplier to `chunk.income`. Landmark heat is summed from owned landmark blocks and added
to the turf-share heat before the precinct multiplier. A 15×15 city gets 2 Armories,
2 Precincts, 5 Casinos and 9 Banks.

### AI order switching

AI factions evaluate orders every tactical refresh (250 ms) with a **4 s per-faction
cooldown**. Human seats are never overwritten.

- Local Guard: boss danger, HP < **55%** with nearby enemies, or police raiders near the boss.
- Local Attack: HP ≥ **65%**, no danger, no immediate police threat.
- Global Defend: danger with ≥ 2 owned chunks, a police raid with ≥ 2 threatened chunks,
  or ≥ **38%** turf with a contested chunk.
- Global Expand: threats clear, or turf below **25%**.

Landmark AI bias: patrols slightly prefer unowned neutral landmark blocks; a safe boss
missing a gun or armor prefers an owned Armory.

### Ranged AI spacing

Gun units keep a preferred firing band instead of charging:

| Rank | Hold band | Backoff step |
|---|---:|---:|
| Boss | 180–420 px | 100 px |
| Underboss | 170–380 px | 90 px |
| Cop | 160–360 px | 80 px |
| Special Force | 200–440 px | 100 px |

Too close → short backstep; inside the band → hold; too far → advance. A blocked line of
sight forces the unit to move and re-open the engagement instead of holding a stalemate.
Spacing is disabled for a dry Boss with no spare magazines, so it closes to melee rather
than standing at range. Non-boss gun units do not use the Boss’s long retreat. Guard
underbosses keep their 200–300 px ring.

**Police anti-stack:** cops advance only to the edge of their **160–360 px** band instead of
running into the target. When another cop sits directly ahead inside a **24 px** lane within
**130 px**, the rear cop sidesteps **70 px** out of the firing line instead of queueing up
single-file. The sidestep is stable per unit, so squads fan out left/right rather than
oscillating.

### Boss survival

A Boss enters **recovery** at **55% HP** and leaves it at **68%**. While recovering it seeks
friendly troops on unthreatened chunks, then safe owned turf / an owned Armory, and keeps
moving across retreat legs instead of stopping near the threat. Recovery Bosses do not commit
to melee. Danger retreat itself still starts at **35% HP** or when 3+ threats outnumber
support.

**Boss escort gate:** fewer than **3 living non-boss allies within 360 px** makes the Boss
isolated. An isolated Boss does not choose enemy/neutral expansion: it regroups to the nearest
friendly troops, owned Armory, or owned turf, and holds if none exists. Normal expansion
resumes at **3 nearby crew**. An isolated Boss with a local threat makes the AI faction prefer
Local Guard and Global Defend.

**Boss cohesion:** with 3 escorts but fewer than **3 within 325 px**, the Boss holds its
expansion and nearby Attack crew collapse into the guard ring until the close escort arrives.
This prevents the Boss from outrunning its screen without changing combat, danger retreat or
recovery behavior.

**Unsupported engagement:** fewer than 3 escorts, or threats outnumbering support, limits the
Boss to a **320 px** defensive radius. It prefers the nearest weak non-boss/melee target and
does not chase a distant enemy Boss or ranged squad. An unarmored Boss retreats from **2+
threats outnumbering support**; armored Bosses keep the 3-threat / 35% HP triggers. A
threatened armed Boss buys armor before ammo/MP9, while the first gun still comes first.

### Guard ring

Local Guard / danger collapse assigns at most **20 guards per Boss**:
**2 Underbosses, 4 Captains, 14 Soldiers**. Short ranks are backfilled with the nearest
eligible aura units. Incumbents keep their seats; excess units follow their global stance
instead of orbiting the Boss.

### Setup presets

| Preset | Grid | Tick | Income |
|---|---|---|---|
| Turbo | 10×10 | 10 s | High |
| Normal | 15×15 | 15 s | Mid |
| Long game | 20×20 | 25 s | Mid |

Presets are pacing choices, not hidden difficulty tiers. **Long game** uses Mid income so
the larger map and slower tick are the only differences from Normal; Low remains available
as a manual hard-mode setting.

## Weather & time

- Day: **08:00–21:00**, rain chance **25%**. Night: **22:00–07:00**, rain chance **50%**.
- Rain is re-decided only when the day/night period flips.
- Night adds **10%** gun miss chance; rain adds another **10%** (night rain: **20%**).
- Ranged AI aggro: **×1.0** day clear, **×0.8** night clear, **×0.9** day rain,
  **×0.7** night rain. Melee aggro stays at 500 px.
- Streetlamps fade off 07:00–08:00 and on 21:00–22:00; off during the day, on at night.
- Night ambient overlay is darker than day; lamps and window lights are the main
  visibility aids.
