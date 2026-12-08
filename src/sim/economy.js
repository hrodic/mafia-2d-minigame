// Faction economy: upkeep, hourly neighborhood income and the recruitment tick.

import { Faction, UnitRank } from '../config/enums.js';
import {
  UPKEEP_SOLDIER,
  UPKEEP_CAPTAIN,
  UPKEEP_UNDERBOSS,
  CREW_CORRUPTION_MAX_PERCENT,
  TURF_ADMIN_MAX_PERCENT,
  TURF_ADMIN_EXPONENT,
  LEGAL_ADMIN_PERCENT,
  totalHeat,
  killHeatDecayForGrid,
  POLICE_TUNING,
  recruitBudgetForRank,
  recruitBudgetTotal,
} from '../config/balance.js';
import { state } from '../core/state.js';
import { emit } from '../core/events.js';
import { updateWeatherForHour } from '../core/weather.js';
import {
  buildSafehouseSpawnQueue,
  chooseBalancedRecruitRank,
  getFactionRankLimit,
  getFactionSupportedCaps,
  getUnitCaps,
  recruitUnit,
} from './units.js';
import { processPoliceTick, heatWithPrecincts, landmarkHeatForFaction } from './police.js';
import { processSafehouseConstruction, safehouseUpkeepForChunk } from './safehouse.js';


export function calculateFactionUpkeep() {
  const totals = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
  };
  for (let i = 0; i < state.npcs.length; i++) {
    const u = state.npcs[i];
    if (totals[u.faction] === undefined) continue;
    if (u.rank === UnitRank.SOLDIER) totals[u.faction] += UPKEEP_SOLDIER;
    else if (u.rank === UnitRank.CAPTAIN) totals[u.faction] += UPKEEP_CAPTAIN;
    else if (u.rank === UnitRank.UNDERBOSS) totals[u.faction] += UPKEEP_UNDERBOSS;
  }
  return totals;
}

export function recalculateHourlyIncome() {
  const totals = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
  };
  for (const chunk of state.world.chunks.values()) {
    if (totals[chunk.faction] !== undefined) {
      totals[chunk.faction] += chunk.income;
    }
  }
  return totals;
}

/** Mark the cached economy snapshot stale after a sim change. */
export function invalidateEconomySummary() {
  state.economySummaryDirty = true;
}

/** Income, upkeep and faction counts in one chunk pass and one unit pass. */
function calculateEconomyTotals() {
  const incomeTotals = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
  };
  const upkeepTotals = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
  };
  const turfCounts = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
  };
  const crewCounts = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
  };
  const safehouseCounts = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
  };
  const safehouseUpkeepTotals = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
  };
  const activeSafehouseCounts = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
  };

  for (const chunk of state.world.chunks.values()) {
    if (incomeTotals[chunk.faction] !== undefined) {
      incomeTotals[chunk.faction] += chunk.income;
    }
    if (turfCounts[chunk.faction] !== undefined) turfCounts[chunk.faction]++;
    if (chunk.safehouse && safehouseCounts[chunk.faction] !== undefined) {
      safehouseCounts[chunk.faction]++;
      if (chunk.safehouse.status === 'active') {
        activeSafehouseCounts[chunk.faction]++;
        safehouseUpkeepTotals[chunk.faction] += safehouseUpkeepForChunk(chunk);
      }
    }
  }

  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (!unit || unit.rank === UnitRank.BOSS) continue;
    if (upkeepTotals[unit.faction] === undefined) continue;
    crewCounts[unit.faction]++;
    if (unit.rank === UnitRank.SOLDIER) upkeepTotals[unit.faction] += UPKEEP_SOLDIER;
    else if (unit.rank === UnitRank.CAPTAIN) upkeepTotals[unit.faction] += UPKEEP_CAPTAIN;
    else if (unit.rank === UnitRank.UNDERBOSS) upkeepTotals[unit.faction] += UPKEEP_UNDERBOSS;
  }

  return {
    incomeTotals,
    upkeepTotals,
    turfCounts,
    crewCounts,
    safehouseCounts,
    safehouseUpkeepTotals,
    activeSafehouseCounts,
  };
}

/** Total hired crew slots available to a faction this match (boss excluded). */
export function getCrewCapTotal() {
  const { maxSoldiers, maxCaptains, maxUnderbosses } = getUnitCaps();
  return maxSoldiers + maxCaptains + maxUnderbosses;
}

/** Linear crew corruption: 0% at zero crew, 50% at the match crew cap. */
export function crewCorruptionPercent(crewCount, crewCap) {
  const cap = Math.max(0, Number(crewCap) || 0);
  if (cap <= 0) return 0;
  const count = Math.max(0, Number(crewCount) || 0);
  return Math.min(CREW_CORRUPTION_MAX_PERCENT, (count / cap) * CREW_CORRUPTION_MAX_PERCENT);
}

/** Power-curve turf administration: 0% at zero turf, 55% at full map ownership. */
export function turfAdminPercent(ownedTurf, totalTurf) {
  const total = Math.max(0, Number(totalTurf) || 0);
  if (total <= 0) return 0;
  const owned = Math.max(0, Number(ownedTurf) || 0);
  const ratio = Math.min(1, owned / total);
  return TURF_ADMIN_MAX_PERCENT * Math.pow(ratio, TURF_ADMIN_EXPONENT);
}

/** Police heat from map share plus accumulated kill heat, clamped to 0..100. */
export function calculateFactionHeat(ownedTurf, totalTurf, killHeat = 0) {
  const total = Math.max(0, Number(totalTurf) || 0);
  const owned = Math.max(0, Number(ownedTurf) || 0);
  const baseHeat = total > 0 ? (owned / total) * 100 : 0;
  return totalHeat(
    baseHeat,
    Math.min(POLICE_TUNING.killHeatMax, Number(killHeat) || 0)
  );
}

/**
 * One economy snapshot per faction. `net` is gross income minus operating costs,
 * turf administration, crew corruption and legal/administration. Costs are rounded
 * to whole dollars.
 */
export function calculateEconomySummary(force = false) {
  const totalTurf = state.world && state.world.chunks ? state.world.chunks.size : 0;
  const cache = state.economySummaryCache;
  if (
    !force &&
    !state.economySummaryDirty &&
    cache &&
    cache.world === state.world &&
    cache.npcs === state.npcs &&
    cache.npcCount === state.npcs.length &&
    cache.chunkCount === totalTurf
  ) {
    return cache.summary;
  }

  const {
    incomeTotals,
    upkeepTotals,
    turfCounts,
    crewCounts,
    safehouseCounts,
    safehouseUpkeepTotals,
    activeSafehouseCounts,
  } = calculateEconomyTotals();
  const crewCap = getCrewCapTotal();
  const factions = {};
  for (const faction of Object.keys(incomeTotals)) {
    const grossIncome = incomeTotals[faction] || 0;
    const upkeep = upkeepTotals[faction] || 0;
    const safehouseUpkeep = safehouseUpkeepTotals[faction] || 0;
    const crewCount = crewCounts[faction] || 0;
    const turfCount = turfCounts[faction] || 0;
    const crewCorruption = crewCorruptionPercent(crewCount, crewCap);
    const turfAdmin = turfAdminPercent(turfCount, totalTurf);
    const supported = getFactionSupportedCaps(faction, turfCount);
    const supportedCrew =
      supported.maxSoldiers + supported.maxCaptains + supported.maxUnderbosses;
    const killHeat = Number(state.factionKillHeat?.[faction]) || 0;
    const baseHeat = totalTurf > 0 ? (turfCount / totalTurf) * 100 : 0;
    const landmarkHeat = landmarkHeatForFaction(faction);
    const heat = heatWithPrecincts(
      baseHeat + landmarkHeat,
      killHeat,
      faction,
      turfCount,
      totalTurf
    );
    const legalAdmin = LEGAL_ADMIN_PERCENT;
    const operatingCosts = upkeep + safehouseUpkeep;
    const operatingIncome = Math.max(0, grossIncome - operatingCosts);
    const turfAdminCost = Math.round((operatingIncome * turfAdmin) / 100);
    const afterTurfAdmin = operatingIncome - turfAdminCost;
    const crewCorruptionCost = Math.round((afterTurfAdmin * crewCorruption) / 100);
    const afterCorruption = afterTurfAdmin - crewCorruptionCost;
    const legalAdminCost = Math.round((afterCorruption * legalAdmin) / 100);
    const overheadCost = turfAdminCost + crewCorruptionCost + legalAdminCost;
    const totalExpenses = operatingCosts + overheadCost;
    factions[faction] = {
      grossIncome,
      upkeep,
      safehouseUpkeep,
      safehouseCount: safehouseCounts[faction] || 0,
      activeSafehouseCount: activeSafehouseCounts[faction] || 0,
      turfCount,
      crewCount,
      supportedCrew,
      supportedCaps: supported,
      legalAdminPercent: legalAdmin,
      legalAdminCost,
      crewCorruptionPercent: crewCorruption,
      crewCorruptionCost,
      turfAdminPercent: turfAdmin,
      turfAdminCost,
      baseHeat,
      landmarkHeat,
      killHeat,
      totalHeat: heat,
      totalExpenses,
      net: grossIncome - totalExpenses,
    };
  }

  const summary = { factions, totalTurf, crewCap };
  state.economySummaryCache = {
    world: state.world,
    npcs: state.npcs,
    npcCount: state.npcs.length,
    chunkCount: totalTurf,
    summary,
  };
  state.economySummaryDirty = false;
  return summary;
}

export function processHourlyTick() {
  state.gameHour = (state.gameHour + 1) % 24;
  updateWeatherForHour(state.weather, state.gameHour);
  if (state.matchStats) state.matchStats.ticksElapsed += 1;
  processSafehouseConstruction();

  // Kill heat cools off by a map-size-scaled amount per hourly tick.
  const heatDecay = killHeatDecayForGrid(state.currentGridSize);
  for (const faction of state.activeFactions) {
    if (!state.factionAlive[faction]) continue;
    if (!state.factionKillHeat) state.factionKillHeat = {};
    const current = Number(state.factionKillHeat[faction]) || 0;
    state.factionKillHeat[faction] = Math.max(0, current - heatDecay);
  }

  const summary = calculateEconomySummary(true);

  for (const f of state.activeFactions) {
    if (!state.factionAlive[f]) continue;
    state.treasuries[f] += summary.factions[f]?.net || 0;
    if (state.matchStats) {
      const earned = Math.max(0, summary.factions[f]?.grossIncome || 0);
      state.matchStats.totalCashEarned[f] =
        (state.matchStats.totalCashEarned[f] || 0) + earned;
    }
  }

  const cachedCounts = {};
  const cachedOwned = {};
  for (const f of state.activeFactions) {
    cachedCounts[f] = { soldiers: 0, captains: 0, underbosses: 0 };
    cachedOwned[f] = [];
  }
  for (let i = 0; i < state.npcs.length; i++) {
    const u = state.npcs[i];
    const bucket = cachedCounts[u.faction];
    if (!bucket) continue;
    if (u.rank === UnitRank.SOLDIER) bucket.soldiers++;
    else if (u.rank === UnitRank.CAPTAIN) bucket.captains++;
    else if (u.rank === UnitRank.UNDERBOSS) bucket.underbosses++;
  }
  for (const chunk of state.world.chunks.values()) {
    if (cachedOwned[chunk.faction]) {
      cachedOwned[chunk.faction].push(chunk);
    }
  }
  if (state.matchStats) {
    for (const f of state.activeFactions) {
      const owned = cachedOwned[f] ? cachedOwned[f].length : 0;
      if (owned > (state.matchStats.peakTurf[f] || 0)) {
        state.matchStats.peakTurf[f] = owned;
      }
    }
  }

  for (const f of state.activeFactions) {
    if (!state.factionAlive[f]) continue;
    const isHostPlayer = f === Faction.PLAYER && !state.spectatorMode;
    const isRemoteHuman = !isHostPlayer && state.net && state.net.isHumanFaction(f);

    const allowedRanks = new Set();
    let wantUnderboss = true;
    let wantCaptain = true;
    let wantSoldier = true;

    if (isHostPlayer) {
      wantUnderboss = state.autoRecruitUnderboss;
      wantCaptain = state.autoRecruitCaptain;
      wantSoldier = state.autoRecruitSoldier;
    } else if (isRemoteHuman) {
      const prefs = state.factionRecruitmentPrefs[f];
      if (prefs) {
        wantUnderboss = prefs.autoUnderboss;
        wantCaptain = prefs.autoCaptain;
        wantSoldier = prefs.autoSoldier;
      }
    }
    if (wantUnderboss) allowedRanks.add(UnitRank.UNDERBOSS);
    if (wantCaptain) allowedRanks.add(UnitRank.CAPTAIN);
    if (wantSoldier) allowedRanks.add(UnitRank.SOLDIER);

    const ownedBlocks = cachedOwned[f].length;
    const limits = {
      [UnitRank.UNDERBOSS]: getFactionRankLimit(f, UnitRank.UNDERBOSS, ownedBlocks),
      [UnitRank.CAPTAIN]: getFactionRankLimit(f, UnitRank.CAPTAIN, ownedBlocks),
      [UnitRank.SOLDIER]: getFactionRankLimit(f, UnitRank.SOLDIER, ownedBlocks),
    };
    const spawnQueue = buildSafehouseSpawnQueue(f, cachedOwned[f]);
    const activeSafehouses = spawnQueue.length;
    const rankBudget = {
      [UnitRank.UNDERBOSS]: recruitBudgetForRank(UnitRank.UNDERBOSS, activeSafehouses),
      [UnitRank.CAPTAIN]: recruitBudgetForRank(UnitRank.CAPTAIN, activeSafehouses),
      [UnitRank.SOLDIER]: recruitBudgetForRank(UnitRank.SOLDIER, activeSafehouses),
    };
    const budget = recruitBudgetTotal(activeSafehouses);
    const blockedRanks = new Set();
    let recruited = 0;
    let spawnCursor = 0;
    while (recruited < budget) {
      const rank = chooseBalancedRecruitRank(
        f,
        cachedCounts[f],
        limits,
        allowedRanks,
        blockedRanks
      );
      if (!rank) break;
      if ((rankBudget[rank] || 0) <= 0) {
        blockedRanks.add(rank);
        continue;
      }
      const preferredChunk = spawnQueue.length
        ? spawnQueue[spawnCursor % spawnQueue.length]
        : null;
      if (
        recruitUnit(
          f,
          rank,
          !isHostPlayer,
          cachedCounts,
          cachedOwned[f],
          spawnQueue,
          preferredChunk
        )
      ) {
        recruited++;
        rankBudget[rank]--;
        if (rankBudget[rank] <= 0) blockedRanks.add(rank);
        spawnCursor++;
      } else {
        blockedRanks.add(rank);
      }
    }
  }

  // Police heat is evaluated after income/recruitment so raids use the current turf.
  processPoliceTick();

  state.minimapCacheTimer = 1.0;
  const grossIncome = {};
  const upkeep = {};
  const safehouseUpkeep = {};
  const safehouseCount = {};
  const activeSafehouseCount = {};
  const legalAdmin = {};
  const crewCorruption = {};
  const turfAdmin = {};
  const heat = {};
  const totalExpenses = {};
  const net = {};
  for (const faction of Object.keys(summary.factions)) {
    const row = summary.factions[faction];
    grossIncome[faction] = row.grossIncome;
    upkeep[faction] = row.upkeep;
    safehouseUpkeep[faction] = row.safehouseUpkeep;
    safehouseCount[faction] = row.safehouseCount;
    activeSafehouseCount[faction] = row.activeSafehouseCount;
    legalAdmin[faction] = { percent: row.legalAdminPercent, cost: row.legalAdminCost };
    crewCorruption[faction] = { percent: row.crewCorruptionPercent, cost: row.crewCorruptionCost };
    turfAdmin[faction] = { percent: row.turfAdminPercent, cost: row.turfAdminCost };
    heat[faction] = row.totalHeat;
    totalExpenses[faction] = row.totalExpenses;
    net[faction] = row.net;
  }
  invalidateEconomySummary();
  emit('hour:tick', {
    hour: state.gameHour,
    grossIncome,
    upkeep,
    safehouseUpkeep,
    safehouseCount,
    activeSafehouseCount,
    legalAdmin,
    crewCorruption,
    turfAdmin,
    heat,
    totalExpenses,
    net,
    treasuries: { ...state.treasuries },
  });
}
