// Territory capture, faction elimination and victory/defeat transitions.
// Emits facts; presentation lives in subscribers (see EVENTS.md).

import { Faction, LandmarkType, UnitRank } from '../config/enums.js';
import { RANK_STATS, SAFEHOUSE_TUNING } from '../config/balance.js';
import { CHUNK_PX } from '../config/constants.js';
import { packChunkKey } from '../world/city.js';
import { state, getLocalFaction } from '../core/state.js';
import { emit } from '../core/events.js';
// Runtime-only cycle: police imports territory helpers, territory triggers a reprisal raid.
import { triggerPrecinctLossRaid } from './police.js';

export const CAPTURE_PER_TICK = {
  [UnitRank.BOSS]: RANK_STATS[UnitRank.BOSS].capturePerTick,
  [UnitRank.UNDERBOSS]: RANK_STATS[UnitRank.UNDERBOSS].capturePerTick,
  [UnitRank.CAPTAIN]: RANK_STATS[UnitRank.CAPTAIN].capturePerTick,
  [UnitRank.SOLDIER]: RANK_STATS[UnitRank.SOLDIER].capturePerTick,
  [UnitRank.COP]: RANK_STATS[UnitRank.COP].capturePerTick,
  [UnitRank.SPECIAL_FORCE]: RANK_STATS[UnitRank.SPECIAL_FORCE].capturePerTick,
};

export function getCapturePerTick(rank) {
  return CAPTURE_PER_TICK[rank] ?? CAPTURE_PER_TICK[UnitRank.SOLDIER];
}

/** Count living units of another faction standing on the chunk. */
export function countLivingEnemiesOnChunk(chunk, faction) {
  let count = 0;
  const buckets = state.spatialBuckets;
  if (buckets && typeof buckets.get === 'function') {
    // Production path: the per-step spatial hash is authoritative, including empty chunks.
    const bucket = buckets.get(packChunkKey(chunk.cx, chunk.cy));
    if (bucket) {
      for (const unit of bucket) {
        if (unit.hp > 0 && unit.faction !== faction) count++;
      }
    }
  } else {
    for (const unit of state.npcs) {
      if (!unit || unit.hp <= 0 || unit.faction === faction) continue;
      if (
        Math.floor(unit.x / CHUNK_PX) === chunk.cx &&
        Math.floor(unit.y / CHUNK_PX) === chunk.cy
      ) {
        count++;
      }
    }
  }

  const player = state.player;
  if (player && player.alive && player.faction !== faction) {
    if (
      Math.floor(player.x / CHUNK_PX) === chunk.cx &&
      Math.floor(player.y / CHUNK_PX) === chunk.cy
    ) {
      count++;
    }
  }
  return count;
}

/** Any living unit of another faction standing on the chunk? */
export function hasLivingEnemyOnChunk(chunk, faction) {
  return countLivingEnemiesOnChunk(chunk, faction) > 0;
}

/** Count living units of one faction standing on the chunk. */
export function countLivingFactionUnitsOnChunk(chunk, faction) {
  let count = 0;
  const buckets = state.spatialBuckets;
  if (buckets && typeof buckets.get === 'function') {
    const bucket = buckets.get(packChunkKey(chunk.cx, chunk.cy));
    if (bucket) {
      for (const unit of bucket) {
        if (unit.hp > 0 && unit.faction === faction) count++;
      }
    }
  } else {
    for (const unit of state.npcs) {
      if (!unit || unit.hp <= 0 || unit.faction !== faction) continue;
      if (
        Math.floor(unit.x / CHUNK_PX) === chunk.cx &&
        Math.floor(unit.y / CHUNK_PX) === chunk.cy
      ) {
        count++;
      }
    }
  }

  const player = state.player;
  if (
    player &&
    player.alive &&
    player.faction === faction &&
    Math.floor(player.x / CHUNK_PX) === chunk.cx &&
    Math.floor(player.y / CHUNK_PX) === chunk.cy
  ) {
    count++;
  }
  return count;
}

/**
 * Advance capture progress for a faction; returns true when the chunk flips.
 * `pointsPerTick` is scaled by the current tick duration, so a unit worth 1
 * captures a neighborhood in one tick regardless of how long a tick lasts.
 * Capturing enemy turf requires the turf to be clear of enemy units; neutral
 * turf (including defeated factions' former turf) never resists.
 */
export function progressCapture(chunk, faction, dt, pointsPerTick) {
  if (!chunk || chunk.faction === faction) return false;
  if (!state.factionAlive[faction]) return false;
  const isPolice = faction === Faction.POLICE;
  // Police neutralize syndicate turf; they never claim neutral ground.
  if (isPolice && chunk.faction === Faction.NEUTRAL) return false;

  if (chunk.faction !== Faction.NEUTRAL && hasLivingEnemyOnChunk(chunk, faction)) {
    chunk.captureProgress = 0;
    chunk.capturingFaction = null;
    return false;
  }

  if (chunk.capturingFaction !== faction) {
    chunk.capturingFaction = faction;
    chunk.captureProgress = 0;
  }
  const tickSeconds = Math.max(1, Number(state.tickDuration) || 1);
  const safehouseFactor = chunk.safehouse
    ? 1 / Math.max(1, SAFEHOUSE_TUNING.captureTimeMultiplier)
    : 1;
  chunk.captureProgress += ((pointsPerTick * dt) / tickSeconds) * safehouseFactor;
  if (chunk.captureProgress >= 1) {
    const previousFaction = chunk.faction;
    const wasPrecinct = chunk.landmark === LandmarkType.PRECINCT;
    const nextFaction = isPolice ? Faction.NEUTRAL : faction;
    if (chunk.safehouse) {
      chunk.safehouse = null;
      state.minimapCacheTimer = 1.0;
      state.economySummaryDirty = true;
      emit('safehouse:destroyed', {
        chunk,
        faction: previousFaction,
        reason: isPolice ? 'police' : 'captured',
      });
    }
    chunk.faction = nextFaction;
    chunk.captureProgress = 0;
    chunk.capturingFaction = null;
    recordCaptureStats(chunk, nextFaction);
    emit('chunk:captured', { chunk, faction: nextFaction, neutralized: isPolice });
    if (
      wasPrecinct &&
      previousFaction !== Faction.NEUTRAL &&
      previousFaction !== Faction.POLICE &&
      previousFaction !== nextFaction
    ) {
      triggerPrecinctLossRaid(previousFaction);
    }
    return true;
  }
  return false;
}

const CAPTURE_CLEANUP_INTERVAL = 0.25;

/**
 * Clear capture progress whose capturer no longer has a living unit on the
 * chunk. A unit dying or walking away would otherwise leave a stale capture
 * bar and block Safehouse construction indefinitely.
 */
export function cleanupStaleCaptures(dt) {
  state.captureCleanupTimer = (state.captureCleanupTimer || 0) + dt;
  if (state.captureCleanupTimer < CAPTURE_CLEANUP_INTERVAL) return;
  state.captureCleanupTimer -= CAPTURE_CLEANUP_INTERVAL;
  if (state.captureCleanupTimer < 0) state.captureCleanupTimer = 0;
  if (!state.world || !state.world.chunks || typeof state.world.chunks.values !== 'function') {
    return;
  }
  for (const chunk of state.world.chunks.values()) {
    if (!chunk.capturingFaction && !(chunk.captureProgress > 0)) continue;
    const capturer = chunk.capturingFaction;
    if (capturer && countLivingFactionUnitsOnChunk(chunk, capturer) > 0) continue;
    chunk.captureProgress = 0;
    chunk.capturingFaction = null;
  }
}

/** Track landmark captures and the faction's peak territory after a flip. */
function recordCaptureStats(chunk, faction) {  const stats = state.matchStats;
  if (!stats || faction === Faction.NEUTRAL) return;
  if (chunk.landmark) {
    stats.landmarksCaptured[faction] = (stats.landmarksCaptured[faction] || 0) + 1;
  }
  if (!state.world || !state.world.chunks) return;
  let owned = 0;
  for (const c of state.world.chunks.values()) {
    if (c.faction === faction) owned++;
  }
  if (owned > (stats.peakTurf[faction] || 0)) stats.peakTurf[faction] = owned;
}

/** Any living police unit still on the map? */
export function anyPoliceUnitAlive() {
  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (unit && unit.hp > 0 && unit.faction === Faction.POLICE) return true;
  }
  return false;
}

/** Every Boss is dead: leaderless crews and police leave the city. */
export function finishCityFree() {
  if (state.cityFreeShown || !state.gameStarted) return false;
  state.cityFreeShown = true;
  state.gameOver = true;
  state.gameStarted = false;
  state.npcs.length = 0;
  emit('match:city-free', {});
  return true;
}

export function checkVictoryCondition() {
  if (state.tutorialMode) return;
  const aliveFactions = state.activeFactions.filter((faction) => state.factionAlive[faction]);
  if (aliveFactions.length === 0) {
    finishCityFree();
    return;
  }
  if (anyPoliceUnitAlive()) return;
  if (state.spectatorMode) {
    if (state.victoryShown || state.gameOver) return;
    const alive = aliveFactions;
    if (alive.length !== 1) return;
    const winner = alive[0];
    state.victoryShown = true;
    const winnerBlocks = Array.from(state.world.chunks.values()).filter(
      (c) => c.faction === winner
    ).length;
    const survivingCrew = state.npcs.filter((n) => n.faction === winner).length;
    emit('match:victory', {
      faction: winner,
      blocks: winnerBlocks,
      totalBlocks: state.world.chunks.size,
      cash: state.treasuries[winner],
      crew: survivingCrew,
    });
    return;
  }

  const myFac = getLocalFaction();
  if (state.victoryShown || state.gameOver || !state.factionAlive[myFac]) return;
  const anyRivalAlive = state.activeFactions.some((f) => f !== myFac && state.factionAlive[f]);

  if (!anyRivalAlive) {
    state.victoryShown = true;
    const myBlocks = Array.from(state.world.chunks.values()).filter((c) => c.faction === myFac).length;
    const survivingCrew = state.npcs.filter((n) => n.faction === myFac).length;
    emit('match:victory', {
      faction: myFac,
      blocks: myBlocks,
      totalBlocks: state.world.chunks.size,
      cash: state.treasuries[myFac],
      crew: survivingCrew,
    });
  }
}

/** Living units belonging to the active syndicates (police excluded). */
export function countLivingSyndicateUnits() {
  let count = 0;
  if (
    state.player &&
    state.player.alive &&
    state.activeFactions.includes(state.player.faction)
  ) {
    count++;
  }
  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (!unit || unit.hp <= 0) continue;
    if (unit.faction === Faction.POLICE) continue;
    if (state.activeFactions.includes(unit.faction)) count++;
  }
  return count;
}

/** Police win when the last syndicate unit dies while at least one cop survives. */
export function checkPoliceVictoryCondition() {
  if (state.tutorialMode) return;
  if (!state.gameStarted || state.policeVictoryShown) return;
  if (countLivingSyndicateUnits() > 0) return;
  const policeAlive = state.npcs.some(
    (unit) => unit && unit.hp > 0 && unit.faction === Faction.POLICE
  );
  if (!policeAlive) return;
  state.policeVictoryShown = true;
  state.gameOver = true;
  state.gameStarted = false;
  emit('match:police-victory', { faction: Faction.POLICE });
}

export function eliminateFaction(faction) {
  if (!state.factionAlive[faction]) return;
  state.factionAlive[faction] = false;
  state.treasuries[faction] = 0;

  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction === faction) {
      if (chunk.safehouse) {
        chunk.safehouse = null;
        state.minimapCacheTimer = 1.0;
        state.economySummaryDirty = true;
        emit('safehouse:destroyed', { chunk, faction, reason: 'eliminated' });
      }
      chunk.faction = Faction.NEUTRAL;
      chunk.captureProgress = 0;
      chunk.capturingFaction = null;
    }
    if (chunk.capturingFaction === faction) {
      chunk.captureProgress = 0;
      chunk.capturingFaction = null;
    }
  }

  if (faction === Faction.PLAYER) {
    state.player.alive = false;
  }

  if (faction === getLocalFaction() && !state.spectatorMode) {
    state.gameOver = true;
    emit('match:defeat', { faction });
  } else {
    emit('faction:eliminated', { faction });
    checkVictoryCondition();
  }
}
