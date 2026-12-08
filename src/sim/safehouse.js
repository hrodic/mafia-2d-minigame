// Safehouses: buildable turf properties that are the only recruitment spawn points.

import { Faction } from '../config/enums.js';
import { SAFEHOUSE_TUNING, safehouseLimit } from '../config/balance.js';
import { state, getBossForFaction } from '../core/state.js';
import { emit } from '../core/events.js';
import { countLivingEnemiesOnChunk } from './territory.js';

export const SAFEHOUSE_STATUS = Object.freeze({
  ACTIVE: 'active',
  BUILDING: 'building',
});

export function isSafehouseActive(chunk) {
  return Boolean(chunk && chunk.safehouse && chunk.safehouse.status === SAFEHOUSE_STATUS.ACTIVE);
}

export function isSafehouseBuilding(chunk) {
  return Boolean(chunk && chunk.safehouse && chunk.safehouse.status === SAFEHOUSE_STATUS.BUILDING);
}

function currentTick() {
  return Math.max(0, Math.floor(Number(state.matchStats?.ticksElapsed) || 0));
}

function ownedBlockCount(faction) {
  if (!state.world || !state.world.chunks || typeof state.world.chunks.values !== 'function') {
    return 0;
  }
  let count = 0;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction === faction) count++;
  }
  return count;
}

/** Active + under-construction Safehouses owned by a faction. */
export function countFactionSafehouses(faction, includeBuilding = true) {
  if (!state.world || !state.world.chunks || typeof state.world.chunks.values !== 'function') {
    return 0;
  }
  let count = 0;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction !== faction || !chunk.safehouse) continue;
    if (includeBuilding || chunk.safehouse.status === SAFEHOUSE_STATUS.ACTIVE) count++;
  }
  return count;
}

export function countActiveSafehouses(faction) {
  return countFactionSafehouses(faction, false);
}

export function getFactionSafehouses(faction, activeOnly = false) {
  const out = [];
  if (!state.world || !state.world.chunks || typeof state.world.chunks.values !== 'function') {
    return out;
  }
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction !== faction || !chunk.safehouse) continue;
    if (activeOnly && chunk.safehouse.status !== SAFEHOUSE_STATUS.ACTIVE) continue;
    out.push(chunk);
  }
  return out;
}

export function safehouseBuildCostForChunk(chunk) {
  const income = Math.max(0, Number(chunk?.income) || 0);
  return Math.max(1, Math.round(income * SAFEHOUSE_TUNING.buildCostIncomeMultiplier));
}

export function safehouseUpkeepForChunk(chunk) {
  const income = Math.max(0, Number(chunk?.income) || 0);
  return Math.max(
    0,
    Math.round((income * SAFEHOUSE_TUNING.upkeepIncomePercent) / 100)
  );
}

export function safehouseUpkeepForFaction(faction) {
  let total = 0;
  for (const chunk of getFactionSafehouses(faction, true)) {
    total += safehouseUpkeepForChunk(chunk);
  }
  return total;
}

/** Whether any active Safehouse can currently accept a spawn (not contested). */
export function hasSafeSpawnPoint(faction) {
  for (const chunk of getFactionSafehouses(faction, true)) {
    if (chunk.captureProgress > 0 || chunk.capturingFaction) continue;
    if (countLivingEnemiesOnChunk(chunk, faction) > 0) continue;
    return true;
  }
  return false;
}

export function safehouseBuildState(faction) {
  const ownedBlocks = ownedBlockCount(faction);
  const limit = state.tutorialMode
    ? Math.max(safehouseLimit(ownedBlocks), 2)
    : safehouseLimit(ownedBlocks);
  const count = countFactionSafehouses(faction, true);
  const activeCount = countFactionSafehouses(faction, false);
  const building = getFactionSafehouses(faction).find(isSafehouseBuilding) || null;
  const safeSpawnPoint = hasSafeSpawnPoint(faction);
  const boss = getBossForFaction(faction);
  const result = {
    faction,
    ownedBlocks,
    limit,
    count,
    activeCount,
    hasSafeSpawnPoint: safeSpawnPoint,
    building,
    boss,
    chunk: null,
    canBuild: false,
    reason: '',
    message: '',
    cost: 0,
    upkeep: 0,
    buildTicks: SAFEHOUSE_TUNING.buildTicks,
  };

  if (!boss) {
    result.reason = 'no-boss';
    result.message = 'Your Boss must be alive to build a Safehouse.';
    return result;
  }

  const tile = state.world?.worldToTile?.(boss.x, boss.y);
  const chunk = tile ? state.world.getChunk(tile.cx, tile.cy) : null;
  result.chunk = chunk || null;
  if (chunk) {
    result.cost = safehouseBuildCostForChunk(chunk);
    result.upkeep = safehouseUpkeepForChunk(chunk);
  }

  if (building) {
    result.reason = 'already-building';
    result.message = 'A Safehouse is already under construction.';
    return result;
  }
  if (!chunk) {
    result.reason = 'no-turf';
    result.message = 'Stand on one of your own turfs.';
    return result;
  }
  if (chunk.faction !== faction) {
    result.reason = 'not-owned';
    result.message = 'Stand on your own turf to build a Safehouse.';
    return result;
  }
  if (chunk.safehouse) {
    result.reason = 'already-safehouse';
    result.message = 'This turf already has a Safehouse.';
    return result;
  }
  if (chunk.captureProgress > 0 || chunk.capturingFaction) {
    result.reason = 'capture';
    result.message = 'This turf is being captured.';
    return result;
  }
  if (countLivingEnemiesOnChunk(chunk, faction) > 0) {
    result.reason = 'enemy';
    result.message = 'Enemy units are on this turf.';
    return result;
  }
  if (count >= limit) {
    result.reason = 'limit';
    result.message = `Safehouse limit reached (${count}/${limit}).`;
    return result;
  }
  if ((state.treasuries[faction] || 0) < result.cost) {
    result.reason = 'cash';
    result.message = `Need $${result.cost.toLocaleString()} to build a Safehouse here.`;
    return result;
  }

  result.canBuild = true;
  result.reason = 'ready';
  result.message = 'Boss is ready to build here.';
  return result;
}

/**
 * Start construction on the Boss's current turf. The caller checks game state;
 * the host is authoritative for remote commands.
 */
export function tryStartSafehouseForBoss(faction) {
  if (!state.factionAlive?.[faction]) return false;
  const build = safehouseBuildState(faction);
  if (!build.canBuild || !build.chunk) return false;

  state.treasuries[faction] -= build.cost;
  const readyTick = currentTick() + SAFEHOUSE_TUNING.buildTicks;
  build.chunk.safehouse = {
    status: SAFEHOUSE_STATUS.BUILDING,
    readyTick,
  };
  state.economySummaryDirty = true;
  state.minimapCacheTimer = 1.0;
  emit('safehouse:started', {
    chunk: build.chunk,
    faction,
    cost: build.cost,
    readyTick,
  });
  return true;
}

/** Complete any Safehouse whose construction timer has elapsed. */
export function processSafehouseConstruction() {
  if (!state.world || !state.world.chunks || typeof state.world.chunks.values !== 'function') {
    return;
  }
  const tick = currentTick();
  for (const chunk of state.world.chunks.values()) {
    const safehouse = chunk.safehouse;
    if (!safehouse || safehouse.status !== SAFEHOUSE_STATUS.BUILDING) continue;
    if (chunk.faction === Faction.NEUTRAL || !state.factionAlive?.[chunk.faction]) {
      chunk.safehouse = null;
      continue;
    }
    if ((Number(safehouse.readyTick) || 0) > tick) continue;
    safehouse.status = SAFEHOUSE_STATUS.ACTIVE;
    safehouse.readyTick = 0;
    state.economySummaryDirty = true;
    state.minimapCacheTimer = 1.0;
    emit('safehouse:completed', { chunk, faction: chunk.faction });
  }
}

/** Remove a Safehouse from a chunk (capture, elimination or explicit demolition). */
export function destroySafehouse(chunk, faction = null, reason = 'destroyed') {
  if (!chunk || !chunk.safehouse) return false;
  const owner = faction || chunk.faction;
  chunk.safehouse = null;
  state.economySummaryDirty = true;
  state.minimapCacheTimer = 1.0;
  emit('safehouse:destroyed', { chunk, faction: owner, reason });
  return true;
}
