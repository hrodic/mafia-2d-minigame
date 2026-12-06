// Faction tactical command layer: global stance and local order state.
//
// This module is headless. It refreshes shared facts on a fixed 250 ms cadence:
// boss position/danger, threatened owned chunks, the local focus enemy and the
// per-unit boss-aura flag. AI behavior reads these facts from `state`; the
// command layer never drives presentation.

import { Faction, UnitRank } from '../config/enums.js';
import { CHUNK_PX } from '../config/constants.js';
import {
  GLOBAL_STANCE,
  LOCAL_ORDER,
  TACTICS,
  isGlobalStance,
  isLocalOrder,
} from '../config/tactics.js';
import { state, getUnitById } from '../core/state.js';
import { packChunkKey } from '../world/city.js';
import { computeBossDanger } from './ai.js';
import { hasLivingEnemyOnChunk } from './territory.js';

function bossForFaction(faction) {
  if (faction === Faction.PLAYER && !state.spectatorMode) {
    return state.player && state.player.alive ? state.player : null;
  }
  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (unit && unit.faction === faction && unit.rank === UnitRank.BOSS && unit.hp > 0) {
      return unit;
    }
  }
  return null;
}

/** PLAYER is AI only in spectator mode; rivals are AI unless a human occupies one. */
export function isAiControlledFaction(faction) {
  if (faction === Faction.PLAYER) return Boolean(state.spectatorMode);
  if (state.net && typeof state.net.isActive === 'function' && state.net.isActive()) {
    if (typeof state.net.isHumanFaction === 'function') {
      return !state.net.isHumanFaction(faction);
    }
  }
  return true;
}

function countOwnedTurf(faction) {
  let owned = 0;
  if (!state.world || !state.world.chunks) return owned;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction === faction) owned++;
  }
  return owned;
}

function policeRaidersForFaction(faction) {
  let count = 0;
  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (unit && unit.hp > 0 && unit.faction === Faction.POLICE && unit.policeTarget === faction) {
      count++;
    }
  }
  return count;
}

function policeRaidersNearBoss(boss, faction) {
  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (!unit || unit.hp <= 0 || unit.faction !== Faction.POLICE) continue;
    if (unit.policeTarget !== faction) continue;
    if (Math.hypot(unit.x - boss.x, unit.y - boss.y) <= TACTICS.localFocusRadius) {
      return true;
    }
  }
  return false;
}

/**
 * Stance/order switching for AI-controlled factions. Human orders are never
 * touched. The per-faction cooldown keeps the AI from oscillating every tick.
 */
export function evaluateAiFactionOrders(faction, boss, record) {
  if (!record || !boss || !isAiControlledFaction(faction)) return false;
  if (record.aiOrderCooldown > 0) {
    record.aiOrderCooldown = Math.max(0, record.aiOrderCooldown - TACTICS.updateInterval);
    return false;
  }

  const hpRatio = boss.maxHp > 0 ? boss.hp / boss.maxHp : 0;
  const danger = Boolean(record.bossInDanger);
  const nearbyEnemies = record.localFocusId !== null;
  const isolated = Boolean(record.bossIsolated);
  const policeNear = policeRaidersNearBoss(boss, faction);
  const policeRaid = policeRaidersForFaction(faction) > 0;
  const threatened = record.threatenedChunks ? record.threatenedChunks.length : 0;
  const owned = countOwnedTurf(faction);
  const total = state.world && state.world.chunks ? state.world.chunks.size : 0;
  const turfShare = total > 0 ? owned / total : 0;

  let localOrder = record.localOrder;
  if (
    danger ||
    (hpRatio < TACTICS.aiGuardHpFraction && nearbyEnemies) ||
    policeNear ||
    (isolated && nearbyEnemies)
  ) {
    localOrder = LOCAL_ORDER.GUARD;
  } else if (hpRatio >= TACTICS.aiAttackHpFraction && !danger && !policeNear) {
    localOrder = LOCAL_ORDER.ATTACK;
  }

  let globalStance = record.globalStance;
  const holdLargeEmpire =
    turfShare >= TACTICS.aiLargeEmpireTurfFraction && threatened > 0;
  if (
    (danger && owned >= 2) ||
    (policeRaid && threatened >= 2) ||
    holdLargeEmpire ||
    (isolated && threatened > 0)
  ) {
    globalStance = GLOBAL_STANCE.DEFEND;
  } else if (
    (threatened === 0 && !danger && !policeRaid) ||
    turfShare < TACTICS.aiLowTurfFraction
  ) {
    globalStance = GLOBAL_STANCE.EXPAND;
  }

  const changed = localOrder !== record.localOrder || globalStance !== record.globalStance;
  record.localOrder = localOrder;
  record.globalStance = globalStance;
  record.aiOrderCooldown = TACTICS.aiOrderCooldown;
  return changed;
}

function isLivingEnemy(unit, faction) {
  return Boolean(unit) && unit.faction !== faction && unit.hp > 0;
}

/**
 * Nearest enemy on the boss's chunk, else the nearest enemy within
 * `TACTICS.localFocusRadius` pixels.
 */
export function findLocalFocus(boss) {
  if (!boss) return null;
  const bossCx = Math.floor(boss.x / CHUNK_PX);
  const bossCy = Math.floor(boss.y / CHUNK_PX);

  // Phase 1: enemies standing on the boss's current chunk.
  let bestId = null;
  let bestDist = Infinity;
  const bucket = state.spatialBuckets.get(packChunkKey(bossCx, bossCy));
  if (bucket) {
    for (let i = 0; i < bucket.length; i++) {
      const other = bucket[i];
      if (!isLivingEnemy(other, boss.faction)) continue;
      const d = Math.hypot(other.x - boss.x, other.y - boss.y);
      if (d < bestDist) {
        bestDist = d;
        bestId = other.id;
      }
    }
  }

  const player = state.player;
  const playerIsEnemy = Boolean(player) && player.alive && player.faction !== boss.faction;
  if (playerIsEnemy) {
    const inBossChunk =
      Math.floor(player.x / CHUNK_PX) === bossCx && Math.floor(player.y / CHUNK_PX) === bossCy;
    if (inBossChunk) {
      const d = Math.hypot(player.x - boss.x, player.y - boss.y);
      if (d < bestDist) {
        bestDist = d;
        bestId = player.id;
      }
    }
  }
  if (bestId !== null) return bestId;

  // Phase 2: nearest enemy within the local focus radius.
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nearby = state.spatialBuckets.get(packChunkKey(bossCx + dx, bossCy + dy));
      if (!nearby) continue;
      for (let i = 0; i < nearby.length; i++) {
        const other = nearby[i];
        if (!isLivingEnemy(other, boss.faction)) continue;
        const d = Math.hypot(other.x - boss.x, other.y - boss.y);
        if (d <= TACTICS.localFocusRadius && d < bestDist) {
          bestDist = d;
          bestId = other.id;
        }
      }
    }
  }

  if (playerIsEnemy) {
    const d = Math.hypot(player.x - boss.x, player.y - boss.y);
    if (d <= TACTICS.localFocusRadius && d < bestDist) {
      bestId = player.id;
    }
  }

  return bestId;
}

function refreshThreatenedChunks(record, faction) {
  record.threatenedChunks.length = 0;
  if (!state.world || !state.world.chunks) return;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction !== faction) continue;
    if (hasLivingEnemyOnChunk(chunk, faction)) record.threatenedChunks.push(chunk);
  }
}

/**
 * Keep the current local focus until a different candidate has survived
 * `focusSwitchTicks` refreshes (~0.5 s at 4 Hz). Acquisition and loss are
 * immediate so guards react to the first threat and drop a dead target.
 */
function refreshLocalFocus(record, candidateId) {
  const current = record.localFocus;
  if (
    record.localFocusId !== null &&
    (!current || current.hp <= 0 || current.alive === false)
  ) {
    record.localFocusId = null;
    record.localFocus = null;
    record.focusCandidateId = null;
    record.focusCandidateTicks = 0;
  }

  if (candidateId === record.localFocusId) {
    record.focusCandidateId = null;
    record.focusCandidateTicks = 0;
    return;
  }

  if (record.localFocusId === null || candidateId === null) {
    record.localFocusId = candidateId;
    record.localFocus = candidateId !== null ? getUnitById(candidateId) : null;
    record.focusCandidateId = null;
    record.focusCandidateTicks = 0;
    return;
  }

  if (record.focusCandidateId === candidateId) {
    record.focusCandidateTicks += 1;
  } else {
    record.focusCandidateId = candidateId;
    record.focusCandidateTicks = 1;
  }
  if (record.focusCandidateTicks >= TACTICS.focusSwitchTicks) {
    record.localFocusId = candidateId;
    record.localFocus = getUnitById(candidateId);
    record.focusCandidateId = null;
    record.focusCandidateTicks = 0;
  }
}

function countBossEscort(boss) {
  if (!boss) return { total: 0, close: 0 };
  let total = 0;
  let close = 0;
  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (
      !unit ||
      unit === boss ||
      unit.rank === UnitRank.BOSS ||
      unit.faction !== boss.faction ||
      unit.hp <= 0
    ) {
      continue;
    }
    const distance = Math.hypot(unit.x - boss.x, unit.y - boss.y);
    if (distance <= TACTICS.bossEscortRadius) total++;
    if (distance <= TACTICS.bossCohesionRadius) close++;
  }
  return { total, close };
}

function refreshFaction(faction) {
  const record = state.factionTactics[faction];
  if (!record) return null;
  const boss = bossForFaction(faction);

  if (boss) {
    record.bossId = boss.id;
    record.bossX = boss.x;
    record.bossY = boss.y;
    const danger = computeBossDanger(boss);
    record.bossInDanger = danger.danger;
    const escort = countBossEscort(boss);
    record.bossEscortCount = escort.total;
    record.bossCloseEscortCount = escort.close;
    record.bossIsolated = escort.total < TACTICS.bossEscortMin;
    record.bossStaging =
      !record.bossIsolated && escort.close < TACTICS.bossCohesionResumeMin;
    const candidateId = findLocalFocus(boss);
    refreshLocalFocus(record, candidateId);
  } else {
    record.bossId = null;
    record.bossInDanger = false;
    record.bossEscortCount = 0;
    record.bossCloseEscortCount = 0;
    record.bossIsolated = false;
    record.bossStaging = false;
    record.localFocusId = null;
    record.localFocus = null;
    record.focusCandidateId = null;
    record.focusCandidateTicks = 0;
  }

  refreshThreatenedChunks(record, faction);
  if (boss) evaluateAiFactionOrders(faction, boss, record);
  record.updatedAt += TACTICS.updateInterval;
  record.revision = (record.revision || 0) + 1;
  return boss;
}

function refreshAuraFlags(bosses) {
  const byFaction = new Map();
  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (!unit || unit.rank === UnitRank.BOSS) {
      if (unit) {
        unit.inBossAura = false;
        unit.guardAssigned = false;
        unit.guardSettled = false;
      }
      continue;
    }
    const boss = bosses.get(unit.faction);
    if (!boss) {
      unit.inBossAura = false;
      unit.guardAssigned = false;
      unit.guardSettled = false;
      continue;
    }
    const distance = Math.hypot(unit.x - boss.x, unit.y - boss.y);
    const wasInside = Boolean(unit.inBossAura);
    unit.inBossAura = wasInside
      ? distance <= TACTICS.auraExitRadius
      : distance <= TACTICS.auraEnterRadius;
    if (!byFaction.has(unit.faction)) byFaction.set(unit.faction, []);
    byFaction.get(unit.faction).push({ unit, distance });
  }

  for (const [faction, entries] of byFaction) {
    const record = state.factionTactics[faction];
    const guardOrder = Boolean(record) && record.localOrder === LOCAL_ORDER.GUARD;
    const staging = Boolean(record) && record.bossStaging;
    const collapsing = Boolean(record) &&
      record.localOrder === LOCAL_ORDER.ATTACK &&
      (record.bossInDanger || record.bossStaging);
    if (!guardOrder && !collapsing) {
      for (const entry of entries) {
        entry.unit.guardAssigned = false;
        entry.unit.guardSettled = false;
      }
      continue;
    }

    const assigned = new Set();
    const assignedByRank = {
      [UnitRank.UNDERBOSS]: 0,
      [UnitRank.CAPTAIN]: 0,
      [UnitRank.SOLDIER]: 0,
    };
    const quotas = [
      [UnitRank.UNDERBOSS, TACTICS.guardRingUnderbosses],
      [UnitRank.CAPTAIN, TACTICS.guardRingCaptains],
      [UnitRank.SOLDIER, TACTICS.guardRingSoldiers],
    ];
    const take = (entry) => {
      if (assigned.size >= TACTICS.guardRingTotal) return false;
      assigned.add(entry.unit);
      if (assignedByRank[entry.unit.rank] !== undefined) assignedByRank[entry.unit.rank]++;
      return true;
    };

    const byDistance = (a, b) => a.distance - b.distance;
    const incumbents = entries
      .filter(
        (entry) =>
          entry.unit.guardAssigned &&
          entry.distance <= TACTICS.guardRecallRadius
      )
      .sort(byDistance);
    const candidates = entries
      .filter(
        (entry) =>
          (entry.unit.inBossAura ||
            (staging && entry.distance <= TACTICS.bossEscortRadius)) &&
          !entry.unit.guardAssigned
      )
      .sort(byDistance);

    // Keep incumbents inside their preferred rank quotas first (stable seats).
    for (const [rank, quota] of quotas) {
      for (const entry of incumbents) {
        if (entry.unit.rank !== rank || assignedByRank[rank] >= quota) continue;
        if (!take(entry)) break;
      }
    }

    // Fill rank quotas from newly entered aura units.
    for (const [rank, quota] of quotas) {
      if (assignedByRank[rank] >= quota) continue;
      for (const entry of candidates) {
        if (assignedByRank[rank] >= quota) break;
        if (entry.unit.rank !== rank || assigned.has(entry.unit)) continue;
        if (!take(entry)) break;
      }
    }

    // Any still-empty seats go to remaining aura units, keeping incumbents first.
    const reserve = entries
      .filter(
        (entry) =>
          (entry.unit.inBossAura ||
            (staging && entry.distance <= TACTICS.bossEscortRadius)) &&
          !assigned.has(entry.unit)
      )
      .sort(
        (a, b) =>
          Number(b.unit.guardAssigned) - Number(a.unit.guardAssigned) ||
          a.distance - b.distance
      );
    for (const entry of reserve) {
      if (assigned.size >= TACTICS.guardRingTotal) break;
      if (!take(entry)) break;
    }

    for (const entry of entries) {
      entry.unit.guardAssigned = assigned.has(entry.unit);
      if (!entry.unit.guardAssigned) entry.unit.guardSettled = false;
    }
  }
}

/**
 * Advance the tactical command layer. Called once per fixed simulation step;
 * the internal accumulator limits the actual refresh to `TACTICS.updateInterval`.
 */
export function updateFactionTactics(dt) {
  if (!state.gameStarted) return;
  state.tacticsTimer = (state.tacticsTimer || 0) + dt;
  if (state.tacticsTimer + 1e-9 < TACTICS.updateInterval) return;
  state.tacticsTimer -= TACTICS.updateInterval;
  if (state.tacticsTimer < 0) state.tacticsTimer = 0;

  const bosses = new Map();
  for (const faction of state.activeFactions) {
    const boss = refreshFaction(faction);
    bosses.set(faction, boss);
  }
  refreshAuraFlags(bosses);
}

/** Set the global stance for a faction. Returns false for unknown codes. */
export function setGlobalStance(faction, stance) {
  if (!isGlobalStance(stance)) return false;
  const record = state.factionTactics[faction];
  if (!record) return false;
  record.globalStance = stance;
  return true;
}

/** Set the local order for a faction. Returns false for unknown codes. */
export function setLocalOrder(faction, order) {
  if (!isLocalOrder(order)) return false;
  const record = state.factionTactics[faction];
  if (!record) return false;
  record.localOrder = order;
  return true;
}
