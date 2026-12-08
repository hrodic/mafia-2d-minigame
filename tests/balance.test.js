// Balance tables are the tuning surface. These tests lock the current gameplay values;
// when a tuning change is intentional, update the expected values here in the same commit.
import { test, assert, assertEqual, assertDeepEqual, assertClose } from './harness.js';
import { UnitRank } from '../src/config/enums.js';
import { MAX_PISTOL_RANGE, MAX_MP9_RANGE } from '../src/config/constants.js';
import {
  RANK_STATS,
  UNIT_CAPS,
  CREW_CORRUPTION_MAX_PERCENT,
  ADMIN_TAX_PERCENT,
  TURF_ADMIN_MAX_PERCENT,
  TURF_ADMIN_EXPONENT,
  combinedOverheadPercent,
  INCOME_TIERS,
  SLASH,
  PISTOL,
  MP9,
  COST_SOLDIER,
  COST_CAPTAIN,
  COST_UNDERBOSS,
  COST_BOSS_ARMOR,
  COST_BOSS_GLOCK,
  COST_BOSS_MP9,
  COST_BOSS_AMMO,
  ARMOR_COOLDOWN_TICKS,
  ENVIRONMENT_ACCURACY,
  RANGED_AGGRO_STEALTH,
  POLICE_TUNING,
  rangedAggroMultiplier,
  totalHeat,
  policeCopCount,
  policeRaidTurfCount,
  policeRaidIntervalTicks,
  specialForceTier,
  specialForceTotal,
  heatTempoForGrid,
  killHeatGainForGrid,
  killHeatDecayForGrid,
  STARTING_SQUAD,
  FAMILY_BASE_CREW,
  CREW_PER_BLOCK,
  MAX_CREW,
  splitCrewSupport,
  getSupportedCrewTotal,
  RECRUIT_MIN_PER_TICK,
  RECRUIT_MAX_PER_TICK,
  RECRUIT_SQRT_FACTOR,
  recruitBudget,
  AI_MP9_MIN_CREW,
  AI_MP9_MIN_TURFS,
  PISTOL_MAG_CAP,
  MP9_MAG_CAP,
  UPKEEP_SOLDIER,
  UPKEEP_CAPTAIN,
  UPKEEP_UNDERBOSS,
  BOSS_MAX_HP,
  MAX_BOSS_ARMOR,
  getGridUnitCaps,
  getGridTurfTotal,
  getGridCrewCap,
  clampMatchUnitCaps,
  defaultMatchUnitCaps,
} from '../src/config/balance.js';

const EXPECTED_RANKS = {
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

test('balance: rank stats keep the original gameplay values', () => {
  for (const [rank, expected] of Object.entries(EXPECTED_RANKS)) {
    for (const [key, value] of Object.entries(expected)) {
      assertEqual(RANK_STATS[rank][key], value, `${rank}.${key}`);
    }
  }
});

test('balance: cost/upkeep/HP aliases derive from rank stats', () => {
  assertEqual(COST_SOLDIER, RANK_STATS[UnitRank.SOLDIER].cost);
  assertEqual(COST_CAPTAIN, RANK_STATS[UnitRank.CAPTAIN].cost);
  assertEqual(COST_UNDERBOSS, RANK_STATS[UnitRank.UNDERBOSS].cost);
  assertEqual(UPKEEP_SOLDIER, RANK_STATS[UnitRank.SOLDIER].upkeep);
  assertEqual(UPKEEP_CAPTAIN, RANK_STATS[UnitRank.CAPTAIN].upkeep);
  assertEqual(UPKEEP_UNDERBOSS, RANK_STATS[UnitRank.UNDERBOSS].upkeep);
  assertEqual(BOSS_MAX_HP, RANK_STATS[UnitRank.BOSS].hp);
  assertEqual(MAX_BOSS_ARMOR, RANK_STATS[UnitRank.BOSS].maxArmor);
  assertEqual(COST_BOSS_ARMOR, 2000);
  assertEqual(ARMOR_COOLDOWN_TICKS, 3);
  assertDeepEqual(ENVIRONMENT_ACCURACY, {
    nightFailChanceBonus: 0.1,
    rainFailChanceBonus: 0.1,
  });
});

test('balance: crew support scales with controlled turf and rank minimums are locked', () => {
  assertDeepEqual(UNIT_CAPS, {
    minUnderbosses: 1,
    minCaptains: 1,
    minSoldiers: 4,
    humanCapFraction: 1,
  });
  assertEqual(FAMILY_BASE_CREW, 6);
  assertEqual(CREW_PER_BLOCK, 0.6);
  assertEqual(MAX_CREW, 400);
  assertEqual(getSupportedCrewTotal(0), 6);
  assertEqual(getSupportedCrewTotal(1), 6);
  assertEqual(getSupportedCrewTotal(10), 12);
  assertEqual(getSupportedCrewTotal(25), 21);
  assertEqual(getSupportedCrewTotal(225), 141);
  assertEqual(getSupportedCrewTotal(625), 381);
  assertEqual(getSupportedCrewTotal(10000), 400);
  assertDeepEqual(splitCrewSupport(6), {
    maxUnderbosses: 1,
    maxCaptains: 1,
    maxSoldiers: 4,
  });
  assertDeepEqual(splitCrewSupport(21), {
    maxUnderbosses: 2,
    maxCaptains: 3,
    maxSoldiers: 16,
  });
  assertDeepEqual(splitCrewSupport(141), {
    maxUnderbosses: 10,
    maxCaptains: 19,
    maxSoldiers: 112,
  });
  assertDeepEqual(splitCrewSupport(381), {
    maxUnderbosses: 26,
    maxCaptains: 51,
    maxSoldiers: 304,
  });

  assertDeepEqual(getGridUnitCaps(5), {
    maxUnderbosses: 2,
    maxCaptains: 3,
    maxSoldiers: 16,
  });
  assertDeepEqual(getGridUnitCaps(10), {
    maxUnderbosses: 5,
    maxCaptains: 9,
    maxSoldiers: 52,
  });
  assertDeepEqual(getGridUnitCaps(15), {
    maxUnderbosses: 10,
    maxCaptains: 19,
    maxSoldiers: 112,
  });
  assertDeepEqual(getGridUnitCaps(25), {
    maxUnderbosses: 26,
    maxCaptains: 51,
    maxSoldiers: 304,
  });
  assertDeepEqual(clampMatchUnitCaps(15, { maxSoldiers: 140 }), {
    maxUnderbosses: 10,
    maxCaptains: 19,
    maxSoldiers: 112,
  });
  assertDeepEqual(
    clampMatchUnitCaps(15, { maxSoldiers: 999, maxCaptains: 1, maxUnderbosses: 0 }),
    { maxUnderbosses: 1, maxCaptains: 1, maxSoldiers: 112 }
  );
  assertDeepEqual(defaultMatchUnitCaps(10), {
    maxSoldiers: 52,
    maxCaptains: 9,
    maxUnderbosses: 5,
  });
  assertDeepEqual(defaultMatchUnitCaps(15), {
    maxSoldiers: 112,
    maxCaptains: 19,
    maxUnderbosses: 10,
  });
  assertEqual(getGridTurfTotal(5), 25);
  assertEqual(getGridTurfTotal(15), 225);
  assertEqual(getGridTurfTotal(25), 625);
  assertEqual(getGridCrewCap(5), 21);
  assertEqual(getGridCrewCap(15), 141);
  assertEqual(getGridCrewCap(25), 381);
});

test('balance: non-boss AI ranks use their rank speed, bosses use 130 for sprint headroom', () => {
  const speedByRank = {
    [UnitRank.BOSS]: 130,
    [UnitRank.UNDERBOSS]: 132,
    [UnitRank.CAPTAIN]: 135,
    [UnitRank.SOLDIER]: 140,
    [UnitRank.COP]: 130,
    [UnitRank.SPECIAL_FORCE]: 125,
  };
  for (const rank of Object.values(UnitRank)) {
    const expected = speedByRank[rank];
    assertEqual(RANK_STATS[rank].speedAi, expected, `${rank}.speedAi`);
    assertEqual(RANK_STATS[rank].speedHuman, expected, `${rank}.speedHuman`);
    assertEqual(RANK_STATS[rank].speedJitter, 0, `${rank}.speedJitter`);
  }
});

test('balance: income tiers and economy penalty ceilings are locked', () => {
  assertDeepEqual(INCOME_TIERS, {
    LOW: { label: 'Low', min: 250, max: 500 },
    MID: { label: 'Mid', min: 500, max: 1000 },
    HIGH: { label: 'High', min: 1000, max: 1500 },
  });
  assertEqual(CREW_CORRUPTION_MAX_PERCENT, 50);
  assertEqual(TURF_ADMIN_MAX_PERCENT, 55);
  assertEqual(TURF_ADMIN_EXPONENT, 1.6);
  assertDeepEqual(STARTING_SQUAD, {
    [UnitRank.UNDERBOSS]: 1,
    [UnitRank.CAPTAIN]: 1,
    [UnitRank.SOLDIER]: 4,
  });
  assertEqual(RECRUIT_MIN_PER_TICK, 4);
  assertEqual(RECRUIT_MAX_PER_TICK, 36);
  assertEqual(RECRUIT_SQRT_FACTOR, 1.65);
  assertEqual(recruitBudget(1), 4);
  assertEqual(recruitBudget(6), 4);
  assertEqual(recruitBudget(16), 7);
  assertEqual(recruitBudget(40), 10);
  assertEqual(recruitBudget(100), 17);
  assertEqual(recruitBudget(131), 19);
  assertEqual(recruitBudget(225), 25);
  assertEqual(recruitBudget(400), 33);
  assertEqual(recruitBudget(529), 36);
  assertEqual(recruitBudget(625), 36);
});

test('balance: layered overhead combines gross admin tax, corruption and administration below 100%', () => {
  assertEqual(ADMIN_TAX_PERCENT, 30);
  assertEqual(combinedOverheadPercent(0, 0, 0), 0);
  assertClose(combinedOverheadPercent(50, 0, 0), 50, 1e-9);
  assertClose(combinedOverheadPercent(0, 55, 0), 55, 1e-9);
  assertClose(combinedOverheadPercent(50, 55, 0), 77.5, 1e-9);
  assertClose(combinedOverheadPercent(0, 0, 30), 30, 1e-9);
  assertClose(combinedOverheadPercent(50, 0, 30), 65, 1e-9);
  assertClose(combinedOverheadPercent(0, 55, 30), 68.5, 1e-9);
  assertClose(combinedOverheadPercent(50, 55, 30), 84.25, 1e-9);
  assertClose(combinedOverheadPercent(100, 100, 100), 100, 1e-9);
  assertEqual(combinedOverheadPercent(-20, 0, 0), 0);
  assertEqual(combinedOverheadPercent(50, 120, 0), 100);
  assertEqual(combinedOverheadPercent(0, 0, 120), 100);
});

test('balance: knife rules tier reach, targets, arcs and cooldowns', () => {
  const common = { knockback: 10, anim: 0.18 };
  assertDeepEqual(SLASH.humanBoss, { reach: 52, maxTargets: 3, arc: 150 / 360, ...common, cooldown: 0.8 });
  assertDeepEqual(SLASH.aiBoss, { reach: 52, maxTargets: 3, arc: 150 / 360, ...common, cooldown: 0.8 });
  assertDeepEqual(SLASH.aiMelee, { reach: 46, maxTargets: 1, arc: 90 / 360, ...common, cooldown: 1.5 });
  assertDeepEqual(SLASH.aiMeleeByRank, {
    [UnitRank.UNDERBOSS]: { reach: 50, maxTargets: 3, arc: 120 / 360, ...common, cooldown: 1.0 },
    [UnitRank.CAPTAIN]: { reach: 48, maxTargets: 2, arc: 100 / 360, ...common, cooldown: 1.2 },
    [UnitRank.SOLDIER]: { reach: 46, maxTargets: 1, arc: 90 / 360, ...common, cooldown: 1.5 },
  });
  assertEqual(SLASH.player, undefined);
  assertEqual(SLASH.rivalBoss, undefined);
});

test('balance: pistol stats, magazine and accuracy bands are locked', () => {
  assertEqual(PISTOL.minDmg, 50);
  assertEqual(PISTOL.maxDmg, 80);
  assertEqual(PISTOL.knockbackMin, 10);
  assertEqual(PISTOL.knockbackMax, 15);
  assertEqual(PISTOL.magazine, 10);
  assertEqual(PISTOL.fireCooldown, 0.2);
  assertEqual(PISTOL.reloadTime, 3);
  assertEqual(PISTOL.outOfRange.failChance, 1);
  assertEqual(PISTOL.outOfRange.dmgMult, 0);
  assertEqual(PISTOL.outOfRange.label, '0% chance');

  const expected = [
    [100, 0.1, 0.9],
    [200, 0.2, 0.95],
    [300, 0.3, 1],
    [400, 0.4, 1],
    [500, 0.5, 1],
    [MAX_PISTOL_RANGE, 0.6, 1],
  ];
  assertEqual(MAX_PISTOL_RANGE, 600);
  assertEqual(PISTOL.accuracyBands.length, expected.length);
  let previous = -Infinity;
  for (let i = 0; i < expected.length; i++) {
    const band = PISTOL.accuracyBands[i];
    const [maxDist, failChance, dmgMult] = expected[i];
    assertEqual(band.maxDist, maxDist, `band ${i} maxDist`);
    assertEqual(band.failChance, failChance, `band ${i} failChance`);
    assertEqual(band.dmgMult, dmgMult, `band ${i} dmgMult`);
    assert(band.maxDist > previous, 'bands must be sorted');
    previous = band.maxDist;
    assert(band.label && band.color, `band ${i} display metadata`);
    assertEqual(band.label, `${Math.round((1 - band.failChance) * 100)}% chance`, `band ${i} label`);
    assertEqual(band.inclusive, true, `band ${i} must include its maxDist`);
  }
});

test('balance: MP9 boss upgrade stats and tail accuracy are locked', () => {
  assertEqual(COST_BOSS_GLOCK, 1000);
  assertEqual(COST_BOSS_MP9, 4000);
  assertEqual(COST_BOSS_AMMO, 20);
  assertEqual(PISTOL_MAG_CAP, 20);
  assertEqual(MP9_MAG_CAP, 10);
  assertEqual(AI_MP9_MIN_CREW, 5);
  assertEqual(AI_MP9_MIN_TURFS, 3);
  assertEqual(MAX_MP9_RANGE, 700);
  assertEqual(MP9.minDmg, PISTOL.minDmg);
  assertEqual(MP9.maxDmg, PISTOL.maxDmg);
  assertEqual(MP9.knockbackMin, PISTOL.knockbackMin);
  assertEqual(MP9.knockbackMax, PISTOL.knockbackMax);
  assertEqual(MP9.magazine, 20);
  assertEqual(MP9.fireCooldown, 0.1);
  assertEqual(MP9.reloadTime, 4);
  assertEqual(MP9.range, 700);
  assertEqual(MP9.accuracyBands.length, PISTOL.accuracyBands.length + 1);
  for (let i = 0; i < PISTOL.accuracyBands.length; i++) {
    assertEqual(MP9.accuracyBands[i].maxDist, PISTOL.accuracyBands[i].maxDist);
    assertEqual(MP9.accuracyBands[i].failChance, PISTOL.accuracyBands[i].failChance);
  }
  const tail = MP9.accuracyBands[MP9.accuracyBands.length - 1];
  assertEqual(tail.maxDist, 700);
  assertEqual(tail.failChance, 0.7);
  assertEqual(tail.label, '30% chance');
});

test('balance: ranged aggro stealth scales by day/night and rain', () => {
  assertDeepEqual(RANGED_AGGRO_STEALTH, {
    dayClear: 1,
    nightClear: 0.8,
    dayRain: 0.9,
    nightRain: 0.7,
  });
  assertEqual(rangedAggroMultiplier(true, false), 1, 'day clear');
  assertEqual(rangedAggroMultiplier(false, false), 0.8, 'night clear');
  assertEqual(rangedAggroMultiplier(true, true), 0.9, 'day rain');
  assertEqual(rangedAggroMultiplier(false, true), 0.7, 'night rain');
});

test('balance: police heat and raid thresholds are locked', () => {
  assertDeepEqual(POLICE_TUNING, {
    heatMax: 100,
    heatThreshold: 30,
    copStepPercent: 10,
    copsPerStep: 2,
    killHeatGain: 0.1,
    killHeatDecay: 0.5,
    killHeatMax: 20,
    intervalTicksPerGridSide: 2,
    raidDefenderWeight: 4,
    raidEnemyWeight: 2,
  });
  assertEqual(totalHeat(10, 5), 15);
  assertEqual(totalHeat(95, 10), 100, 'heat is capped at 100');
  assertEqual(totalHeat(0, -5), 0, 'heat never goes below zero');
  assertEqual(policeCopCount(29.9), 0);
  assertEqual(policeCopCount(30), 2);
  assertEqual(policeCopCount(39.9), 2);
  assertEqual(policeCopCount(40), 4);
  assertEqual(policeCopCount(50), 6);
  assertEqual(policeCopCount(60), 8);
  assertEqual(policeCopCount(70), 10);
  assertEqual(policeCopCount(80), 12);
  assertEqual(policeCopCount(90), 14);
  assertEqual(policeCopCount(100), 16);
  assertEqual(policeRaidTurfCount(5), 1);
  assertEqual(policeRaidTurfCount(6), 2);
  assertEqual(policeRaidTurfCount(10), 2);
  assertEqual(policeRaidTurfCount(11), 3);
  assertEqual(policeRaidTurfCount(15), 3);
  assertEqual(policeRaidTurfCount(20), 4);
  assertEqual(policeRaidTurfCount(25), 5);
  assertEqual(policeRaidTurfCount(0), 1);
  assertEqual(policeRaidIntervalTicks(5), 10);
  assertEqual(policeRaidIntervalTicks(10), 20);
  assertEqual(policeRaidIntervalTicks(15), 30);
  assertEqual(policeRaidIntervalTicks(20), 40);
  assertEqual(policeRaidIntervalTicks(25), 50);
  assertEqual(specialForceTier(59.9), 0);
  assertEqual(specialForceTier(60), 1);
  assertEqual(specialForceTier(70), 2);
  assertEqual(specialForceTier(80), 3);
  assertEqual(specialForceTier(90), 4);
  assertEqual(specialForceTier(100), 5);
  assertEqual(specialForceTotal(60, 1), 1, '60% sends one special force total');
  assertEqual(specialForceTotal(60, 5), 1, '60% does not multiply across turfs');
  assertEqual(specialForceTotal(70, 2), 4, '70% on 10x10 = 2 per turf x 2');
  assertEqual(specialForceTotal(80, 3), 9);
  assertEqual(specialForceTotal(100, 5), 25);
});

test('balance: map-size heat tempo keeps kill heat roughly map-neutral', () => {
  assertClose(heatTempoForGrid(15), 1, 1e-9, '15x15 is the reference');
  assertClose(heatTempoForGrid(5), Math.sqrt(3), 1e-9, '5x5 tempo');
  assertClose(heatTempoForGrid(10), Math.sqrt(1.5), 1e-9, '10x10 tempo');
  assertClose(heatTempoForGrid(20), Math.sqrt(0.75), 1e-9, '20x20 tempo');
  assertClose(heatTempoForGrid(25), Math.sqrt(0.6), 1e-9, '25x25 tempo');

  assertClose(killHeatGainForGrid(5), 0.173205, 1e-6, '5x5 gain');
  assertClose(killHeatGainForGrid(10), 0.122474, 1e-6, '10x10 gain');
  assertClose(killHeatGainForGrid(15), 0.1, 1e-9, '15x15 gain');
  assertClose(killHeatGainForGrid(20), 0.086603, 1e-6, '20x20 gain');
  assertClose(killHeatGainForGrid(25), 0.07746, 1e-6, '25x25 gain');

  assertClose(killHeatDecayForGrid(5), 0.288675, 1e-6, '5x5 decay');
  assertClose(killHeatDecayForGrid(10), 0.408248, 1e-6, '10x10 decay');
  assertClose(killHeatDecayForGrid(15), 0.5, 1e-9, '15x15 decay');
  assertClose(killHeatDecayForGrid(20), 0.57735, 1e-6, '20x20 decay');
  assertClose(killHeatDecayForGrid(25), 0.645497, 1e-6, '25x25 decay');
});
