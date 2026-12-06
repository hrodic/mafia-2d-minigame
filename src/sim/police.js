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
  return heatWithPrecincts(baseHeat, state.factionKillHeat?.[faction] || 0, faction);
}

/** Owned Police Precincts for a syndicate. */
export function countOwnedPrecincts(faction) {
  let count = 0;
  if (!state.world || !state.world.chunks) return count;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction === faction && chunk.landmark === LandmarkType.PRECINCT) count++;
  }
  return count;
}

/** Diminishing heat-growth multiplier: 25% less per owned Precinct. */
export function precinctHeatMultiplier(faction) {
  const reduction = LANDMARK_TUNING[LandmarkType.PRECINCT].heatGrowthReduction;
  return Math.pow(1 - reduction, countOwnedPrecincts(faction));
}

/** Heat after applying the owned-Precinct multiplier, clamped to 0..100. */
export function heatWithPrecincts(baseHeat, killHeat, faction) {
  const raw = (Number(baseHeat) || 0) + (Number(killHeat) || 0);
  return Math.max(
    0,
    Math.min(POLICE_TUNING.heatMax, raw * precinctHeatMultiplier(faction))
  );
}

/**
 * Pick raid targets: the least-defended owned blocks, using enemy presence as
 * the tie-breaker, then random blocks among the safest candidates. Returns one
 * chunk per requested turf, never the same block twice.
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
  const poolSize = Math.max(
    wanted,
    Math.min(POLICE_TUNING.targetCandidates, ranked.length)
  );
  const pool = ranked.slice(0, poolSize);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, wanted).map((entry) => entry.chunk);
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
 * Immediate reprisal when a syndicate loses a Police Precinct. Uses current
 * heat, but never below the normal raid threshold.
 */
export function triggerPrecinctLossRaid(faction) {
  if (!state.world || !state.world.chunks) return 0;
  if (!faction || faction === Faction.NEUTRAL || faction === Faction.POLICE) return 0;
  if (!state.factionAlive[faction]) return 0;
  const totalTurf = state.world.chunks.size;
  if (totalTurf <= 0) return 0;
  const gridSide = raidGridSide(totalTurf);
  const heat = Math.max(POLICE_TUNING.heatThreshold, factionHeat(faction, totalTurf));
  const chunks = choosePoliceRaidChunks(faction, policeRaidTurfCount(gridSide));
  if (chunks.length === 0) return 0;
  const spawned = spawnPoliceRaid(faction, chunks, heat);
  if (spawned > 0) {
    if (!state.policeRaids) state.policeRaids = {};
    let raid = state.policeRaids[faction];
    if (!raid) {
      raid = state.policeRaids[faction] = { cooldown: 0, wasActive: false };
    }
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
  if (!state.world || !state.world.chunks) return;
  if (!state.policeRaids) state.policeRaids = {};
  const totalTurf = state.world.chunks.size;
  const gridSide = raidGridSide(totalTurf);
  const raidTurfs = policeRaidTurfCount(gridSide);
  const interval = policeRaidIntervalTicks(gridSide);

  for (const faction of state.activeFactions) {
    if (!state.factionAlive[faction]) continue;

    let raid = state.policeRaids[faction];
    if (!raid) {
      raid = state.policeRaids[faction] = { cooldown: 0, wasActive: false };
    }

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
