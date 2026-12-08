// Static balance data: the single tuning surface for gameplay numbers.
// Presentation-only values (effect lifetimes, UI sizes) and AI decision logic stay
// in their own modules. Characterisation tests lock the current values.

import { LandmarkType, UnitRank } from './enums.js';
import { MAX_PISTOL_RANGE, MAX_MP9_RANGE } from './constants.js';

export const INCOME_TIERS = {
  LOW: { label: 'Low', min: 250, max: 500 },
  MID: { label: 'Mid', min: 500, max: 1000 },
  HIGH: { label: 'High', min: 1000, max: 1500 },
};

// Safehouses are buildable turf properties, not landmarks. They enable spawning.
// Their cost and upkeep scale with the underlying turf income so they follow the
// selected Low/Mid/High economy instead of using a fixed dollar amount.
export const SAFEHOUSE_TUNING = Object.freeze({
  label: 'Safehouse',
  mapLabel: 'Safehouse',
  glyph: '⌂',
  color: '#f8fafc',
  buildCostIncomeMultiplier: 2,
  buildTicks: 3,
  upkeepIncomePercent: 15,
  captureTimeMultiplier: 4,
  maxCount: 12,
  blocksPerExtra: 15,
});

/** Safehouse cap: one HQ plus one per 15 owned blocks, capped at 12. */
export function safehouseLimit(ownedBlocks) {
  const owned = Math.max(0, Number(ownedBlocks) || 0);
  return Math.min(
    SAFEHOUSE_TUNING.maxCount,
    1 + Math.floor(owned / SAFEHOUSE_TUNING.blocksPerExtra)
  );
}

// City landmarks: rare special blocks placed after normal chunk generation.
export const LANDMARK_TUNING = Object.freeze({
  minSameTypeDistance: 2,
  [LandmarkType.ARMORY]: Object.freeze({
    label: 'Armory',
    mapLabel: 'Armory',
    icon: '🔫',
    glyph: '🛡︎',
    glyphScale: 1,
    ratio: 0.01,
    incomeMultiplier: 1,
    heatGrowthReduction: 0,
    heatContribution: 1,
    color: '#f59e0b',
  }),
  [LandmarkType.PRECINCT]: Object.freeze({
    label: 'Police Precinct',
    mapLabel: 'Precinct',
    icon: '🚔',
    glyph: '⛊',
    glyphScale: 1,
    ratio: 0.01,
    incomeMultiplier: 1,
    heatGrowthReduction: 0.25,
    heatContribution: 0.5,
    color: '#60a5fa',
  }),
  [LandmarkType.CASINO]: Object.freeze({
    label: 'Casino',
    mapLabel: 'Casino',
    icon: '🎰',
    glyph: '♠',
    glyphScale: 1.22,
    ratio: 0.02,
    incomeMultiplier: 4,
    heatGrowthReduction: 0,
    heatContribution: 2,
    color: '#a855f7',
  }),
  [LandmarkType.BANK]: Object.freeze({
    label: 'Bank',
    mapLabel: 'Bank',
    icon: '🏦',
    glyph: '$',
    glyphScale: 1,
    ratio: 0.04,
    incomeMultiplier: 2,
    heatGrowthReduction: 0,
    heatContribution: 1.5,
    color: '#22c55e',
  }),
});

// Non-boss AI ranks use per-rank speeds; human-controlled bosses still use speedHuman.
export const RANK_STATS = {
  [UnitRank.BOSS]: {
    hp: 800,
    startArmor: 0,
    maxArmor: 600,
    minDmg: 30,
    maxDmg: 40,
    speedAi: 130,
    speedHuman: 130,
    speedJitter: 0,
    radius: 13.5,
    capturePerTick: 1,
    regenPerSecond: 5,
    cost: 0,
    upkeep: 0,
  },
  [UnitRank.UNDERBOSS]: {
    hp: 800,
    startArmor: 200,
    maxArmor: 200,
    minDmg: 25,
    maxDmg: 35,
    speedAi: 132,
    speedHuman: 132,
    speedJitter: 0,
    radius: 12.8,
    capturePerTick: 1,
    regenPerSecond: 4,
    cost: 2000,
    upkeep: 300,
  },
  [UnitRank.CAPTAIN]: {
    hp: 600,
    startArmor: 100,
    maxArmor: 100,
    minDmg: 20,
    maxDmg: 30,
    speedAi: 135,
    speedHuman: 135,
    speedJitter: 0,
    radius: 12,
    capturePerTick: 0.5,
    regenPerSecond: 2,
    cost: 1250,
    upkeep: 150,
  },
  [UnitRank.SOLDIER]: {
    hp: 350,
    startArmor: 0,
    maxArmor: 0,
    minDmg: 15,
    maxDmg: 25,
    speedAi: 140,
    speedHuman: 140,
    speedJitter: 0,
    radius: 11,
    capturePerTick: 0.4,
    regenPerSecond: 1,
    cost: 400,
    upkeep: 40,
  },
  [UnitRank.COP]: {
    hp: 450,
    startArmor: 100,
    maxArmor: 100,
    minDmg: 20,
    maxDmg: 30,
    speedAi: 130,
    speedHuman: 130,
    speedJitter: 0,
    radius: 12,
    capturePerTick: 0.5,
    regenPerSecond: 2,
    cost: 0,
    upkeep: 0,
  },
  [UnitRank.SPECIAL_FORCE]: {
    hp: 450,
    startArmor: 300,
    maxArmor: 300,
    minDmg: 20,
    maxDmg: 30,
    speedAi: 125,
    speedHuman: 125,
    speedJitter: 0,
    radius: 12,
    capturePerTick: 0.8,
    regenPerSecond: 4,
    cost: 0,
    upkeep: 0,
  },
};

// A flat gross-income administration tax is taken before every other deduction:
// bribes, legal cover and citywide protection. 30% of gross at every empire size.
export const ADMIN_TAX_PERCENT = 30;

// Crew corruption scales linearly with hired crew against the match crew cap.
// 0 crew = 0%, full crew cap = 50%.
export const CREW_CORRUPTION_MAX_PERCENT = 50;

// Turf administration follows a power curve: light early, heavy at scale.
// 0 owned = 0%, 50% map ≈ 18%, 75% map ≈ 35%, full map = 55%.
export const TURF_ADMIN_MAX_PERCENT = 55;
export const TURF_ADMIN_EXPONENT = 1.6;

/**
 * Effective overhead as three layers: gross admin tax, then crew corruption on
 * the remainder, then turf administration on what is left. The combined
 * percentage can approach 100% but can never exceed it.
 */
export function combinedOverheadPercent(
  crewCorruptionPercent,
  turfAdminPercent,
  adminTaxPercent = 0
) {
  const tax = Math.max(0, Math.min(100, Number(adminTaxPercent) || 0));
  const crew = Math.max(0, Math.min(100, Number(crewCorruptionPercent) || 0));
  const admin = Math.max(0, Math.min(100, Number(turfAdminPercent) || 0));
  return 100 * (1 - (1 - tax / 100) * (1 - crew / 100) * (1 - admin / 100));
}

// Ranged aggro stealth: only ranged shooters use these multipliers.
export const RANGED_AGGRO_STEALTH = {
  dayClear: 1,
  nightClear: 0.8,
  dayRain: 0.9,
  nightRain: 0.7,
};

/** Aggro multiplier for a ranged shooter. Day is 08:00-21:00. */
export function rangedAggroMultiplier(isDay, raining) {
  if (isDay) {
    return raining ? RANGED_AGGRO_STEALTH.dayRain : RANGED_AGGRO_STEALTH.dayClear;
  }
  return raining ? RANGED_AGGRO_STEALTH.nightRain : RANGED_AGGRO_STEALTH.nightClear;
}

// Police heat and raid tuning. Heat is a percentage; cops are not recruitable.
export const POLICE_TUNING = {
  heatMax: 100,
  heatThreshold: 30,
  copStepPercent: 10,
  copsPerStep: 2,
  killHeatGain: 0.1,
  killHeatDecay: 0.5,
  /** Hard cap on kill heat so police kills can never spiral into permanent 100%. */
  killHeatMax: 20,
  intervalTicksPerGridSide: 2,
  raidDefenderWeight: 4,
  raidEnemyWeight: 2,
};

/** Clamp base turf heat plus accumulated kill heat into 0..100. */
export function totalHeat(baseHeat, killHeat) {
  const value = (Number(baseHeat) || 0) + (Number(killHeat) || 0);
  return Math.max(0, Math.min(POLICE_TUNING.heatMax, value));
}

/**
 * Cops sent per selected block, scaling by heat step:
 * 30% -> 2, 40% -> 4, 50% -> 6, 60% -> 8, 70% -> 10, ... 100% -> 16.
 */
export function policeCopCount(heat) {
  const value = Number(heat) || 0;
  if (value < POLICE_TUNING.heatThreshold) return 0;
  const steps = Math.floor(value / POLICE_TUNING.copStepPercent) - 2;
  return Math.max(0, steps * POLICE_TUNING.copsPerStep);
}

/** Owned blocks hit by one raid: one per 5 grid-side steps (5→1, 10→2, 25→5). */
export function policeRaidTurfCount(gridSide) {
  const side = Math.max(1, Number(gridSide) || 1);
  return Math.max(1, Math.ceil(side / 5));
}

/** Hourly ticks between police hordes for a faction: 2 × grid side (5→10, 25→50). */
export function policeRaidIntervalTicks(gridSide) {
  const side = Math.max(1, Number(gridSide) || 1);
  return Math.max(2, Math.round(POLICE_TUNING.intervalTicksPerGridSide * side));
}

/** Special-force tier by heat: 0 below 60%, 1 at 60%, 2 at 70%, ... 5 at 100%. */
export function specialForceTier(heat) {
  const value = Number(heat) || 0;
  if (value < 60) return 0;
  return Math.max(1, Math.floor(value / 10) - 5);
}

/**
 * Special forces in one raid. At 60% heat one unit is sent total; from 70% the
 * tier is applied to every selected turf (70% on 10x10 = 2 x 2 = 4).
 */
export function specialForceTotal(heat, turfs = 1) {
  const tier = specialForceTier(heat);
  if (tier <= 0) return 0;
  if ((Number(heat) || 0) < 70) return 1;
  return tier * Math.max(1, Number(turfs) || 1);
}

/**
 * Map-size heat tempo. 15x15 is the reference (1.0). Smaller maps gain heat
 * faster and cool slower; larger maps gain slower and cool faster. The square
 * root keeps the steady-state kill heat roughly map-neutral because combat
 * volume scales with the grid side.
 */
export function heatTempoForGrid(gridSide) {
  const side = Math.max(1, Number(gridSide) || 15);
  const scale = Math.min(3, Math.max(0.5, 15 / side));
  return Math.sqrt(scale);
}

/** Kill heat gained per enemy/police kill at the current grid size. */
export function killHeatGainForGrid(gridSide) {
  return POLICE_TUNING.killHeatGain * heatTempoForGrid(gridSide);
}

/** Kill heat removed per hourly tick at the current grid size. */
export function killHeatDecayForGrid(gridSide) {
  return POLICE_TUNING.killHeatDecay / heatTempoForGrid(gridSide);
}

export const AI_TACTICS = {
  bossRetreatHpFraction: 0.35,
  bossRetreatMinEnemies: 3,
  bossRetreatDuration: 2.2,
  bossRetreatDistance: 280,
  bossRetreatSearchChunks: 3,
  bossRecoverHpFraction: 0.55,
  bossRecoverExitHpFraction: 0.68,
  flankDistance: 90,
  flankDuration: 0.9,
  rangedBackoffDuration: 0.6,
  scanInterval: 0.1,
  policeStackRadius: 130,
  policeStackLane: 24,
  policeStackStep: 70,
  bossMeleeCommitDistance: 110,
  bossSoloEngageRadius: 320,
  bossLowArmorThreatCount: 2,
  rangedAggroBuffer: 100,
  meleeAggroRange: 500,
  bossDangerInterval: 0.2,
  bossMeleeThreatRange: 420,
  bossSupportRadius: 500,
  rangedSpacing: {
    [UnitRank.BOSS]: { min: 180, max: 420, step: 100 },
    [UnitRank.UNDERBOSS]: { min: 170, max: 380, step: 90 },
    [UnitRank.COP]: { min: 160, max: 360, step: 80 },
    [UnitRank.SPECIAL_FORCE]: { min: 200, max: 440, step: 100 },
  },
};

/** Bosses are 25% heavier when pushing/resisting pushes; every other rank is 1. */
export function getPushMass(rank) {
  return rank === UnitRank.BOSS ? 1.25 : 1;
}

export const STARTING_SQUAD = Object.freeze({
  [UnitRank.UNDERBOSS]: 1,
  [UnitRank.CAPTAIN]: 1,
  [UnitRank.SOLDIER]: 4,
});

/** Per-tick recruitment floors and ceilings. */
export const RECRUIT_MIN_PER_TICK = 4;
export const RECRUIT_MAX_PER_TICK = 36;
// 1.4 × 1.5: a 50% larger sub-linear production curve than the previous pass.
export const RECRUIT_SQRT_FACTOR = 1.65;

/** Per-tick recruitment budget: sub-linear in owned blocks, clamped to 4..36. */
export function recruitBudget(ownedBlocks) {
  const owned = Math.max(0, Number(ownedBlocks) || 0);
  return Math.min(
    RECRUIT_MAX_PER_TICK,
    Math.max(RECRUIT_MIN_PER_TICK, Math.round(Math.sqrt(owned) * RECRUIT_SQRT_FACTOR))
  );
}

// A family always has a small officer core; controlled neighborhoods add the rest.
// A one-neighborhood family supports exactly the 1 Underboss / 1 Captain / 4 Soldiers
// opening, while a full city approaches the familiar 1 / 2 / 12 command ratio.
export const FAMILY_BASE_CREW = 6;
export const CREW_PER_BLOCK = 0.6;
export const MAX_CREW = 400;

/**
 * Split a supported crew total into rank limits.
 *
 * The base family is 1 Underboss, 1 Captain and 2 Soldiers. Extra slots follow the
 * 1 : 2 : 12 ratio, so the opening is 1/1/4 and a large organization approaches
 * 1/2/12. The returned counts always sum to the requested total.
 */
export function splitCrewSupport(totalCrew) {
  const total = Math.max(0, Math.floor(Number(totalCrew) || 0));
  if (total <= 0) {
    return { maxUnderbosses: 0, maxCaptains: 0, maxSoldiers: 0 };
  }
  const baseUnderbosses = 1;
  const baseCaptains = total >= 2 ? 1 : 0;
  const baseSoldiers = Math.max(
    0,
    Math.min(total - baseUnderbosses - baseCaptains, 2)
  );
  const baseTotal = baseUnderbosses + baseCaptains + baseSoldiers;
  const extra = Math.max(0, total - baseTotal);
  const extraUnderbosses = Math.floor(extra / 15);
  const extraCaptains = Math.floor((extra * 2) / 15);
  const maxSoldiers = Math.max(
    0,
    total - baseUnderbosses - baseCaptains - extraUnderbosses - extraCaptains
  );
  return {
    maxUnderbosses: baseUnderbosses + extraUnderbosses,
    maxCaptains: baseCaptains + extraCaptains,
    maxSoldiers,
  };
}

export const UNIT_CAPS = {
  minUnderbosses: 1,
  minCaptains: 1,
  minSoldiers: 4,
  // Humans and AI both start at the full ceiling; lowering a slider is opt-in.
  humanCapFraction: 1,
};

/** Crew supported by a faction at a given number of owned neighborhoods. */
export function getSupportedCrewTotal(ownedBlocks) {
  const owned = Math.max(0, Number(ownedBlocks) || 0);
  return Math.min(MAX_CREW, FAMILY_BASE_CREW + Math.floor(owned * CREW_PER_BLOCK));
}

/**
 * Full-map ceilings for a square city grid. The setup sliders use these values:
 * 21 at 5×5, 141 at 15×15 and 381 at 25×25.
 */
export function getGridUnitCaps(gridSize) {
  const side = Math.max(5, Math.min(25, Math.floor(Number(gridSize) || 5)));
  return splitCrewSupport(getSupportedCrewTotal(side * side));
}

/** Total neighborhoods on a square grid (side × side, 5..25). */
export function getGridTurfTotal(gridSize) {
  const side = Math.max(5, Math.min(25, Math.floor(Number(gridSize) || 5)));
  return side * side;
}

/** Full-map crew cap: soldiers + captains + underbosses. */
export function getGridCrewCap(gridSize) {
  const caps = getGridUnitCaps(gridSize);
  return caps.maxSoldiers + caps.maxCaptains + caps.maxUnderbosses;
}

/** Default spawn caps at a fraction of each rank's hard cap, never below its minimum. */
export function defaultSpawnCaps(caps, fraction) {
  const scale = (max, min) => Math.min(max, Math.max(min, Math.round(max * fraction)));
  return {
    [UnitRank.SOLDIER]: scale(caps.maxSoldiers, UNIT_CAPS.minSoldiers),
    [UnitRank.CAPTAIN]: scale(caps.maxCaptains, UNIT_CAPS.minCaptains),
    [UnitRank.UNDERBOSS]: scale(caps.maxUnderbosses, UNIT_CAPS.minUnderbosses),
  };
}

/** Clamp player-chosen match maxima between static rank minimums and the grid ceiling. */
export function clampMatchUnitCaps(gridSize, requested = {}) {
  const hard = getGridUnitCaps(gridSize);
  const source = requested || {};
  const clamp = (value, max, min) => {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : max;
  };
  return {
    maxSoldiers: clamp(source.maxSoldiers, hard.maxSoldiers, UNIT_CAPS.minSoldiers),
    maxCaptains: clamp(source.maxCaptains, hard.maxCaptains, UNIT_CAPS.minCaptains),
    maxUnderbosses: clamp(source.maxUnderbosses, hard.maxUnderbosses, UNIT_CAPS.minUnderbosses),
  };
}

/** Grid-derived defaults for the setup sliders: the full ceiling, never below its minimum. */
export function defaultMatchUnitCaps(gridSize, fraction = UNIT_CAPS.humanCapFraction) {
  const hard = getGridUnitCaps(gridSize);
  const scale = (max, min) => Math.min(max, Math.max(min, Math.round(max * fraction)));
  return {
    maxSoldiers: scale(hard.maxSoldiers, UNIT_CAPS.minSoldiers),
    maxCaptains: scale(hard.maxCaptains, UNIT_CAPS.minCaptains),
    maxUnderbosses: scale(hard.maxUnderbosses, UNIT_CAPS.minUnderbosses),
  };
}

// Every slash shares one knockback and one swing animation. Reach, target count,
// frontal arc and cooldown differ by rank. `arc` is the cone's half-angle as a
// fraction of 180 degrees, so the full cone is 2 x arc x 180 degrees.
const SLASH_COMMON = {
  knockback: 10,
  anim: 0.18,
};

export const SLASH = {
  humanBoss: {
    reach: 52,
    maxTargets: 3,
    arc: 150 / 360,
    ...SLASH_COMMON,
    cooldown: 0.8,
  },
  aiBoss: {
    reach: 52,
    maxTargets: 3,
    arc: 150 / 360,
    ...SLASH_COMMON,
    cooldown: 0.8,
  },
  aiMelee: {
    reach: 46,
    maxTargets: 1,
    arc: 90 / 360,
    ...SLASH_COMMON,
    cooldown: 1.5,
  },
  aiMeleeByRank: {
    [UnitRank.UNDERBOSS]: { reach: 50, maxTargets: 3, arc: 120 / 360, ...SLASH_COMMON, cooldown: 1.0 },
    [UnitRank.CAPTAIN]: { reach: 48, maxTargets: 2, arc: 100 / 360, ...SLASH_COMMON, cooldown: 1.2 },
    [UnitRank.SOLDIER]: { reach: 46, maxTargets: 1, arc: 90 / 360, ...SLASH_COMMON, cooldown: 1.5 },
  },
};

export const PISTOL = {
  minDmg: 50,
  maxDmg: 80,
  knockbackMin: 10,
  knockbackMax: 15,
  magazine: 10,
  fireCooldown: 0.2,
  reloadTime: 3,
  range: MAX_PISTOL_RANGE,
  outOfRange: {
    failChance: 1,
    dmgMult: 0,
    label: '0% chance',
    color: '#71717a',
  },
  accuracyBands: [
    { maxDist: 100, inclusive: true, failChance: 0.1, dmgMult: 0.9, label: '90% chance', color: '#f97316' },
    { maxDist: 200, inclusive: true, failChance: 0.2, dmgMult: 0.95, label: '80% chance', color: '#fb923c' },
    { maxDist: 300, inclusive: true, failChance: 0.3, dmgMult: 1, label: '70% chance', color: '#a3e635' },
    { maxDist: 400, inclusive: true, failChance: 0.4, dmgMult: 1, label: '60% chance', color: '#fbbf24' },
    { maxDist: 500, inclusive: true, failChance: 0.5, dmgMult: 1, label: '50% chance', color: '#fb923c' },
    {
      maxDist: MAX_PISTOL_RANGE,
      inclusive: true,
      failChance: 0.6,
      dmgMult: 1,
      label: '40% chance',
      color: '#f43f5e',
    },
  ],
};

// Boss-only automatic SMG upgrade. Same damage as the pistol, double the
// magazine and rate of fire, pistol accuracy to 600 px, then a low-probability
// 600-700 px tail.
export const MP9 = {
  minDmg: PISTOL.minDmg,
  maxDmg: PISTOL.maxDmg,
  knockbackMin: PISTOL.knockbackMin,
  knockbackMax: PISTOL.knockbackMax,
  magazine: 20,
  fireCooldown: 0.1,
  reloadTime: 4,
  range: MAX_MP9_RANGE,
  outOfRange: { ...PISTOL.outOfRange },
  accuracyBands: [
    ...PISTOL.accuracyBands,
    {
      maxDist: MAX_MP9_RANGE,
      inclusive: true,
      failChance: 0.7,
      dmgMult: 1,
      label: '30% chance',
      color: '#f43f5e',
    },
  ],
};

export const WEAPONS = {
  pistol: PISTOL,
  mp9: MP9,
};

export const CRITICAL = {
  // Base chance for every weapon. A hit from the target's rear 120° cone adds
  // backBonus to the chance. Critical damage is multiplied before armor absorbs.
  chance: 0.05,
  backBonus: 0.15,
  backArcCos: 0.5,
  multiplier: 2,
};

// Flat additions to every weapon's miss chance. Applies at every range; the
// resulting chance is clamped at 100% miss (0% hit).
export const ENVIRONMENT_ACCURACY = {
  nightFailChanceBonus: 0.1,
  rainFailChanceBonus: 0.1,
};

export const COST_BOSS_ARMOR = 2000;
export const ARMOR_COOLDOWN_TICKS = 3;
export const COST_BOSS_GLOCK = 1000;
export const COST_BOSS_MP9 = 4000;
export const COST_BOSS_AMMO = 20;
export const AMMO_ROUNDS_PER_PURCHASE = 20;
export const PISTOL_MAG_CAP = 20;
export const MP9_MAG_CAP = 10;
export const START_PISTOL_MAGS = 0;
export const MP9_INCLUDED_MAGS = 0;
export const AI_MP9_MIN_CREW = 5;
export const AI_MP9_MIN_TURFS = 3;

export const COST_SOLDIER = RANK_STATS[UnitRank.SOLDIER].cost;
export const COST_CAPTAIN = RANK_STATS[UnitRank.CAPTAIN].cost;
export const COST_UNDERBOSS = RANK_STATS[UnitRank.UNDERBOSS].cost;

export const UPKEEP_SOLDIER = RANK_STATS[UnitRank.SOLDIER].upkeep;
export const UPKEEP_CAPTAIN = RANK_STATS[UnitRank.CAPTAIN].upkeep;
export const UPKEEP_UNDERBOSS = RANK_STATS[UnitRank.UNDERBOSS].upkeep;

export const BOSS_MAX_HP = RANK_STATS[UnitRank.BOSS].hp;
export const MAX_BOSS_ARMOR = RANK_STATS[UnitRank.BOSS].maxArmor;
