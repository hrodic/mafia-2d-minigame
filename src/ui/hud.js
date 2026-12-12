// HUD: top-bar stats, recruit controls, sprint/timer bars and standings board.

import { Faction, UnitRank } from '../config/enums.js';
import {
  BOSS_MAX_HP,
  MAX_BOSS_ARMOR,
  COST_SOLDIER,
  COST_CAPTAIN,
  COST_UNDERBOSS,
  UPKEEP_SOLDIER,
  UPKEEP_CAPTAIN,
  UPKEEP_UNDERBOSS,
  POLICE_TUNING,
  SAFEHOUSE_TUNING,
} from '../config/balance.js';
import { SPRINT_MAX_DURATION, SPRINT_COOLDOWN_DURATION } from '../config/constants.js';
import { FACTION_META } from '../config/organizations.js';
import { state, getLocalFaction, getHudFaction, getHudBoss, isHudBossAlive } from '../core/state.js';
import { isDayHour, isRaining } from '../core/weather.js';
import {
  clampPlayerSpawnCaps,
  getFactionSupportedCaps,
  getUnitCaps,
  getUnitCapMin,
} from '../sim/units.js';
import { calculateEconomySummary } from '../sim/economy.js';
import { safehouseBuildState } from '../sim/safehouse.js';
import { setPortraitImage } from './factionArt.js';


function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

// --- live action feed ------------------------------------------------------
export const EVENT_FEED_CAP = 100;

const FEED_ICONS = {
  boss: '☠',
  eliminated: '🏴',
  raid: '🚨',
  'raid-cleared': '✅',
  capture: '🚩',
  landmark: '⭐',
  safehouse: '⌂',
  info: '•',
};

let lastEventFeedSignature = '';

/**
 * Prepend one live-feed entry (newest first) and cap the list.
 * HUD rendering happens on the normal cadence, not inside this call.
 */
export function pushEventFeed(entry) {
  if (!entry || !entry.text) return null;
  if (!Array.isArray(state.eventFeed)) state.eventFeed = [];
  state.eventFeed.unshift({
    kind: entry.kind || 'info',
    text: String(entry.text),
    x: Number.isFinite(entry.x) ? entry.x : null,
    y: Number.isFinite(entry.y) ? entry.y : null,
    faction: entry.faction ?? null,
    icon: entry.icon || null,
    color: entry.color || null,
    iconScale: Number.isFinite(entry.iconScale) ? entry.iconScale : null,
    hour: Number.isFinite(entry.hour) ? entry.hour : state.gameHour,
  });
  if (state.eventFeed.length > EVENT_FEED_CAP) state.eventFeed.length = EVENT_FEED_CAP;
  lastEventFeedSignature = '';
  return state.eventFeed[0];
}

/** Empty the live feed (match reset). */
export function clearEventFeed() {
  if (Array.isArray(state.eventFeed)) state.eventFeed.length = 0;
  else state.eventFeed = [];
  lastEventFeedSignature = '';
}

let eventFeedCollapsed = false;

/** Collapse/expand the live feed while keeping its header visible. */
export function toggleEventFeed(forceCollapsed) {
  const panel = document.getElementById('event-feed');
  const list = document.getElementById('event-feed-list');
  const button = document.getElementById('btn-event-feed-toggle');
  if (!panel || !list || !button) return eventFeedCollapsed;
  const collapsed = typeof forceCollapsed === 'boolean'
    ? forceCollapsed
    : !panel.classList.contains('is-collapsed');
  eventFeedCollapsed = collapsed;
  panel.classList.toggle('is-collapsed', collapsed);
  list.classList.toggle('hidden', collapsed);
  button.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  button.setAttribute('aria-label', collapsed ? 'Expand live feed' : 'Collapse live feed');
  button.setAttribute('title', collapsed ? 'Expand live feed' : 'Collapse live feed');
  button.textContent = collapsed ? '▾' : '▴';
  return collapsed;
}

/** Collapse/expand the persistent police raid tracker details. */
export function togglePoliceAlertDetails(forceExpanded) {
  const details = document.getElementById('police-alert-details');
  const button = document.getElementById('btn-police-alert-toggle');
  if (!details || !button) return false;
  const expanded = typeof forceExpanded === 'boolean'
    ? forceExpanded
    : details.classList.contains('hidden');
  details.classList.toggle('hidden', !expanded);
  button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  button.setAttribute('aria-label', expanded ? 'Collapse raid details' : 'Expand raid details');
  button.textContent = expanded ? '▴' : '▾';
  return expanded;
}

function setBarFill(el, ratio) {
  if (!el) return;
  const value = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  el.style.transform = `scaleX(${value})`;
}

/** One decimal at most; whole values stay clean (25%, 0.7%). */
function formatPercent(value) {
  const n = Number.isFinite(value) ? Math.round(value * 10) / 10 : 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function formatPenalty(cost, percent) {
  const money = cost > 0 ? `-$${cost.toLocaleString()}` : '$0';
  return `${money} (${formatPercent(percent)}%)`;
}

function setCapButtonState(el, disabled) {
  if (!el) return;
  el.disabled = disabled;
  el.setAttribute('aria-disabled', disabled ? 'true' : 'false');
}

function syncCapButtons() {
  const { maxSoldiers, maxCaptains, maxUnderbosses } = getUnitCaps();
  const entries = [
    ['soldier', UnitRank.SOLDIER, maxSoldiers],
    ['captain', UnitRank.CAPTAIN, maxCaptains],
    ['underboss', UnitRank.UNDERBOSS, maxUnderbosses],
  ];
  for (const [key, rank, max] of entries) {
    const value = state.playerSpawnCaps[rank];
    const min = getUnitCapMin(rank);
    const atMin = value <= min;
    const atMax = value >= max;
    setCapButtonState(document.getElementById(`btn-cap-${key}-min`), atMin);
    setCapButtonState(document.getElementById(`btn-cap-${key}-dec`), atMin);
    setCapButtonState(document.getElementById(`btn-cap-${key}-max`), atMax);
    setCapButtonState(document.getElementById(`btn-cap-${key}-inc`), atMax);
  }
}

export function setRecruitCapMin(rank) {
  state.playerSpawnCaps[rank] = getUnitCapMin(rank);
  syncRecruitButtonLabels();
}

export function setRecruitCapMax(rank) {
  const { maxSoldiers, maxCaptains, maxUnderbosses } = getUnitCaps();
  const max = rank === UnitRank.SOLDIER
    ? maxSoldiers
    : rank === UnitRank.CAPTAIN
      ? maxCaptains
      : maxUnderbosses;
  state.playerSpawnCaps[rank] = max;
  syncRecruitButtonLabels();
}

/** Collapse/expand the faction leaderboard while keeping its header visible. */
export function toggleFactionBoard(forceCollapsed) {
  const panel = document.getElementById('faction-board');
  const body = document.getElementById('faction-board-body');
  const button = document.getElementById('btn-faction-collapse');
  if (!panel || !body || !button) return;
  const collapsed = typeof forceCollapsed === 'boolean'
    ? forceCollapsed
    : !body.classList.contains('hidden');
  body.classList.toggle('hidden', collapsed);
  panel.classList.toggle('is-collapsed', collapsed);
  button.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  button.setAttribute('aria-label', collapsed ? 'Expand faction leaderboard' : 'Collapse faction leaderboard');
  button.textContent = collapsed ? '▾' : '▴';
}

/**
 * Toggle the spectator camera follow target from a leaderboard row.
 * Returns the new target (null when released) or undefined when not spectating.
 */
export function toggleSpectateFollow(faction) {
  if (!state.isSpectating) return undefined;
  state.spectateFollowFaction = state.spectateFollowFaction === faction ? null : faction;
  return state.spectateFollowFaction;
}

/** Collapse/expand the crew panel while keeping its summary visible. */
export function toggleCrewPanel(forceCollapsed) {
  const panel = document.getElementById('management-panel');
  const body = document.getElementById('management-body');
  const button = document.getElementById('btn-management-collapse');
  if (!panel || !body || !button) return;
  const collapsed = typeof forceCollapsed === 'boolean'
    ? forceCollapsed
    : !body.classList.contains('hidden');
  body.classList.toggle('hidden', collapsed);
  panel.classList.toggle('is-collapsed', collapsed);
  button.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  button.setAttribute('aria-label', collapsed ? 'Expand crew management' : 'Collapse crew management');
  button.textContent = collapsed ? '▾' : '▴';
}

const hudEls = {
  statsBadge: document.getElementById('stats-badge'),
  hpBarFill: document.getElementById('hp-bar-fill'),
  hpText: document.getElementById('hp-text'),
  cashText: document.getElementById('cash-text'),
  hourText: document.getElementById('hour-text'),
  hourIcon: document.getElementById('hour-icon'),
  rainIcon: document.getElementById('rain-icon'),
  tickBarFill: document.getElementById('tick-bar-fill'),
  armorBox: document.getElementById('armor-hud-box'),
  armorBarFill: document.getElementById('armor-bar-fill'),
  armorText: document.getElementById('armor-text'),
  sprintBar: document.getElementById('sprint-bar-fill'),
  sprintText: document.getElementById('sprint-text'),
  factionBoard: document.getElementById('faction-board'),
  factionBoardBody: document.getElementById('faction-board-body'),
  factionCountLabel: document.getElementById('faction-count-label'),
  policeAlert: document.getElementById('police-alert'),
  policeAlertText: document.getElementById('police-alert-text'),
  policeAlertCops: document.getElementById('police-alert-cops'),
  policeAlertSpecial: document.getElementById('police-alert-special'),
  policeAlertKills: document.getElementById('police-alert-kills'),
  policeAlertTargets: document.getElementById('police-alert-targets'),
  eventFeedList: document.getElementById('event-feed-list'),
  eventFeedCount: document.getElementById('event-feed-count'),
  totalCash: document.getElementById('mgmt-total-cash'),
  incomeTurf: document.getElementById('mgmt-income-turf'),
  crewSupport: document.getElementById('mgmt-crew-support'),
  totalGross: document.getElementById('mgmt-total-gross'),
  totalNet: document.getElementById('mgmt-total-net'),
  expensesCrew: document.getElementById('mgmt-expenses-crew'),
  totalUpkeep: document.getElementById('mgmt-total-upkeep'),
  crewCorruption: document.getElementById('mgmt-crew-corruption'),
  turfAdmin: document.getElementById('mgmt-turf-admin'),
  legalAdmin: document.getElementById('mgmt-legal-admin'),
  safehouseUpkeep: document.getElementById('mgmt-safehouse-upkeep'),
  safehouseCount: document.getElementById('mgmt-safehouse-count'),
  safehouseStatus: document.getElementById('mgmt-safehouse-status'),
  buildSafehouse: document.getElementById('btn-build-safehouse'),
  totalExpenses: document.getElementById('mgmt-total-expenses'),
};

function syncRankAliveCounts() {
  const myFac = getLocalFaction();
  const counts = {
    [UnitRank.SOLDIER]: 0,
    [UnitRank.CAPTAIN]: 0,
    [UnitRank.UNDERBOSS]: 0,
  };
  for (const unit of state.npcs) {
    if (unit.faction === myFac && counts[unit.rank] !== undefined) counts[unit.rank]++;
  }
  for (const [key, rank] of [
    ['soldier', UnitRank.SOLDIER],
    ['captain', UnitRank.CAPTAIN],
    ['underboss', UnitRank.UNDERBOSS],
  ]) {
    const el = document.getElementById(`mgmt-alive-${key}`);
    if (!el) continue;
    const alive = counts[rank];
    el.textContent = `(${alive} alive)`;
    el.classList.toggle('is-zero', alive === 0);
  }
}

export function syncSafehousePanel() {
  const faction = getLocalFaction();
  const info = safehouseBuildState(faction);
  const buildingTicksLeft = info.building
    ? Math.max(
        0,
        (Number(info.building.safehouse?.readyTick) || 0) -
          (Number(state.matchStats?.ticksElapsed) || 0)
      )
    : 0;
  if (hudEls.safehouseCount) {
    hudEls.safehouseCount.textContent = `${info.count}/${info.limit}`;
    hudEls.safehouseCount.title =
      `${info.count} of ${info.limit} Safehouses used · ` +
      `active ${info.activeCount} · cost $${info.cost.toLocaleString()} · upkeep $${info.upkeep}/hr`;
  }
  if (hudEls.safehouseStatus) {
    if (info.building) {
      hudEls.safehouseStatus.textContent =
        `Under construction · ${buildingTicksLeft} tick${buildingTicksLeft === 1 ? '' : 's'} left` +
        ' · recruitment paused';
    } else if (info.activeCount === 0) {
      hudEls.safehouseStatus.textContent =
        `Recruitment halted — no active Safehouse. ${info.message}`;
    } else if (!info.hasSafeSpawnPoint) {
      hudEls.safehouseStatus.textContent =
        `All Safehouses contested — recruitment waiting. ${info.message}`;
    } else {
      hudEls.safehouseStatus.textContent = info.message;
    }
    hudEls.safehouseStatus.classList.toggle('is-ready', info.canBuild);
    hudEls.safehouseStatus.classList.toggle(
      'is-warning',
      info.activeCount === 0 || !info.hasSafeSpawnPoint
    );
  }
  if (hudEls.buildSafehouse) {
    hudEls.buildSafehouse.disabled = !info.canBuild;
    hudEls.buildSafehouse.setAttribute('aria-disabled', info.canBuild ? 'false' : 'true');
    hudEls.buildSafehouse.textContent =
      info.cost > 0
        ? `Build Safehouse · $${info.cost.toLocaleString()}`
        : 'Build Safehouse';
    hudEls.buildSafehouse.title = info.canBuild
      ? `Build a Safehouse here for $${info.cost.toLocaleString()} (C)`
      : info.message;
  }
}

export function syncRecruitButtonLabels() {
  clampPlayerSpawnCaps();
  const myFac = getLocalFaction();
  const { maxSoldiers, maxCaptains, maxUnderbosses } = getUnitCaps();
  const supported = getFactionSupportedCaps(myFac);
  const pRanks = (FACTION_META[myFac] || FACTION_META[Faction.PLAYER]).ranks;
  const setSwitch = (buttonId, labelId, on, rankName) => {
    const button = document.getElementById(buttonId);
    if (button) {
      button.setAttribute('aria-checked', on ? 'true' : 'false');
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-label', `Auto-spawn ${rankName}`);
    }
    const label = document.getElementById(labelId);
    if (label) label.textContent = on ? 'ON' : 'OFF';
  };
  setSwitch('btn-toggle-soldier', 'mgmt-auto-soldier', state.autoRecruitSoldier, pRanks.SOLDIER);
  setSwitch('btn-toggle-captain', 'mgmt-auto-captain', state.autoRecruitCaptain, pRanks.CAPTAIN);
  setSwitch('btn-toggle-underboss', 'mgmt-auto-underboss', state.autoRecruitUnderboss, pRanks.UNDERBOSS);
  document.getElementById('mgmt-rank-soldier').textContent = pRanks.SOLDIER;
  document.getElementById('mgmt-rank-captain').textContent = pRanks.CAPTAIN;
  document.getElementById('mgmt-rank-underboss').textContent = pRanks.UNDERBOSS;

  const setEconomy = (key, cost, upkeep) => {
    const price = document.getElementById(`mgmt-price-${key}`);
    const upkeepEl = document.getElementById(`mgmt-upkeep-${key}`);
    if (price) price.textContent = `$${cost.toLocaleString()}`;
    if (upkeepEl) upkeepEl.textContent = `-$${upkeep}/hr upkeep`;
  };
  setEconomy('soldier', COST_SOLDIER, UPKEEP_SOLDIER);
  setEconomy('captain', COST_CAPTAIN, UPKEEP_CAPTAIN);
  setEconomy('underboss', COST_UNDERBOSS, UPKEEP_UNDERBOSS);

  const supportFor = (rank) =>
    rank === UnitRank.UNDERBOSS
      ? supported.maxUnderbosses
      : rank === UnitRank.CAPTAIN
        ? supported.maxCaptains
        : supported.maxSoldiers;
  const setCapLabel = (key, rank, max) => {
    const el = document.getElementById(`cap-${key}-label`);
    if (!el) return;
    const min = getUnitCapMin(rank);
    const supportMax = supportFor(rank);
    el.textContent = `${state.playerSpawnCaps[rank]}/${max}`;
    el.title =
      `${pRanks[rank]} target ${state.playerSpawnCaps[rank]} · ` +
      `supported now ${supportMax} · full-map max ${max}`;
    el.setAttribute(
      'aria-label',
      `${pRanks[rank]} target ${state.playerSpawnCaps[rank]}, supported now ${supportMax}, full-map maximum ${max}, minimum ${min}`
    );
    if (el.parentElement) {
      el.parentElement.title =
        `${pRanks[rank]} target / full-map max · supported now ${supportMax}`;
    }
  };
  setCapLabel('soldier', UnitRank.SOLDIER, maxSoldiers);
  setCapLabel('captain', UnitRank.CAPTAIN, maxCaptains);
  setCapLabel('underboss', UnitRank.UNDERBOSS, maxUnderbosses);

  syncCapButtons();
  syncRankAliveCounts();
}

function collectPoliceStats() {
  let cops = 0;
  let special = 0;
  const targets = new Set();
  for (const unit of state.npcs) {
    if (!unit || unit.faction !== Faction.POLICE) continue;
    if (unit.alive === false || unit.hp <= 0) continue;
    if (unit.rank === UnitRank.SPECIAL_FORCE) special++;
    else cops++;
    if (unit.policeTarget) targets.add(unit.policeTarget);
  }
  return { total: cops + special, cops, special, targets: [...targets] };
}

/** Keep the police tracker visible while any living police unit remains. */
function syncPoliceAlert() {
  if (!hudEls.policeAlert) return;
  const stats = collectPoliceStats();
  const alive = stats.total > 0;
  hudEls.policeAlert.classList.toggle('hidden', !alive);
  if (!alive) {
    hudEls.policeAlert.classList.remove('is-pulsing');
    return;
  }
  if (hudEls.policeAlertText && !hudEls.policeAlert.classList.contains('is-pulsing')) {
    hudEls.policeAlertText.textContent =
      `${stats.total} police ${stats.total === 1 ? 'unit' : 'units'} active`;
  }
  if (hudEls.policeAlertCops) hudEls.policeAlertCops.textContent = String(stats.cops);
  if (hudEls.policeAlertSpecial) hudEls.policeAlertSpecial.textContent = String(stats.special);
  if (hudEls.policeAlertKills) {
    hudEls.policeAlertKills.textContent = String(state.factionKills?.[Faction.POLICE] || 0);
  }
  if (hudEls.policeAlertTargets) {
    hudEls.policeAlertTargets.textContent = stats.targets.length
      ? stats.targets.map((f) => FACTION_META[f]?.name || String(f)).join(', ')
      : '—';
  }
}

function renderEventFeed() {
  const list = hudEls.eventFeedList;
  if (!list) return;
  const entries = Array.isArray(state.eventFeed) ? state.eventFeed : [];
  const signature = entries
    .map(
      (entry) =>
        `${entry.kind}|${entry.text}|${entry.x}|${entry.y}|${entry.hour}|${entry.icon}|${entry.color}|${entry.iconScale}`
    )
    .join('\n');
  if (signature === lastEventFeedSignature) return;
  lastEventFeedSignature = signature;
  if (entries.length === 0) {
    list.innerHTML = '<div class="event-feed-empty">Waiting for action…</div>';
  } else {
    list.innerHTML = entries
      .map((entry) => {
        const x = Number.isFinite(entry.x) ? entry.x : null;
        const y = Number.isFinite(entry.y) ? entry.y : null;
        const clickable = x !== null && y !== null;
        const icon = entry.icon || FEED_ICONS[entry.kind] || FEED_ICONS.info;
        const iconStyles = [];
        if (entry.color) iconStyles.push(`color:${entry.color}`);
        if (Number.isFinite(entry.iconScale) && entry.iconScale !== 1) {
          iconStyles.push(`font-size:${entry.iconScale}em`);
        }
        const iconStyle = iconStyles.length ? ` style="${iconStyles.join(';')}"` : '';
        const hour = Number.isFinite(entry.hour)
          ? `${String(entry.hour).padStart(2, '0')}:00`
          : '';
        const panAttrs = clickable
          ? `data-feed-x="${Math.round(x)}" data-feed-y="${Math.round(y)}" title="Pan camera to this event"`
          : 'disabled';
        return `<button type="button" class="event-feed-row ${clickable ? 'is-pan' : ''}" ${panAttrs}>` +
          `<span class="event-feed-icon"${iconStyle} aria-hidden="true">${icon}</span>` +
          `<span class="event-feed-text">${escapeHtml(entry.text)}</span>` +
          `<span class="event-feed-time">${hour}</span>` +
          `</button>`;
      })
      .join('');
  }
  if (hudEls.eventFeedCount) hudEls.eventFeedCount.textContent = String(entries.length);
}

// Brand-block Boss portrait. Cached by faction so the 4 Hz HUD tick costs a string compare.
let brandPortraitKey = '';

/** Show the local seat's Boss portrait in the header, or the fallback bust when spectating. */
function syncBrandPortrait(faction) {
  const img = document.getElementById('hud-logo-portrait');
  if (!img) return;
  const meta = state.spectatorMode ? null : FACTION_META[faction] || null;
  const key = meta ? `${faction}:${meta.id || ''}:${meta.paletteId || ''}` : 'none';
  if (key === brandPortraitKey) return;
  brandPortraitKey = key;
  setPortraitImage(img, meta);
}

export function updateHUD() {
  const myFac = getLocalFaction();
  const hudFac = getHudFaction();
  const myBoss = getHudBoss();
  const myAlive = isHudBossAlive();
  syncBrandPortrait(myFac);

  const hpVal = myAlive ? Math.max(0, Math.round(myBoss.hp)) : 0;
  const maxHpVal = myBoss.maxHp || BOSS_MAX_HP;
  setBarFill(hudEls.hpBarFill, hpVal / maxHpVal);
  hudEls.hpText.textContent = `${hpVal}/${maxHpVal}`;

  const armorVal = myAlive ? Math.max(0, Math.round(myBoss.armor || 0)) : 0;
  if (armorVal > 0) {
    hudEls.armorBox.classList.remove('hidden');
    hudEls.armorBox.classList.add('flex');
    setBarFill(hudEls.armorBarFill, armorVal / MAX_BOSS_ARMOR);
    hudEls.armorText.textContent = `${armorVal}`;
  } else {
    hudEls.armorBox.classList.add('hidden');
    hudEls.armorBox.classList.remove('flex');
  }

  const myCash = state.treasuries[hudFac] || 0;
  hudEls.cashText.textContent = myCash < 0
    ? `-$${Math.abs(myCash).toLocaleString()}`
    : `$${myCash.toLocaleString()}`;
  hudEls.cashText.classList.toggle('is-negative', myCash < 0);
  syncRecruitButtonLabels();
  syncSafehousePanel();

  if (myBoss.sprintCooldown > 0) {
    setBarFill(
      hudEls.sprintBar,
      (SPRINT_COOLDOWN_DURATION - myBoss.sprintCooldown) / SPRINT_COOLDOWN_DURATION
    );
    hudEls.sprintText.textContent = `${myBoss.sprintCooldown.toFixed(1)}s`;
  } else if (myBoss.isSprinting) {
    setBarFill(
      hudEls.sprintBar,
      (SPRINT_MAX_DURATION - myBoss.sprintTimer) / SPRINT_MAX_DURATION
    );
    hudEls.sprintText.textContent = 'RUN';
  } else {
    setBarFill(hudEls.sprintBar, 1);
    hudEls.sprintText.textContent = 'RDY';
  }

  const hourStr = String(state.gameHour).padStart(2, '0') + ':00';
  hudEls.hourText.textContent = hourStr;
  const daytime = isDayHour(state.gameHour);
  if (hudEls.hourIcon) {
    hudEls.hourIcon.textContent = daytime ? '☀️' : '🌙';
    hudEls.hourIcon.title = daytime ? 'Day' : 'Night';
  }
  if (hudEls.rainIcon) {
    const raining = isRaining(state.weather);
    hudEls.rainIcon.classList.toggle('hidden', !raining);
    hudEls.rainIcon.setAttribute('aria-hidden', raining ? 'false' : 'true');
  }
  setBarFill(hudEls.tickBarFill, state.tickTimer / (state.tickDuration || 1));

  const economy = calculateEconomySummary();
  const myEconomy = economy.factions[hudFac] || {
    grossIncome: 0,
    upkeep: 0,
    safehouseUpkeep: 0,
    safehouseCount: 0,
    activeSafehouseCount: 0,
    turfCount: 0,
    crewCount: 0,
    supportedCrew: 0,
    legalAdminPercent: 0,
    legalAdminCost: 0,
    crewCorruptionPercent: 0,
    crewCorruptionCost: 0,
    turfAdminPercent: 0,
    turfAdminCost: 0,
    baseHeat: 0,
    killHeat: 0,
    totalHeat: 0,
    totalExpenses: 0,
    net: 0,
  };
  if (hudEls.totalCash) {
    hudEls.totalCash.textContent = myCash < 0
      ? `-$${Math.abs(myCash).toLocaleString()}`
      : `$${myCash.toLocaleString()}`;
    hudEls.totalCash.classList.toggle('is-negative', myCash < 0);
  }
  if (hudEls.incomeTurf) {
    hudEls.incomeTurf.textContent = `${myEconomy.turfCount} turf`;
  }
  if (hudEls.crewSupport) {
    hudEls.crewSupport.textContent = `${myEconomy.supportedCrew || 0} crew`;
  }
  if (hudEls.totalGross) {
    hudEls.totalGross.textContent = `+$${myEconomy.grossIncome.toLocaleString()}/hr`;
  }
  if (hudEls.expensesCrew) {
    hudEls.expensesCrew.textContent =
      `${myEconomy.crewCount}/${myEconomy.supportedCrew || 0} crew`;
  }
  if (hudEls.totalUpkeep) {
    hudEls.totalUpkeep.textContent = myEconomy.upkeep > 0
      ? `-$${myEconomy.upkeep.toLocaleString()}/hr`
      : '$0/hr';
  }
  if (hudEls.safehouseUpkeep) {
    hudEls.safehouseUpkeep.textContent = myEconomy.safehouseUpkeep > 0
      ? `-$${myEconomy.safehouseUpkeep.toLocaleString()}/hr (${myEconomy.activeSafehouseCount})`
      : '$0/hr';
  }
  if (hudEls.turfAdmin) {
    hudEls.turfAdmin.textContent = formatPenalty(
      myEconomy.turfAdminCost,
      myEconomy.turfAdminPercent
    );
    hudEls.turfAdmin.title =
      `Turf administration takes ${formatPercent(myEconomy.turfAdminPercent)}% ` +
      'of the income remaining after crew upkeep and Safehouse upkeep';
  }
  if (hudEls.crewCorruption) {
    hudEls.crewCorruption.textContent = formatPenalty(
      myEconomy.crewCorruptionCost,
      myEconomy.crewCorruptionPercent
    );
  }
  if (hudEls.legalAdmin) {
    hudEls.legalAdmin.textContent = formatPenalty(
      myEconomy.legalAdminCost,
      myEconomy.legalAdminPercent
    );
    hudEls.legalAdmin.title =
      `Citywide legal and administration takes ${formatPercent(myEconomy.legalAdminPercent)}% ` +
      'of the take remaining after turf administration and crew corruption';
  }
  if (hudEls.totalExpenses) {
    hudEls.totalExpenses.textContent = myEconomy.totalExpenses > 0
      ? `-$${myEconomy.totalExpenses.toLocaleString()}/hr`
      : '$0/hr';
  }
  const blockCounts = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
  };
  const killCounts = state.factionKills || {};
  const deathCounts = state.factionDeaths || {};
  const heatCounts = {};
  for (const faction of state.activeFactions) {
    heatCounts[faction] = economy.factions[faction]?.totalHeat || 0;
    blockCounts[faction] = economy.factions[faction]?.turfCount || 0;
  }

  const totalBlocks = Math.max(1, economy.totalTurf || state.world.chunks.size);
  const myNetIncome = myEconomy.net;
  const netText = myNetIncome < 0
    ? `-$${Math.abs(myNetIncome).toLocaleString()}/hr`
    : `+$${myNetIncome.toLocaleString()}/hr`;
  if (hudEls.totalNet) {
    hudEls.totalNet.textContent = netText;
    hudEls.totalNet.classList.toggle('is-positive', myNetIncome >= 0);
    hudEls.totalNet.classList.toggle('is-negative', myNetIncome < 0);
  }
  hudEls.statsBadge.textContent =
    `Turf: ${blockCounts[hudFac] || 0}/${totalBlocks} | ` +
    `Crew: ${myEconomy.crewCount}/${myEconomy.supportedCrew || 0} ` +
    `(cap ${economy.crewCap}) | ` +
    `Heat: ${Math.floor(myEconomy.totalHeat || 0)}% | Net: ${netText}`;

  if (hudEls.factionCountLabel) {
    hudEls.factionCountLabel.textContent = `${state.activeFactions.length} syndicates`;
  }

  let boardHtml = `
      <div class="grid grid-cols-[1fr_2.4rem_2.3rem_2.6rem_3.1rem] gap-1 mt-1 text-[9px] font-bold uppercase tracking-wider text-zinc-500">
        <span>Syndicate</span>
        <span class="text-right" title="Neighborhoods controlled">Turf</span>
        <span class="text-right" title="Enemy units killed">Kills</span>
        <span class="text-right" title="Units lost">Deaths</span>
        <span class="text-right" title="Police attention">Heat</span>
      </div>
    `;
  const ranked = [...state.activeFactions].sort(
    (a, b) =>
      (blockCounts[b] || 0) - (blockCounts[a] || 0) ||
      (killCounts[b] || 0) - (killCounts[a] || 0) ||
      (deathCounts[a] || 0) - (deathCounts[b] || 0)
  );
  ranked.forEach((f, index) => {
    const meta = FACTION_META[f];
    const alive = state.factionAlive[f];
    const isMe = !state.spectatorMode && f === myFac;
    const isFollowed = state.spectateFollowFaction === f;
    const alias = state.net && state.net.isActive() ? state.net.getAliasForFaction(f) : null;
    const displayName = alias ? `${meta.name} · ${escapeHtml(alias)}` : meta.name;
    const heat = heatCounts[f] || 0;
    const heatTone =
      heat >= POLICE_TUNING.heatThreshold + POLICE_TUNING.copStepPercent
        ? 'text-rose-300'
        : heat >= POLICE_TUNING.heatThreshold
          ? 'text-amber-300'
          : 'text-zinc-500';
    boardHtml += `
      <div class="faction-row grid grid-cols-[1fr_2.4rem_2.3rem_2.6rem_3.1rem] items-center gap-1 ${!alive ? 'opacity-45 line-through' : ''} ${isMe ? 'bg-amber-500/5 -mx-1 px-1 rounded' : ''} ${isFollowed ? 'is-followed -mx-1 px-1' : ''}"
           data-faction="${f}" data-followed="${isFollowed ? 'true' : 'false'}"
           role="button" tabindex="${state.isSpectating ? '0' : '-1'}"
           aria-pressed="${isFollowed ? 'true' : 'false'}"
           aria-label="${escapeHtml(meta.name)}${state.isSpectating ? ' — follow Boss' : ''}">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="text-[9px] font-mono text-zinc-600 w-3">${index + 1}</span>
          <span class="w-2.5 h-2.5 rounded-full flex-shrink-0" style="background:${meta.badge}"></span>
          <span class="font-bold truncate ${isMe ? 'text-amber-300' : 'text-zinc-200'}">${displayName}${isMe ? ' (You)' : ''}</span>
          ${isFollowed ? '<span class="text-[10px] leading-none" title="Camera following this Boss" aria-label="Camera following this Boss">🎥</span>' : ''}
        </div>
        <span class="text-right font-mono text-[11px] text-zinc-300">${blockCounts[f] || 0}</span>
        <span class="text-right font-mono text-[11px] ${killCounts[f] ? 'text-emerald-300' : 'text-zinc-500'}">${killCounts[f] || 0}</span>
        <span class="text-right font-mono text-[11px] ${deathCounts[f] ? 'text-rose-300' : 'text-zinc-500'}">${deathCounts[f] || 0}</span>
        <span class="text-right font-mono text-[11px] ${heatTone}" title="Police attention">${Math.floor(heat)}%</span>
      </div>
    `;
  });
  if (hudEls.factionBoardBody) hudEls.factionBoardBody.innerHTML = boardHtml;

  syncPoliceAlert();
  renderEventFeed();
}
