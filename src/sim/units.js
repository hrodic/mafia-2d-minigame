// Unit caps, spawning and recruitment. Pure simulation logic (no DOM).

import { Faction, UnitRank, TileType } from '../config/enums.js';
import { CHUNK_SIZE, CHUNK_PX, TILE_SIZE } from '../config/constants.js';
import {
  RANK_STATS,
  PISTOL,
  MP9,
  START_PISTOL_MAGS,
  STARTING_SQUAD,
  UNIT_CAPS,
  clampMatchUnitCaps,
  defaultSpawnCaps,
  getGridTurfTotal,
  getSupportedCrewTotal,
  splitCrewSupport,
} from '../config/balance.js';
import { GLOBAL_STANCE } from '../config/tactics.js';
import { ALL_FACTION_SLOTS } from '../config/organizations.js';
import { state } from '../core/state.js';
import { emit } from '../core/events.js';
import { addUnitToBuckets } from '../core/spatial.js';
import { packChunkKey } from '../world/city.js';
import { canOccupyPosition } from './movement.js';
import { countLivingEnemiesOnChunk } from './territory.js';


export function getUnitCaps() {
  const chunkCount = state.world && state.world.chunks ? state.world.chunks.size : 0;
  const gridSize = chunkCount > 0
    ? Math.round(Math.sqrt(chunkCount))
    : Math.max(5, Math.min(25, state.currentGridSize || 15));
  const caps = clampMatchUnitCaps(gridSize, state.matchUnitCaps || {});
  return {
    totalNeighborhoods: getGridTurfTotal(gridSize),
    ...caps,
  };
}

/** Living owned neighborhoods for a faction. */
export function getFactionOwnedBlockCount(faction) {
  if (!state.world || !state.world.chunks || typeof state.world.chunks.values !== 'function') {
    return 0;
  }
  let count = 0;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction === faction) count++;
  }
  return count;
}

/**
 * Active Safehouses owned by a faction. Kept local so `units.js` does not import
 * `safehouse.js` (which reaches back through territory/police).
 */
function countActiveSafehousesForFaction(faction) {
  if (!state.world || !state.world.chunks || typeof state.world.chunks.values !== 'function') {
    return 0;
  }
  let count = 0;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction === faction && chunk.safehouse?.status === 'active') count++;
  }
  return count;
}

/**
 * Crew the faction's current turf and Safehouses support, split by rank.
 * `ownedBlocks` can be supplied by callers that already counted turf to avoid
 * another chunk pass; the same applies to `activeSafehouses`.
 */
export function getFactionSupportedCaps(
  faction,
  ownedBlocks = null,
  activeSafehouses = null
) {
  const owned = ownedBlocks == null
    ? getFactionOwnedBlockCount(faction)
    : Math.max(0, Number(ownedBlocks) || 0);
  const safehouses = activeSafehouses == null
    ? countActiveSafehousesForFaction(faction)
    : Math.max(0, Number(activeSafehouses) || 0);
  return splitCrewSupport(getSupportedCrewTotal(owned, safehouses));
}

/** Total supported crew for a faction (soldiers + captains + underbosses). */
export function getFactionSupportedCrewTotal(faction, ownedBlocks = null) {
  const caps = getFactionSupportedCaps(faction, ownedBlocks);
  return caps.maxSoldiers + caps.maxCaptains + caps.maxUnderbosses;
}

/** Lowest selectable spawn cap for a rank. */
export function getUnitCapMin(rank) {
  if (rank === UnitRank.UNDERBOSS) return UNIT_CAPS.minUnderbosses;
  if (rank === UnitRank.CAPTAIN) return UNIT_CAPS.minCaptains;
  return UNIT_CAPS.minSoldiers;
}

/** Highest selectable spawn cap for a rank at the current grid size. */
export function getUnitCapMax(rank) {
  const { maxSoldiers, maxCaptains, maxUnderbosses } = getUnitCaps();
  if (rank === UnitRank.UNDERBOSS) return maxUnderbosses;
  if (rank === UnitRank.CAPTAIN) return maxCaptains;
  return maxSoldiers;
}

/** Clamp any requested cap into the rank's allowed range. */
export function clampUnitCap(rank, value) {
  const min = getUnitCapMin(rank);
  const max = getUnitCapMax(rank);
  const n = Math.floor(Number(value));
  return Math.max(min, Math.min(max, Number.isFinite(n) ? n : min));
}

export function resetDefaultPlayerSpawnCaps() {
  const caps = getUnitCaps();
  const playerDefaults = defaultSpawnCaps(caps, UNIT_CAPS.humanCapFraction);
  const aiDefaults = defaultSpawnCaps(caps, 1);
  for (const rank of [UnitRank.SOLDIER, UnitRank.CAPTAIN, UnitRank.UNDERBOSS]) {
    state.playerSpawnCaps[rank] = playerDefaults[rank];
  }
  for (const f of ALL_FACTION_SLOTS) {
    const isHumanRemote = f !== Faction.PLAYER && state.net && state.net.isHumanFaction(f);
    const isLocalHuman = f === Faction.PLAYER && !state.spectatorMode;
    const defaults = isLocalHuman || isHumanRemote ? playerDefaults : aiDefaults;
    state.factionRecruitmentPrefs[f] = {
      autoSoldier: true,
      autoCaptain: true,
      autoUnderboss: true,
      caps: { ...defaults },
    };
  }
}

export function clampPlayerSpawnCaps() {
  for (const rank of [UnitRank.SOLDIER, UnitRank.CAPTAIN, UnitRank.UNDERBOSS]) {
    state.playerSpawnCaps[rank] = clampUnitCap(rank, state.playerSpawnCaps[rank]);
  }
}

function rankCountKey(rank) {
  if (rank === UnitRank.UNDERBOSS) return 'underbosses';
  if (rank === UnitRank.CAPTAIN) return 'captains';
  return 'soldiers';
}

/**
 * Effective per-faction recruitment limit for a rank after turf support and user
 * preferences. The configured match caps are the full-map ceiling; current turf
 * decides how much of that ceiling the faction can actually field right now.
 */
export function getFactionRankLimit(faction, rank, ownedBlocks = null) {
  const configured = getUnitCaps();
  const supported = getFactionSupportedCaps(faction, ownedBlocks);
  const configuredLimit =
    rank === UnitRank.UNDERBOSS
      ? configured.maxUnderbosses
      : rank === UnitRank.CAPTAIN
      ? configured.maxCaptains
      : configured.maxSoldiers;
  const supportedLimit =
    rank === UnitRank.UNDERBOSS
      ? supported.maxUnderbosses
      : rank === UnitRank.CAPTAIN
      ? supported.maxCaptains
      : supported.maxSoldiers;
  const hardLimit = Math.min(configuredLimit, supportedLimit);
  const hardMin = getUnitCapMin(rank);
  let limit = hardLimit;
  if (faction === Faction.PLAYER && !state.spectatorMode) {
    limit = Math.max(hardMin, Math.min(hardLimit, state.playerSpawnCaps[rank] || hardLimit));
  } else if (state.net && state.net.isHumanFaction(faction)) {
    const prefCap = state.factionRecruitmentPrefs[faction]?.caps?.[rank];
    if (prefCap) limit = Math.max(hardMin, Math.min(hardLimit, prefCap));
  }
  return limit;
}

/** Owned chunks for a faction, in map iteration order. */
export function getFactionOwnedChunks(faction) {
  const owned = [];
  if (!state.world || !state.world.chunks) return owned;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction === faction) owned.push(chunk);
  }
  return owned;
}

/**
 * Pick the most under-filled rank relative to its effective cap. This keeps
 * the army at the cap ratio (1 Underboss : 2 Captains : 12 Soldiers by default)
 * instead of filling one rank at a time.
 */
export function chooseBalancedRecruitRank(
  faction,
  counts,
  limits,
  allowedRanks = null,
  blockedRanks = null
) {
  let bestRank = null;
  let bestFill = Infinity;
  let bestDeficit = -1;
  for (const rank of [UnitRank.UNDERBOSS, UnitRank.CAPTAIN, UnitRank.SOLDIER]) {
    if (allowedRanks && !allowedRanks.has(rank)) continue;
    if (blockedRanks && blockedRanks.has(rank)) continue;
    const cap = Math.max(0, Number(limits[rank]) || 0);
    if (cap <= 0) continue;
    const current = Math.max(0, Number(counts[rankCountKey(rank)]) || 0);
    if (current >= cap) continue;
    const fill = current / cap;
    const deficit = cap - current;
    if (fill < bestFill - 1e-9 || (Math.abs(fill - bestFill) <= 1e-9 && deficit > bestDeficit)) {
      bestRank = rank;
      bestFill = fill;
      bestDeficit = deficit;
    }
  }
  return bestRank;
}

/**
 * Deterministic reachable spawn points for a chunk, cached on first use.
 * A flood fill from the perimeter roads excludes enclosed courtyards and other
 * walkable islands. Road/perimeter tiles come first, then inner tiles.
 * The point list is radius-independent; `canOccupyPosition` does the final
 * body-radius and unit-spacing check for each rank.
 */
function getChunkSpawnPoints(chunk) {
  if (!chunk || !Array.isArray(chunk.ground)) return [];
  if (Array.isArray(chunk.spawnPoints)) return chunk.spawnPoints;

  const count = CHUNK_SIZE * CHUNK_SIZE;
  const solid = chunk.solidMask;
  const reachable = new Uint8Array(count);
  if (solid && solid.length === count) {
    const queue = new Int16Array(count);
    let head = 0;
    let tail = 0;
    const seed = (lx, ly) => {
      const idx = ly * CHUNK_SIZE + lx;
      if (reachable[idx] || solid[idx]) return;
      reachable[idx] = 1;
      queue[tail++] = idx;
    };
    for (let i = 0; i < CHUNK_SIZE; i++) {
      seed(i, 0);
      seed(i, CHUNK_SIZE - 1);
      seed(0, i);
      seed(CHUNK_SIZE - 1, i);
    }
    while (head < tail) {
      const idx = queue[head++];
      const lx = idx % CHUNK_SIZE;
      const ly = (idx - lx) / CHUNK_SIZE;
      if (lx > 0) seed(lx - 1, ly);
      if (lx < CHUNK_SIZE - 1) seed(lx + 1, ly);
      if (ly > 0) seed(lx, ly - 1);
      if (ly < CHUNK_SIZE - 1) seed(lx, ly + 1);
    }
  }

  const edge = [];
  const inner = [];
  const last = CHUNK_SIZE - 1;
  for (let ly = 0; ly < CHUNK_SIZE; ly++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const idx = ly * CHUNK_SIZE + lx;
      if (solid && solid.length === count && !reachable[idx]) continue;
      if (chunk.ground[ly][lx] === TileType.BUILDING) continue;
      const point = {
        x: chunk.cx * CHUNK_PX + (lx + 0.5) * TILE_SIZE,
        y: chunk.cy * CHUNK_PX + (ly + 0.5) * TILE_SIZE,
      };
      if (lx === 0 || ly === 0 || lx === last || ly === last) edge.push(point);
      else inner.push(point);
    }
  }
  chunk.spawnPoints = edge.concat(inner);
  return chunk.spawnPoints;
}

export function spawnUnitInChunk(faction, chunk, rank = UnitRank.SOLDIER, forcedPoint = null) {
  const stats = RANK_STATS[rank] || RANK_STATS[UnitRank.SOLDIER];
  const bodyRadius = stats.radius;
  const spawnPoints = getChunkSpawnPoints(chunk);
  if (!forcedPoint && spawnPoints.length === 0) return null;
  const points = forcedPoint ? [forcedPoint] : spawnPoints;

  const start = forcedPoint ? 0 : state.nextNpcId % points.length;
  for (let attempt = 0; attempt < points.length; attempt++) {
    const point = points[(start + attempt) % points.length];
    const wx = point.x;
    const wy = point.y;

    if (!forcedPoint && !canOccupyPosition(wx, wy, bodyRadius, -1, false, faction)) continue;
    const assignedPeerId =
      rank === UnitRank.BOSS && state.net ? state.net.getPeerForFaction(faction) : null;
    const speed =
      rank === UnitRank.BOSS && assignedPeerId
        ? stats.speedHuman
        : stats.speedAi + Math.random() * stats.speedJitter;

    const unit = {
      id: state.nextNpcId++,
      faction,
      rank,
      humanPeerId: assignedPeerId,
      x: wx,
      y: wy,
      targetX: null,
      targetY: null,
      bodyRadius,
      speed,
      hp: stats.hp,
      maxHp: stats.hp,
      armor: stats.startArmor,
      maxArmor: stats.maxArmor,
      armorCooldown: 0,
      sprintTimer: 0,
      sprintCooldown: 0,
      isSprinting: false,
      minDmg: stats.minDmg,
      maxDmg: stats.maxDmg,
      facing: Math.random() * Math.PI * 2,
      goalX: wx,
      goalY: wy,
      path: null,
      pathTimer: 0,
      aiTimer: 0,
      inBossAura: false,
      guardAssigned: false,
      guardSlotAngle: null,
      guardSlotDistance: null,
      guardPostX: 0,
      guardPostY: 0,
      guardPostRevision: null,
      attackCooldown: 0,
      slashAnimTimer: 0,
      muzzleFlashTimer: 0,
      hitFlashTimer: 0,
      ...(rank === UnitRank.UNDERBOSS || rank === UnitRank.COP
        ? { weapon: 'pistol', ammo: PISTOL.magazine, reloadTimer: 0, mp9Owned: false }
        : {}),
      ...(rank === UnitRank.SPECIAL_FORCE
        ? { weapon: 'mp9', ammo: MP9.magazine, reloadTimer: 0, mp9Owned: true }
        : {}),
      ...(rank === UnitRank.BOSS
        ? {
            weapon: 'knife',
            pistolOwned: false,
            mp9Owned: false,
            ammo: 0,
            spareMags: START_PISTOL_MAGS,
            pistolAmmo: 0,
            pistolMags: START_PISTOL_MAGS,
            mp9Ammo: 0,
            mp9Mags: 0,
            molotovOwned: false,
            bottles: 0,
            molotovCooldown: 0,
            burnTimer: 0,
            burnFaction: null,
            reloadTimer: 0,
            reloadWeapon: null,
            shopTimer: 0,
            bossDangerTimer: 0,
            bossDanger: false,
            bossThreatCount: 0,
            bossSupportCount: 0,
            bossRecovering: false,
          }
        : {}),
      dodgeDir: Math.random() > 0.5 ? 1 : -1,
      lastCheckX: wx,
      lastCheckY: wy,
      stuckTimer: 0,
    };
    state.npcs.push(unit);
    addUnitToBuckets(unit);
    state.bucketsDirty = true;
    return unit;
  }
  return null;
}

/**
 * Free opening squad: four Soldiers, clamped by each faction's effective caps.
 * Used once at match start; no cost is charged.
 */
export function spawnStartingSquad(faction) {
  const ownedChunks = getFactionOwnedChunks(faction);
  const spawned = { [UnitRank.UNDERBOSS]: 0, [UnitRank.CAPTAIN]: 0, [UnitRank.SOLDIER]: 0 };
  if (ownedChunks.length === 0) return spawned;

  for (const rank of [UnitRank.UNDERBOSS, UnitRank.CAPTAIN, UnitRank.SOLDIER]) {
    const target = Math.min(
      STARTING_SQUAD[rank] || 0,
      getFactionRankLimit(faction, rank, ownedChunks.length)
    );
    for (let i = 0; i < target; i++) {
      let unit = null;
      for (const chunk of ownedChunks) {
        unit = spawnUnitInChunk(faction, chunk, rank);
        if (unit) break;
      }
      if (!unit) break;
      spawned[rank]++;
    }
  }
  return spawned;
}

const SPAWN_NEIGHBOR_OFFSETS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function distanceToChunkPoint(chunk, x, y) {
  return Math.hypot((chunk.cx + 0.5) * CHUNK_PX - x, (chunk.cy + 0.5) * CHUNK_PX - y);
}

function factionBossPosition(faction) {
  if (faction === Faction.PLAYER && state.player && state.player.alive) return state.player;
  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (unit && unit.faction === faction && unit.rank === UnitRank.BOSS) return unit;
  }
  return null;
}

/**
 * Last-resort point on an owned block when normal spawn tiles are full or
 * contested: ignore unit spacing, but still prefer a walkable tile.
 */
function findLooseSpawnPoint(chunk, radius) {
  const points = getChunkSpawnPoints(chunk);
  for (const point of points) {
    if (!state.world || !state.world.canMoveTo) return point;
    if (state.world.canMoveTo(point.x, point.y, radius)) return point;
  }
  const centerX = (chunk.cx + 0.5) * CHUNK_PX;
  const centerY = (chunk.cy + 0.5) * CHUNK_PX;
  const snapped =
    state.world && state.world.findNearestWalkablePoint
      ? state.world.findNearestWalkablePoint(centerX, centerY, radius)
      : null;
  return snapped || { x: centerX, y: centerY };
}

/** Spawn on a chunk while ignoring unit spacing (used by police raids). */
export function spawnLooseUnitInChunk(faction, chunk, rank = UnitRank.SOLDIER) {
  const stats = RANK_STATS[rank] || RANK_STATS[UnitRank.SOLDIER];
  const point = findLooseSpawnPoint(chunk, stats.radius);
  return spawnUnitInChunk(faction, chunk, rank, point);
}

function countLivingFactionUnitsOnChunk(chunk, faction) {
  let count = 0;
  const bucket = state.spatialBuckets.get(packChunkKey(chunk.cx, chunk.cy));
  if (bucket) {
    for (let i = 0; i < bucket.length; i++) {
      const unit = bucket[i];
      if (unit.hp > 0 && unit.faction === faction) count++;
    }
  } else {
    for (let i = 0; i < state.npcs.length; i++) {
      const unit = state.npcs[i];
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

function compareChunkTie(a, b) {
  return a.chunk.cy - b.chunk.cy || a.chunk.cx - b.chunk.cx;
}

/** Spawning needs a clean owned block: no living enemies, no active capture. */
function isSpawnBlocked(chunk, faction) {
  if (!chunk || chunk.faction !== faction) return true;
  if (countLivingEnemiesOnChunk(chunk, faction) > 0) return true;
  return (Number(chunk.captureProgress) || 0) > 0;
}

function buildChunkSpawnInfo(chunk, faction, bossChunk, threatenedSet, anchorX, anchorY) {
  let enemyNeighbors = 0;
  let neutralNeighbors = 0;
  let adjacentEnemyStrength = 0;
  for (const [dx, dy] of SPAWN_NEIGHBOR_OFFSETS) {
    const neighbor = state.world.getChunk(chunk.cx + dx, chunk.cy + dy);
    if (!neighbor || neighbor.faction === faction) continue;
    if (neighbor.faction === Faction.NEUTRAL) {
      neutralNeighbors++;
    } else {
      enemyNeighbors++;
      adjacentEnemyStrength += countLivingEnemiesOnChunk(neighbor, faction);
    }
  }
  const enemyOnChunk = countLivingEnemiesOnChunk(chunk, faction);
  return {
    chunk,
    enemyNeighbors,
    neutralNeighbors,
    adjacentEnemyStrength,
    enemyOnChunk,
    spawnBlocked: isSpawnBlocked(chunk, faction),
    alliesOnChunk: countLivingFactionUnitsOnChunk(chunk, faction),
    capturePressure:
      chunk.capturingFaction && chunk.capturingFaction !== faction
        ? Number(chunk.captureProgress) || 0
        : 0,
    income: Number(chunk.income) || 0,
    distance: distanceToChunkPoint(chunk, anchorX, anchorY),
    threatened: threatenedSet.has(chunk),
    bossChunk: bossChunk === chunk,
  };
}

/** Active Safehouse chunks for a faction, in deterministic map order. */
export function buildSafehouseSpawnQueue(faction, ownedChunks = null) {
  const chunks = ownedChunks || getFactionOwnedChunks(faction);
  const queue = [];
  for (const chunk of chunks) {
    if (chunk.faction !== faction) continue;
    if (chunk.safehouse?.status !== 'active') continue;
    queue.push(chunk);
  }
  return queue;
}

/**
 * Ordered spawn queue for one faction tick.
 *
 * Owned blocks with any living enemy or active capture progress are excluded, so
 * reinforcements spawn behind a contested front and walk in.
 *
 * Defend: safe threatened frontier -> safe support neighbours of contested blocks ->
 * other enemy frontier -> neutral frontier -> fallback owned turf.
 * Expand: neutral frontier -> enemy frontier -> safe support neighbours -> Boss turf ->
 * fallback owned turf.
 *
 * The economy layer walks the queue round-robin so recruits are spread across the
 * best candidates instead of filling one block first.
 */
export function buildSpawnQueue(faction, ownedChunks) {
  if (!ownedChunks || ownedChunks.length === 0) return [];
  const record = state.factionTactics && state.factionTactics[faction];
  const boss = factionBossPosition(faction);
  const anchorX = boss ? boss.x : record ? record.bossX : 0;
  const anchorY = boss ? boss.y : record ? record.bossY : 0;
  const bossTile = boss ? state.world.worldToTile(boss.x, boss.y) : null;
  const bossChunk = bossTile ? state.world.getChunk(bossTile.cx, bossTile.cy) : null;
  const ownedBossChunk = bossChunk && bossChunk.faction === faction ? bossChunk : null;
  const threatenedSet = new Set(
    (record && record.threatenedChunks ? record.threatenedChunks : []).filter(
      (chunk) => chunk && chunk.faction === faction
    )
  );

  const infos = ownedChunks.map((chunk) =>
    buildChunkSpawnInfo(chunk, faction, ownedBossChunk, threatenedSet, anchorX, anchorY)
  );
  const infoByChunk = new Map();
  for (const info of infos) infoByChunk.set(info.chunk, info);
  for (const info of infos) {
    let blockedNeighbors = 0;
    for (const [dx, dy] of SPAWN_NEIGHBOR_OFFSETS) {
      const neighbor = state.world.getChunk(info.chunk.cx + dx, info.chunk.cy + dy);
      const neighborInfo = neighbor ? infoByChunk.get(neighbor) : null;
      if (neighborInfo && neighborInfo.spawnBlocked) blockedNeighbors++;
    }
    info.blockedNeighbors = blockedNeighbors;
  }
  const support = infos
    .filter((info) => !info.spawnBlocked && info.blockedNeighbors > 0)
    .sort(
      (a, b) =>
        b.blockedNeighbors - a.blockedNeighbors ||
        a.distance - b.distance ||
        compareChunkTie(a, b)
    );
  const ordered = [];
  const seen = new Set();
  const add = (list) => {
    for (const info of list) {
      if (seen.has(info.chunk)) continue;
      seen.add(info.chunk);
      ordered.push(info);
    }
  };

  if (record && record.globalStance === GLOBAL_STANCE.DEFEND) {
    const threatened = infos
      .filter((info) => info.threatened && info.enemyNeighbors > 0)
      .sort(
        (a, b) =>
          b.enemyOnChunk - a.enemyOnChunk ||
          b.capturePressure - a.capturePressure ||
          a.alliesOnChunk - b.alliesOnChunk ||
          b.income - a.income ||
          a.distance - b.distance ||
          compareChunkTie(a, b)
      );
    const enemyFrontier = infos
      .filter((info) => !info.threatened && info.enemyNeighbors > 0)
      .sort(
        (a, b) =>
          b.enemyOnChunk - a.enemyOnChunk ||
          b.capturePressure - a.capturePressure ||
          a.alliesOnChunk - b.alliesOnChunk ||
          b.income - a.income ||
          a.distance - b.distance ||
          compareChunkTie(a, b)
      );
    const neutralFrontier = infos
      .filter((info) => info.neutralNeighbors > 0)
      .sort(
        (a, b) =>
          b.neutralNeighbors - a.neutralNeighbors ||
          b.income - a.income ||
          a.alliesOnChunk - b.alliesOnChunk ||
          a.distance - b.distance ||
          compareChunkTie(a, b)
      );
    add(threatened);
    add(support);
    add(enemyFrontier);
    add(neutralFrontier);
  } else {
    const neutralFrontier = infos
      .filter((info) => info.neutralNeighbors > 0 && !info.bossChunk)
      .sort(
        (a, b) =>
          b.neutralNeighbors - a.neutralNeighbors ||
          b.income - a.income ||
          a.alliesOnChunk - b.alliesOnChunk ||
          a.distance - b.distance ||
          compareChunkTie(a, b)
      );
    const enemyFrontier = infos
      .filter((info) => info.enemyNeighbors > 0 && info.neutralNeighbors === 0 && !info.bossChunk)
      .sort(
        (a, b) =>
          a.adjacentEnemyStrength - b.adjacentEnemyStrength ||
          b.income - a.income ||
          a.alliesOnChunk - b.alliesOnChunk ||
          a.distance - b.distance ||
          compareChunkTie(a, b)
      );
    add(neutralFrontier);
    add(enemyFrontier);
    add(support);
    add(infos.filter((info) => info.bossChunk));
  }

  add(
    infos.slice().sort(
      (a, b) =>
        a.distance - b.distance ||
        a.chunk.cy - b.chunk.cy ||
        a.chunk.cx - b.chunk.cx
    )
  );

  return ordered.filter((info) => !info.spawnBlocked).map((info) => info.chunk);
}

export function recruitUnit(
  faction,
  rank,
  silent = false,
  cachedCounts = null,
  cachedOwnedChunks = null,
  spawnQueue = null,
  preferredChunk = null
) {
  if (!state.factionAlive[faction]) return false;
  const stats = RANK_STATS[rank] || RANK_STATS[UnitRank.SOLDIER];
  const cost = stats.cost;
  if (state.treasuries[faction] < cost) return false;

  const countKey = rankCountKey(rank);
  const currentCount = cachedCounts
    ? cachedCounts[faction][countKey]
    : state.npcs.filter((n) => n.faction === faction && n.rank === rank).length;
  const limit = getFactionRankLimit(
    faction,
    rank,
    cachedOwnedChunks ? cachedOwnedChunks.length : null
  );
  if (currentCount >= limit) return false;

  let ownedChunks = cachedOwnedChunks;
  if (!ownedChunks) {
    ownedChunks = [];
    for (const c of state.world.chunks.values()) {
      if (c.faction === faction) ownedChunks.push(c);
    }
  }
  if (ownedChunks.length === 0) return false;

  const queue = spawnQueue && spawnQueue.length > 0
    ? spawnQueue
    : buildSafehouseSpawnQueue(faction, ownedChunks);
  // Only active Safehouses can produce. A crowded safe block may use its own loose
  // spawn point; a contested Safehouse is skipped. No arbitrary-turf fallback.
  let ordered = queue.filter(
    (chunk) =>
      chunk.faction === faction &&
      chunk.safehouse?.status === 'active' &&
      !isSpawnBlocked(chunk, faction)
  );
  if (preferredChunk && ordered.includes(preferredChunk) && ordered[0] !== preferredChunk) {
    ordered = [preferredChunk, ...ordered.filter((chunk) => chunk !== preferredChunk)];
  }
  if (ordered.length === 0) return false;

  state.treasuries[faction] -= cost;
  let unit = null;
  for (const chunk of ordered) {
    unit = spawnUnitInChunk(faction, chunk, rank);
    if (unit) break;
  }
  // The Safehouse is safe but its tiles are full: ignore spacing on the same block.
  if (!unit) {
    for (const chunk of ordered) {
      const point = findLooseSpawnPoint(chunk, stats.radius);
      unit = spawnUnitInChunk(faction, chunk, rank, point);
      if (unit) break;
    }
  }
  if (unit) {
    if (cachedCounts) cachedCounts[faction][countKey]++;
    if (!silent) {
      emit('unit:recruited', { unit, faction, rank, cost });
    }
    return true;
  } else {
    state.treasuries[faction] += cost;
    return false;
  }
}
