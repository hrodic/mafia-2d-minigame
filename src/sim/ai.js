// NPC AI: perception, armor, attacks, patrol goals, A* steering and capture.
// Headless gameplay logic; presentation goes through events.

import { Faction, LandmarkType, UnitRank } from '../config/enums.js';
import { CHUNK_SIZE, CHUNK_PX, TILE_SIZE } from '../config/constants.js';
import { SLASH, AI_TACTICS, MOLOTOV, rangedAggroMultiplier } from '../config/balance.js';
import { GLOBAL_STANCE, LOCAL_ORDER, TACTICS } from '../config/tactics.js';
import { FACTION_META } from '../config/organizations.js';
import { state, getUnitById } from '../core/state.js';
import { perf } from '../core/perf.js';
import { emit } from '../core/events.js';
import { isDayHour, isRaining } from '../core/weather.js';
import { packChunkKey } from '../world/city.js';
import { computeTilePath, MAX_ASTAR_PER_FRAME } from '../world/pathfinding.js';
import { moveUnit } from './movement.js';
import { progressCapture, getCapturePerTick, hasLivingEnemyOnChunk } from './territory.js';
import { safehouseBuildState, tryStartSafehouseForBoss } from './safehouse.js';
import {
  hasClearShot,
  hasFriendlyInShotPath,
  getWeaponStats,
  isActiveWeaponReloading,
  isOnShopTurf,
  isShopChunkForFaction,
  bossNeedsShop,
  performBossKnifeSlash,
  performBossPistolShot,
  performSlash,
  startReload,
  switchBossWeapon,
  tryBuyNpcBossArmor,
  tryBuyNpcBossEquipment,
} from './combat.js';
import {
  findFireEscapePoint,
  isUnitInFire,
  throwMolotov,
  traceMolotovImpact,
} from './fire.js';

const NEARBY_ALLY_RADIUS_SQ = 360 * 360;
const NEARBY_ENEMY_RADIUS_SQ = 420 * 420;
const SAFEHOUSE_COVERAGE_CHUNKS = 5;
const SAFEHOUSE_AI_CASH_BUFFER = 1000;

function nearestSafehouseChunkDistance(chunk, safehouses) {
  let best = Infinity;
  for (const other of safehouses) {
    const distance = Math.hypot(other.cx - chunk.cx, other.cy - chunk.cy);
    if (distance < best) best = distance;
  }
  return best;
}

/**
 * Coverage-driven AI build planning: pick a secure owned turf far from the nearest
 * active Safehouse, then let the Boss walk there and start construction.
 */
function maybePlanAiSafehouse(boss) {
  if (!boss || boss.rank !== UnitRank.BOSS || boss.humanPeerId) return;
  if (boss.safehouseTarget || boss.bossDanger || boss.bossRecovering) return;
  const build = safehouseBuildState(boss.faction);
  if (build.building || build.count >= build.limit) return;
  if ((state.treasuries[boss.faction] || 0) < build.cost + SAFEHOUSE_AI_CASH_BUFFER) return;

  const safehouses = [];
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction === boss.faction && chunk.safehouse?.status === 'active') {
      safehouses.push(chunk);
    }
  }

  let best = null;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction !== boss.faction || chunk.safehouse) continue;
    if (chunk.captureProgress > 0 || chunk.capturingFaction) continue;
    if (hasLivingEnemyOnChunk(chunk, boss.faction)) continue;
    const coverage = nearestSafehouseChunkDistance(chunk, safehouses);
    if (coverage < SAFEHOUSE_COVERAGE_CHUNKS) continue;
    const bossDistance = Math.hypot(
      (chunk.cx + 0.5) * CHUNK_PX - boss.x,
      (chunk.cy + 0.5) * CHUNK_PX - boss.y
    ) / CHUNK_PX;
    const score = coverage - bossDistance * 0.2;
    if (!best || score > best.score) {
      best = { chunk, score, coverage };
    }
  }
  if (!best) return;
  const centerX = (best.chunk.cx + 0.5) * CHUNK_PX;
  const centerY = (best.chunk.cy + 0.5) * CHUNK_PX;
  const snapped = state.world.findNearestWalkablePoint(centerX, centerY, boss.bodyRadius);
  if (!snapped) return;
  boss.safehouseTarget = {
    cx: best.chunk.cx,
    cy: best.chunk.cy,
    x: snapped.x,
    y: snapped.y,
  };
}

/** Shortest-path angular step toward a target heading. */
function turnTowards(current, target, maxStep) {
  if (!Number.isFinite(current)) return target;
  let delta = target - current;
  delta = Math.atan2(Math.sin(delta), Math.cos(delta));
  if (Math.abs(delta) <= maxStep) return target;
  return current + Math.sign(delta) * maxStep;
}

/**
 * Scan the 3x3 chunk neighbourhood for the nearest enemy and nearby counts.
 *
 * `includeCounts` is only needed by bosses (armor purchase and retreat danger).
 * Non-boss callers skip same-faction distance checks and count work entirely.
 */
export function scanNearby(u, includeCounts = true) {
  if (perf.enabled) perf.inc('scanNearbyCalls');
  const uCx = Math.floor(u.x / CHUNK_PX);
  const uCy = Math.floor(u.y / CHUNK_PX);
  let nearestEnemy = null;
  let nearestEnemySq = Infinity;
  let nearbyEnemyCount = 0;
  let nearbyAllyCount = 0;
  let nearbyCloseAllyCount = 0;
  const closeAllySq =
    TACTICS.bossCohesionRadius * TACTICS.bossCohesionRadius;

  if (state.player.alive && state.player.faction !== u.faction && u.faction !== Faction.PLAYER) {
    const pdx = state.player.x - u.x;
    const pdy = state.player.y - u.y;
    const distSq = pdx * pdx + pdy * pdy;
    if (includeCounts && distSq < NEARBY_ENEMY_RADIUS_SQ) nearbyEnemyCount++;
    if (distSq < nearestEnemySq) {
      nearestEnemySq = distSq;
      nearestEnemy = { isPlayer: true, entity: state.player, x: state.player.x, y: state.player.y };
    }
  }

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const bucket = state.spatialBuckets.get(packChunkKey(uCx + dx, uCy + dy));
      if (!bucket) continue;
      for (let b = 0; b < bucket.length; b++) {
        const other = bucket[b];
        if (other.id === u.id) continue;
        if (other.faction === u.faction) {
          if (!includeCounts) continue;
          const adx = other.x - u.x;
          const ady = other.y - u.y;
          const allyDistSq = adx * adx + ady * ady;
          if (allyDistSq < NEARBY_ALLY_RADIUS_SQ) nearbyAllyCount++;
          if (allyDistSq < closeAllySq) nearbyCloseAllyCount++;
          continue;
        }

        const odx = other.x - u.x;
        const ody = other.y - u.y;
        const distSq = odx * odx + ody * ody;
        if (includeCounts && distSq < NEARBY_ENEMY_RADIUS_SQ) nearbyEnemyCount++;
        if (distSq < nearestEnemySq) {
          nearestEnemySq = distSq;
          nearestEnemy = { isPlayer: false, entity: other, x: other.x, y: other.y };
        }
      }
    }
  }

  return {
    uCx,
    uCy,
    nearestEnemy,
    nearestEnemyDist: nearestEnemy ? Math.sqrt(nearestEnemySq) : Infinity,
    nearbyEnemyCount,
    nearbyAllyCount,
    nearbyCloseAllyCount,
  };
}

function threatWeapon(unit) {
  if (!unit || (unit.weapon !== 'pistol' && unit.weapon !== 'mp9')) return null;
  if (typeof unit.ammo === 'number' && unit.ammo <= 0) return null;
  return getWeaponStats(unit);
}

function threatRange(weapon) {
  return weapon ? weapon.range : AI_TACTICS.bossMeleeThreatRange;
}

/** Preferred ranged band for a gun unit. */
function getRangedSpacing(u, weapon) {
  if (!weapon) return null;
  const profile = AI_TACTICS.rangedSpacing[u.rank];
  if (!profile) return null;
  const max = Math.min(profile.max, Math.max(profile.min + 40, weapon.range - 40));
  return {
    min: Math.min(profile.min, max - 40),
    max,
    step: profile.step,
  };
}

/** True when the unit can still fire now, reload, or draw another magazine. */
function hasUsableRangedWeapon(u, weapon) {
  if (!weapon) return false;
  if ((u.ammo ?? 0) > 0) return true;
  if (isActiveWeaponReloading(u)) return true;
  if (u.spareMags == null) return true; // AI crew reloads freely
  return u.spareMags > 0;
}

/**
 * A lone/unsupported boss may ignore distant targets, but never one it can
 * answer with its own gun or one that can already shoot it.
 */
function bossKeepsDefensiveTarget(boss, dist, weapon) {
  return Boolean(weapon) && hasUsableRangedWeapon(boss, weapon) && dist <= weapon.range;
}

/**
 * Threat-aware danger scan for a boss. Ranged enemies only count when the
 * boss is inside their weapon range and the shot line is clear. Allies count
 * within the support radius. Turf ownership is intentionally irrelevant.
 */
export function scanBossThreats(boss) {
  const bossCx = Math.floor(boss.x / CHUNK_PX);
  const bossCy = Math.floor(boss.y / CHUNK_PX);
  let threatCount = 0;
  let supportCount = 0;
  let bestWeakTarget = null;
  let bestWeakDistSq = Infinity;
  const soloRadiusSq =
    AI_TACTICS.bossSoloEngageRadius * AI_TACTICS.bossSoloEngageRadius;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const bucket = state.spatialBuckets.get(packChunkKey(bossCx + dx, bossCy + dy));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const other = bucket[i];
        if (!other || other === boss || other.hp <= 0) continue;
        const ox = other.x - boss.x;
        const oy = other.y - boss.y;
        const distSq = ox * ox + oy * oy;

        if (other.faction === boss.faction) {
          if (distSq <= AI_TACTICS.bossSupportRadius * AI_TACTICS.bossSupportRadius) {
            supportCount++;
          }
          continue;
        }

        const weapon = threatWeapon(other);
        const range = threatRange(weapon);
        if (
          distSq <= range * range &&
          (!weapon || hasClearShot(other, boss.x, boss.y))
        ) {
          threatCount++;
        }
        if (
          other.rank !== UnitRank.BOSS &&
          !weapon &&
          distSq <= soloRadiusSq &&
          distSq < bestWeakDistSq
        ) {
          bestWeakDistSq = distSq;
          bestWeakTarget = other;
        }
      }
    }
  }

  const player = state.player;
  if (player && player !== boss && player.alive && player.faction !== boss.faction) {
    const px = player.x - boss.x;
    const py = player.y - boss.y;
    const distSq = px * px + py * py;
    const weapon = threatWeapon(player);
    const range = threatRange(weapon);
    if (distSq <= range * range && (!weapon || hasClearShot(player, boss.x, boss.y))) {
      threatCount++;
    }
    if (
      player.rank !== UnitRank.BOSS &&
      !weapon &&
      distSq <= soloRadiusSq &&
      distSq < bestWeakDistSq
    ) {
      bestWeakDistSq = distSq;
      bestWeakTarget = player;
    }
  }

  return { threatCount, supportCount, bestWeakTarget };
}

/** HP danger, threat-aware outnumbering, or an unarmored boss facing 2+ threats. */
export function computeBossDanger(boss) {
  const hpCritical =
    boss.maxHp > 0 && boss.hp / boss.maxHp <= AI_TACTICS.bossRetreatHpFraction;
  const { threatCount, supportCount, bestWeakTarget } = scanBossThreats(boss);
  const outnumbered =
    threatCount >= AI_TACTICS.bossRetreatMinEnemies && threatCount > supportCount;
  const lowArmor =
    (boss.armor || 0) <= 0 &&
    threatCount >= AI_TACTICS.bossLowArmorThreatCount &&
    threatCount > supportCount;
  return {
    danger: hpCritical || outnumbered || lowArmor,
    threatCount,
    supportCount,
    lowArmor,
    bestWeakTarget,
  };
}

/** Pick the nearest non-owned chunk in a 7x7 neighborhood, with a global fallback. */
export function choosePatrolChunk(u, uCx, uCy) {
  let targetChunk = null;
  let bestScore = Infinity;
  for (let cy = uCy - 3; cy <= uCy + 3; cy++) {
    for (let cx = uCx - 3; cx <= uCx + 3; cx++) {
      const c = state.world.getChunk(cx, cy);
      if (!c || c.faction === u.faction) continue;
      const d = Math.hypot((cx + 0.5) * CHUNK_PX - u.x, (cy + 0.5) * CHUNK_PX - u.y);
      const landmarkBias =
        c.landmark && c.faction === Faction.NEUTRAL ? CHUNK_PX * 0.75 : 0;
      const score = d - landmarkBias;
      if (score < bestScore) {
        bestScore = score;
        targetChunk = c;
      }
    }
  }
  if (!targetChunk) {
    // Global fallback: unowned landmarks first, then any non-owned block.
    for (const c of state.world.chunks.values()) {
      if (c.faction === Faction.NEUTRAL && c.landmark) {
        targetChunk = c;
        break;
      }
    }
  }
  if (!targetChunk) {
    for (const c of state.world.chunks.values()) {
      if (c.faction !== u.faction) {
        targetChunk = c;
        break;
      }
    }
  }
  return targetChunk;
}

/** Boss that needs gear but is not standing on an eligible shop chunk. */
function bossWantsShop(u) {
  return Boolean(u) && bossNeedsShop(u) && !isOnShopTurf(u);
}

/** Nearest owned Safehouse, Armory or Precinct for a boss that needs gear. */
export function chooseBossShopChunk(u) {
  if (!u || !state.world || !state.world.chunks) return null;
  let best = null;
  let bestDist = Infinity;
  for (const chunk of state.world.chunks.values()) {
    if (!isShopChunkForFaction(chunk, u.faction)) continue;
    const d = chunkCenterDistance(u, chunk);
    if (d < bestDist) {
      bestDist = d;
      best = chunk;
    }
  }
  return best;
}

/**
 * Boss regroup patrol when the escort is below `bossEscortMin`. A safe boss
 * missing a gun or armor prefers the nearest owned shop; otherwise join friendly
 * troops, then hold own turf. It never falls back to solo expansion.
 */
export function chooseBossPatrolChunk(u, uCx, uCy) {
  const record = state.factionTactics && state.factionTactics[u.faction];
  const needsArmory =
    record &&
    !record.bossInDanger &&
    (!u.pistolOwned || (u.armor || 0) <= 0);
  if (needsArmory) {
    const shop = chooseBossShopChunk(u);
    if (shop) return shop;
  }

  const { friends } = countBossRetreatUnits(u);
  let best = null;
  let bestDist = Infinity;
  for (const entry of friends.values()) {
    const chunk = state.world.getChunk(entry.cx, entry.cy);
    if (!chunk) continue;
    const d = chunkCenterDistance(u, chunk);
    if (d < bestDist) {
      bestDist = d;
      best = chunk;
    }
  }
  if (best) return best;

  let owned = null;
  let ownedDist = Infinity;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction !== u.faction) continue;
    const d = chunkCenterDistance(u, chunk);
    if (d < ownedDist) {
      ownedDist = d;
      owned = chunk;
    }
  }
  return owned;
}

/**
 * Police objective: the nearest block owned by the assigned raid target, then
 * the nearest any syndicate block. Neutral and police turf are ignored, so a
 * squad keeps moving after neutralizing one neighborhood.
 */
export function choosePolicePatrolChunk(u) {
  const targetFaction =
    u.policeTarget && state.factionAlive[u.policeTarget] ? u.policeTarget : null;
  let targetChunk = null;
  let bestTargetDist = Infinity;
  let fallbackChunk = null;
  let bestFallbackDist = Infinity;
  for (const c of state.world.chunks.values()) {
    if (
      !c ||
      c.faction === Faction.NEUTRAL ||
      c.faction === Faction.POLICE ||
      !state.factionAlive[c.faction]
    ) {
      continue;
    }
    const d = Math.hypot((c.cx + 0.5) * CHUNK_PX - u.x, (c.cy + 0.5) * CHUNK_PX - u.y);
    if (targetFaction && c.faction === targetFaction) {
      if (d < bestTargetDist) {
        bestTargetDist = d;
        targetChunk = c;
      }
    } else if (d < bestFallbackDist) {
      bestFallbackDist = d;
      fallbackChunk = c;
    }
  }
  if (targetChunk) return targetChunk;
  if (fallbackChunk) return fallbackChunk;

  // All syndicate turf is neutral: hunt any surviving enemy unit.
  const considerEnemy = (other) => {
    if (!other || other.alive === false || other.hp <= 0 || other.faction === Faction.POLICE) {
      return;
    }
    const chunk = state.world.getChunk(
      Math.floor(other.x / CHUNK_PX),
      Math.floor(other.y / CHUNK_PX)
    );
    if (!chunk) return;
    const d = Math.hypot((chunk.cx + 0.5) * CHUNK_PX - u.x, (chunk.cy + 0.5) * CHUNK_PX - u.y);
    if (d < bestFallbackDist) {
      bestFallbackDist = d;
      fallbackChunk = chunk;
    }
  };
  considerEnemy(state.player);
  for (let i = 0; i < state.npcs.length; i++) considerEnemy(state.npcs[i]);
  return fallbackChunk;
}

const CHUNK_NEIGHBOR_OFFSETS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function chunkCenterDistance(unit, chunk) {
  return Math.hypot(
    (chunk.cx + 0.5) * CHUNK_PX - unit.x,
    (chunk.cy + 0.5) * CHUNK_PX - unit.y
  );
}

function isOwnedBorderChunk(chunk, faction) {
  for (const [dx, dy] of CHUNK_NEIGHBOR_OFFSETS) {
    const neighbor = state.world.getChunk(chunk.cx + dx, chunk.cy + dy);
    if (neighbor && neighbor.faction !== faction) return true;
  }
  return false;
}

/**
 * Global Defend destination: threatened owned turf first, then the nearest owned
 * border block, then the nearest owned block. Never returns non-owned turf.
 */
export function chooseDefendChunk(u) {
  const record = state.factionTactics && state.factionTactics[u.faction];
  if (!record || !state.world || !state.world.chunks) return null;

  const threatened = record.threatenedChunks || [];
  if (threatened.length > 0) {
    let best = null;
    let bestDist = Infinity;
    for (const chunk of threatened) {
      if (chunk.faction !== u.faction) continue;
      const d = chunkCenterDistance(u, chunk);
      if (d < bestDist) {
        bestDist = d;
        best = chunk;
      }
    }
    if (best) return best;
  }

  let border = null;
  let borderDist = Infinity;
  let owned = null;
  let ownedDist = Infinity;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction !== u.faction) continue;
    const d = chunkCenterDistance(u, chunk);
    if (d < ownedDist) {
      ownedDist = d;
      owned = chunk;
    }
    if (isOwnedBorderChunk(chunk, u.faction) && d < borderDist) {
      borderDist = d;
      border = chunk;
    }
  }
  return border || owned;
}

/** Global stance applies to non-boss allies outside the boss aura. */
function usesDefendStance(u) {
  if (u.rank === UnitRank.BOSS || u.inBossAura) return false;
  const record = state.factionTactics && state.factionTactics[u.faction];
  return Boolean(record) && record.globalStance === GLOBAL_STANCE.DEFEND;
}

/**
 * Local Guard (or the Attack boss-danger collapse) for a non-boss ally inside
 * the boss aura. Returns null when neither applies.
 */
function getGuardState(u) {
  if (u.rank === UnitRank.BOSS) return null;
  const record = state.factionTactics && state.factionTactics[u.faction];
  if (!record || record.bossId === null) return null;

  const collapse = record.localOrder === LOCAL_ORDER.ATTACK && record.bossInDanger;
  if (record.localOrder !== LOCAL_ORDER.GUARD && !collapse) return null;

  const distanceToBoss = Math.hypot(u.x - record.bossX, u.y - record.bossY);
  if (!u.guardAssigned || distanceToBoss > TACTICS.guardRecallRadius) return null;

  let focus = record.localFocus;
  if (focus && focus.id !== record.localFocusId) focus = null;
  if (!focus && record.localFocusId !== null) focus = getUnitById(record.localFocusId);
  if (focus) {
    const valid =
      focus !== u &&
      focus.hp > 0 &&
      focus.alive !== false &&
      focus.faction !== u.faction &&
      Math.hypot(focus.x - record.bossX, focus.y - record.bossY) <= TACTICS.localFocusRadius;
    if (!valid) focus = null;
  }

  return { record, focus };
}

const GOLDEN_ANGLE = 2.399963229728653;
const TWO_PI = Math.PI * 2;

/** Deterministic 0..1 hash used to scatter stable guard slots. */
function guardHash(id, salt) {
  const x = Math.sin(id * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function assignGuardSlot(u) {
  if (!Number.isFinite(u.guardSlotAngle)) {
    const base = (u.id * GOLDEN_ANGLE) % TWO_PI;
    const jitter = (guardHash(u.id, 3) - 0.5) * 0.7;
    u.guardSlotAngle = (base + jitter + TWO_PI) % TWO_PI;
  }
  if (!Number.isFinite(u.guardSlotDistance)) {
    const isUnderboss = u.rank === UnitRank.UNDERBOSS;
    const min = isUnderboss
      ? TACTICS.guardUnderbossMinDistance
      : TACTICS.guardMeleeMinDistance;
    const max = isUnderboss
      ? TACTICS.guardUnderbossMaxDistance
      : TACTICS.guardMeleeMaxDistance;
    u.guardSlotDistance = min + guardHash(u.id, isUnderboss ? 2 : 1) * (max - min);
  }
}

function angularDistance(a, b) {
  const d = Math.abs(a - b) % TWO_PI;
  return d > Math.PI ? TWO_PI - d : d;
}

function findGuardPost(u, bossX, bossY, angle, distance) {
  const snapAt = (testAngle) => {
    const gx = bossX + Math.cos(testAngle) * distance;
    const gy = bossY + Math.sin(testAngle) * distance;
    const snapped = state.world.findNearestWalkablePoint(gx, gy, u.bodyRadius);
    if (!snapped) return null;
    return {
      point: snapped,
      dist: Math.hypot(snapped.x - bossX, snapped.y - bossY),
    };
  };

  const exact = snapAt(angle);
  if (exact && exact.dist >= distance * 0.6) return exact.point;

  let best = exact ? exact.point : null;
  let bestDist = exact ? exact.dist : -1;
  let bestDeviation = Infinity;

  // The slot may point into a wall or off the map. Search the walkable ring
  // for the closest direction that still preserves most of the intended range.
  const steps = 16;
  for (let i = 0; i < steps; i++) {
    const testAngle = (i / steps) * TWO_PI;
    const candidate = snapAt(testAngle);
    if (!candidate) continue;
    if (candidate.dist >= distance * 0.6) {
      const deviation = angularDistance(testAngle, angle);
      if (deviation < bestDeviation) {
        bestDeviation = deviation;
        best = candidate.point;
      }
    } else if (bestDeviation === Infinity && candidate.dist > bestDist) {
      bestDist = candidate.dist;
      best = candidate.point;
    }
  }
  return best;
}

function setGuardGoal(u, guard) {
  const { record } = guard;
  assignGuardSlot(u);

  // Rebuild the post only when the boss has actually moved far enough. Tiny
  // friendly pushes must not make the whole ring chase a jittering anchor.
  const revision = record.revision || 0;
  const bossMoved =
    !Number.isFinite(u.guardPostBossX) ||
    Math.hypot(record.bossX - u.guardPostBossX, record.bossY - u.guardPostBossY) >
      TACTICS.guardPostMoveThreshold;
  if (
    !Number.isFinite(u.guardPostX) ||
    (u.guardPostRevision !== revision && bossMoved)
  ) {
    const snapped = findGuardPost(
      u,
      record.bossX,
      record.bossY,
      u.guardSlotAngle,
      u.guardSlotDistance
    );
    const gx = record.bossX + Math.cos(u.guardSlotAngle) * u.guardSlotDistance;
    const gy = record.bossY + Math.sin(u.guardSlotAngle) * u.guardSlotDistance;
    u.guardPostX = snapped ? snapped.x : gx;
    u.guardPostY = snapped ? snapped.y : gy;
    u.guardPostRevision = revision;
    u.guardPostBossX = record.bossX;
    u.guardPostBossY = record.bossY;
  }

  const postX = u.guardPostX;
  const postY = u.guardPostY;
  const previousX = u.goalX;
  const previousY = u.goalY;
  const distToPost = Math.hypot(u.x - postX, u.y - postY);
  if (u.guardSettled && distToPost <= TACTICS.guardResumeRadius) {
    // Stay put inside the arrival deadband; only resume if genuinely displaced.
    u.goalX = u.x;
    u.goalY = u.y;
    u.path = null;
    u.pathTimer = 0;
    return;
  }
  if (distToPost <= TACTICS.guardIdleRadius) {
    // Already on station: stand still instead of micro-correcting.
    u.guardSettled = true;
    u.goalX = u.x;
    u.goalY = u.y;
    u.path = null;
    u.pathTimer = 0;
    return;
  }

  u.guardSettled = false;
  u.goalX = postX;
  u.goalY = postY;
  if (Math.hypot(postX - previousX, postY - previousY) > 24) {
    u.path = null;
    u.pathTimer = 0;
  }
}

/** Keep a chasing guard inside the recall radius around the boss. */
function clampGuardGoal(u, guard) {
  const { record } = guard;
  const dx = u.goalX - record.bossX;
  const dy = u.goalY - record.bossY;
  const dist = Math.hypot(dx, dy);
  if (dist <= TACTICS.guardRecallRadius || dist < 0.001) return;
  const gx = record.bossX + (dx / dist) * TACTICS.guardRecallRadius;
  const gy = record.bossY + (dy / dist) * TACTICS.guardRecallRadius;
  const snapped = state.world.findNearestWalkablePoint(gx, gy, u.bodyRadius);
  if (snapped) {
    u.goalX = snapped.x;
    u.goalY = snapped.y;
  }
}

/** Pick a point away from the threat, preferring own turf when possible. */
function chooseEscapePoint(u, enemy) {
  if (!state.world.findNearestWalkablePoint) return null;
  const away = Math.atan2(u.y - enemy.y, u.x - enemy.x);
  const distance = AI_TACTICS.bossRetreatDistance;
  let best = null;
  let bestScore = -Infinity;
  for (const offset of [0, 0.55, -0.55, 1.1, -1.1]) {
    const angle = away + offset;
    const gx = u.x + Math.cos(angle) * distance;
    const gy = u.y + Math.sin(angle) * distance;
    const snapped = state.world.findNearestWalkablePoint(gx, gy, u.bodyRadius);
    if (!snapped) continue;
    const travel = Math.hypot(snapped.x - u.x, snapped.y - u.y);
    if (travel < distance * 0.35) continue;
    let score = travel - Math.abs(offset) * 40;
    if (state.world.worldToTile && state.world.getChunk) {
      const tile = state.world.worldToTile(snapped.x, snapped.y);
      const chunk = state.world.getChunk(tile.cx, tile.cy);
      if (chunk && chunk.faction === u.faction) score += 80;
    }
    if (score > bestScore) {
      bestScore = score;
      best = { x: snapped.x, y: snapped.y };
    }
  }
  return best;
}

/** Pick a safe recovery destination: friendly troops, then owned turf/Armory. */
function chooseRecoveryPoint(u, enemy) {
  if (!state.world || !state.world.chunks || !state.world.worldToTile) return null;

  // Regroup only with friendly troops on chunks that currently hold no enemies.
  const { friends, enemies } = countBossRetreatUnits(u);
  const friendlyTargets = [];
  for (const entry of friends.values()) {
    const key = packChunkKey(entry.cx, entry.cy);
    if ((enemies.get(key)?.count || 0) > 0) continue;
    friendlyTargets.push({
      entry,
      dist: Math.hypot(
        (entry.cx + 0.5) * CHUNK_PX - u.x,
        (entry.cy + 0.5) * CHUNK_PX - u.y
      ),
    });
  }
  friendlyTargets.sort(
    (a, b) =>
      b.entry.count - a.entry.count ||
      a.dist - b.dist ||
      a.entry.cy - b.entry.cy ||
      a.entry.cx - b.entry.cx
  );
  for (const target of friendlyTargets) {
    const point = snapRetreatPoint(
      u,
      target.entry.sx / target.entry.count,
      target.entry.sy / target.entry.count,
      target.entry.cx,
      target.entry.cy
    );
    if (point) return limitRetreatLeg(u, point);
  }

  const tile = state.world.worldToTile(u.x, u.y);
  const current = state.world.getChunk(tile.cx, tile.cy);
  const currentSafe =
    current &&
    current.faction === u.faction &&
    !hasLivingEnemyOnChunk(current, u.faction);
  if (currentSafe && !enemy) return null;
  if (currentSafe && enemy) {
    const escape = chooseEscapePoint(u, enemy);
    if (escape) return escape;
  }

  let best = null;
  let bestScore = -Infinity;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction !== u.faction) continue;
    if (hasLivingEnemyOnChunk(chunk, u.faction)) continue;
    const dist = chunkCenterDistance(u, chunk);
    const armoryBonus =
      chunk.landmark === LandmarkType.ARMORY ? AI_TACTICS.bossRetreatDistance : 0;
    const score = -dist + armoryBonus;
    if (score > bestScore) {
      bestScore = score;
      best = chunk;
    }
  }
  if (best) {
    const point = state.world.findNearestWalkablePoint(
      (best.cx + 0.5) * CHUNK_PX,
      (best.cy + 0.5) * CHUNK_PX,
      u.bodyRadius
    );
    if (point) return limitRetreatLeg(u, point);
  }
  return enemy ? chooseEscapePoint(u, enemy) : null;
}

/** Per-chunk living counts around the boss: friends help, enemies are danger. */
function countBossRetreatUnits(u) {
  const friends = new Map();
  const enemies = new Map();
  const add = (unit) => {
    if (!unit || unit === u || unit.alive === false || !(unit.hp > 0)) return;
    const cx = Math.floor(unit.x / CHUNK_PX);
    const cy = Math.floor(unit.y / CHUNK_PX);
    const key = packChunkKey(cx, cy);
    const target = unit.faction === u.faction ? friends : enemies;
    let entry = target.get(key);
    if (!entry) {
      entry = { cx, cy, count: 0, sx: 0, sy: 0 };
      target.set(key, entry);
    }
    entry.count++;
    entry.sx += unit.x;
    entry.sy += unit.y;
  };
  for (let i = 0; i < state.npcs.length; i++) add(state.npcs[i]);
  add(state.player);
  return { friends, enemies };
}

function snapRetreatPoint(u, x, y, cx, cy) {
  if (!state.world.findNearestWalkablePoint) return null;
  const snapped = state.world.findNearestWalkablePoint(x, y, u.bodyRadius);
  if (snapped) return snapped;
  return state.world.findNearestWalkablePoint(
    (cx + 0.5) * CHUNK_PX,
    (cy + 0.5) * CHUNK_PX,
    u.bodyRadius
  );
}

/** Keep each retreat leg short; the chosen turf supplies the direction. */
function limitRetreatLeg(u, point) {
  if (!point) return null;
  const dx = point.x - u.x;
  const dy = point.y - u.y;
  const dist = Math.hypot(dx, dy);
  const max = AI_TACTICS.bossRetreatDistance;
  if (dist <= max || dist < 0.001) return point;
  const snapped = state.world.findNearestWalkablePoint(
    u.x + (dx / dist) * max,
    u.y + (dy / dist) * max,
    u.bodyRadius
  );
  return snapped || point;
}

/**
 * Boss retreat destination. Priority:
 * 1. the chunk with the most living friendly troops, so the boss can regroup;
 * 2. otherwise the nearby chunk with the fewest enemies, preferring a direction
 *    away from the current threat and friendly/neutral turf.
 */
function chooseRetreatPoint(u, enemy) {
  if (!enemy || !state.world.findNearestWalkablePoint) return null;
  const { friends, enemies } = countBossRetreatUnits(u);

  const friendlyTargets = [];
  for (const entry of friends.values()) {
    const chunk = state.world.getChunk(entry.cx, entry.cy);
    if (!chunk) continue;
    const key = packChunkKey(entry.cx, entry.cy);
    friendlyTargets.push({
      entry,
      enemies: enemies.get(key)?.count || 0,
      dist: Math.hypot(
        (entry.cx + 0.5) * CHUNK_PX - u.x,
        (entry.cy + 0.5) * CHUNK_PX - u.y
      ),
    });
  }
  friendlyTargets.sort(
    (a, b) =>
      b.entry.count - a.entry.count ||
      a.enemies - b.enemies ||
      a.dist - b.dist ||
      a.entry.cy - b.entry.cy ||
      a.entry.cx - b.entry.cx
  );
  for (const target of friendlyTargets) {
    const point = snapRetreatPoint(
      u,
      target.entry.sx / target.entry.count,
      target.entry.sy / target.entry.count,
      target.entry.cx,
      target.entry.cy
    );
    if (point) return limitRetreatLeg(u, point);
  }

  const uCx = Math.floor(u.x / CHUNK_PX);
  const uCy = Math.floor(u.y / CHUNK_PX);
  const awayX = u.x - enemy.x;
  const awayY = u.y - enemy.y;
  const awayLen = Math.hypot(awayX, awayY) || 1;
  const radius = AI_TACTICS.bossRetreatSearchChunks;
  const candidates = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const cx = uCx + dx;
      const cy = uCy + dy;
      const chunk = state.world.getChunk(cx, cy);
      if (!chunk) continue;
      const key = packChunkKey(cx, cy);
      const centerX = (cx + 0.5) * CHUNK_PX;
      const centerY = (cy + 0.5) * CHUNK_PX;
      const dist = Math.hypot(centerX - u.x, centerY - u.y);
      const awayDot =
        dist > 0 ? ((centerX - u.x) * awayX + (centerY - u.y) * awayY) / (dist * awayLen) : 0;
      const safe = chunk.faction === u.faction || chunk.faction === Faction.NEUTRAL;
      candidates.push({
        cx,
        cy,
        score:
          -(enemies.get(key)?.count || 0) * 1000 +
          awayDot * 100 -
          dist * 0.02 +
          (safe ? 20 : 0),
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.cy - b.cy || a.cx - b.cx);
  for (const candidate of candidates) {
    const point = state.world.findNearestWalkablePoint(
      (candidate.cx + 0.5) * CHUNK_PX,
      (candidate.cy + 0.5) * CHUNK_PX,
      u.bodyRadius
    );
    if (point) return limitRetreatLeg(u, point);
  }

  return chooseEscapePoint(u, enemy);
}

/** Pick the nearest enemy with a clear shot while the preferred target is blocked. */
function findClearSecondaryTarget(u, primaryEntity, range, uCx, uCy) {
  let best = null;
  let bestDist = Infinity;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const bucket = state.spatialBuckets.get(packChunkKey(uCx + dx, uCy + dy));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const other = bucket[i];
        if (
          !other ||
          other === u ||
          other === primaryEntity ||
          other.hp <= 0 ||
          other.faction === u.faction
        ) {
          continue;
        }
        const dist = Math.hypot(other.x - u.x, other.y - u.y);
        if (dist > range || dist >= bestDist) continue;
        if (!hasClearShot(u, other.x, other.y)) continue;
        if (hasFriendlyInShotPath(u, other.x, other.y)) continue;
        best = other;
        bestDist = dist;
      }
    }
  }

  const player = state.player;
  if (
    player &&
    player !== u &&
    player !== primaryEntity &&
    player.alive &&
    player.faction !== u.faction
  ) {
    const dist = Math.hypot(player.x - u.x, player.y - u.y);
    if (
      dist <= range &&
      dist < bestDist &&
      hasClearShot(u, player.x, player.y) &&
      !hasFriendlyInShotPath(u, player.x, player.y)
    ) {
      best = player;
    }
  }

  return best;
}

/** Pick a lateral point that leaves the current firing line. */
function chooseFlankPoint(u, enemy) {
  if (!state.world.findNearestWalkablePoint) return null;
  const forward = Math.atan2(enemy.y - u.y, enemy.x - u.x);
  const preferred = u.flankSide || (u.id % 2 === 0 ? 1 : -1);
  const radius = AI_TACTICS.flankDistance;
  for (const side of [preferred, -preferred]) {
    const angle = forward + side * (Math.PI / 2);
    const gx = u.x + Math.cos(angle) * radius;
    const gy = u.y + Math.sin(angle) * radius;
    const snapped = state.world.findNearestWalkablePoint(gx, gy, u.bodyRadius);
    if (!snapped) continue;
    if (Math.hypot(snapped.x - u.x, snapped.y - u.y) < radius * 0.45) continue;
    return { x: snapped.x, y: snapped.y, side };
  }
  // Both sides blocked: back off to break the line and re-open a route.
  const angle = forward + Math.PI;
  const gx = u.x + Math.cos(angle) * radius * 0.8;
  const gy = u.y + Math.sin(angle) * radius * 0.8;
  const snapped = state.world.findNearestWalkablePoint(gx, gy, u.bodyRadius);
  if (snapped && Math.hypot(snapped.x - u.x, snapped.y - u.y) > radius * 0.4) {
    return { x: snapped.x, y: snapped.y, side: 0 };
  }
  return null;
}

/** Pick a point away from a too-close enemy so a ranged unit can keep firing. */
function chooseBackoffPoint(u, enemy, distance) {
  if (!state.world.findNearestWalkablePoint) return null;
  const away = Math.atan2(u.y - enemy.y, u.x - enemy.x);
  for (const offset of [0, 0.5, -0.5, 1.0, -1.0]) {
    const angle = away + offset;
    const gx = u.x + Math.cos(angle) * distance;
    const gy = u.y + Math.sin(angle) * distance;
    const snapped = state.world.findNearestWalkablePoint(gx, gy, u.bodyRadius);
    if (!snapped) continue;
    if (Math.hypot(snapped.x - u.x, snapped.y - u.y) < distance * 0.4) continue;
    return snapped;
  }
  return null;
}

/** Nearest police unit directly ahead inside this unit's firing lane. */
function findPoliceInFiringLane(u, targetX, targetY) {
  if (!state.spatialBuckets) return null;
  const dx = targetX - u.x;
  const dy = targetY - u.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return null;
  const fx = dx / dist;
  const fy = dy / dist;
  const uCx = Math.floor(u.x / CHUNK_PX);
  const uCy = Math.floor(u.y / CHUNK_PX);
  let best = null;
  let bestAlong = Infinity;
  for (let cy = uCy - 1; cy <= uCy + 1; cy++) {
    for (let cx = uCx - 1; cx <= uCx + 1; cx++) {
      const bucket = state.spatialBuckets.get(packChunkKey(cx, cy));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const other = bucket[i];
        if (
          !other ||
          other === u ||
          other.faction !== Faction.POLICE ||
          other.alive === false ||
          other.hp <= 0
        ) {
          continue;
        }
        const rx = other.x - u.x;
        const ry = other.y - u.y;
        const along = rx * fx + ry * fy;
        if (
          along <= 8 ||
          along >= dist - 8 ||
          along > AI_TACTICS.policeStackRadius
        ) {
          continue;
        }
        const lateral = Math.abs(ry * fx - rx * fy);
        if (lateral > AI_TACTICS.policeStackLane) continue;
        if (along < bestAlong) {
          bestAlong = along;
          best = other;
        }
      }
    }
  }
  return best;
}

/** Stable lateral goal that clears a police ally out of the firing line. */
function choosePoliceLanePoint(u, target) {
  if (!state.world.findNearestWalkablePoint) return null;
  const ahead = findPoliceInFiringLane(u, target.x, target.y);
  if (!ahead) return null;
  const dx = target.x - u.x;
  const dy = target.y - u.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return null;
  const fx = dx / dist;
  const fy = dy / dist;
  const px = -fy;
  const py = fx;
  const aheadLateral = (ahead.x - u.x) * px + (ahead.y - u.y) * py;
  const side =
    Math.abs(aheadLateral) < 2
      ? u.id % 2 === 0
        ? 1
        : -1
      : aheadLateral > 0
        ? -1
        : 1;
  const step = AI_TACTICS.policeStackStep;
  const gx = u.x + fx * step * 0.45 + px * side * step;
  const gy = u.y + fy * step * 0.45 + py * side * step;
  const snapped = state.world.findNearestWalkablePoint(gx, gy, u.bodyRadius);
  return snapped ? { x: snapped.x, y: snapped.y } : null;
}

/**
 * Cached perception pass. The expensive 3x3 bucket scan runs at ~10 Hz, while
 * the target position, distance and liveness are refreshed every step so
 * movement and attacks stay responsive.
 */
function getAiScan(u, dt) {
  const uCx = Math.floor(u.x / CHUNK_PX);
  const uCy = Math.floor(u.y / CHUNK_PX);
  u.scanTimer = Math.max(0, (u.scanTimer || 0) - dt);

  let cache = u.scanCache;
  let needsRefresh = !cache || u.scanTimer <= 0;
  if (cache && cache.nearestEnemy) {
    const entity = cache.nearestEnemy.entity;
    if (!entity || entity.hp <= 0 || entity.alive === false) needsRefresh = true;
  }

  if (needsRefresh) {
    const scan = scanNearby(u, u.rank === UnitRank.BOSS);
    cache = u.scanCache = {
      nearestEnemy: scan.nearestEnemy,
      nearbyEnemyCount: scan.nearbyEnemyCount,
      nearbyAllyCount: scan.nearbyAllyCount,
      nearbyCloseAllyCount: scan.nearbyCloseAllyCount,
    };
    u.scanTimer = AI_TACTICS.scanInterval;
  }

  let nearestEnemy = null;
  let nearestEnemyDist = Infinity;
  if (cache.nearestEnemy) {
    const entity = cache.nearestEnemy.entity;
    if (entity && entity.hp > 0 && entity.alive !== false) {
      nearestEnemy = {
        ...cache.nearestEnemy,
        x: entity.x,
        y: entity.y,
      };
      nearestEnemyDist = Math.hypot(entity.x - u.x, entity.y - u.y);
    }
  }

  return {
    uCx,
    uCy,
    nearestEnemy,
    nearestEnemyDist,
    nearbyEnemyCount: cache.nearbyEnemyCount,
    nearbyAllyCount: cache.nearbyAllyCount,
    nearbyCloseAllyCount: cache.nearbyCloseAllyCount,
  };
}

/** Count living units around a candidate landing point for the AI throw check. */
function molotovCluster(attacker, target) {
  let enemies = 0;
  let allies = 0;
  const consider = (unit) => {
    if (!unit || unit === attacker) return;
    if (unit.alive === false || (unit.hp ?? 1) <= 0) return;
    const dx = unit.x - target.x;
    const dy = unit.y - target.y;
    if (dx * dx + dy * dy > MOLOTOV.ai.clusterRadius * MOLOTOV.ai.clusterRadius) return;
    if (unit.faction === attacker.faction) allies++;
    else enemies++;
  };
  if (state.player && state.player.alive) consider(state.player);
  for (let i = 0; i < state.npcs.length; i++) consider(state.npcs[i]);
  return { enemies, allies };
}

/**
 * Boss molotov: switch to the bottle, throw at a cluster, switch back to the gun.
 * Aborts when a friendly would stand in the blast, when the boss is recovering or
 * retreating, or when the target is outside the useful throw band.
 */
function tryBossMolotov(attacker, target) {
  if (!target || attacker.rank !== UnitRank.BOSS) return false;
  if (!attacker.molotovOwned || (attacker.bottles || 0) <= 0) return false;
  if ((attacker.molotovCooldown || 0) > 0) return false;
  if (attacker.bossRecovering || (attacker.retreatTimer || 0) > 0) return false;
  const dist = Math.hypot(target.x - attacker.x, target.y - attacker.y);
  if (dist < MOLOTOV.ai.minRange || dist > MOLOTOV.ai.maxRange) return false;
  const impact = traceMolotovImpact(attacker, target.x, target.y);
  if (impact.water) return false;
  const impactDist = Math.hypot(impact.x - attacker.x, impact.y - attacker.y);
  if (impactDist < MOLOTOV.ai.minRange * 0.75) return false;
  const cluster = molotovCluster(attacker, impact);
  if (cluster.enemies < MOLOTOV.ai.minCluster || cluster.allies > 0) return false;

  const previous = attacker.weapon;
  if (!switchBossWeapon(attacker, 'molotov')) return false;
  const thrown = throwMolotov(attacker, target.x, target.y);
  const fallback = attacker.mp9Owned ? 'mp9' : attacker.pistolOwned ? 'pistol' : 'knife';
  switchBossWeapon(attacker, previous && previous !== 'molotov' ? previous : fallback);
  return thrown;
}

/** One AI step for a non-remote, non-player unit. */
export function updateNpcAi(u, dt) {
  // The tutorial freezes autonomous NPC behaviour so scripted targets stay put.
  if (state.tutorialMode) return;
  u.aiTimer -= dt;
  u.pathTimer -= dt;
  u.retreatTimer = Math.max(0, (u.retreatTimer || 0) - dt);
  u.flankTimer = Math.max(0, (u.flankTimer || 0) - dt);
  u.backoffTimer = Math.max(0, (u.backoffTimer || 0) - dt);
  u.shopTimer = Math.max(0, (u.shopTimer || 0) - dt);
  u.safehouseTimer = Math.max(0, (u.safehouseTimer || 0) - dt);
  u.fireEscapeTimer = Math.max(0, (u.fireEscapeTimer || 0) - dt);

  if (u.rank === UnitRank.BOSS && !u.humanPeerId && u.shopTimer <= 0) {
    u.shopTimer = 1;
    if (!u.pistolOwned) {
      // First gun always comes before armor.
      tryBuyNpcBossEquipment(u);
    } else {
      const threatened = Boolean(u.bossDanger) || (u.bossThreatCount || 0) > 0;
      const armorBought = threatened
        ? tryBuyNpcBossArmor(
            u,
            u.bossThreatCount || 0,
            u.bossSupportCount || 0
          )
        : false;
      if (!armorBought) tryBuyNpcBossEquipment(u);
    }
    if (u.safehouseTimer <= 0) {
      u.safehouseTimer = 2;
      maybePlanAiSafehouse(u);
    }
    u.bossShopping = bossWantsShop(u);
  }

  const scan = getAiScan(u, dt);
  const { uCx, uCy, nearbyEnemyCount, nearbyAllyCount, nearbyCloseAllyCount } = scan;
  let nearestEnemy = scan.nearestEnemy;
  let nearestEnemyDist = scan.nearestEnemyDist;

  if (u.rank === UnitRank.BOSS) {
    tryBuyNpcBossArmor(u, nearbyEnemyCount, nearbyAllyCount);
  }

  // Only bosses, underbosses, cops and special forces carry a gun; the rest are knife-only.
  const isRangedShooter =
    u.rank === UnitRank.BOSS ||
    u.rank === UnitRank.UNDERBOSS ||
    u.rank === UnitRank.COP ||
    u.rank === UnitRank.SPECIAL_FORCE;
  const rangedWeapon = isRangedShooter ? getWeaponStats(u) : null;
  if (rangedWeapon && !isActiveWeaponReloading(u) && (u.ammo ?? 0) <= 0) {
    startReload(u);
  }
  const aggroRange = isRangedShooter && rangedWeapon
    ? (rangedWeapon.range + AI_TACTICS.rangedAggroBuffer) *
      rangedAggroMultiplier(isDayHour(state.gameHour), isRaining(state.weather))
    : AI_TACTICS.meleeAggroRange;
  const melee = SLASH.aiMeleeByRank[u.rank] || SLASH.aiMelee;

  let bossInDanger = false;
  if (u.rank === UnitRank.BOSS) {
    const hpRatio = u.maxHp > 0 ? u.hp / u.maxHp : 0;
    if (!u.bossRecovering && hpRatio <= AI_TACTICS.bossRecoverHpFraction) {
      u.bossRecovering = true;
    } else if (u.bossRecovering && hpRatio >= AI_TACTICS.bossRecoverExitHpFraction) {
      u.bossRecovering = false;
    }
    u.bossDangerTimer = Math.max(0, (u.bossDangerTimer || 0) - dt);
    if (u.bossDangerTimer <= 0) {
      u.bossDangerTimer = AI_TACTICS.bossDangerInterval;
      const danger = computeBossDanger(u);
      u.bossDanger = danger.danger;
      u.bossThreatCount = danger.threatCount;
      u.bossSupportCount = danger.supportCount;
      u.bossLowArmorDanger = danger.lowArmor;
      u.bossBestWeakTarget = danger.bestWeakTarget;
    }
    bossInDanger = Boolean(u.bossDanger && nearestEnemy);
  }

  let retreating = u.rank === UnitRank.BOSS && u.retreatTimer > 0;
  const recovering = u.rank === UnitRank.BOSS && Boolean(u.bossRecovering);
  if (!retreating && (bossInDanger || recovering)) {
    const threat = nearestEnemy ? nearestEnemy.entity : null;
    const point = recovering
      ? chooseRecoveryPoint(u, threat)
      : chooseRetreatPoint(u, threat);
    if (point) {
      u.retreatX = point.x;
      u.retreatY = point.y;
      u.retreatTimer = AI_TACTICS.bossRetreatDuration;
      u.flankTimer = 0;
      u.path = null;
      u.pathTimer = 0;
      retreating = true;
    }
  }

  const guard = getGuardState(u);
  if (guard) {
    const threat = nearestEnemy;
    const threatDist = nearestEnemyDist;
    const focusDist = guard.focus
      ? Math.hypot(guard.focus.x - u.x, guard.focus.y - u.y)
      : Infinity;
    const selfDefenseRadius = isRangedShooter ? 180 : melee.reach + 30;
    let chosen = null;
    let chosenDist = Infinity;

    // Immediate self-defense always wins over the shared focus.
    if (threat && threatDist <= selfDefenseRadius) {
      chosen = threat;
      chosenDist = threatDist;
    } else if (guard.focus && focusDist <= aggroRange) {
      chosen = {
        isPlayer: guard.focus === state.player,
        entity: guard.focus,
        x: guard.focus.x,
        y: guard.focus.y,
      };
      chosenDist = focusDist;
    } else if (threat && threatDist <= aggroRange) {
      chosen = threat;
      chosenDist = threatDist;
    }

    nearestEnemy = chosen;
    nearestEnemyDist = chosenDist;
  }

  // Unsupported bosses do not chase beyond defensive range and prefer a weak
  // non-boss target over an enemy boss/ranged squad. Danger/retreat is handled
  // earlier and is exempt. A target the boss can still hit is held and shot
  // instead of being dropped, so a lone boss never ignores incoming fire.
  let bossDefensiveHold = false;
  if (u.rank === UnitRank.BOSS && !bossInDanger && nearestEnemy) {
    const unsupported =
      nearbyAllyCount < TACTICS.bossEscortMin ||
      (u.bossThreatCount || 0) > (u.bossSupportCount || 0);
    if (unsupported) {
      const targetEntity = nearestEnemy.entity;
      const dangerous = Boolean(
        targetEntity &&
          (targetEntity.rank === UnitRank.BOSS || threatWeapon(targetEntity))
      );
      const weak = u.bossBestWeakTarget;
      let weakDist = Infinity;
      if (weak && weak.hp > 0 && weak.alive !== false) {
        weakDist = Math.hypot(weak.x - u.x, weak.y - u.y);
      }
      const weakValid = weakDist <= AI_TACTICS.bossSoloEngageRadius;
      if (
        weakValid &&
        (dangerous || nearestEnemyDist > AI_TACTICS.bossSoloEngageRadius)
      ) {
        nearestEnemy = {
          isPlayer: weak === state.player,
          entity: weak,
          x: weak.x,
          y: weak.y,
        };
        nearestEnemyDist = weakDist;
      } else if (
        nearestEnemyDist > AI_TACTICS.bossSoloEngageRadius &&
        bossKeepsDefensiveTarget(u, nearestEnemyDist, rangedWeapon)
      ) {
        bossDefensiveHold = true;
      } else if (nearestEnemyDist > AI_TACTICS.bossSoloEngageRadius) {
        nearestEnemy = null;
        nearestEnemyDist = Infinity;
      }
    }
  }

  const canFireNow =
    isRangedShooter &&
    Boolean(rangedWeapon) &&
    (u.ammo ?? 0) > 0 &&
    !isActiveWeaponReloading(u);
  // A boss with a gun is "dry" when the magazine is empty or reloading. Knife-only
  // bosses are not dry: the blade is always ready.
  const weaponDry =
    Boolean(rangedWeapon) && ((u.ammo ?? 0) <= 0 || isActiveWeaponReloading(u));
  let retreatCanShoot = false;

  if (guard && (!nearestEnemy || nearestEnemyDist > aggroRange)) {
    setGuardGoal(u, guard);
  } else if (retreating) {
    u.goalX = u.retreatX;
    u.goalY = u.retreatY;
    u.backoffTimer = 0;
    // Falling back still fights: keep shooting while loaded. A dry retreat
    // turns away for full run speed instead of stopping to knife.
    if (
      nearestEnemy &&
      canFireNow &&
      rangedWeapon &&
      nearestEnemyDist <= rangedWeapon.range
    ) {
      const clear = hasClearShot(u, nearestEnemy.x, nearestEnemy.y);
      const friendBlocked = clear && hasFriendlyInShotPath(u, nearestEnemy.x, nearestEnemy.y);
      retreatCanShoot = clear && !friendBlocked;
      if (retreatCanShoot && u.attackCooldown <= 0) {
        performBossPistolShot(u, false, nearestEnemy.x, nearestEnemy.y);
      }
    }
  } else if (nearestEnemy && nearestEnemyDist <= aggroRange) {
    if (u.rank === UnitRank.BOSS && !retreating) {
      tryBossMolotov(u, nearestEnemy);
    }
    const bossHasRanged = hasUsableRangedWeapon(u, rangedWeapon);
    const bossMeleeAllowed =
      u.rank !== UnitRank.BOSS ||
      (!u.bossRecovering && !bossHasRanged);
    const bossWantsMelee =
      u.rank === UnitRank.BOSS &&
      bossMeleeAllowed &&
      !bossInDanger &&
      nearestEnemyDist <= AI_TACTICS.bossMeleeCommitDistance;
    const spacing = isRangedShooter ? getRangedSpacing(u, rangedWeapon) : null;
    const canSpacing =
      Boolean(spacing) &&
      !bossWantsMelee &&
      hasUsableRangedWeapon(u, rangedWeapon);
    // One LOS trace per ranged unit/target per step, reused by spacing,
    // knife fallback and firing.
    const clearShot =
      isRangedShooter && rangedWeapon
        ? hasClearShot(u, nearestEnemy.x, nearestEnemy.y)
        : false;
    const lineClear = canSpacing && clearShot;
    const tooClose = lineClear && nearestEnemyDist < spacing.min;
    const inBand =
      lineClear &&
      nearestEnemyDist >= spacing.min &&
      nearestEnemyDist <= spacing.max;
    if (!tooClose) u.backoffTimer = 0;
    if (bossWantsMelee) u.flankTimer = 0;
    if (tooClose && u.backoffTimer <= 0) {
      const point = chooseBackoffPoint(u, nearestEnemy, spacing.step);
      if (point) {
        u.backoffX = point.x;
        u.backoffY = point.y;
        u.backoffTimer = AI_TACTICS.rangedBackoffDuration;
      }
    }
    const backingOff = tooClose && u.backoffTimer > 0;
    const flanking = u.flankTimer > 0;

    if (backingOff) {
      u.goalX = u.backoffX;
      u.goalY = u.backoffY;
    } else if (inBand) {
      // Hold the preferred firing band; sidestep only when a flank is queued.
      if (flanking) {
        u.goalX = u.flankX;
        u.goalY = u.flankY;
      } else {
        u.goalX = u.x;
        u.goalY = u.y;
        u.path = null;
        u.pathTimer = 0;
      }
    } else if (
      u.faction === Faction.POLICE &&
      spacing &&
      lineClear &&
      !flanking &&
      nearestEnemyDist > spacing.max
    ) {
      // Advance only to the edge of the band; police do not charge the target.
      const dirX = (nearestEnemy.x - u.x) / nearestEnemyDist;
      const dirY = (nearestEnemy.y - u.y) / nearestEnemyDist;
      u.goalX = nearestEnemy.x - dirX * spacing.max;
      u.goalY = nearestEnemy.y - dirY * spacing.max;
    } else if (bossDefensiveHold && clearShot && !flanking && !backingOff) {
      // Self-defense without chasing: hold this position and keep firing.
      u.goalX = u.x;
      u.goalY = u.y;
      u.path = null;
      u.pathTimer = 0;
    } else {
      // Too far, out of ammo, or no line of sight: move to fix the engagement.
      u.goalX = flanking ? u.flankX : nearestEnemy.x;
      u.goalY = flanking ? u.flankY : nearestEnemy.y;
    }
    if (bossWantsMelee) {
      u.backoffTimer = 0;
      u.goalX = nearestEnemy.x;
      u.goalY = nearestEnemy.y;
    }

    // Police squad lane: step out from behind a cop already in the firing line
    // instead of queueing up single-file.
    if (u.faction === Faction.POLICE && !backingOff && !flanking) {
      const lanePoint = choosePoliceLanePoint(u, nearestEnemy);
      if (lanePoint) {
        u.goalX = lanePoint.x;
        u.goalY = lanePoint.y;
        u.path = null;
        u.pathTimer = 0;
      }
    }

    // Ranged units keep the gun. The Boss only draws the blade when its gun is
    // unusable (dry, no reserve, recovering) or a point-blank shot is blocked.
    const bossPointBlankKnife =
      u.rank === UnitRank.BOSS &&
      isRangedShooter &&
      nearestEnemyDist <= melee.reach &&
      (!canFireNow || !clearShot);
    const canMelee =
      !isRangedShooter ||
      (u.rank === UnitRank.BOSS && (bossMeleeAllowed || bossPointBlankKnife));
    if (
      nearestEnemyDist <= melee.reach &&
      u.faction !== Faction.POLICE &&
      canMelee
    ) {
      // Knives have no friendly-fire restriction: always take the free hit.
      u.flankTimer = 0;
      u.backoffTimer = 0;
      u.goalX = nearestEnemy.x;
      u.goalY = nearestEnemy.y;
      u.facing = Math.atan2(nearestEnemy.y - u.y, nearestEnemy.x - u.x);
      if (u.rank === UnitRank.BOSS) {
        performBossKnifeSlash(u);
      } else if (u.attackCooldown <= 0) {
        performSlash(u, {
          profile: melee,
          targets: [nearestEnemy.entity],
          playerDamageColor: FACTION_META[u.faction].accent,
        });
      }
    } else if (
      isRangedShooter &&
      rangedWeapon &&
      nearestEnemyDist <= rangedWeapon.range &&
      u.attackCooldown <= 0 &&
      (u.ammo ?? 1) > 0 &&
      !isActiveWeaponReloading(u)
    ) {
      const clear = clearShot;
      const friendBlocked = clear && hasFriendlyInShotPath(u, nearestEnemy.x, nearestEnemy.y);
      if (clear && !friendBlocked) {
        performBossPistolShot(u, false, nearestEnemy.x, nearestEnemy.y);
      } else {
        // Any boss (not just a guard) may answer an ally-blocked line with a
        // clear secondary target instead of standing still.
        if (u.rank === UnitRank.BOSS || guard) {
          const alternate = findClearSecondaryTarget(
            u,
            nearestEnemy.entity,
            rangedWeapon.range,
            uCx,
            uCy
          );
          if (alternate) performBossPistolShot(u, false, alternate.x, alternate.y);
        }
        if (friendBlocked && !flanking && !backingOff) {
          const point = chooseFlankPoint(u, nearestEnemy);
          if (point) {
            u.flankX = point.x;
            u.flankY = point.y;
            u.flankTimer = AI_TACTICS.flankDuration;
            u.flankSide = point.side === 0 ? 1 : -point.side;
            u.goalX = point.x;
            u.goalY = point.y;
            u.path = null;
            u.pathTimer = 0;
          }
        }
      }
    }
    if (guard) clampGuardGoal(u, guard);
  } else if (guard) {
    setGuardGoal(u, guard);
  } else if (u.rank === UnitRank.BOSS && u.bossRecovering) {
    // Low health, but already out of the fight: hold and regenerate.
    u.goalX = u.x;
    u.goalY = u.y;
    u.path = null;
    u.pathTimer = 0;
  } else if (u.safehouseTarget) {
    const target = u.safehouseTarget;
    const targetChunk = state.world.getChunk(target.cx, target.cy);
    const targetInvalid =
      !targetChunk ||
      targetChunk.faction !== u.faction ||
      targetChunk.safehouse ||
      targetChunk.captureProgress > 0;
    if (targetInvalid) {
      u.safehouseTarget = null;
      u.aiTimer = 0;
    } else {
      if (u.goalX !== target.x || u.goalY !== target.y) {
        u.goalX = target.x;
        u.goalY = target.y;
        u.path = null;
        u.pathTimer = 0;
      }
      const tile = state.world.worldToTile(u.x, u.y);
      if (tile.cx === target.cx && tile.cy === target.cy) {
        tryStartSafehouseForBoss(u.faction);
        u.safehouseTarget = null;
        u.aiTimer = 0;
      }
    }
  } else if (u.aiTimer <= 0) {
    u.aiTimer = 1.6 + Math.random() * 1.8;
    const defending = usesDefendStance(u);
    const bossShopping = u.rank === UnitRank.BOSS && !bossInDanger && bossWantsShop(u);
    if (u.rank === UnitRank.BOSS) u.bossShopping = bossShopping;
    const shopChunk = bossShopping ? chooseBossShopChunk(u) : null;
    let targetChunk = null;
    if (u.faction === Faction.POLICE) {
      targetChunk = choosePolicePatrolChunk(u);
    } else if (shopChunk) {
      targetChunk = shopChunk;
    } else if (u.rank === UnitRank.BOSS && nearbyAllyCount < TACTICS.bossEscortMin) {
      targetChunk = chooseBossPatrolChunk(u, uCx, uCy);
    } else if (defending) {
      targetChunk = chooseDefendChunk(u);
    } else {
      targetChunk = choosePatrolChunk(u, uCx, uCy);
    }
    if (targetChunk) {
      const gx =
        targetChunk.cx * CHUNK_PX +
        (1 + Math.floor(Math.random() * (CHUNK_SIZE - 2)) + 0.5) * TILE_SIZE;
      const gy =
        targetChunk.cy * CHUNK_PX +
        (1 + Math.floor(Math.random() * (CHUNK_SIZE - 2)) + 0.5) * TILE_SIZE;
      const snapped = state.world.findNearestWalkablePoint(gx, gy, u.bodyRadius);
      if (snapped) {
        u.goalX = snapped.x;
        u.goalY = snapped.y;
      }
    } else if (
      u.rank === UnitRank.BOSS &&
      nearbyAllyCount < TACTICS.bossEscortMin
    ) {
      // No friendly staging turf or Armory: hold until the escort catches up.
      u.goalX = u.x;
      u.goalY = u.y;
      u.path = null;
      u.pathTimer = 0;
    } else if (defending) {
      // No owned turf to defend: hold position instead of marching to old turf.
      u.goalX = u.x;
      u.goalY = u.y;
    }
  }

  // Boss cohesion: do not outrun the close escort while expanding. Combat,
  // danger and recovery are exempt so survival behavior stays unchanged.
  let bossCohesionHold = false;
  if (
    u.rank === UnitRank.BOSS &&
    !retreating &&
    !recovering &&
    !bossInDanger &&
    !u.bossShopping &&
    (!nearestEnemy || nearestEnemyDist > aggroRange) &&
    nearbyAllyCount >= TACTICS.bossEscortMin
  ) {
    if (u.bossCohesionHold) {
      if (nearbyCloseAllyCount >= TACTICS.bossCohesionResumeMin) {
        u.bossCohesionHold = false;
      }
    } else if (nearbyCloseAllyCount < TACTICS.bossCohesionMin) {
      u.bossCohesionHold = true;
    }
    bossCohesionHold = Boolean(u.bossCohesionHold);
  } else {
    u.bossCohesionHold = false;
  }

  // Fire overrides every other goal: step out of the puddle instead of cooking.
  if (isUnitInFire(u)) {
    if (!u.fireEscapePoint || u.fireEscapeTimer <= 0) {
      u.fireEscapePoint = findFireEscapePoint(u);
      u.fireEscapeTimer = 0.4;
    }
    if (u.fireEscapePoint) {
      u.goalX = u.fireEscapePoint.x;
      u.goalY = u.fireEscapePoint.y;
      u.path = null;
      u.pathTimer = 0;
      bossCohesionHold = false;
    }
  } else {
    u.fireEscapePoint = null;
    u.fireEscapeTimer = 0;
  }

  // Steering / A* movement
  const distToGoal = Math.hypot(u.goalX - u.x, u.goalY - u.y);
  let moveX = 0;
  let moveY = 0;
  let desiredFacing = null;
  let faceTarget = false;
  let targetAlive = false;
  if (distToGoal > 28 && !bossCohesionHold) {
    const pathMissing = !u.path || u.path.length === 0;
    const goalMoved =
      !Number.isFinite(u.pathGoalX) ||
      !Number.isFinite(u.pathGoalY) ||
      Math.hypot(u.goalX - u.pathGoalX, u.goalY - u.pathGoalY) > 48;
    const needsPath = u.pathTimer <= 0 && (pathMissing || goalMoved);
    if (needsPath && perf.enabled) perf.inc('aiPathRequests');
    if (needsPath && state.astarBudgetThisFrame < MAX_ASTAR_PER_FRAME) {
      state.astarBudgetThisFrame++;
      u.pathTimer = 0.85 + Math.random() * 0.45;
      u.pathGoalX = u.goalX;
      u.pathGoalY = u.goalY;
      u.path = computeTilePath(state.world, u.x, u.y, u.goalX, u.goalY, 160);
    } else if (needsPath) {
      // Stagger retries when the per-frame A* budget is full.
      u.pathTimer = 0.06 + Math.random() * 0.06;
      if (perf.enabled) perf.inc('aiPathBudgetSkipped');
    }

    let steerX = u.goalX;
    let steerY = u.goalY;
    if (u.path && u.path.length > 0) {
      steerX = u.path[0].x;
      steerY = u.path[0].y;
      if (Math.hypot(steerX - u.x, steerY - u.y) < 18) {
        u.path.shift();
        if (u.path.length > 0) {
          steerX = u.path[0].x;
          steerY = u.path[0].y;
        }
      }
    }

    const angle = Math.atan2(steerY - u.y, steerX - u.x);
    const target = nearestEnemy && nearestEnemy.entity;
    targetAlive = Boolean(target && target.hp > 0 && target.alive !== false);
    // While escaping, only face the enemy if we can still fight it (knife reach
    // or a loaded gun in range). Otherwise face the escape path so the run is
    // forward speed instead of the 75% backward/off-axis speed.
    const targetInMelee =
      targetAlive &&
      nearestEnemyDist <= melee.reach &&
      (!retreating || !weaponDry);
    const targetInGunRange =
      targetAlive &&
      canFireNow &&
      rangedWeapon &&
      nearestEnemyDist > melee.reach &&
      nearestEnemyDist <= rangedWeapon.range &&
      (!retreating || retreatCanShoot);
    faceTarget = Boolean(targetAlive && (!retreating || targetInMelee || targetInGunRange));
    desiredFacing = faceTarget
      ? Math.atan2(target.y - u.y, target.x - u.x)
      : angle;
    moveX = Math.cos(angle);
    moveY = Math.sin(angle);
  }

  moveUnit(
    u,
    {
      mx: moveX,
      my: moveY,
      sprint: retreating,
      ignorePlayer: false,
      ignoreNpcId: u.id,
      dodge: true,
      dodgeDir: u.dodgeDir,
    },
    dt
  );

  // Heading only follows real movement or a live target. A blocked/still unit
  // must not spin because its intended path recomputed. Movement direction snaps
  // (so hit-and-run stays responsive); target turns are rate-limited.
  if (desiredFacing !== null) {
    if (u.isMoving && !(targetAlive && faceTarget)) {
      u.facing = desiredFacing;
    } else if (u.isMoving || (targetAlive && faceTarget)) {
      u.facing = turnTowards(u.facing, desiredFacing, TACTICS.aiTurnRate * dt);
    }
  }

  // Territory capture by NPCs
  if (!retreating) {
    const uTile = state.world.worldToTile(u.x, u.y);
    const uChunk = state.world.getChunk(uTile.cx, uTile.cy);
    progressCapture(uChunk, u.faction, dt, getCapturePerTick(u.rank));
  }
}
