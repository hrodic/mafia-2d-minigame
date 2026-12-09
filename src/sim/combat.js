// Combat: shared damage/armor pipeline, melee slashes, pistol raycast and armor purchases.

import { Faction, LandmarkType, UnitRank, PropType } from '../config/enums.js';
import { CHUNK_SIZE, TILE_SIZE, HIT_FLASH_DURATION, BULLET_BODY_LOW_OFFSET, BULLET_BODY_MID_OFFSET, BULLET_BODY_HIGH_OFFSET } from '../config/constants.js';
import {
  COST_BOSS_ARMOR,
  ARMOR_COOLDOWN_TICKS,
  COST_BOSS_GLOCK,
  COST_BOSS_MP9,
  COST_BOSS_AMMO,
  AMMO_ROUNDS_PER_PURCHASE,
  PISTOL_MAG_CAP,
  MP9_MAG_CAP,
  START_PISTOL_MAGS,
  MP9_INCLUDED_MAGS,
  AI_MP9_MIN_CREW,
  AI_MP9_MIN_TURFS,
  MAX_BOSS_ARMOR,
  PISTOL,
  MP9,
  MOLOTOV,
  WEAPONS,
  CRITICAL,
  ENVIRONMENT_ACCURACY,
  SLASH,
  killHeatGainForGrid,
  POLICE_TUNING,
} from '../config/balance.js';
import { FACTION_META } from '../config/organizations.js';
import { getPropFootprint, rectContains } from '../world/geometry.js';
import { state, forEachUnit } from '../core/state.js';
import { isDayHour } from '../core/weather.js';
import { emit } from '../core/events.js';
import { canOccupyPosition, getEntityCollisionRadius } from './movement.js';
import { eliminateFaction, checkPoliceVictoryCondition, checkVictoryCondition } from './territory.js';


export function rollDamage(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** One shop-purchase fact for the optional purchase confirmation audio. */
function emitPurchase(unit, item, cost = 0) {
  if (!unit) return;
  emit('shop:purchase', {
    unit,
    faction: unit.faction,
    item,
    cost,
    x: unit.x,
    y: unit.y,
  });
}

/** True when the strike comes from inside the target's rear cone. */
export function isBackHit(target, strikeAngle) {
  if (!target || typeof target.facing !== 'number') return false;
  return Math.cos(target.facing - strikeAngle) > CRITICAL.backArcCos;
}

/** Roll one hit's critical chance: 5% base, 20% from behind. */
export function rollCriticalHit(target, strikeAngle) {
  const chance = CRITICAL.chance + (isBackHit(target, strikeAngle) ? CRITICAL.backBonus : 0);
  return Math.random() < chance;
}

function applyCriticalDamage(dmg, isCrit) {
  return isCrit ? Math.max(1, Math.round(dmg * CRITICAL.multiplier)) : dmg;
}

function creditKill(killerFaction, victimFaction) {
  if (!killerFaction || killerFaction === victimFaction) return;
  if (state.factionKills[killerFaction] !== undefined) state.factionKills[killerFaction]++;
  // Killing rivals and police draws heat; police themselves never gain heat.
  // The cap keeps a long defensive fight from spiralling into permanent 100%.
  if (
    killerFaction !== Faction.POLICE &&
    state.factionKillHeat &&
    state.factionKillHeat[killerFaction] !== undefined
  ) {
    state.factionKillHeat[killerFaction] = Math.min(
      POLICE_TUNING.killHeatMax,
      state.factionKillHeat[killerFaction] + killHeatGainForGrid(state.currentGridSize)
    );
  }
}

function creditDeath(victimFaction) {
  if (state.factionDeaths[victimFaction] !== undefined) state.factionDeaths[victimFaction]++;
}

export function applyDamageToNpc(
  target,
  dmg,
  textColor = '#fbbf24',
  suffix = '',
  hitAngle = null,
  killerFaction = null,
  isCrit = false,
  options = null
) {
  if (!target) return false;
  const isPlayer = target === state.player;
  if (isPlayer && !target.alive) return false;

  const ignoreArmor = Boolean(options && options.ignoreArmor);
  const source = options && options.source ? options.source : null;

  target.hitFlashTimer = HIT_FLASH_DURATION;

  let remainingDmg = dmg;
  let absorbed = 0;
  if (!ignoreArmor && target.armor && target.armor > 0) {
    absorbed = Math.min(target.armor, remainingDmg);
    target.armor -= absorbed;
    remainingDmg -= absorbed;
  }

  if (remainingDmg > 0) {
    target.hp -= remainingDmg;
  }

  const isKill = target.hp <= 0;
  emit('unit:damaged', {
    unit: target,
    amount: dmg,
    absorbed,
    remaining: remainingDmg,
    isKill,
    isPlayer,
    isCrit,
    hitAngle,
    textColor,
    suffix,
    source,
  });

  if (absorbed > 0 && target.armor <= 0) {
    target.armor = 0;
    emit('armor:broken', { unit: target, isPlayer });
  }

  if (isKill) {
    const deadFaction = target.faction;
    const wasBoss = target.rank === UnitRank.BOSS;
    const fallAngle = hitAngle ?? target.facing;
    let deadIdx = -1;
    if (!isPlayer) {
      deadIdx = state.npcs.indexOf(target);
      // Non-player targets that are not in the roster do not emit death.
      if (deadIdx === -1) return isKill;
    }

    creditKill(killerFaction, deadFaction);
    creditDeath(deadFaction);
    if (deadIdx !== -1) state.npcs.splice(deadIdx, 1);
    state.bucketsDirty = true;
    emit('unit:died', {
      unit: target,
      faction: deadFaction,
      rank: target.rank,
      x: target.x,
      y: target.y,
      facing: target.facing,
      fallAngle,
      isBoss: wasBoss,
      isPlayer,
    });
    if (wasBoss) {
      eliminateFaction(deadFaction);
    }
    if (deadFaction === Faction.POLICE) checkVictoryCondition();
    checkPoliceVictoryCondition();
  }
  return isKill;
}

function collectSlashTargets(attacker, profile, explicitTargets = null) {
  const candidates = [];

  const consider = (entity) => {
    if (!entity || entity === attacker) return;
    if (entity.faction === attacker.faction) return;
    if (entity === state.player && !state.player.alive) return;

    const dx = entity.x - attacker.x;
    const dy = entity.y - attacker.y;
    const dist = Math.hypot(dx, dy);
    if (dist > profile.reach) return;

    if (profile.arc != null) {
      const angleToTarget = Math.atan2(dy, dx);
      let angleDiff = Math.abs(angleToTarget - attacker.facing);
      if (angleDiff > Math.PI) angleDiff = Math.PI * 2 - angleDiff;
      if (angleDiff > Math.PI * profile.arc) return;
    }

    candidates.push({ entity, isPlayer: entity === state.player, dist, dx, dy });
  };

  if (explicitTargets) {
    for (const entity of explicitTargets) consider(entity);
  } else {
    forEachUnit(consider);
  }

  candidates.sort((a, b) => a.dist - b.dist);
  return candidates.slice(0, profile.maxTargets);
}

/**
 * One melee slash pipeline for the player, remote-human bosses and AI.
 * The profile carries reach/arc/knockback/cooldown; params carry the remaining
 * presentation and target-selection differences.
 */
export function performSlash(attacker, params = {}) {
  if (!attacker || attacker.attackCooldown > 0) return false;
  const profile = params.profile || SLASH.aiMelee;
  const isPlayer = attacker === state.player;

  attacker.attackCooldown = profile.cooldown;
  attacker.slashAnimTimer = profile.anim;

  const targets = collectSlashTargets(attacker, profile, params.targets || null);

  if (params.faceNearest && targets.length > 0) {
    attacker.facing = Math.atan2(targets[0].dy, targets[0].dx);
  }

  const hitCount = targets.length;
  if (hitCount > 0 || params.emitWhenEmpty !== false) {
    emit('slash:performed', {
      x: attacker.x,
      y: attacker.y,
      facing: attacker.facing,
      arc: profile.arc,
      color: params.eventColor ?? (isPlayer ? '#f43f5e' : FACTION_META[attacker.faction].accent),
      hitCount,
      isPlayer,
    });
  }

  const playerDamageColor = params.playerDamageColor ?? '#f43f5e';
  const npcDamageColor =
    params.npcDamageColor ?? (isPlayer ? '#fbbf24' : FACTION_META[attacker.faction].accent);
  const suffix = params.suffix ?? '';

  for (const item of targets) {
    const strikeAngle = item.dist > 0.01 ? Math.atan2(item.dy, item.dx) : attacker.facing;
    const isCrit = rollCriticalHit(item.entity, strikeAngle);
    const dmg = applyCriticalDamage(rollDamage(attacker.minDmg, attacker.maxDmg), isCrit);

    if (item.isPlayer) {
      damagePlayerBoss(dmg, playerDamageColor, suffix, strikeAngle, attacker.faction, isCrit, {
        source: 'melee',
      });
      continue;
    }

    const knockX = item.entity.x + Math.cos(strikeAngle) * profile.knockback;
    const knockY = item.entity.y + Math.sin(strikeAngle) * profile.knockback;
    const nRad = getEntityCollisionRadius(item.entity.rank);
    if (canOccupyPosition(knockX, knockY, nRad, item.entity.id, false)) {
      item.entity.x = knockX;
      item.entity.y = knockY;
    }
    applyDamageToNpc(item.entity, dmg, npcDamageColor, suffix, strikeAngle, attacker.faction, isCrit, {
      source: 'melee',
    });
  }

  return hitCount > 0;
}

export function executeBossSlashForFaction(faction) {
  if (faction === Faction.PLAYER && !state.spectatorMode) return performKnifeSlash();
  const bossNpc = state.npcs.find((n) => n.faction === faction && n.rank === UnitRank.BOSS);
  if (!bossNpc) return false;
  return performSlash(bossNpc, { profile: SLASH.humanBoss });
}

export function performKnifeSlash() {
  if (!state.gameStarted) return false;
  if (!state.player.alive) return false;
  return performSlash(state.player, { profile: SLASH.humanBoss });
}

export function performBossKnifeSlash(bossNpc) {
  if (!bossNpc) return false;
  return performSlash(bossNpc, {
    profile: SLASH.aiBoss,
    suffix: '🔪',
    emitWhenEmpty: false,
    faceNearest: true,
  });
}

export function traceBulletRay(x0, y0, angle, maxDist) {
  const step = 8;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let d = 14; d <= maxDist; d += step) {
    const px = x0 + cos * d;
    const py = y0 + sin * d;
    if (!state.world.isWalkable(px, py)) {
      return { blocked: true, dist: d, x: px, y: py };
    }
    const { cx, cy, lx, ly } = state.world.worldToTile(px, py);
    const chunk = state.world.getChunk(cx, cy);
    if (!chunk) return { blocked: true, dist: d, x: px, y: py };
    const prop = chunk.props[ly][lx];
    if (!prop || prop === PropType.DUMPSTER) continue;
    const rect = getPropFootprint(
      prop,
      (cx * CHUNK_SIZE + lx) * TILE_SIZE,
      (cy * CHUNK_SIZE + ly) * TILE_SIZE,
      chunk.propVertical[ly][lx],
      chunk.propCurbSide[ly][lx]
    );
    if (rect && rectContains(rect, px, py)) {
      return { blocked: true, dist: d, x: px, y: py };
    }
  }
  return { blocked: false, dist: maxDist, x: x0 + cos * maxDist, y: y0 + sin * maxDist };
}

export function getWeaponStats(unitOrWeapon) {
  if (!unitOrWeapon) return PISTOL;
  const key = typeof unitOrWeapon === 'string' ? unitOrWeapon : unitOrWeapon.weapon;
  if (key === 'none' || key === 'knife' || key === 'molotov') return null;
  return WEAPONS[key] || PISTOL;
}

function activeMagsField(unit) {
  return unit && unit.weapon === 'mp9' ? 'mp9Mags' : 'pistolMags';
}

function gunAmmoField(gunKey) {
  return gunKey === 'mp9' ? 'mp9Ammo' : 'pistolAmmo';
}

/**
 * The gun whose reserve the shop refills: the active gun when armed, otherwise
 * the best owned gun. Knife-only bosses have no rearm target.
 */
export function getRearmWeaponKey(unit) {
  if (!unit) return null;
  if (unit.weapon === 'pistol' || unit.weapon === 'mp9') return unit.weapon;
  if (unit.mp9Owned) return 'mp9';
  if (unit.pistolOwned) return 'pistol';
  return null;
}

/**
 * True while the active weapon's own magazine is being reloaded. A gun can keep
 * reloading in the background after the boss switches to another weapon.
 */
export function isActiveWeaponReloading(unit) {
  if (!unit || !((unit.reloadTimer || 0) > 0)) return false;
  return (unit.reloadWeapon || unit.weapon) === unit.weapon;
}

export function getWeaponAccuracyInfo(dist, weapon = PISTOL) {
  if (!weapon) return PISTOL.outOfRange;
  if (dist > weapon.range) return weapon.outOfRange;
  for (const band of weapon.accuracyBands) {
    if (band.inclusive ? dist <= band.maxDist : dist < band.maxDist) return band;
  }
  return weapon.outOfRange;
}

/** Pistol-specific accuracy lookup kept for callers/tests that predate the MP9. */
export function getPistolAccuracyInfo(dist) {
  return getWeaponAccuracyInfo(dist, PISTOL);
}

/** Flat environment miss-chance penalty: 10% at night, 10% more in rain. */
export function getEnvironmentAccuracyPenalty(hour, raining) {
  let penalty = 0;
  if (!isDayHour(hour)) penalty += ENVIRONMENT_ACCURACY.nightFailChanceBonus;
  if (raining) penalty += ENVIRONMENT_ACCURACY.rainFailChanceBonus;
  return penalty;
}

/** Combine a band's base miss chance with environment penalties; never below 0% hit. */
export function getEffectiveFailChance(failChance, environmentPenalty = 0) {
  return Math.min(1, Math.max(0, (failChance || 0) + (environmentPenalty || 0)));
}

export function getPistolAim(shooterX, shooterY, targetX, targetY) {
  const centerAngle = Math.atan2(targetY - shooterY, targetX - shooterX);
  const muzzleX = shooterX + Math.cos(centerAngle) * 18;
  const muzzleY = shooterY - 14 + Math.sin(centerAngle) * 6;
  const dx = targetX - muzzleX;
  const dy = targetY - muzzleY;
  const angle = dx * dx + dy * dy > 0.0001 ? Math.atan2(dy, dx) : centerAngle;
  return { angle, centerAngle, muzzleX, muzzleY };
}

const BODY_HIT_OFFSETS = [BULLET_BODY_LOW_OFFSET, BULLET_BODY_MID_OFFSET, BULLET_BODY_HIGH_OFFSET];

/**
 * Distance along a bullet ray where it reaches a unit's drawn body, or
 * Infinity. The body is modelled as three overlapping circles above the feet
 * (legs, torso, head) using the rank collision radius, so the visible sprite is
 * hittable without changing movement collision. Three dot products per unit.
 */
function rayBodyHitDistance(muzzleX, muzzleY, cos, sin, unit, radius) {
  let nearest = Infinity;
  for (let i = 0; i < BODY_HIT_OFFSETS.length; i++) {
    const rx = unit.x - muzzleX;
    const ry = unit.y - BODY_HIT_OFFSETS[i] - muzzleY;
    const proj = rx * cos + ry * sin;
    if (proj < 0 || proj >= nearest) continue;
    const perp = Math.abs(-rx * sin + ry * cos);
    if (perp <= radius) nearest = proj;
  }
  return nearest;
}

/**
 * True when a pistol shot from `shooter` reaches the target without hitting
 * geometry. Uses the same ray as bullets, so AI never wastes rounds on walls.
 */
export function hasClearShot(shooter, targetX, targetY) {
  const dist = Math.hypot(targetX - shooter.x, targetY - shooter.y);
  if (dist <= 0.01) return true;
  const { angle, muzzleX, muzzleY } = getPistolAim(shooter.x, shooter.y, targetX, targetY);
  return !traceBulletRay(muzzleX, muzzleY, angle, Math.max(1, dist - 4)).blocked;
}

/** Start a reload if the magazine is not full. Manual and auto reload share this. */
export function startReload(unit) {
  if (!unit || (unit.reloadTimer || 0) > 0) return false;
  const weapon = getWeaponStats(unit);
  if (!weapon) return false;
  if (unit.ammo == null) unit.ammo = weapon.magazine;
  if (unit.ammo >= weapon.magazine) return false;
  // Finite bosses spend one spare magazine; AI/crew without the field reload freely.
  if (unit.spareMags != null) {
    const field = activeMagsField(unit);
    if (!Number.isFinite(unit[field])) unit[field] = unit.spareMags;
    if (unit[field] <= 0) return false;
    unit[field] -= 1;
    unit.spareMags = unit[field];
  }
  unit.ammo = 0;
  unit.reloadWeapon = unit.weapon;
  unit.reloadTimer = weapon.reloadTime;
  emit('weapon:reloadStarted', {
    unit,
    faction: unit.faction,
    weapon: unit.weapon,
    x: unit.x,
    y: unit.y,
  });
  return true;
}

/** True when a same-faction unit sits on the bullet path before the target. */
export function hasFriendlyInShotPath(shooter, targetX, targetY) {
  const dist = Math.hypot(targetX - shooter.x, targetY - shooter.y);
  if (dist <= 0.01) return false;
  const { angle, muzzleX, muzzleY } = getPistolAim(shooter.x, shooter.y, targetX, targetY);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  for (const unit of state.npcs) {
    if (!unit || unit === shooter || unit.faction !== shooter.faction || unit.hp <= 0) continue;
    const hit = rayBodyHitDistance(
      muzzleX,
      muzzleY,
      cos,
      sin,
      unit,
      getEntityCollisionRadius(unit.rank)
    );
    if (hit <= dist) return true;
  }

  const player = state.player;
  if (player && player !== shooter && player.alive && player.faction === shooter.faction) {
    const hit = rayBodyHitDistance(
      muzzleX,
      muzzleY,
      cos,
      sin,
      player,
      player.bodyRadius ?? getEntityCollisionRadius(UnitRank.BOSS)
    );
    if (hit <= dist) return true;
  }
  return false;
}

/**
 * Advance reload state. The reload follows the gun that started it, so
 * switching to the knife (or another gun) cannot cancel it or lose the
 * magazine. Completion refills that gun even while it is holstered.
 */
export function tickWeapon(unit, dt) {
  if (!unit || !(unit.reloadTimer > 0)) return;
  const remaining = unit.reloadTimer - dt;
  if (remaining > 1e-6) {
    unit.reloadTimer = remaining;
    return;
  }
  unit.reloadTimer = 0;
  const gunKey = unit.reloadWeapon || unit.weapon;
  unit.reloadWeapon = null;
  const weapon = getWeaponStats(gunKey);
  if (!weapon) return;
  if (gunKey === unit.weapon) {
    unit.ammo = weapon.magazine;
  } else {
    unit[gunAmmoField(gunKey)] = weapon.magazine;
  }
}

export function performBossPistolShot(shooter, isPlayerShooter, targetX, targetY) {
  if (!shooter || shooter.attackCooldown > 0) return false;
  const weapon = getWeaponStats(shooter);
  if (!weapon) return false;
  if (shooter.ammo == null) shooter.ammo = weapon.magazine;
  if (isActiveWeaponReloading(shooter)) return false;
  if (shooter.ammo <= 0) {
    if ((shooter.dryFireCooldown || 0) <= 0) {
      shooter.dryFireCooldown = 0.35;
      emit('weapon:dryFire', {
        unit: shooter,
        faction: shooter.faction,
        x: shooter.x,
        y: shooter.y,
        isPlayer: shooter === state.player,
      });
    }
    return false;
  }

  const { angle, muzzleX, muzzleY } = getPistolAim(shooter.x, shooter.y, targetX, targetY);
  shooter.facing = angle;
  shooter.attackCooldown = weapon.fireCooldown;
  shooter.ammo -= 1;
  if (shooter.ammo <= 0) startReload(shooter);
  shooter.muzzleFlashTimer = 0.09;

  const shooterFaction = isPlayerShooter ? Faction.PLAYER : shooter.faction;
  emit('shot:started', {
    shooter,
    shooterX: shooter.x,
    shooterY: shooter.y,
    muzzleX,
    muzzleY,
    angle,
    shooterFaction,
    isPlayerShooter,
  });

  const envHit = traceBulletRay(muzzleX, muzzleY, angle, weapon.range);
  const maxRayDist = envHit.dist;

  let bestTarget = null;
  let bestTargetIsPlayer = false;
  let bestProjDist = maxRayDist;

  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  for (let i = 0; i < state.npcs.length; i++) {
    const npc = state.npcs[i];
    if (npc === shooter) continue;
    const proj = rayBodyHitDistance(
      muzzleX,
      muzzleY,
      cos,
      sin,
      npc,
      getEntityCollisionRadius(npc.rank)
    );
    if (proj === Infinity || proj > bestProjDist) continue;
    bestProjDist = proj;
    bestTarget = npc;
    bestTargetIsPlayer = false;
  }

  if (!isPlayerShooter && state.player && state.player.alive) {
    const proj = rayBodyHitDistance(
      muzzleX,
      muzzleY,
      cos,
      sin,
      state.player,
      state.player.bodyRadius ?? getEntityCollisionRadius(UnitRank.BOSS)
    );
    if (proj !== Infinity && proj <= bestProjDist) {
      bestProjDist = proj;
      bestTarget = state.player;
      bestTargetIsPlayer = true;
    }
  }

  const accuracy = getWeaponAccuracyInfo(bestProjDist, weapon);
  const environmentPenalty = getEnvironmentAccuracyPenalty(state.gameHour, state.weather?.raining);
  const effectiveFailChance = getEffectiveFailChance(accuracy.failChance, environmentPenalty);

  let shotMissed = false;
  if (bestTarget) {
    if (effectiveFailChance > 0 && Math.random() < effectiveFailChance) {
      shotMissed = true;
    }
  }

  let endX = muzzleX + cos * bestProjDist;
  let endY = muzzleY + sin * bestProjDist;
  let missTargetX = null;
  let missTargetY = null;
  let impact = { blocked: false, x: null, y: null };

  if (bestTarget && shotMissed) {
    const missDir = Math.random() < 0.5 ? 1 : -1;
    const deflectAngle = angle + missDir * (0.045 + Math.random() * 0.035);
    const missRay = traceBulletRay(muzzleX, muzzleY, deflectAngle, weapon.range);
    endX = missRay.x;
    endY = missRay.y;
    missTargetX = bestTarget.x;
    missTargetY = bestTarget.y;
    if (missRay.blocked) {
      impact = { blocked: true, x: missRay.x, y: missRay.y };
    }
  } else if (!bestTarget && envHit.blocked) {
    impact = { blocked: true, x: envHit.x, y: envHit.y };
  }

  const tracerColor = isPlayerShooter ? '#fde047' : FACTION_META[shooterFaction].accent;
  emit('shot:fired', {
    shooterFaction,
    isPlayerShooter,
    weapon: shooter.weapon,
    x1: muzzleX,
    y1: muzzleY,
    x2: endX,
    y2: endY,
    color: tracerColor,
    missed: shotMissed,
    targetX: missTargetX,
    targetY: missTargetY,
    impact,
  });

  if (bestTarget && !shotMissed) {
    let dmg = rollDamage(weapon.minDmg, weapon.maxDmg);
    const { dmgMult } = accuracy;
    if (dmgMult < 1) {
      dmg = Math.max(1, Math.round(dmg * dmgMult));
    }
    const isCrit = rollCriticalHit(bestTarget, angle);
    dmg = applyCriticalDamage(dmg, isCrit);
    if (bestTargetIsPlayer) {
      damagePlayerBoss(dmg, `${FACTION_META[shooterFaction].accent}`, '🔫', angle, shooterFaction, isCrit, {
        source: 'bullet',
      });
    } else {
      const knockback =
        weapon.knockbackMin + Math.random() * (weapon.knockbackMax - weapon.knockbackMin);
      const knockX = bestTarget.x + cos * knockback;
      const knockY = bestTarget.y + sin * knockback;
      const nRad = getEntityCollisionRadius(bestTarget.rank);
      if (canOccupyPosition(knockX, knockY, nRad, bestTarget.id, false)) {
        bestTarget.x = knockX;
        bestTarget.y = knockY;
      }
      applyDamageToNpc(
        bestTarget,
        dmg,
        isPlayerShooter ? '#fde047' : FACTION_META[shooterFaction].accent,
        '',
        angle,
        shooterFaction,
        isCrit,
        { source: 'bullet' }
      );
    }
  }

  return true;
}

export function damagePlayerBoss(
  dmg,
  textColor = '#f43f5e',
  suffix = '',
  hitAngle = null,
  killerFaction = null,
  isCrit = false,
  options = null
) {
  return applyDamageToNpc(
    state.player,
    dmg,
    textColor,
    suffix,
    hitAngle,
    killerFaction,
    isCrit,
    options
  );
}

/** Active weapons this boss can cycle through, in E-key order. */
export function getOwnedBossWeapons(unit) {
  if (!unit) return ['knife'];
  const owned = ['knife'];
  if (unit.pistolOwned) owned.push('pistol');
  if (unit.mp9Owned) owned.push('mp9');
  if (unit.molotovOwned) owned.push('molotov');
  return owned;
}

/** Store the active gun's ammo before leaving it. */
function stashActiveGun(unit) {
  if (unit.weapon === 'pistol') {
    unit.pistolAmmo = unit.ammo;
    unit.pistolMags = unit.spareMags;
  } else if (unit.weapon === 'mp9') {
    unit.mp9Ammo = unit.ammo;
    unit.mp9Mags = unit.spareMags;
  }
}

/**
 * Set the boss's active weapon, or cycle to the next owned weapon when no
 * target is supplied. Knife is always available; guns must be owned.
 */
export function switchBossWeapon(unit, targetWeapon = null) {
  if (!unit) return false;
  const owned = getOwnedBossWeapons(unit);
  let next = targetWeapon;
  if (!next) {
    const current = owned.indexOf(unit.weapon);
    next = owned[(current < 0 ? 0 : current + 1) % owned.length];
  }
  if (!owned.includes(next)) return false;
  if (next === unit.weapon) return true;

  stashActiveGun(unit);
  unit.weapon = next;
  if (next === 'knife' || next === 'molotov') {
    unit.ammo = 0;
    unit.spareMags = 0;
  } else if (next === 'pistol') {
    unit.ammo = unit.pistolAmmo ?? PISTOL.magazine;
    unit.spareMags = unit.pistolMags ?? START_PISTOL_MAGS;
  } else if (next === 'mp9') {
    unit.ammo = unit.mp9Ammo ?? MP9.magazine;
    unit.spareMags = unit.mp9Mags ?? MP9_INCLUDED_MAGS;
  }
  return true;
}

function getBossForFaction(faction) {
  if (faction === Faction.PLAYER && !state.spectatorMode) {
    return state.player.alive ? state.player : null;
  }
  return state.npcs.find((n) => n.faction === faction && n.rank === UnitRank.BOSS) || null;
}

/** True when the unit stands on its own faction's turf (not the shop gate). */
export function isOnFriendlyTurf(unit) {
  if (!unit || !state.world || !state.world.worldToTile || !state.world.getChunk) return false;
  const tile = state.world.worldToTile(unit.x, unit.y);
  const chunk = state.world.getChunk(tile.cx, tile.cy);
  return Boolean(chunk && chunk.faction === unit.faction);
}

/**
 * A turf that allows its owner's Boss to buy equipment: an active Safehouse,
 * an Armory or a Precinct. Casinos, Banks and plain turf do not.
 */
export function isShopChunkForFaction(chunk, faction) {
  if (!chunk || chunk.faction !== faction) return false;
  if (chunk.safehouse?.status === 'active') return true;
  return (
    chunk.landmark === LandmarkType.ARMORY ||
    chunk.landmark === LandmarkType.PRECINCT
  );
}

/** The owned shop chunk under the unit, or null. */
export function getShopChunkAt(unit) {
  if (!unit || !state.world || !state.world.worldToTile || !state.world.getChunk) return null;
  const tile = state.world.worldToTile(unit.x, unit.y);
  const chunk = state.world.getChunk(tile.cx, tile.cy);
  return isShopChunkForFaction(chunk, unit.faction) ? chunk : null;
}

/** Boss standing on an owned Safehouse, Armory or Precinct. */
export function isOnShopTurf(unit) {
  return Boolean(getShopChunkAt(unit));
}

/** Boss standing on its own faction's Armory block. */
export function isOnOwnedArmory(unit) {
  if (!unit || unit.rank !== UnitRank.BOSS) return false;
  if (!state.world || !state.world.worldToTile || !state.world.getChunk) return false;
  const tile = state.world.worldToTile(unit.x, unit.y);
  const chunk = state.world.getChunk(tile.cx, tile.cy);
  return Boolean(
    chunk &&
      chunk.faction === unit.faction &&
      chunk.landmark === LandmarkType.ARMORY
  );
}

/** Armory stock is free for its owner's Boss; other shops use the base cost. */
export function getBossShopCost(unit, baseCost) {
  return isOnOwnedArmory(unit) ? 0 : baseCost;
}

/** One-time boss-only Glock 19 purchase. Includes one loaded magazine. */
export function executeBuyGlockForFaction(faction) {
  if (!state.factionAlive[faction]) return false;
  const boss = getBossForFaction(faction);
  if (!boss || boss.pistolOwned) return false;
  if (!isOnShopTurf(boss)) return false;
  const cost = getBossShopCost(boss, COST_BOSS_GLOCK);
  if (state.treasuries[faction] < cost) return false;

  state.treasuries[faction] -= cost;
  boss.pistolOwned = true;
  boss.weapon = 'pistol';
  boss.ammo = PISTOL.magazine;
  boss.pistolAmmo = PISTOL.magazine;
  boss.spareMags = boss.pistolMags || 0;
  boss.reloadTimer = 0;
  boss.reloadWeapon = null;
  emitPurchase(boss, 'glock', cost);
  return true;
}

export function buyBossGlock() {
  if (!state.gameStarted) return;
  if (!state.player.alive || !state.factionAlive[Faction.PLAYER]) {
    emit('ui:toast', { message: 'Your Boss must be alive to buy the Glock 19!' });
    return;
  }
  if (!isOnShopTurf(state.player)) {
    emit('ui:toast', { message: 'Buy equipment at your own Safehouse, Armory or Precinct!' });
    return;
  }
  if (state.player.pistolOwned) {
    emit('ui:toast', { message: 'Glock 19 is already owned.' });
    return;
  }
  const cost = getBossShopCost(state.player, COST_BOSS_GLOCK);
  if (state.treasuries[Faction.PLAYER] < cost) {
    emit('ui:toast', { message: `Need $${cost.toLocaleString()} for the Glock 19!` });
    return;
  }
  if (executeBuyGlockForFaction(Faction.PLAYER)) {
    emit('ui:toast', { message: 'Glock 19 equipped with one loaded magazine! Buy 9mm reserve ammo (B → 2).' });
  }
}

/** One-time boss-only MP9 purchase. Requires the Glock 19 first; one loaded magazine. */
export function executeBuyMp9ForFaction(faction) {
  if (!state.factionAlive[faction]) return false;
  const boss = getBossForFaction(faction);
  if (!boss || !boss.pistolOwned || boss.mp9Owned) return false;
  if (!isOnShopTurf(boss)) return false;
  const cost = getBossShopCost(boss, COST_BOSS_MP9);
  if (state.treasuries[faction] < cost) return false;

  state.treasuries[faction] -= cost;
  boss.mp9Owned = true;
  boss.mp9Ammo = MP9.magazine;
  boss.mp9Mags = 0;
  switchBossWeapon(boss, 'mp9');
  emitPurchase(boss, 'mp9', cost);
  return true;
}

export function buyBossMp9() {
  if (!state.gameStarted) return;
  if (!state.player.alive || !state.factionAlive[Faction.PLAYER]) {
    emit('ui:toast', { message: 'Your Boss must be alive to buy the MP9!' });
    return;
  }
  if (!isOnShopTurf(state.player)) {
    emit('ui:toast', { message: 'Buy equipment at your own Safehouse, Armory or Precinct!' });
    return;
  }
  if (!state.player.pistolOwned) {
    emit('ui:toast', { message: 'Buy the Glock 19 first (B → 3).' });
    return;
  }
  if (state.player.mp9Owned) {
    emit('ui:toast', { message: 'MP9 is already owned. Press E to switch weapons.' });
    return;
  }
  const cost = getBossShopCost(state.player, COST_BOSS_MP9);
  if (state.treasuries[Faction.PLAYER] < cost) {
    emit('ui:toast', { message: `Need $${cost.toLocaleString()} for the MP9!` });
    return;
  }

  if (executeBuyMp9ForFaction(Faction.PLAYER)) {
    emit('ui:toast', { message: 'MP9 equipped with one loaded magazine! Press E to switch weapons.' });
  }
}

/** Buy one molotov bottle. The first bottle permanently adds the weapon slot. */
export function executeBuyMolotovForFaction(faction) {
  if (!state.factionAlive[faction]) return false;
  const boss = getBossForFaction(faction);
  if (!boss || !isOnShopTurf(boss)) return false;
  const bottles = Math.max(0, Math.floor(boss.bottles || 0));
  if (bottles >= MOLOTOV.maxBottles) return false;
  const cost = getBossShopCost(boss, MOLOTOV.cost);
  if (state.treasuries[faction] < cost) return false;

  state.treasuries[faction] -= cost;
  boss.molotovOwned = true;
  boss.bottles = bottles + 1;
  emitPurchase(boss, 'molotov', cost);
  return true;
}

export function buyBossMolotov() {
  if (!state.gameStarted) return;
  if (!state.player.alive || !state.factionAlive[Faction.PLAYER]) {
    emit('ui:toast', { message: 'Your Boss must be alive to buy molotovs!' });
    return;
  }
  if (!isOnShopTurf(state.player)) {
    emit('ui:toast', { message: 'Buy equipment at your own Safehouse, Armory or Precinct!' });
    return;
  }
  if ((state.player.bottles || 0) >= MOLOTOV.maxBottles) {
    emit('ui:toast', { message: `Bottle cap reached (${MOLOTOV.maxBottles}).` });
    return;
  }
  const cost = getBossShopCost(state.player, MOLOTOV.cost);
  if (state.treasuries[Faction.PLAYER] < cost) {
    emit('ui:toast', { message: `Need $${cost.toLocaleString()} for a molotov bottle!` });
    return;
  }
  const first = !state.player.molotovOwned;
  if (executeBuyMolotovForFaction(Faction.PLAYER)) {
    emit('ui:toast', {
      message: first
        ? 'Molotov unlocked with one bottle! Press E to equip it.'
        : `+1 molotov bottle (${state.player.bottles}/${MOLOTOV.maxBottles}).`,
    });
  }
}

/** Buy one 20-round bundle for the active gun, or the best owned gun with the knife out. */
export function executeBuyAmmoForFaction(faction) {
  if (!state.factionAlive[faction]) return false;
  const boss = getBossForFaction(faction);
  if (!boss || boss.spareMags == null) return false;
  const gunKey = getRearmWeaponKey(boss);
  if (!gunKey) return false;
  const weapon = getWeaponStats(gunKey);
  if (!weapon) return false;
  if (!isOnShopTurf(boss)) return false;
  const cost = getBossShopCost(boss, COST_BOSS_AMMO);
  if (state.treasuries[faction] < cost) return false;

  const isMp9 = gunKey === 'mp9';
  const field = isMp9 ? 'mp9Mags' : 'pistolMags';
  const cap = isMp9 ? MP9_MAG_CAP : PISTOL_MAG_CAP;
  const current = Number.isFinite(boss[field]) ? boss[field] : boss.spareMags;
  if (current >= cap) return false;

  state.treasuries[faction] -= cost;
  boss[field] = Math.min(cap, current + (isMp9 ? 1 : 2));
  if (boss.weapon === gunKey) boss.spareMags = boss[field];
  if (boss.weapon === gunKey && boss.ammo <= 0 && !isActiveWeaponReloading(boss)) startReload(boss);
  emitPurchase(boss, 'ammo', cost);
  return true;
}

export function buyBossAmmo() {
  if (!state.gameStarted) return;
  if (!state.player.alive || !state.factionAlive[Faction.PLAYER]) {
    emit('ui:toast', { message: 'Your Boss must be alive to buy ammo!' });
    return;
  }
  if (!isOnShopTurf(state.player)) {
    emit('ui:toast', { message: 'Buy equipment at your own Safehouse, Armory or Precinct!' });
    return;
  }
  if (!getRearmWeaponKey(state.player)) {
    emit('ui:toast', { message: 'Buy the Glock 19 first (B → 3).' });
    return;
  }
  const ammoCost = getBossShopCost(state.player, COST_BOSS_AMMO);
  if (state.treasuries[Faction.PLAYER] < ammoCost) {
    emit('ui:toast', { message: `Need $${ammoCost.toLocaleString()} for 9mm ammo!` });
    return;
  }
  if (executeBuyAmmoForFaction(Faction.PLAYER)) {
    emit('ui:toast', { message: `+${AMMO_ROUNDS_PER_PURCHASE} rounds of 9mm added to the reserve.` });
  }
}

function countFactionTurf(faction) {
  let count = 0;
  if (!state.world || !state.world.chunks) return 0;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction === faction) count++;
  }
  return count;
}

function shouldBuyMp9(bossNpc) {
  if (state.treasuries[bossNpc.faction] < getBossShopCost(bossNpc, COST_BOSS_MP9)) return false;
  let crew = 0;
  for (const unit of state.npcs) {
    if (unit && unit.faction === bossNpc.faction) crew++;
  }
  if (crew < AI_MP9_MIN_CREW) return false;
  return countFactionTurf(bossNpc.faction) >= AI_MP9_MIN_TURFS;
}

/** AI buys bottles only after the MP9, and only from comfortable spare cash. */
function shouldBuyMolotov(bossNpc) {
  if (!bossNpc || !bossNpc.mp9Owned) return false;
  const bottles = Math.max(0, Math.floor(bossNpc.bottles || 0));
  if (bottles >= MOLOTOV.ai.targetBottles) return false;
  const cost = getBossShopCost(bossNpc, MOLOTOV.cost);
  if (state.treasuries[bossNpc.faction] < cost) return false;
  return cost === 0 || state.treasuries[bossNpc.faction] >= MOLOTOV.ai.minTreasury;
}

/**
 * True when an AI boss has something it would buy at an eligible shop.
 * Used by the AI to choose a Safehouse/Armory/Precinct as its next goal.
 */
export function bossNeedsShop(bossNpc) {
  if (!bossNpc || bossNpc.rank !== UnitRank.BOSS || bossNpc.humanPeerId) return false;
  const faction = bossNpc.faction;
  if (!state.factionAlive[faction]) return false;
  if (!bossNpc.pistolOwned) return true;
  if ((bossNpc.armor || 0) <= 0) return true;
  const weapon = getWeaponStats(bossNpc);
  const field = activeMagsField(bossNpc);
  const mags = Number.isFinite(bossNpc[field]) ? bossNpc[field] : 0;
  if (weapon && bossNpc.ammo <= 0 && (bossNpc.reloadTimer || 0) <= 0 && mags <= 0) {
    return true;
  }
  if (!bossNpc.mp9Owned && shouldBuyMp9(bossNpc)) return true;
  return shouldBuyMolotov(bossNpc);
}

/**
 * AI boss shop: Glock first, then its first ammo, then the MP9 once the
 * syndicate has some crew and turf. Runs on a one-second cadence.
 */
export function tryBuyNpcBossEquipment(bossNpc) {
  if (!bossNpc || bossNpc.rank !== UnitRank.BOSS || bossNpc.humanPeerId) return false;
  if (!isOnShopTurf(bossNpc)) return false;
  const faction = bossNpc.faction;
  if (!state.factionAlive[faction]) return false;

  let bought = false;
  if (!bossNpc.pistolOwned) {
    if (!executeBuyGlockForFaction(faction)) return false;
    bought = true;
  }

  const weapon = getWeaponStats(bossNpc);
  const field = activeMagsField(bossNpc);
  const mags = Number.isFinite(bossNpc[field]) ? bossNpc[field] : 0;
  if (weapon && bossNpc.ammo <= 0 && (bossNpc.reloadTimer || 0) <= 0 && mags <= 0) {
    if (executeBuyAmmoForFaction(faction)) bought = true;
  }

  if (!bossNpc.mp9Owned && shouldBuyMp9(bossNpc)) {
    if (executeBuyMp9ForFaction(faction)) bought = true;
  }

  if (shouldBuyMolotov(bossNpc)) {
    if (executeBuyMolotovForFaction(faction)) bought = true;
  }
  return bought;
}


export function executeBuyArmorForFaction(faction) {
  if (!state.factionAlive[faction]) return false;
  const boss = getBossForFaction(faction);
  if (!boss || !isOnShopTurf(boss)) return false;
  if (faction === Faction.PLAYER) {
    if (!state.player.alive || state.player.armorCooldown > 0 || state.player.armor >= MAX_BOSS_ARMOR) return false;
    const cost = getBossShopCost(state.player, COST_BOSS_ARMOR);
    if (state.treasuries[Faction.PLAYER] < cost) return false;
    state.treasuries[Faction.PLAYER] -= cost;
    state.player.armor = MAX_BOSS_ARMOR;
    state.player.armorCooldown = state.tickDuration * ARMOR_COOLDOWN_TICKS;
    emit('armor:equipped', {
      unit: state.player,
      amount: MAX_BOSS_ARMOR,
      faction: Faction.PLAYER,
      isPlayer: true,
      textOffset: 34,
    });
    emitPurchase(state.player, 'armor', cost);
    return true;
  } else {
    const bossNpc = state.npcs.find((n) => n.faction === faction && n.rank === UnitRank.BOSS);
    if (!bossNpc || (bossNpc.armorCooldown || 0) > 0 || (bossNpc.armor || 0) >= MAX_BOSS_ARMOR) return false;
    const cost = getBossShopCost(bossNpc, COST_BOSS_ARMOR);
    if (state.treasuries[faction] < cost) return false;
    state.treasuries[faction] -= cost;
    bossNpc.armor = MAX_BOSS_ARMOR;
    bossNpc.armorCooldown = state.tickDuration * ARMOR_COOLDOWN_TICKS;
    emit('armor:equipped', {
      unit: bossNpc,
      amount: MAX_BOSS_ARMOR,
      faction,
      isPlayer: false,
      textOffset: 34,
    });
    emitPurchase(bossNpc, 'armor', cost);
    return true;
  }
}

export function buyBossArmor() {
  if (!state.gameStarted) return;
  if (!state.player.alive || !state.factionAlive[Faction.PLAYER]) {
    emit('ui:toast', { message: 'Your Boss must be alive to equip armor!' });
    return;
  }
  if (!isOnShopTurf(state.player)) {
    emit('ui:toast', { message: 'Buy equipment at your own Safehouse, Armory or Precinct!' });
    return;
  }
  if (state.player.armorCooldown > 0) {
    emit('ui:toast', {
      message: `Armor restock on cooldown (${state.player.armorCooldown.toFixed(1)}s until the 3-tick cooldown ends)!`,
    });
    return;
  }
  if (state.player.armor >= MAX_BOSS_ARMOR) {
    emit('ui:toast', {
      message: `Kevlar Armor is already at full capacity (${MAX_BOSS_ARMOR} HP)!`,
    });
    return;
  }
  const armorCost = getBossShopCost(state.player, COST_BOSS_ARMOR);
  if (state.treasuries[Faction.PLAYER] < armorCost) {
    emit('ui:toast', {
      message: `Need $${armorCost.toLocaleString()} for Boss Kevlar Armor!`,
    });
    return;
  }

  if (executeBuyArmorForFaction(Faction.PLAYER)) {
    emit('ui:toast', {
      message: `Equipped Kevlar Armor! Next purchase available in ${state.tickDuration * ARMOR_COOLDOWN_TICKS}s (3 ticks).`,
    });
  }
}

export function tryBuyNpcBossArmor(bossNpc, nearbyEnemies = 0, nearbyAllies = 0) {
  if (!bossNpc || bossNpc.rank !== UnitRank.BOSS || bossNpc.humanPeerId) return false;
  if (!isOnShopTurf(bossNpc)) return false;
  const faction = bossNpc.faction;
  if (!state.factionAlive[faction]) return false;
  if ((bossNpc.armorCooldown || 0) > 0) return false;
  const armorCost = getBossShopCost(bossNpc, COST_BOSS_ARMOR);
  if (state.treasuries[faction] < armorCost) return false;

  const currentArmor = bossNpc.armor || 0;
  const isHpWounded = bossNpc.hp < bossNpc.maxHp * 0.85;
  const isUnderThreat = nearbyEnemies > 0;
  const isOutnumbered = nearbyEnemies > nearbyAllies;

  const needsSurvivalRefresh = (isHpWounded || isUnderThreat || isOutnumbered) && currentArmor < 80;
  const needsInitialVest = currentArmor === 0;

  if (!needsSurvivalRefresh && !needsInitialVest) return false;

  state.treasuries[faction] -= armorCost;
  bossNpc.armor = MAX_BOSS_ARMOR;
  bossNpc.armorCooldown = state.tickDuration * ARMOR_COOLDOWN_TICKS;
  emit('armor:equipped', {
    unit: bossNpc,
    amount: MAX_BOSS_ARMOR,
    faction,
    isPlayer: false,
    textOffset: 36,
  });
  return true;
}
