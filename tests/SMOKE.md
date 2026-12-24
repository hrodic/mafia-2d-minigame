# Manual smoke checklists

The architecture refactor has a **golden rule: every commit must leave the game
playable, deployable and the automated tests green.** Run the quick smoke after every
change; run the full checklist at the end of every phase.

Serve the repo over http first:

```powershell
powershell -ExecutionPolicy Bypass -File tools/serve.ps1 -Port 8123
```

## Static and release gates — after EVERY change

- [ ] `powershell -ExecutionPolicy Bypass -File tools/check.ps1` → `OK: ...`
- [ ] `powershell -ExecutionPolicy Bypass -File tools/typecheck.ps1` → `Type check OK`
- [ ] `http://localhost:8123/tests/tests.html` → title `PASS`; browser console clean
- [ ] If `src/`, `index.html` or `styles.css` changed:
  `powershell -ExecutionPolicy Bypass -File tools/build-pages.ps1` → `Built docs/: ...`
- [ ] `http://localhost:8123/docs/` loads; `docs/` contains no tests
- [ ] `http://localhost:8123/docs/tests/tests.html` → 404
- [ ] `docs/` is **never hand-edited**; fix source or the build script and rebuild
- [ ] Offline check: DevTools → Network → **Offline**, then reload `/docs/` and `/`. Styling
  and the Field Manual survive (compiled `tailwind.css`), the console shows no CDN or module
  errors, and a single-player match starts. Cross-machine multiplayer still needs internet.
- [ ] `docs/assets/vendor/tailwind.css` is newer than `docs/` and non-trivial (~23 KB); no
  request goes to `cdn.tailwindcss.com` or `esm.sh` in the Network panel.
- [ ] Player-visible change? Owning doc + `CAPABILITIES.md` row updated; Field Manual summary
  and changelog updated; `index.html` rebuilt and smoke-checked

## Quick smoke (~1 minute) — after EVERY commit

- [ ] `http://localhost:8123/` loads with no console errors; setup modal renders.
- [ ] Field Manual opens from setup: controls, shop costs, molotov and the top changelog
  entry match the current build, and the copy stays short and scannable (no balance-table
  dumps).
- [ ] Launch single player (default 15×15). Check the setup preview: 225 neighborhoods,
  183/52/26 full-map rank ceilings and a 261 crew cap.
- [ ] Select 25×25: the preview and match summary show 625 neighborhoods, 463/132/66 caps
  and a 661 crew cap; the HUD shows current turf support (`Crew: 4/4 (cap 661)` at one block)
  and the crew panel shows `Turf support: 4 crew`.
- [ ] Safehouses: the HQ shows an ivory radar border, a house glyph and a `$X/hr · Safehouse` label; Crew Management shows `1/1` and the turf-scaled upkeep. The build button carries a **C** key badge and reads `Build · $X`; its status line is blue when built, green when ready, red when blocked and yellow while building. Capture a secure turf, stand the Boss there, press **C**: the status switches to construction and, after 3 ticks, the Safehouse becomes active. Only active Safehouses spawn recruits. Capturing a Safehouse block should take 4× as long as a normal block.
- [ ] Lose every active Safehouse: Crew Management warns `Recruitment halted`, the event feed reports the loss, and the local faction gets a toast. Existing units still follow Expand/Defend; no new recruits spawn.
- [ ] Move: WASD + right-click-to-move + minimap right-click.
- [ ] Single-player setup has a Boss Name defaulting to `Player`; the label reads `Boss <Player> (American Mafia)`.
- [ ] On both the development page and `/docs/`, start a default match with seed
  `19819`. At dusk check the lamp reflections on the raised avenue, the river on
  the left, the brick entrance and the Boss in a fedora. All twelve WebP sheets
  load locally as `image/webp`. Verify the server MIME type on `/docs/` and the
  packaged exe. Turn, walk north and south, then check the coat color, hand position,
  ground contact and nameplate. Confirm the radar covers the same streets at 1× and 2×.
  Compare the [original](screenshots/waterfront-0.20.3.webp) and
  [painted waterfront](screenshots/waterfront-0.21.0.webp) at 19:00. Both captures
  use a 1440 × 820 viewport at 2×. Allow for moving crew and the browser's number format.
- [ ] With `assets/noir/*.webp` blocked, start a new match and move. The fallback
  drawing should keep streets, buildings, characters and controls usable.
- [ ] New Game routing: from a single-player match, New Game opens **Single Player**; after a
  host match it opens **Host Multiplayer**; after a guest match it opens **Join Multiplayer**.
  Tutorial **Back to Field Manual** still opens the Field Manual; **Exit tutorial** opens
  Single Player.
- [ ] Single-player setup -> **Spectate an AI-only match**: no human boss spawns, the spectator
  banner shows, the action bar/management panel hide, WASD/arrows and minimap right-click pan
  the camera, gameplay commands do nothing, and no aim guide/range ring/crosshair is drawn
  around any Boss.
- [ ] Spectator: click a leaderboard row to follow that Boss; the row highlights with 🎥, the
  top bar/treasury/orders switch to that faction, WASD/right-click releases the lock, and the
  speed pill cycles 1×/2×/4× (multiplayer forces 1× and hides it). Live-feed rows pan the
  camera only while spectating; in a normal match they have no pan tooltip and do nothing.
- [ ] Landmarks: at least one Armory, Precinct, Casino and Bank exist away from the four HQ
  corners; map pills read `Armory/Casino/Bank/Precinct $X/hr`, radar shows tinted glyphs, and
  the legend matches.
- [ ] Landmark facades: the **largest footprint** in each landmark chunk carries a distinct
  south-facing frontage and sign — stone/gold Bank, neon Casino, shuttered Armory, blue
  police Precinct. Banks/Casinos are 4-8 floors; Armory/Precinct are 3-6. Landmarks are
  never adjacent, and same-type landmarks stay at least 3 chunks apart.
- [ ] Traffic: each internal intersection has one semaphore facing northbound traffic.
  All semaphores switch together — 10 s green, 2 s amber, 10 s red — on host and guest.
- [ ] Street detail: the existing white painted pedestrian walks are unchanged and now
  frame intersections on both road axes. Manholes, curb drains, pavement cracks and small
  litter appear on streets/sidewalks; a few hydrants, benches, bins, meters and news boxes
  add life without blocking movement. Parking bays are two tiles
  long with clearly larger, variably coloured cars that have two headlights, two dim
  taillights, a wide windshield and a narrower rear window.
- [ ] Ground textures: concrete sidewalks show thin slab joints and faint stains; plazas use
  brick/cobble pavers; alleys are stained; parks are grass with a paved path, trees and a
  bench; construction lots are dirt/sand with speckles; parking lots have painted stalls
  and cars; flat roofs have subtle gravel, patches or tar seams. Trees are 50% taller.
- [ ] Turf HUD: the income label sits at the centre of each turf and appends the faction
  name in parentheses; conquered turf tint is 50% lighter so the ground textures stay
  readable. The police raid tracker sits at the top of the playfield, aligned with the
  faction leaderboard.
- [ ] Armory: stand on your own Armory and buy Glock/MP9/ammo/armor for FREE; the armor cooldown
  still applies. Casino/Bank blocks pay 4×/2× income at the hourly tick.
- [ ] Landmark heat: owning a Casino/Bank/Armory/Precinct adds +2/+1.5/+1/+0.5 attention heat
  before the precinct multiplier; the HUD heat rises even with no kills.
- [ ] While moving, right-click a new street point: the boss immediately switches to the new target.
- [ ] Attack with LMB or Space; the knife and gun buttons are merged into one active-weapon button.
- [ ] Left-click gun fires (tracer + accuracy label); R reloads early.
- [ ] Glock: bosses start with the knife; B → 1 buys the Glock for $1,000, equips it, then
  B → 3 buys 20 rounds and starts a reload. Underbosses already carry it.
- [ ] MP9: B → 2 buys the MP9 for $4,000 with no Glock required, auto-equips, E cycles
  knife/Glock/MP9, holding LMB auto-fires at 0.1s, 600-700px shows 30% chance, reloads in 4s,
  non-boss ranks cannot buy it. Glock and MP9 arrive with one loaded magazine.
- [ ] Molotov: Y or B → 4 at your HQ buys one bottle for $50; the toast confirms the unlock,
  E cycles knife → Molotov, the action bar shows `1/3`, and the landing preview is an oval
  aligned with the throw line. LMB primes for 0.5s, then the bottle flies 0.4–1.2s by distance.
  After landing, the 120+75px damaging oval stays full size for 12s while an extra flame
  surface expands over 2s, holds, then shrinks back to 50% over the final 2s. Units inside take
  11 damage every 0.4s with armor unchanged, and leaving
  refreshes a 5s burn at 3 damage every 0.4s. A second bottle on the same tile does not double
  the tick. While inside or burning, ranged miss chance is multiplied by 1.5. Rain halves the
  fire and burn, water douses the bottle, and a building stops it mid-arc. Friendly units and
  the Boss burn too. Bottle cap is 3, the shop allows 3 buys per economy tick, and a fourth
  attempt shows `NEXT TICK` until the next tick; the slot stays at 0 bottles (`NO BOTTLES`).
- [ ] Reload then E to the knife: the reload keeps running, completes, and the gun has a full
  magazine and one fewer spare when switched back.
- [ ] Ammo: B → 3 fills the active gun (2 Glock mags or 1 MP9 mag); with the knife out it fills
  the best owned gun; caps 20/10 and no cash is spent when full. With no gun owned the row
  shows `NO GUN`, stays disabled and charges nothing.
- [ ] Buy menu order is Glock, MP9, ammo, Molotov, armor; B → 1/2/3/4/5 match that order, and
  ammo/Molotov/armor also show their T/Y/Q quick keys. Q and Y buy directly; T fills the active gun.
- [ ] Shop opens only at your own active Safehouse, Armory or Precinct; Casinos, Banks and plain owned turf stay locked. Purchases keep it open, B or any other key closes. An AI boss that needs gear walks to the nearest owned shop.
- [ ] Capture one block (progress bar → tint change).
- [ ] One economy tick fires (hour advances, gross income, upkeep, crew corruption and turf admin applied).
- [ ] Heat is visible in the top-bar stats and faction leaderboard; raising it past 30% spawns
  cops on a weighted-random owned turf at the next hourly tick.
- [ ] HUD heat is floored: 29.9% shows 29% and does not raid; 40.0% shows 40% and sends 4 cops
  per block. Own all turf with any precinct setup and heat shows 100%.
- [ ] Police tracker: while any living cop remains, the collapsible police card stays visible
  and shows cops/Special Force/kills/targets; it hides when no police remain.
- [ ] Live feed: boss kills, eliminations, raids, cleared raids and captures append; the header
  toggles collapse, and the list scrolls through up to 100 entries.
- [ ] Local Guard keeps at most **20** guards (2 Underbosses / 4 Captains / 14 Soldiers);
  extra crew do not orbit the Boss, and seats stay stable without rapid reassignment.
- [ ] Injured solo Boss: below 55% HP it retreats toward safe owned/friendly turf or an
  Armory and keeps going instead of stopping near the chaser; it leaves recovery at 68%.
- [ ] Boss escort gate: with fewer than 3 living non-boss crew within 360 px, the Boss does
  not target enemy/neutral expansion; it regroups or holds. With 3 crew nearby it expands again.
- [ ] Boss cohesion: with 3 escorts but fewer than 3 within 325 px, the Boss holds while
  nearby Attack crew collapse into the guard ring; expansion resumes once they close.
- [ ] Unsupported Boss: with fewer than 3 escorts or threats outnumbering support, it fights
  only inside 320 px, prefers a weak melee target over a distant Boss/ranged squad, and does
  not chase.
- [ ] Unarmored Boss with 2+ threats outnumbering support retreats earlier; armored Bosses
  keep the normal 3-threat / 35% HP triggers. A threatened armed Boss buys armor before ammo/MP9.
- [ ] Isolated Boss with a nearby threat: the AI faction switches to Local Guard / Global
  Defend instead of letting the Boss fight alone.
- [ ] Ranged units keep their firing band: cops/underbosses back off when rushed, hold at
  range and advance only when the target is outside the band; a wall blocking the shot makes
  them move instead of standing still.
- [ ] Weapon discipline: a loaded Boss shoots at point blank instead of knifing; a dry Boss
  with no reserve draws the knife; Underbosses and cops never knife.
- [ ] Police anti-stack: cops stop at their firing-band edge and a rear cop steps sideways
  when another cop is directly ahead in the line of fire, instead of standing single-file.
- [ ] Match end: a winner is named, the personal “You won / You lost / Spectating” line shows,
  the full scoreboard renders, and **Rematch (Same Seed)** restarts with the same seed.
- [ ] Police victory and every-Boss-dead endings both offer Rematch/New Turf War; the
  city-free ending clears orphan crews (“Syndicates retreat!”).
- [ ] `http://localhost:8123/tests/tests.html` → all tests green, title says `PASS`.

## Multiplayer quick check (two tabs) — any change touching sim/net/shared state

> **Deterministic offline variant:** open `tests/mp-harness.html` in two tabs. It embeds
> the game in an iframe, which forces the same-origin BroadcastChannel/localStorage bus
> instead of the external Trystero relays (useful when relays are down or flaky).

- [ ] Tab A: Host creates a room (room code shown).
- [ ] Tab B: Join with `RoomCode:Secret`; lobby shows both players.
- [ ] Slot toggles (human/AI) sync to the guest; guest settings summary matches host.
- [ ] Launch; both bosses move; guest slash/shoot works through host simulation.
- [ ] Guest recruit toggle/caps reach the host (auto-recruit respects them).
- [ ] Guest buys a molotov (B → 4), E equips it, and LMB throws: the guest sees the toss
  immediately, the host-authoritative puddle appears for both peers, and the fire/burn
  damage and armor bypass match the host's HP.
- [ ] Host tab hidden/backgrounded → guest still receives snapshots and movement continues.
- [ ] Guest closes tab → host shows "AI took control" toast.
- [ ] Host closes tab → guest sees the disconnect banner.
- [ ] Repeat the host/guest check from the built `/docs/` artifact.

## Full checklist — end of EVERY phase

### Setup & shell
- [ ] No console errors; Tailwind styles applied; HUD header renders.
- [ ] Ko-fi **☕ Tip me** button renders in the top bar between version and seed; clicking it opens the Ko-fi popup; no floating launcher is visible.
- [ ] Setup modal shows the version where "Criminal Empire Edition" used to be (no duplicate).
- [ ] Setup modal: mode buttons (Single/Host/Join), faction count 2/3/4, org dropdowns
      (unique orgs enforced), map size slider 5–25 + presets + cap preview,
      tick speed 10–30 s, income tier Low/Mid/High.
- [ ] Setup keyboard: type a space in the Boss name, adjust sliders with arrow keys, toggle
      Spectate with Space; entering an invalid World Seed shows an error and keeps setup open.
- [ ] Host tab: before Create Room the CTA is disabled and reads Create Room First; create a
      room and the launch prompt/state updates correctly.
- [ ] HUD: clicking the SFX toggle keeps the speaker icon readable (no garbled glyphs); holding
      Q in-game buys armor once and does not spam cooldown toasts.
- [ ] Copy Seed / Copy Invitation reports success only when the clipboard actually updates;
      when copy is blocked, the seed or invite code is shown instead.
- [ ] Spectator leaderboard: Tab to a row and press Enter or Space to follow that Boss; focus
      is not lost on the next HUD tick.
- [ ] Readability: at 100% zoom, the Crew Management summary/limits, leaderboard headers,
      setup metadata, Field Manual notes and empty states are readable on the dark panels
      without relying on white text.

### Boss portraits

- [ ] HUD brand frame shows the local Boss portrait instead of the `H` letter; it is clipped
      by the rounded frame and there is no white fringe around the shoulders.
- [ ] Spectator mode shows the plain silhouette in the brand frame, never the last seat's Boss.
- [ ] Multiplayer lobby: every seat row has a 28 px portrait tile with a 1 px seat-colour ring;
      changing the seat palette recolours the ring, not the portrait.
- [ ] American, Russian, Japanese, Chinese, Italian, Mexican and Nigerian seats show their
      country-named Boss portrait; a Mocro Maffia seat shows the silhouette, not a broken
      image, and the network panel shows **no 404** for `docs/assets/portraits/*`.
- [ ] Victory banner: the winner's portrait sits above the title, and a same-seed rematch
      clears it before the new match.
- [ ] Defeat banner: your own Boss portrait, greyed, above the heading.
- [ ] Returning to the setup menu clears both banner portraits.

### Single player

- [ ] World seed: start with a known seed, New Game, reuse it → same map; change it → different map.
- [ ] Seed badge/Copy puts the current seed on the clipboard.
- [ ] Boss HP/armor/cash/sprint/hour HUD values update correctly.
- [ ] Movement: WASD, arrows, click street, minimap click; waypoint marker shows.
- [ ] Collision: cannot walk through buildings/cars/dumpsters; doors/alley paths work.
- [ ] Map edge: each side uses a different themed city limit (highway, solid building
  block, river quay, open sea or rail yard), with a hazard barrier, fence, quay or compound
  wall at the playable edge. Adjacent sides never share a theme, and river/sea never touch.
  The arrangement changes with the world seed. Every block has a two-tile walkable
  promenade on all four sides, so there is room to walk before the limit; one promenade
  edge is a seeded parking lane with 3–5 double-tile bays and 1–3 cars in varied colours,
  and bays never touch a building. The Boss cannot leave the grid.
- [ ] Building art: each connected building footprint reads as one mass with a shared roof
  and style, **one** south-face entrance, a taller ground floor and one window band per
  upper floor. Floors are 2-7: 2 is rare, 3-6 dominate, and 1 never appears. A 2-floor
  building shows the door plus one window row; doors are 18 px (24 px on landmarks),
  windows 13-15 x 8 px. Non-entrance ground tiles are shopfronts on commercial styles or
  windows on the residential style. Door colour/awning/window layout varies.
  The north border building block shows doors/windows facing the map; east/west/south
  border blocks are roof-only.
- [ ] Building occlusion: stand north of a tall building. Its **whole footprint** roof
  fades by 10% (90% opacity) with a bright perimeter outline, walls stay intact, and the
  name/HP badge stays above the
  building. Standing beside or south of the building must not change its roof. Any visible
  unit north of a footprint can fade it, not just the player's Boss.
- [ ] Movement: mouse turns the boss while WASD moves independently; strafing/backpedaling is 25% slower.
- [ ] Camera: aim lead scales to full at 500 px from center, eases toward the cursor, holds its last lead over HUD buttons, and clears on a centered cursor.
- [ ] Boss sprint: 1.5× burst 4 s, cooldown 6 s, HUD bar reflects state; non-boss ranks
  never sprint even if the input flag is set.
- [ ] Slash hits up to 3 enemies with knockback + blood + floating damage text.
- [ ] Pistol: range ring, accuracy label, tracers, casings, ricochets, misses ("MISS!").
- [ ] Shots on the visible legs, torso or hat connect; a shot clearly above the hat misses.
- [ ] MP9 shows a longer SMG sprite, 700px ring, 20-round badge and 30% label in the tail.
- [ ] Weapon badge shows rounds left and spare magazines; reload subtracts one magazine; a
  background reload survives switching to the knife.
- [ ] The boss visibly holds the knife in the right hand when the knife is active; the
  arm and blade swing through the arc on slash and the knife is visible for every rank.
- [ ] Armor: Q or B → 5 buys 600 armor ($2,000), absorbs damage, 3-tick cooldown, HUD shows.
- [ ] Ammo quick key: T buys 20 rounds for the active gun (or the best owned gun with the knife out), same as B → 3. Y quick-buys a molotov bottle, same as B → 4.
- [ ] Rival AI bosses buy Glock first then ammo/MP9, buy armor, use gun/slash, capture blocks,
  recruit crew. Underbosses fire while backing off toward their 170–380 px band and never knife;
  bosses fire at point blank and only knife when dry or the shot is blocked; shooters hold fire
  when a building or ally blocks the bullet path.
- [ ] Night/rain stealth: a ranged unit engages visibly closer at night (0.8×), in daytime rain
  (0.9×) and at night in rain (0.7×); melee soldiers still engage at 500 px.
- [ ] Wounded/outnumbered bosses buy armor but keep retreating while danger persists.
  Bosses keep their gun and back off from other ranged units; they do not voluntarily
  close to melee. Melee is a last resort when the gun is not ready or the enemy is melee
  and the boss is supported/on own turf. Blocked shooters sidestep allies in the firing lane.
- [ ] Lone bosses with no nearby allies patrol toward the nearest friendly troops; if none
  exist, toward the nearest owned turf.
- [ ] Boss retreat destination: the turf with the most living friendly troops; if none,
  the nearby turf with the fewest enemies, away from the threat. Legs stay ~280 px and
  re-evaluate while danger persists.
- [ ] A retreating boss keeps firing while loaded; when dry or reloading it turns away from
  the enemy, runs forward and sprints.
- [ ] Pistol rounds can damage allied units; knives never hit allies.
- [ ] HP regens on friendly turf only, pauses while taking damage, and clamps at max.
- [ ] Units visibly step/bob while walking on host and guest, and stand still when idle.
- [ ] Territory: capture bar fills (per tick), block tint updates, minimap updates.
- [ ] Contested turf: no capture progress while an enemy unit stands on enemy turf; neutral
  turf captures freely.
- [ ] Stale capture: start capturing a block, then move the last capturer off it or let it
  die. Within ~250 ms the capture bar clears, the block can be captured again, and a
  Safehouse can be built there if it is owned.
- [ ] Economy: crew and Safehouse upkeep are paid first; turf admin then follows
  55 × (owned / total)^1.6 (10% map ≈ 1.4%, 50% ≈ 18%, full map 55%); crew corruption is
  charged on the remainder; a 30% citywide legal &amp; administration take is charged last.
  Treasury can go negative.
- [ ] Center-weighted income: a downtown block pays more than a corner block in the same tier,
  and every label stays inside the selected Low/Mid/High band.
- [ ] Opening: every faction starts with four Soldiers, clamped by turf support.
- [ ] Auto-recruit: toggles + caps work; each tick allows up to 1 Underboss / 2 Captains / 7 Soldiers per active Safehouse, keeps ranks balanced, and spreads recruits round-robin across active Safehouses.
- [ ] Crowded/hostile Safehouses: only active Safehouses spawn; contested ones are skipped;
  a safe crowded Safehouse uses a loose same-block spawn; no safehouse means wait/refund.
- [ ] Frontier queues: Expand leads with neutral frontier, then enemy frontier, then safe support, then Boss turf; Defend leads with safe threatened frontier, then safe support, then other enemy frontier.
- [ ] Police heat: base heat tracks owned/total turf. Kill heat gain and decay scale with the
  grid side: at 15×15 +0.1 per kill / −0.5 per tick, at 5×5 +0.173 / −0.289, at 25×25
  +0.077 / −0.645, capped at +20 total. totalHeat is clamped 0–100 and floored in the HUD.
- [ ] Precinct shield: owning every precinct is always 0.5625× heat (2 precincts on 15×15,
  6 on 25×25); owning half is 0.75×. Owning the whole map forces 100% heat even with all
  precincts.
- [ ] Police raid: at 30%+ heat 2 cops spawn per selected block; every +10% heat adds 2 more
  (40% → 4, 50% → 6, 60% → 8, 70% → 10). Each raid hits `ceil(grid side / 5)` distinct turfs
  (1 at 5×5, 2 at 10×10, 3 at 15×15, 4 at 20×20, 5 at 25×25), each with the full cop count.
  Targets are weighted random: empty blocks are likely, but bait blocks do not guarantee
  every spawn. Hordes arrive every 2 × grid side ticks (10/20/30/40/50) and stack while heat
  stays 30%+; existing cops do not block the next horde. The targeted human sees the POLICE
  alert for 10 seconds.
- [ ] Precinct reprisal: losing one at 30%+ heat sends exactly one reprisal; it sets the
  normal cooldown and its own reprisal cooldown, so no second horde, precinct chain or stack
  on a live squad. Losing one below 30% sends nothing.
- [ ] Special Force: 1 total at 60% heat, then 2/3/4/5 per block at 70/80/90/100%. They have
  300 armor, an MP9, speed 125 and black tactical gear with a helmet. At 70% on 10×10 expect 4.
- [ ] Police never use a knife; they keep firing their pistol/MP9 even at point-blank range.
  Cops regen 2/s and Special Force 4/s on neutral turf.
- [ ] Police are hostile to every syndicate, carry guns with free reloads, neutralize
  captured turf to Neutral, then prefer the faction whose heat spawned them before the
  nearest living syndicate block. After all turf is Neutral they hunt surviving enemies.
- [ ] Kill every syndicate unit while police survive → simulation stops and
  “Police cleaned the city!” is shown.
- [ ] Pushing: a friendly unit ahead does not slow the unit behind; friendly units can push the boss; separation and chain pushes still work.
- [ ] Build/border controls are gone (no Expand Ring, Click-Build or Borders buttons).
- [ ] Outside the generated map, a subtle dark city backdrop is visible (not flat black).
- [ ] City Radar is larger/readable and still shows player/boss/unit markers.
- [ ] Bottom action bar: weapon/sprint/Buy; B opens the shop and 1/2/3/4 buy; the single
  weapon button attacks, counts rounds down and spare mags, swaps knife/Glock/MP9 icons with E,
  R reloads early, and the fill shows the active reload (3s Glock / 4s MP9); armor shows a
  cooldown overlay; sprint works while holding.
- [ ] Leaderboard shows Turf / Kills / Deaths / Heat with a readable rank order.
- [ ] Kill a rival boss → toast + turf neutral; kill all → victory banner + summary.
- [ ] Die → defeat banner → Spectate pans camera → spectator banner "Leave/New Game".
- [ ] Music starts OFF; turning it ON plays `assets/music/` in filename order, advances on
  track end and loops the collection. Turning it OFF pauses/stops playback. SFX is ON by default.
- [ ] New Game returns to setup and next match starts clean (no stale units/turf/timers).

### Multiplayer (two tabs, same origin → local bus)
- [ ] Host creates/room code copies invite link; invite URL auto-fills join panel.
- [ ] Guest joins, gets assigned a syndicate and settings echo the host's; unnamed
  humans get `Player2`/`Player3`/`Player4` by seat and AI seats show `AI 1`–`AI N`.
- [ ] Human/AI slot toggles and org changes broadcast to the guest.
- [ ] Version mismatch rejection works (simulate by editing `GAME_VERSION` in
  `src/config/version.js` in one tab).
- [ ] Launch: world identical on both peers (same seed); guest cannot choose the seed, sees the host's seed badge, and sees all factions.
- [ ] Guest input: movement, sprint, facing/aim, slash, shoot, held MP9 fire, armor, recruit prefs,
      capture, recruit, slash/shoot and armor all take effect on host simulation.
- [ ] Snapshots smooth (interpolation) and combat animations show on guest.
- [ ] Host/guest HP, armor, cash, hour and standings match; guest leaderboard reflects host kills.
- [ ] Peer leaves mid-match → AI takeover toast; remaining players continue.
- [ ] Host leaves mid-match → guests see disconnect modal → Return to Menu.

### Automated and release
- [ ] `tools/check.ps1` → `OK: ...`
- [ ] `tools/typecheck.ps1` → `Type check OK`
- [ ] `tests/tests.html` → `PASS`
- [ ] `tools/build-pages.ps1` → `Built docs/: ...`
- [ ] `docs/` contains `index.html`, `styles.css`, `.nojekyll`, `src/main.js`
- [ ] `docs/` contains no `*.test.js` and no `tests/` directory
- [ ] No new console errors/warnings introduced by the change.

## Resilience - third-party scripts

- [ ] With DevTools throttled to **Offline** (or a dead proxy), the game still paints and the
  loop runs: bootstrap starts at DOM ready, never on `load`, so a stalled analytics or tip
  widget cannot delay the first frame.
- [ ] Offline, the **Tip me** button still works as a normal link and no console error stops
  gameplay; the multiplayer connect attempt fails with a message, not a freeze.

### Tutorial video
- From Field Manual, open Watch tutorial, jump to Street battle and toggle fullscreen. Close with Escape. Check training and Play now separately.
- Confirm the chapter dropdown seeks without restarting (`video.seekable` covers the full 2:35 on the dev server with Range support).
- With music enabled in solo, open the HUD play icon. Confirm music and simulation pause, gameplay keys stay inactive and closing resumes play. In multiplayer confirm the warning and continuous simulation.

## Combat audio

- [ ] Open the manual sound explorer (`tools/audio-explorer.html` while the dev server runs) and loop each kept combat sound.
- [ ] Start a solo match and verify knife hit/miss, Glock (alternating variants), ricochet (alternating variants), Molotov ignition (layered) and faction elimination use the recorded samples; MP9, Molotov throw and deaths use the original synthesized effects.
- [ ] Check HUD SFX mute, unchanged music and stereo distance. Block a kept WAV in DevTools and verify the corresponding synthesized fallback still plays.
- [ ] Check rain fades with weather, stops on SFX mute, tutorial video and tab hide, and resumes only if still raining.
