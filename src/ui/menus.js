// Setup modal, lobby buttons, banners, toasts and map-size controls.

import { Faction, UnitRank } from '../config/enums.js';
import {
  INCOME_TIERS,
  UNIT_CAPS,
  clampMatchUnitCaps,
  defaultMatchUnitCaps,
  getGridCrewCap,
  getGridTurfTotal,
  getGridUnitCaps,
} from '../config/balance.js';
import {
  FACTION_META,
  ORGANIZATIONS,
  ALL_ORG_IDS,
  ALL_PALETTE_IDS,
  FACTION_PALETTES,
  DEFAULT_SINGLE_BOSS_NAME,
  RANK_LABELS,
  defaultPalettesForOrgs,
  ensureUniqueOrgs,
  ensureUniquePalettes,
  sanitizeBossName,
} from '../config/organizations.js';
import { state, getLocalFaction } from '../core/state.js';
import { clearEventFeed } from './hud.js';
import { setPortraitImage } from './factionArt.js';
import { parseWorldSeed, randomWorldSeed } from '../core/rng.js';
import { getAudioCtx } from '../audio/engine.js';
import { initWorld } from '../sim/match.js';
import { buildInviteUrl } from '../net/invite.js';


let toastTimeout = null;
export function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.style.opacity = '1';
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    el.style.opacity = '0';
  }, 2400);
}

let policeAlertTimeout = null;

/** Small top-center warning for the human player whose turf is being raided. */
export function showPoliceRaidAlert(cops, turfs = 1, specialForces = 0) {
  const el = document.getElementById('police-alert');
  if (!el) return;
  const count = Math.max(0, Number(cops) || 0);
  const special = Math.max(0, Number(specialForces) || 0);
  const blocks = Math.max(1, Number(turfs) || 1);
  const text = document.getElementById('police-alert-text');
  if (text) {
    const parts = [];
    if (count > 0) parts.push(`${count} ${count === 1 ? 'cop' : 'cops'}`);
    if (special > 0) parts.push(`${special} Special Force`);
    const force = parts.length > 0 ? parts.join(' + ') : 'Police';
    const verb = count + special === 1 ? 'is' : 'are';
    const target = blocks > 1 ? `${blocks} of your blocks` : 'your turf';
    text.textContent = `${force} ${verb} hitting ${target}`;
  }
  el.classList.remove('hidden');
  el.classList.add('is-pulsing');
  clearTimeout(policeAlertTimeout);
  policeAlertTimeout = setTimeout(() => {
    // The tracker stays visible while police remain; only the pulse stops.
    el.classList.remove('is-pulsing');
    policeAlertTimeout = null;
  }, 10000);
}

/** Clear the raid alert immediately (also used by tests to cancel the timer). */
export function hidePoliceRaidAlert() {
  clearTimeout(policeAlertTimeout);
  policeAlertTimeout = null;
  const el = document.getElementById('police-alert');
  if (!el) return;
  el.classList.add('hidden');
  el.classList.remove('is-pulsing');
}

function readRequestedSeed() {
  const input = document.getElementById('world-seed-input');
  return parseWorldSeed(input ? input.value : null);
}

export function setWorldSeedDisplay(seed = state.currentWorldSeed) {
  const hud = document.getElementById('world-seed-hud');
  if (hud) {
    if (seed === null || seed === undefined) {
      hud.classList.add('hidden');
    } else {
      hud.textContent = `SEED ${seed}`;
      hud.classList.remove('hidden');
    }
  }
  const last = document.getElementById('last-world-seed');
  if (last) last.textContent = `Last: ${seed ?? '—'}`;
}

/** Open/close the compact session-info popover. Pass a boolean to force state. */
export function toggleHudInfo(forceOpen) {
  const button = document.getElementById('btn-hud-info');
  const popover = document.getElementById('hud-info-popover');
  if (!button || !popover) return;
  const open = typeof forceOpen === 'boolean'
    ? forceOpen
    : popover.classList.contains('hidden');
  popover.classList.toggle('hidden', !open);
  popover.hidden = !open;
  button.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function fallbackCopy(value) {
  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    document.execCommand('copy');
    showToast(`Seed ${value} copied`);
  } catch (_) {
    showToast('Copy failed — select the seed manually');
  }
  textarea.remove();
}

function copySeed(value) {
  if (value === null || value === undefined) {
    showToast('No world seed yet');
    return;
  }
  const text = String(value);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard
      .writeText(text)
      .then(() => showToast(`Seed ${text} copied`))
      .catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
}

export function renderFactionSlotsUI() {
  state.selectedFactionOrgs = ensureUniqueOrgs(state.selectedFactionOrgs);
  state.selectedFactionPalettes = ensureUniquePalettes(
    state.selectedFactionPalettes ?? defaultPalettesForOrgs(state.selectedFactionOrgs)
  );
  const container = document.getElementById('faction-slots-container');
  const seatLabels = ['Seat 1 (Host)', 'Seat 2', 'Seat 3', 'Seat 4'];
  const syncHostLobby = () => {
    if (state.net && state.net.mode === 'HOST') {
      state.net.updateHostLobbyUI();
      state.net.broadcastHostLobbyState();
    }
  };
  let html = '';

  for (let i = 0; i < state.activeFactionCount; i++) {
    const currentOrgId = state.selectedFactionOrgs[i];
    const org = ORGANIZATIONS[currentOrgId];
    const currentPaletteId = state.selectedFactionPalettes[i];
    const palette = FACTION_PALETTES[currentPaletteId] || FACTION_PALETTES.LIME;
    let optionsHtml = '';
    for (const id of ALL_ORG_IDS) {
      const o = ORGANIZATIONS[id];
      optionsHtml += `<option value="${id}" ${id === currentOrgId ? 'selected' : ''}>${o.ranks.BOSS} (${o.name})</option>`;
    }
    const paletteButtons = ALL_PALETTE_IDS.map((id) => {
      const p = FACTION_PALETTES[id];
      const selected = id === currentPaletteId;
      return `<button type="button" class="faction-palette-btn${selected ? ' is-selected' : ''}" data-slot-idx="${i}" data-palette="${id}" style="--swatch:${p.badge}" aria-label="${seatLabels[i]} colour: ${p.name}" aria-pressed="${selected ? 'true' : 'false'}" title="${p.name}"></button>`;
    }).join('');
    html += `
      <div class="flex flex-wrap items-center gap-2 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5">
        <div class="flex items-center gap-2 text-[11px]">
          <span class="w-2.5 h-2.5 rounded-full flex-shrink-0" style="background:${palette.badge}"></span>
          <span class="font-bold text-zinc-300 whitespace-nowrap">${seatLabels[i]}</span>
        </div>
        <div class="faction-palette-strip" role="group" aria-label="${seatLabels[i]} colour">${paletteButtons}</div>
        <select data-slot-idx="${i}" class="faction-org-select ml-auto bg-zinc-950 border border-zinc-700 text-zinc-200 text-[11px] rounded px-2 py-1 focus:outline-none focus:border-amber-500">
          ${optionsHtml}
        </select>
      </div>
    `;
  }

  container.innerHTML = html;
  container.querySelectorAll('.faction-org-select').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      const idx = Number(e.target.getAttribute('data-slot-idx'));
      const chosen = e.target.value;
      const prev = state.selectedFactionOrgs[idx];
      const conflictIdx = state.selectedFactionOrgs.findIndex((id, k) => k !== idx && id === chosen);
      if (conflictIdx !== -1) {
        state.selectedFactionOrgs[conflictIdx] = prev;
      }
      state.selectedFactionOrgs[idx] = chosen;
      renderFactionSlotsUI();
      syncHostLobby();
    });
  });
  container.querySelectorAll('.faction-palette-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-slot-idx'));
      const chosen = btn.getAttribute('data-palette');
      const prev = state.selectedFactionPalettes[idx];
      const conflictIdx = state.selectedFactionPalettes.findIndex(
        (id, k) => k !== idx && id === chosen
      );
      if (conflictIdx !== -1) {
        state.selectedFactionPalettes[conflictIdx] = prev;
      }
      state.selectedFactionPalettes[idx] = chosen;
      renderFactionSlotsUI();
      syncHostLobby();
    });
  });
  renderSetupRankLabels();
}

/** Crew-limit labels follow the host syndicate's in-world titles. */
function renderSetupRankLabels() {
  const org = ORGANIZATIONS[state.selectedFactionOrgs[0]] || ORGANIZATIONS.COSA_NOSTRA;
  const rows = [
    ['soldier', 'SOLDIER'],
    ['captain', 'CAPTAIN'],
    ['underboss', 'UNDERBOSS'],
  ];
  for (const [key, rank] of rows) {
    const label = document.getElementById(`setup-rank-${key}`);
    if (label) {
      label.textContent = org.ranks[rank] || RANK_LABELS[rank];
      label.title = `${org.name} title · ${RANK_LABELS[rank]} rank`;
    }
    const input = document.getElementById(`setup-cap-${key}`);
    if (input) input.setAttribute('aria-label', `Maximum ${org.ranks[rank] || RANK_LABELS[rank]}`);
  }
}

const CAP_RANKS = [
  { key: 'soldier', maxKey: 'maxSoldiers', min: UNIT_CAPS.minSoldiers },
  { key: 'captain', maxKey: 'maxCaptains', min: UNIT_CAPS.minCaptains },
  { key: 'underboss', maxKey: 'maxUnderbosses', min: UNIT_CAPS.minUnderbosses },
];

const MATCH_PRESETS = {
  turbo: { gridSize: 10, tickSeconds: 10, incomeTier: 'HIGH' },
  normal: { gridSize: 15, tickSeconds: 15, incomeTier: 'MID' },
  long: { gridSize: 20, tickSeconds: 25, incomeTier: 'MID' },
};

function tickSpeedLabel(seconds) {
  return seconds <= 12 ? `${seconds}s (Turbo)` : seconds <= 22 ? `${seconds}s (Normal)` : `${seconds}s (Slow)`;
}

function renderIncomeTier() {
  const income = INCOME_TIERS[state.currentIncomeTier];
  if (!income) return;
  const display = document.getElementById('income-tier-display');
  if (display) display.textContent = `$${income.min.toLocaleString()}–$${income.max.toLocaleString()} / tick`;
  document.querySelectorAll('.income-tier-btn').forEach((btn) => {
    const active = btn.getAttribute('data-income') === state.currentIncomeTier;
    btn.className = active
      ? 'income-tier-btn bg-emerald-500/20 border border-emerald-500 text-emerald-300 py-2 px-2 rounded-lg text-center transition'
      : 'income-tier-btn bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 py-2 px-2 rounded-lg text-center transition';
  });
}

function syncPresetButtons() {
  const sizeSlider = document.getElementById('map-size-slider');
  const tickSlider = document.getElementById('tick-speed-slider');
  const gridSize = Math.max(5, Math.min(25, Number(sizeSlider ? sizeSlider.value : 15) || 15));
  const tickSeconds = Math.max(10, Math.min(30, Number(tickSlider ? tickSlider.value : 10) || 10));
  document.querySelectorAll('.match-preset').forEach((btn) => {
    const preset = MATCH_PRESETS[btn.dataset.preset];
    const active = Boolean(preset)
      && preset.gridSize === gridSize
      && preset.tickSeconds === tickSeconds
      && preset.incomeTier === state.currentIncomeTier;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

/** Apply a ready-made grid / tick / income combination. */
export function applyMatchPreset(name) {
  const preset = MATCH_PRESETS[name];
  if (!preset) return;
  updateMapSizePreview(preset.gridSize);

  const tickSlider = document.getElementById('tick-speed-slider');
  if (tickSlider) tickSlider.value = String(preset.tickSeconds);
  const tickDisplay = document.getElementById('tick-speed-display');
  if (tickDisplay) tickDisplay.textContent = tickSpeedLabel(preset.tickSeconds);

  state.currentIncomeTier = preset.incomeTier;
  renderIncomeTier();
  updateMatchImpactSummary();
  if (state.net && state.net.mode === 'HOST') state.net.broadcastHostLobbyState();
}

/** Clamp the chosen crew limits to the current grid and refresh the setup sliders. */
function renderSetupCapControls() {
  const sizeSlider = document.getElementById('map-size-slider');
  const n = Math.max(5, Math.min(25, Number(sizeSlider ? sizeSlider.value : 15) || 15));
  const hard = getGridUnitCaps(n);
  state.matchUnitCaps = clampMatchUnitCaps(n, state.matchUnitCaps || {});
  for (const rank of CAP_RANKS) {
    const input = document.getElementById(`setup-cap-${rank.key}`);
    if (!input) continue;
    const max = hard[rank.maxKey];
    input.min = String(rank.min);
    input.max = String(max);
    input.value = String(state.matchUnitCaps[rank.maxKey]);
    const valueEl = document.getElementById(`setup-cap-${rank.key}-value`);
    if (valueEl) valueEl.textContent = String(state.matchUnitCaps[rank.maxKey]);
    const maxEl = document.getElementById(`setup-cap-${rank.key}-max`);
    if (maxEl) maxEl.textContent = ` / ${max}`;
    const ceilingEl = document.getElementById(`setup-cap-${rank.key}-ceiling`);
    if (ceilingEl) ceilingEl.textContent = `full-map max ${max}`;
  }
  const crewTotalEl = document.getElementById('setup-crew-total');
  if (crewTotalEl) {
    crewTotalEl.textContent = String(
      state.matchUnitCaps.maxSoldiers +
        state.matchUnitCaps.maxCaptains +
        state.matchUnitCaps.maxUnderbosses
    );
  }
  updateMatchImpactSummary();
}

/** Set one rank maximum from the setup slider, clamped to the grid ceiling. */
export function setSetupUnitCap(key, value) {
  const rank = CAP_RANKS.find((entry) => entry.key === key);
  if (!rank) return;
  state.matchUnitCaps = {
    ...state.matchUnitCaps,
    [rank.maxKey]: Number(value),
  };
  renderSetupCapControls();
}

/** One-line preview of the match shape under the current setup choices. */
export function updateMatchImpactSummary() {
  const el = document.getElementById('match-impact-summary');
  if (!el) return;
  const sizeSlider = document.getElementById('map-size-slider');
  const n = Math.max(5, Math.min(25, Number(sizeSlider ? sizeSlider.value : 15) || 15));
  const total = getGridTurfTotal(n);
  const caps = clampMatchUnitCaps(n, state.matchUnitCaps || {});
  const crewTotal = caps.maxSoldiers + caps.maxCaptains + caps.maxUnderbosses;
  const tickSlider = document.getElementById('tick-speed-slider');
  const tick = Math.max(10, Math.min(30, Number(tickSlider ? tickSlider.value : 10) || 10));
  const income = INCOME_TIERS[state.currentIncomeTier] || INCOME_TIERS.HIGH;
  const factions = Math.max(2, Math.min(4, Number(state.activeFactionCount) || 4));
  const textEl = document.getElementById('match-impact-text') || el;
  textEl.innerHTML = `
    <div class="match-impact-stat">
      <span class="match-impact-key">MAP</span>
      <span class="match-impact-value">${n}×${n}</span>
      <span class="match-impact-sub">${total.toLocaleString()} neighborhoods</span>
    </div>
    <div class="match-impact-stat">
      <span class="match-impact-key">CREW CEILING</span>
      <span class="match-impact-value">${caps.maxSoldiers} / ${caps.maxCaptains} / ${caps.maxUnderbosses}</span>
      <span class="match-impact-sub">Soldiers / Captains / Underbosses · ${crewTotal.toLocaleString()} crew total</span>
    </div>
    <div class="match-impact-stat">
      <span class="match-impact-key">TURF ECONOMY</span>
      <span class="match-impact-value">$${income.min.toLocaleString()}–$${income.max.toLocaleString()}</span>
      <span class="match-impact-sub">turf income per tick · ${tick}s ticks</span>
    </div>
    <div class="match-impact-stat">
      <span class="match-impact-key">WAR</span>
      <span class="match-impact-value">${factions} syndicates</span>
      <span class="match-impact-sub">4 free Soldiers per syndicate</span>
    </div>
  `;
  syncPresetButtons();
}

/** Switch the 2/3/4 syndicate count and refresh every dependent setup preview. */
export function setActiveFactionCount(count) {
  state.activeFactionCount = Math.max(2, Math.min(4, Number(count) || 4));
  document.querySelectorAll('.fcount-btn').forEach((b) => {
    const active = Number(b.getAttribute('data-fcount')) === state.activeFactionCount;
    b.className = active
      ? 'fcount-btn bg-amber-500/20 border border-amber-500 text-amber-300 px-2.5 py-0.5 rounded text-[11px] font-mono font-bold transition'
      : 'fcount-btn bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 px-2.5 py-0.5 rounded text-[11px] font-mono font-bold transition';
  });
  renderFactionSlotsUI();
  updateMatchImpactSummary();
  if (state.net && state.net.mode === 'HOST') {
    state.net.updateHostLobbyUI();
    state.net.broadcastHostLobbyState();
  }
}

/** Top-level setup tabs: Field Manual, Single Player, Host and Join. */
export function setSetupTab(tab) {
  const next = ['manual', 'single', 'host', 'join'].includes(tab) ? tab : 'manual';
  if (state.net) {
    if (next === 'single') state.net.setMode('SINGLE');
    else if (next === 'host') state.net.setMode('HOST');
    else if (next === 'join') state.net.setMode('JOIN');
  }

  document.querySelectorAll('.setup-tab').forEach((btn) => {
    const active = btn.dataset.setupTab === next;
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
    btn.setAttribute('tabindex', active ? '0' : '-1');
  });

  const manualPanel = document.getElementById('setup-panel-manual');
  const playPanel = document.getElementById('setup-panel-play');
  const singleNameCard = document.getElementById('single-player-name-card');
  const hostPanel = document.getElementById('mp-host-panel');
  const joinPanel = document.getElementById('mp-join-panel');
  const settings = document.getElementById('match-settings-wrapper');
  const cta = document.getElementById('setup-cta-bar');
  const start = document.getElementById('btn-start-game');
  const scroller = document.getElementById('setup-scroll');

  if (manualPanel) manualPanel.classList.toggle('hidden', next !== 'manual');
  if (playPanel) playPanel.classList.toggle('hidden', next === 'manual');
  if (singleNameCard) singleNameCard.classList.toggle('hidden', next !== 'single');
  if (hostPanel) hostPanel.classList.toggle('hidden', next !== 'host');
  if (joinPanel) joinPanel.classList.toggle('hidden', next !== 'join');
  if (settings) settings.classList.toggle('hidden', next === 'join');
  if (cta) cta.classList.toggle('hidden', next === 'manual' || next === 'join');
  if (scroller) scroller.scrollTop = 0;
  if (start) {
    if (next === 'single') start.disabled = false;
    start.textContent =
      next === 'single' && document.getElementById('single-spectator')?.checked
        ? 'Spectate AI War'
        : 'Launch Turf War';
  }
}

export function updateMapSizePreview(val) {
  const n = Math.max(5, Math.min(25, Number(val) || 15));
  document.getElementById('map-size-slider').value = n;
  document.getElementById('map-size-display').textContent = n === 15 ? '15×15 (Default)' : `${n}×${n}`;
  const total = getGridTurfTotal(n);
  const caps = getGridUnitCaps(n);
  const crewTotal = getGridCrewCap(n);
  const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
  document.getElementById('map-cap-preview').innerHTML =
    `<span>${total} neighborhoods</span>` +
    `<span class="font-mono text-emerald-400">Max: ${plural(caps.maxSoldiers, 'Soldier', 'Soldiers')} · ` +
    `${plural(caps.maxCaptains, 'Captain', 'Captains')} · ` +
    `${plural(caps.maxUnderbosses, 'Underboss', 'Underbosses')} · ${crewTotal} crew</span>`;

  document.querySelectorAll('.size-preset-btn').forEach((btn) => {
    const active = Number(btn.getAttribute('data-size')) === n;
    btn.className = active
      ? 'size-preset-btn bg-amber-500/20 border border-amber-500 text-amber-300 py-1 rounded text-[11px] font-mono font-bold transition'
      : 'size-preset-btn bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 py-1 rounded text-[11px] font-mono font-bold transition';
  });
  state.matchUnitCaps = defaultMatchUnitCaps(n);
  renderSetupCapControls();
}

function setSpectatorChrome(active) {
  document.body.classList.toggle('spectating', Boolean(active));
}

const SPECTATE_SPEED_STEPS = [1, 2, 4];

/** Sync the 1×/2×/4× spectator pill; multiplayer rooms force real time. */
export function syncSpectateSpeedButton() {
  const button = document.getElementById('btn-spectate-speed');
  if (!button) return;
  const mpActive = Boolean(
    state.net &&
      (typeof state.net.isActive === 'function'
        ? state.net.isActive()
        : state.net.mode === 'HOST' || state.net.mode === 'JOIN')
  );
  const speed = SPECTATE_SPEED_STEPS.includes(state.simSpeedMultiplier)
    ? state.simSpeedMultiplier
    : 1;
  button.textContent = `${speed}\u00d7`;
  button.setAttribute('aria-label', `Simulation speed ${speed}x`);
  button.disabled = mpActive;
  button.classList.toggle('hidden', mpActive);
}

/** Cycle single-player spectator simulation speed 1× → 2× → 4× → 1×. */
export function cycleSpectateSpeed() {
  const index = SPECTATE_SPEED_STEPS.indexOf(state.simSpeedMultiplier);
  state.simSpeedMultiplier = SPECTATE_SPEED_STEPS[(index + 1) % SPECTATE_SPEED_STEPS.length];
  syncSpectateSpeedButton();
  return state.simSpeedMultiplier;
}

function resetSpectateState() {
  state.spectateFollowFaction = null;
  state.simSpeedMultiplier = 1;
  syncSpectateSpeedButton();
}

export function openSetupMenu() {
  state.net.cleanup(true);
  state.net.setMode('SINGLE');
  state.gameStarted = false;
  resetSpectateState();
  setSpectatorChrome(false);
  document.getElementById('defeat-banner').classList.add('hidden');
  document.getElementById('victory-banner').classList.add('hidden');
  document.getElementById('spectator-banner').classList.add('hidden');
  document.getElementById('disconnect-banner').classList.add('hidden');
  document.getElementById('police-victory-notice')?.classList.add('hidden');
  setPortraitImage(document.getElementById('victory-portrait'), null);
  setPortraitImage(document.getElementById('defeat-portrait'), null);
  document.getElementById('setup-modal').classList.remove('hidden');
  setWorldSeedDisplay();
  renderSetupCapControls();
  setSetupTab('manual');
}


export function resetMatchUI(tickSeconds) {
  document.getElementById('defeat-banner').classList.add('hidden');
  document.getElementById('victory-banner').classList.add('hidden');
  document.getElementById('spectator-banner').classList.add('hidden');
  document.getElementById('police-victory-notice')?.classList.add('hidden');
  setPortraitImage(document.getElementById('victory-portrait'), null);
  setPortraitImage(document.getElementById('defeat-portrait'), null);
  const policeAlert = document.getElementById('police-alert');
  if (policeAlert) {
    policeAlert.classList.add('hidden');
    policeAlert.classList.remove('is-pulsing');
  }
  clearEventFeed();
  resetSpectateState();
  setSpectatorChrome(state.spectatorMode);
  document.getElementById('hour-hud-box').title =
    `Every ${tickSeconds} seconds an hour passes: blocks pay & toggled units spawn`;
}

function escapeResultHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function factionTurfCount(faction) {
  let count = 0;
  if (!state.world || !state.world.chunks) return count;
  for (const chunk of state.world.chunks.values()) {
    if (chunk.faction === faction) count++;
  }
  return count;
}

function victoryOutcome(winner) {
  if (state.spectatorMode) {
    return { text: 'AI syndicate match · you are spectating', tone: 'neutral' };
  }
  if (state.isSpectating) {
    return { text: 'Spectating · your syndicate was eliminated', tone: 'neutral' };
  }
  return getLocalFaction() === winner
    ? { text: 'You won the turf war.', tone: 'win' }
    : { text: 'You lost the turf war.', tone: 'loss' };
}

function formatMatchDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m ${total % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function buildPostMatchStatsHtml(winner, { policeWin = false } = {}) {
  const stats = state.matchStats || {};
  const peakTurf = stats.peakTurf || {};
  const cashEarned = stats.totalCashEarned || {};
  const raidsSurvived = stats.raidsSurvived || {};
  const landmarksCaptured = stats.landmarksCaptured || {};
  const factions = [...(state.activeFactions || [])];
  const localFaction = getLocalFaction();
  const rows = factions.map((faction) => {
    const meta = FACTION_META[faction] || { name: faction, badge: '#71717a' };
    const isWinner = faction === winner;
    const finalTurf = factionTurfCount(faction);
    const peak = Math.max(finalTurf, peakTurf[faction] || 0);
    const status = policeWin
      ? 'Out'
      : isWinner
        ? 'Winner'
        : state.factionAlive?.[faction]
          ? 'Alive'
          : 'Out';
    return {
      faction,
      meta,
      isWinner,
      isLocal: !state.spectatorMode && faction === localFaction,
      turf: finalTurf,
      peak,
      kills: state.factionKills?.[faction] || 0,
      deaths: state.factionDeaths?.[faction] || 0,
      earned: Number.isFinite(cashEarned[faction])
        ? cashEarned[faction]
        : state.treasuries?.[faction] || 0,
      raids: raidsSurvived[faction] || 0,
      landmarks: landmarksCaptured[faction] || 0,
      status,
    };
  });
  rows.sort(
    (a, b) =>
      Number(b.isWinner) - Number(a.isWinner) ||
      b.turf - a.turf ||
      b.kills - a.kills ||
      a.deaths - b.deaths
  );
  const totalLandmarks = rows.reduce((sum, row) => sum + row.landmarks, 0);
  const duration = formatMatchDuration((stats.ticksElapsed || 0) * (state.tickDuration || 0));
  const seed = escapeResultHtml(state.currentWorldSeed ?? '—');
  const metaRow = `
    <div class="post-match-meta">
      <span>Duration <strong>${duration}</strong></span>
      <span>Seed <strong>${seed}</strong></span>
      <span>Landmarks <strong>${totalLandmarks}</strong></span>
    </div>
  `;
  const header = `
    <div class="match-scoreboard-row is-header" aria-hidden="true">
      <span>Syndicate</span><span>Turf</span><span>Peak</span><span>Kills</span>
      <span>Deaths</span><span>Earned</span><span>Raids</span><span>Status</span>
    </div>
  `;
  const body = rows
    .map((row) => {
      const name = `${escapeResultHtml(row.meta.name)}${row.isLocal ? ' (You)' : ''}`;
      const earned = row.earned < 0
        ? `-$${Math.abs(row.earned).toLocaleString()}`
        : `$${row.earned.toLocaleString()}`;
      const statusClass = row.isWinner ? 'is-winner' : row.status === 'Out' ? 'is-out' : '';
      return `
        <div class="match-scoreboard-row ${row.isWinner ? 'is-winner' : ''}" data-faction="${row.faction}">
          <span class="match-scoreboard-name">
            <span class="match-scoreboard-dot" style="background:${row.meta.badge}"></span>
            <span>${name}</span>
          </span>
          <span>${row.turf}</span>
          <span>${row.peak}</span>
          <span>${row.kills}</span>
          <span>${row.deaths}</span>
          <span>${earned}</span>
          <span>${row.raids}</span>
          <span class="match-scoreboard-status ${statusClass}">${row.status}</span>
        </div>
      `;
    })
    .join('');
  return metaRow + header + body;
}

function renderPostMatchStats(winner, options) {
  const html = buildPostMatchStatsHtml(winner, options);
  for (const el of document.querySelectorAll('.post-match-stats')) {
    el.innerHTML = html;
  }
}

function syncRematchButtons() {
  const mpActive = Boolean(state.net && state.net.isActive());
  for (const button of document.querySelectorAll('.btn-rematch-same-seed')) {
    button.classList.toggle('hidden', mpActive);
  }
}

/** Snapshot of the current match settings, used to replay the same seed. */
export function getRematchConfig() {
  return {
    seed: state.currentWorldSeed,
    gridSize: state.currentGridSize,
    tickDuration: state.tickDuration,
    incomeTier: state.currentIncomeTier,
    factionCount: state.activeFactionCount,
    orgRoster: [...state.selectedFactionOrgs],
    paletteRoster: [...state.selectedFactionPalettes],
    unitCaps: { ...state.matchUnitCaps },
    spectatorMode: Boolean(state.spectatorMode),
  };
}

/** Restart immediately with the previous seed and match settings. */
export function startRematchSameSeed() {
  const config = getRematchConfig();
  if (config.seed === null || config.seed === undefined) return false;
  const bossName = state.playerBossName;
  document.getElementById('victory-banner')?.classList.add('hidden');
  document.getElementById('defeat-banner')?.classList.add('hidden');
  document.getElementById('police-victory-notice')?.classList.add('hidden');
  document.getElementById('setup-modal')?.classList.add('hidden');
  if (state.net) {
    state.net.cleanup(true);
    state.net.setMode('SINGLE');
  }
  initWorld(
    config.gridSize,
    true,
    config.tickDuration,
    config.incomeTier,
    config.factionCount,
    config.orgRoster,
    config.seed,
    config.unitCaps,
    config.spectatorMode,
    config.paletteRoster
  );
  state.playerBossName = config.spectatorMode ? 'Spectator' : bossName;
  if (config.spectatorMode) showSpectatorBanner();
  setWorldSeedDisplay(config.seed);
  return true;
}

export function showVictoryBanner(result = {}) {
  const detail = result && typeof result === 'object' ? result : { summary: String(result ?? '') };
  const winner = detail.faction ?? null;
  const meta = winner ? FACTION_META[winner] : null;
  const title = document.getElementById('victory-title');
  const outcome = document.getElementById('victory-outcome');
  const summary = document.getElementById('victory-summary');

  if (title) title.textContent = meta ? `${meta.name} wins!` : 'Match Over';
  if (outcome) {
    const line = winner ? victoryOutcome(winner) : { text: '', tone: 'neutral' };
    outcome.textContent = line.text;
    outcome.dataset.outcome = line.tone;
    outcome.classList.toggle('hidden', !line.text);
  }
  if (summary) {
    if (detail.summary) {
      summary.textContent = detail.summary;
    } else if (meta) {
      const blocks = detail.blocks ?? factionTurfCount(winner);
      const total = detail.totalBlocks ?? state.world?.chunks?.size ?? 0;
      const cash = detail.cash ?? state.treasuries?.[winner] ?? 0;
      const crew = detail.crew ?? 0;
      summary.textContent =
        `${meta.ranks.BOSS} (${meta.name}) rules ${blocks}/${total} neighborhoods with ` +
        `$${Number(cash).toLocaleString()} and ${crew} surviving crew.`;
    } else {
      summary.textContent = '';
    }
  }
  renderPostMatchStats(winner);
  syncRematchButtons();
  setPortraitImage(document.getElementById('victory-portrait'), meta);
  document.getElementById('victory-banner')?.classList.remove('hidden');
}

export function showDefeatBanner() {
  renderPostMatchStats(null);
  syncRematchButtons();
  const localMeta = FACTION_META[getLocalFaction()] || null;
  setPortraitImage(document.getElementById('defeat-portrait'), localMeta);
  document.getElementById('defeat-banner').classList.remove('hidden');
}

export function showSpectatorBanner() {
  setSpectatorChrome(true);
  syncSpectateSpeedButton();
  document.getElementById('spectator-banner')?.classList.remove('hidden');
}

function showEndNotice({ badge, title, text }) {
  const badgeEl = document.getElementById('police-victory-badge');
  const titleEl = document.getElementById('police-victory-title');
  const textEl = document.getElementById('police-victory-text');
  if (badgeEl) badgeEl.textContent = badge;
  if (titleEl) titleEl.textContent = title;
  if (textEl) textEl.textContent = text;
  document.getElementById('victory-banner')?.classList.add('hidden');
  document.getElementById('defeat-banner')?.classList.add('hidden');
  document.getElementById('spectator-banner')?.classList.add('hidden');
  renderPostMatchStats(null, { policeWin: true });
  syncRematchButtons();
  document.getElementById('police-victory-notice')?.classList.remove('hidden');
}

export function showPoliceVictoryNotice() {
  showEndNotice({
    badge: 'POLICE',
    title: 'Police cleaned the city!',
    text: 'Every syndicate unit has been eliminated.',
  });
}

export function showCityFreeNotice() {
  showEndNotice({
    badge: 'NO BOSSES',
    title: 'Syndicates retreat!',
    text: 'Every Boss is dead. The city is free again.',
  });
}

export function hidePoliceVictoryNotice() {
  document.getElementById('police-victory-notice')?.classList.add('hidden');
}

export function initMenus() {
document.getElementById('btn-hud-info')?.addEventListener('click', () => toggleHudInfo());
document.getElementById('btn-random-seed')?.addEventListener('click', () => {
  const input = document.getElementById('world-seed-input');
  if (input) input.value = String(randomWorldSeed());
});
document.getElementById('btn-copy-seed')?.addEventListener('click', () => {
  copySeed(readRequestedSeed() ?? state.currentWorldSeed);
});
document.getElementById('world-seed-hud')?.addEventListener('click', () => {
  copySeed(state.currentWorldSeed);
});

document.querySelectorAll('.setup-tab').forEach((btn) => {
  btn.addEventListener('click', () => setSetupTab(btn.dataset.setupTab));
});
document.getElementById('btn-manual-play')?.addEventListener('click', () => setSetupTab('single'));
document.querySelectorAll('.match-preset').forEach((btn) => {
  btn.addEventListener('click', () => applyMatchPreset(btn.dataset.preset));
});

document.querySelectorAll('.fcount-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    setActiveFactionCount(Number(btn.getAttribute('data-fcount')) || 4);
  });
});

document.getElementById('map-size-slider').addEventListener('input', (e) => {
  updateMapSizePreview(e.target.value);
  if (state.net && state.net.mode === 'HOST') state.net.broadcastHostLobbyState();
});

document.querySelectorAll('.size-preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    updateMapSizePreview(btn.getAttribute('data-size'));
    if (state.net && state.net.mode === 'HOST') state.net.broadcastHostLobbyState();
  });
});

for (const rank of CAP_RANKS) {
  const input = document.getElementById(`setup-cap-${rank.key}`);
  if (!input) continue;
  input.addEventListener('input', () => {
    setSetupUnitCap(rank.key, input.value);
    if (state.net && state.net.mode === 'HOST') state.net.broadcastHostLobbyState();
  });
}

document.getElementById('tick-speed-slider').addEventListener('input', (e) => {
  const sec = Number(e.target.value) || 10;
  document.getElementById('tick-speed-display').textContent = tickSpeedLabel(sec);
  updateMatchImpactSummary();
  if (state.net && state.net.mode === 'HOST') state.net.broadcastHostLobbyState();
});

document.querySelectorAll('.income-tier-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.currentIncomeTier = btn.getAttribute('data-income') || 'HIGH';
    renderIncomeTier();
    updateMatchImpactSummary();
    if (state.net && state.net.mode === 'HOST') state.net.broadcastHostLobbyState();
  });
});

document.getElementById('btn-mp-create-room').addEventListener('click', () => {
  getAudioCtx();
  state.net.createHostRoom();
});

document.getElementById('btn-mp-copy-invite').addEventListener('click', () => {
  const codeText = document.getElementById('mp-room-code-display').textContent.trim();
  if (!codeText || codeText === '—') return;
  const inviteUrl = buildInviteUrl(window.location.origin, window.location.pathname, codeText);
  const ta = document.createElement('textarea');
  ta.value = inviteUrl;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    showToast('Invitation link copied to clipboard!');
  } catch (_) {
    showToast(`Invite code: ${codeText}`);
  }
  document.body.removeChild(ta);
});

document.getElementById('btn-mp-close-room').addEventListener('click', () => {
  state.net.cleanup(false);
  document.getElementById('mp-host-status').textContent = 'Offline';
  state.net.updateHostLobbyUI();
});

document.getElementById('btn-mp-join-room').addEventListener('click', () => {
  getAudioCtx();
  state.net.joinGuestRoom();
});

document.getElementById('btn-mp-leave-lobby').addEventListener('click', () => {
  state.net.cleanup(false);
  document.getElementById('mp-join-status').textContent = 'Disconnected';
});

const singleSpectator = document.getElementById('single-spectator');
if (singleSpectator) {
  singleSpectator.addEventListener('change', () => {
    const nameInput = document.getElementById('single-boss-name');
    if (nameInput) nameInput.disabled = singleSpectator.checked;
    const start = document.getElementById('btn-start-game');
    if (start && (!state.net || state.net.mode === 'SINGLE')) {
      start.textContent = singleSpectator.checked ? 'Spectate AI War' : 'Launch Turf War';
    }
  });
}

document.getElementById('btn-spectate-speed')?.addEventListener('click', () => {
  cycleSpectateSpeed();
});

document.getElementById('btn-start-game').addEventListener('click', () => {
  getAudioCtx();
  const gridSize = Number(document.getElementById('map-size-slider').value) || 15;
  const tickSeconds = Number(document.getElementById('tick-speed-slider').value) || 10;
  const unitCaps = clampMatchUnitCaps(gridSize, state.matchUnitCaps);
  const requestedSeed = readRequestedSeed();

  if (state.net && state.net.mode === 'HOST') {
    document.getElementById('setup-modal').classList.add('hidden');
    state.net.launchMultiplayerMatch(
      gridSize,
      tickSeconds,
      state.currentIncomeTier,
      state.activeFactionCount,
      state.selectedFactionOrgs,
      state.selectedFactionPalettes,
      unitCaps,
      requestedSeed
    );
    setWorldSeedDisplay();
    return;
  }

  const worldSeed = requestedSeed ?? randomWorldSeed();
  state.net.cleanup(true);
  document.getElementById('setup-modal').classList.add('hidden');
  const singleNameInput = document.getElementById('single-boss-name');
  const singleBossName = sanitizeBossName(singleNameInput?.value, DEFAULT_SINGLE_BOSS_NAME);
  const spectatorMode = Boolean(document.getElementById('single-spectator')?.checked);
  initWorld(
    gridSize,
    true,
    tickSeconds,
    state.currentIncomeTier,
    state.activeFactionCount,
    state.selectedFactionOrgs,
    worldSeed,
    unitCaps,
    spectatorMode,
    state.selectedFactionPalettes
  );
  state.playerBossName = spectatorMode ? 'Spectator' : singleBossName;
  if (spectatorMode) showSpectatorBanner();
  setWorldSeedDisplay(worldSeed);
});

document.getElementById('btn-reset').addEventListener('click', openSetupMenu);
document.getElementById('btn-victory-restart').addEventListener('click', openSetupMenu);
document.getElementById('btn-restart-match').addEventListener('click', openSetupMenu);
document.getElementById('btn-police-new-game')?.addEventListener('click', openSetupMenu);
for (const button of document.querySelectorAll('.btn-rematch-same-seed')) {
  button.addEventListener('click', startRematchSameSeed);
}
document.getElementById('btn-spectate-new-game').addEventListener('click', openSetupMenu);
document.getElementById('btn-disconnect-return').addEventListener('click', openSetupMenu);

document.getElementById('btn-victory-continue').addEventListener('click', () => {
  document.getElementById('victory-banner').classList.add('hidden');
});

applyMatchPreset('normal');
setSetupTab('manual');

document.getElementById('btn-spectate-match').addEventListener('click', () => {
  state.isSpectating = true;
  document.getElementById('defeat-banner').classList.add('hidden');
  showSpectatorBanner();
});
}

