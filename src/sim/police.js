// Police heat raids: hourly scan, safest-turf selection and cop deployment.
// Headless simulation only; presentation reacts to emitted facts (see EVENTS.md).

import { Faction, LandmarkType, UnitRank } from '../config/enums.js';
import { CHUNK_PX } from '../config/constants.js';
import {
  LANDMARK_TUNING,
  POLICE_TUNING,
  policeCopCount,
  policeRaidIntervalTicks,
  policeRaidTurfCount,
  specialForceTier,
  specialForceTotal,
} from '../config/balance.js';
import { state } from '../core/state.js';
import { emit } from '../core/events.js';
import { spawnLooseUnitInChunk, spawnUnitInChunk } from './units.js';
import {
  countLivingEnemiesOnChunk,
  countLivingFactionUnitsOnChunk,
} from './territory.js';

/** Owned chunks for a syndicate, in map order. */
function ownedChunksFor(faction) {
  const owned = [];
  if (!state.world || !state.world.chunks) return owned;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction === faction) owned.push(chunk);
  }
  return owned;
}

/** Landmark attention heat owned by one syndicate: casino > bank > armory > precinct. */
export function landmarkHeatForFaction(faction) {
  let heat = 0;
  if (!state.world || !state.world.chunks) return heat;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction !== faction || !chunk.landmark) continue;
    heat += LANDMARK_TUNING[chunk.landmark]?.heatContribution || 0;
  }
  return heat;
}

/** Any living cop still assigned to this syndicate's raid? */
export function policeSquadAliveFor(faction) {
  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (
      unit &&
      unit.hp > 0 &&
      unit.faction === Faction.POLICE &&
      unit.policeTarget === faction
    ) {
      return true;
    }
  }
  return false;
}

/** Current total heat for one syndicate, using live turf ownership. */
export function factionHeat(faction, totalTurf = null) {
  const total =
    totalTurf == null
      ? state.world && state.world.chunks
        ? state.world.chunks.size
        : 0
      : totalTurf;
  const owned = ownedChunksFor(faction).length;
  const baseHeat = total > 0 ? (owned / total) * 100 : 0;
  return heatWithPrecincts(
    baseHeat + landmarkHeatForFaction(faction),
    state.factionKillHeat?.[faction] || 0,
    faction,
    owned,
    total
  );
}

/** Owned and total Police Precincts, counted in one pass. */
function precinctCounts(faction) {
  let owned = 0;
  let total = 0;
  if (!state.world || !state.world.chunks) return { owned, total };
  for (const chunk of state.world.chunks.values()) {
    if (chunk.landmark !== LandmarkType.PRECINCT) continue;
    total++;
    if (chunk.faction === faction) owned++;
  }
  return { owned, total };
}

/** Owned Police Precincts for a syndicate. */
export function countOwnedPrecincts(faction) {
  return precinctCounts(faction).owned;
}

/**
 * Grid-invariant precinct shield. Each map's precincts are weighted so that
 * owning all of them is always exponent 2 (0.75^2 = 0.5625 heat), and owning
 * half is always exponent 1 (0.75). Large maps cannot stack six precincts into
 * near-immunity, and small maps still get the same maximum benefit.
 */
export function precinctHeatMultiplier(faction) {
  const { owned, total } = precinctCounts(faction);
  if (total <= 0 || owned <= 0) return 1;
  const reduction = LANDMARK_TUNING[LandmarkType.PRECINCT].heatGrowthReduction;
  const exponent = (owned / total) * 2;
  return Math.pow(1 - reduction, exponent);
}

/**
 * Heat after applying the owned-Precinct multiplier, clamped to 0..100.
 * Owning every block always forces 100 heat, no matter how many precincts
 * the faction holds: the whole city is never tolerated.
 */
export function heatWithPrecincts(
  baseHeat,
  killHeat,
  faction,
  ownedBlocks = null,
  totalBlocks = null
) {
  if (
    ownedBlocks != null &&
    totalBlocks != null &&
    totalBlocks > 0 &&
    ownedBlocks >= totalBlocks
  ) {
    return POLICE_TUNING.heatMax;
  }
  const kill = Math.min(
    POLICE_TUNING.killHeatMax,
    Math.max(0, Number(killHeat) || 0)
  );
  const raw = (Number(baseHeat) || 0) + kill;
  return Math.max(
    0,
    Math.min(POLICE_TUNING.heatMax, raw * precinctHeatMultiplier(faction))
  );
}

/**
 * Pick raid targets with weighted randomness. Empty, uncontested blocks are the
 * most likely, but every owned block has a chance, so parking exactly R bait
 * blocks cannot guarantee where a horde spawns.
 */
export function choosePoliceRaidChunks(faction, count = 1) {
  const owned = ownedChunksFor(faction);
  if (owned.length === 0) return [];

  const ranked = owned.map((chunk) => ({
    chunk,
    defenders: countLivingFactionUnitsOnChunk(chunk, faction),
    enemies: countLivingEnemiesOnChunk(chunk, faction),
  }));
  ranked.sort(
    (a, b) =>
      a.defenders - b.defenders ||
      a.enemies - b.enemies ||
      a.chunk.cy - b.chunk.cy ||
      a.chunk.cx - b.chunk.cx
  );

  const wanted = Math.max(1, Math.min(count, ranked.length));
  const pool = ranked.map((entry) => ({
    ...entry,
    weight:
      1 /
      (1 +
        entry.defenders * POLICE_TUNING.raidDefenderWeight +
        entry.enemies * POLICE_TUNING.raidEnemyWeight),
  }));
  const picked = [];
  let totalWeight = pool.reduce((sum, entry) => sum + entry.weight, 0);
  for (let k = 0; k < wanted && pool.length > 0; k++) {
    let roll = Math.random() * totalWeight;
    let idx = 0;
    for (; idx < pool.length - 1; idx++) {
      roll -= pool[idx].weight;
      if (roll <= 0) break;
    }
    const [entry] = pool.splice(idx, 1);
    totalWeight -= entry.weight;
    picked.push(entry.chunk);
  }
  return picked;
}

/** Backwards-compatible single-target helper. */
export function choosePoliceRaidChunk(faction) {
  return choosePoliceRaidChunks(faction, 1)[0] || null;
}

function placeUnitsOnChunk(faction, chunk, rank, count) {
  let spawned = 0;
  for (let i = 0; i < count; i++) {
    let unit = spawnUnitInChunk(Faction.POLICE, chunk, rank);
    if (!unit) unit = spawnLooseUnitInChunk(Faction.POLICE, chunk, rank);
    if (!unit) continue;
    unit.policeTarget = faction;
    spawned++;
  }
  return spawned;
}

/** Spawn one squad on one block and emit its raid fact. */
export function spawnPoliceSquad(faction, chunk, heat) {
  if (!chunk) return 0;
  const copCount = policeCopCount(heat);
  const specialCount = specialForceTotal(heat, 1);
  if (copCount <= 0 && specialCount <= 0) return 0;
  const cops = placeUnitsOnChunk(faction, chunk, UnitRank.COP, copCount);
  const specialForces = placeUnitsOnChunk(
    faction,
    chunk,
    UnitRank.SPECIAL_FORCE,
    specialCount
  );
  const spawned = cops + specialForces;
  if (spawned > 0) {
    emit('police:raid', {
      faction,
      cops,
      perTurf: copCount,
      specialForces,
      specialPerTurf: specialCount,
      turfs: 1,
      heat: Math.round(heat * 10) / 10,
      x: (chunk.cx + 0.5) * CHUNK_PX,
      y: (chunk.cy + 0.5) * CHUNK_PX,
    });
  }
  return spawned;
}

/** Spawn cops and special forces across every selected turf; one raid fact per tick. */
export function spawnPoliceRaid(faction, chunks, heat) {
  const perTurf = policeCopCount(heat);
  const specialTier = specialForceTier(heat);
  const specialAt60 = specialTier > 0 && heat < 70;
  if ((perTurf <= 0 && specialTier <= 0) || !chunks || chunks.length === 0) return 0;

  let totalCops = 0;
  let totalSpecial = 0;
  let turfs = 0;
  let firstChunk = null;
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const specialHere = specialAt60 ? (i === 0 ? 1 : 0) : specialTier;
    const cops = placeUnitsOnChunk(faction, chunk, UnitRank.COP, perTurf);
    const specialForces = placeUnitsOnChunk(
      faction,
      chunk,
      UnitRank.SPECIAL_FORCE,
      specialHere
    );
    if (cops + specialForces <= 0) continue;
    totalCops += cops;
    totalSpecial += specialForces;
    turfs++;
    if (!firstChunk) firstChunk = chunk;
  }

  if (totalCops + totalSpecial > 0 && firstChunk) {
    emit('police:raid', {
      faction,
      cops: totalCops,
      perTurf,
      specialForces: totalSpecial,
      specialPerTurf: specialAt60 ? 1 : specialTier,
      turfs,
      heat: Math.round(heat * 10) / 10,
      x: (firstChunk.cx + 0.5) * CHUNK_PX,
      y: (firstChunk.cy + 0.5) * CHUNK_PX,
    });
  }
  return totalCops + totalSpecial;
}

/**
 * Immediate reprisal when a syndicate loses a Police Precinct. Uses the real
 * heat, so losing a precinct in a quiet, low-heat empire does not summon a free
 * police horde. A reprisal also consumes the normal raid cooldown and starts a
 * reprisal cooldown, which prevents double hordes and precinct chains.
 */
export function triggerPrecinctLossRaid(faction) {
  if (!state.world || !state.world.chunks) return 0;
  if (!faction || faction === Faction.NEUTRAL || faction === Faction.POLICE) return 0;
  if (!state.factionAlive[faction]) return 0;
  const totalTurf = state.world.chunks.size;
  if (totalTurf <= 0) return 0;
  if (!state.policeRaids) state.policeRaids = {};
  let raid = state.policeRaids[faction];
  if (!raid) {
    raid = state.policeRaids[faction] = {
      cooldown: 0,
      reprisalCooldown: 0,
      wasActive: false,
    };
  }
  if ((raid.reprisalCooldown || 0) > 0) return 0;
  if (policeSquadAliveFor(faction)) return 0;
  const heat = factionHeat(faction, totalTurf);
  if (heat < POLICE_TUNING.heatThreshold) return 0;
  const gridSide = raidGridSide(totalTurf);
  const chunks = choosePoliceRaidChunks(faction, policeRaidTurfCount(gridSide));
  if (chunks.length === 0) return 0;
  const spawned = spawnPoliceRaid(faction, chunks, heat);
  if (spawned > 0) {
    const interval = policeRaidIntervalTicks(gridSide);
    raid.cooldown = Math.max(raid.cooldown || 0, interval);
    raid.reprisalCooldown = interval;
    raid.wasActive = true;
  }
  return spawned;
}

/** Grid side for raid scaling, preferring the match configuration. */
function raidGridSide(totalTurf) {  const configured = Number(state.currentGridSize) || 0;
  if (configured > 0) return configured;
  return Math.max(1, Math.round(Math.sqrt(totalTurf)));
}

/**
 * Hourly police pass. A syndicate at 30%+ heat gets a raid whenever its spawn
 * interval is ready. Existing cops do not block the next horde, so unresolved
 * heat keeps adding police until the syndicate cools down or dies.
 * The interval is 2 × grid side ticks (5x5 -> 10, 10x10 -> 20, 25x25 -> 50).
 */
export function processPoliceTick() {
  if (state.tutorialMode) return;
  // Police heat and raids are disabled in the controlled tutorial sandbox.  if (!state.world || !state.world.chunks) return;
  if (!state.policeRaids) state.policeRaids = {};
  const totalTurf = state.world.chunks.size;
  const gridSide = raidGridSide(totalTurf);
  const raidTurfs = policeRaidTurfCount(gridSide);
  const interval = policeRaidIntervalTicks(gridSide);

  for (const faction of state.activeFactions) {
    if (!state.factionAlive[faction]) continue;

    let raid = state.policeRaids[faction];
    if (!raid) {
      raid = state.policeRaids[faction] = {
        cooldown: 0,
        reprisalCooldown: 0,
        wasActive: false,
      };
    }
    raid.reprisalCooldown = Math.max(0, (raid.reprisalCooldown || 0) - 1);

    const squadAlive = policeSquadAliveFor(faction);
    if (raid.wasActive && !squadAlive) {
      raid.wasActive = false;
      if (state.matchStats?.raidsSurvived) {
        state.matchStats.raidsSurvived[faction] =
          (state.matchStats.raidsSurvived[faction] || 0) + 1;
      }
      emit('police:squad:cleared', { faction });
    }

    if (raid.cooldown > 0) {
      raid.cooldown -= 1;
      if (raid.cooldown > 0) continue;
    }

    const heat = factionHeat(faction, totalTurf);
    if (heat < POLICE_TUNING.heatThreshold) continue;

    const chunks = choosePoliceRaidChunks(faction, raidTurfs);
    if (chunks.length === 0) continue;
    if (spawnPoliceRaid(faction, chunks, heat) > 0) {
      raid.cooldown = interval;
      raid.wasActive = true;
    }
  }
}
