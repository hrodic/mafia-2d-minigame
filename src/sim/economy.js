// Faction economy: upkeep, hourly neighborhood income and the recruitment tick.

import { Faction, UnitRank } from '../config/enums.js';
import {
  UPKEEP_SOLDIER,
  UPKEEP_CAPTAIN,
  UPKEEP_UNDERBOSS,
  CREW_CORRUPTION_MAX_PERCENT,
  TURF_ADMIN_MAX_PERCENT,
  RECRUIT_MIN_PER_TICK,
  RECRUIT_TURF_DIVISOR,
} from '../config/balance.js';
import { state } from '../core/state.js';
import { emit } from '../core/events.js';
import { updateWeatherForHour } from '../core/weather.js';
import {
  buildSpawnQueue,
  chooseBalancedRecruitRank,
  getFactionRankLimit,
  getUnitCaps,
  recruitUnit,
} from './units.js';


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

/** Linear turf administration: 0% at zero turf, 40% at full map ownership. */
export function turfAdminPercent(ownedTurf, totalTurf) {
  const total = Math.max(0, Number(totalTurf) || 0);
  if (total <= 0) return 0;
  const owned = Math.max(0, Number(ownedTurf) || 0);
  return Math.min(TURF_ADMIN_MAX_PERCENT, (owned / total) * TURF_ADMIN_MAX_PERCENT);
}

/**
 * One economy snapshot per faction. `net` is gross income minus upkeep, crew
 * corruption and turf administration. Costs are rounded to whole dollars.
 */
export function calculateEconomySummary() {
  const incomeTotals = recalculateHourlyIncome();
  const upkeepTotals = calculateFactionUpkeep();
  const turfCounts = {};
  const crewCounts = {};
  for (const faction of Object.keys(incomeTotals)) {
    turfCounts[faction] = 0;
    crewCounts[faction] = 0;
  }

  const totalTurf = state.world && state.world.chunks ? state.world.chunks.size : 0;
  for (const chunk of state.world.chunks.values()) {
    if (turfCounts[chunk.faction] !== undefined) turfCounts[chunk.faction]++;
  }
  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (!unit || unit.rank === UnitRank.BOSS) continue;
    if (crewCounts[unit.faction] !== undefined) crewCounts[unit.faction]++;
  }

  const crewCap = getCrewCapTotal();
  const factions = {};
  for (const faction of Object.keys(incomeTotals)) {
    const grossIncome = incomeTotals[faction] || 0;
    const upkeep = upkeepTotals[faction] || 0;
    const crewCount = crewCounts[faction] || 0;
    const turfCount = turfCounts[faction] || 0;
    const crewCorruption = crewCorruptionPercent(crewCount, crewCap);
    const turfAdmin = turfAdminPercent(turfCount, totalTurf);
    const crewCorruptionCost = Math.round((grossIncome * crewCorruption) / 100);
    const turfAdminCost = Math.round((grossIncome * turfAdmin) / 100);
    const totalExpenses = upkeep + crewCorruptionCost + turfAdminCost;
    factions[faction] = {
      grossIncome,
      upkeep,
      turfCount,
      crewCount,
      crewCorruptionPercent: crewCorruption,
      crewCorruptionCost,
      turfAdminPercent: turfAdmin,
      turfAdminCost,
      totalExpenses,
      net: grossIncome - totalExpenses,
    };
  }

  return { factions, totalTurf, crewCap };
}

export function processHourlyTick() {
  state.gameHour = (state.gameHour + 1) % 24;
  updateWeatherForHour(state.weather, state.gameHour);
  const summary = calculateEconomySummary();

  for (const f of state.activeFactions) {
    if (!state.factionAlive[f]) continue;
    state.treasuries[f] += summary.factions[f]?.net || 0;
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

  for (const f of state.activeFactions) {
    if (!state.factionAlive[f]) continue;
    const isHostPlayer = f === Faction.PLAYER;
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

    const limits = {
      [UnitRank.UNDERBOSS]: getFactionRankLimit(f, UnitRank.UNDERBOSS),
      [UnitRank.CAPTAIN]: getFactionRankLimit(f, UnitRank.CAPTAIN),
      [UnitRank.SOLDIER]: getFactionRankLimit(f, UnitRank.SOLDIER),
    };
    const budget = Math.max(
      RECRUIT_MIN_PER_TICK,
      Math.floor(cachedOwned[f].length / RECRUIT_TURF_DIVISOR)
    );
    const spawnQueue = buildSpawnQueue(f, cachedOwned[f]);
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
        spawnCursor++;
      } else {
        blockedRanks.add(rank);
      }
    }
  }

  state.minimapCacheTimer = 1.0;
  const grossIncome = {};
  const upkeep = {};
  const crewCorruption = {};
  const turfAdmin = {};
  const totalExpenses = {};
  const net = {};
  for (const faction of Object.keys(summary.factions)) {
    const row = summary.factions[faction];
    grossIncome[faction] = row.grossIncome;
    upkeep[faction] = row.upkeep;
    crewCorruption[faction] = { percent: row.crewCorruptionPercent, cost: row.crewCorruptionCost };
    turfAdmin[faction] = { percent: row.turfAdminPercent, cost: row.turfAdminCost };
    totalExpenses[faction] = row.totalExpenses;
    net[faction] = row.net;
  }
  emit('hour:tick', {
    hour: state.gameHour,
    grossIncome,
    upkeep,
    crewCorruption,
    turfAdmin,
    totalExpenses,
    net,
    treasuries: { ...state.treasuries },
  });
}
