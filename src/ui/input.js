// Gameplay input: keyboard, mouse, minimap and HUD action buttons.

import { prepareCombatSamples } from '../audio/combatSamples.js';
import { UnitRank } from '../config/enums.js';
import { GLOBAL_STANCE, LOCAL_ORDER } from '../config/tactics.js';
import { state, getLocalBoss, getLocalFaction, isLocalBossAlive } from '../core/state.js';
import { on } from '../core/events.js';
import {
  getAudioCtx,
  ensureAudioContext,
  cycleMusicTrack,
  isSoundEnabled,
  setSoundEnabled,
} from '../audio/engine.js';
import { sfx } from '../audio/sfx.js';
import { canvas, minimapCanvas } from '../render/canvas.js';
import { predictMolotovThrow } from '../render/fireFx.js';
import { getMinimapLayout, minimapToWorld, minimapCellAt } from '../render/minimapLayout.js';
import { setMinimapHover, toggleMinimapExpanded } from '../render/minimap.js';
import { sendOrDispatchCommand } from './commandBridge.js';
import { safehouseBuildState } from '../sim/safehouse.js';
import {
  syncRecruitButtonLabels,
  toggleCrewPanel,
  toggleEventFeed,
  toggleFactionBoard,
  togglePoliceAlertDetails,
  toggleSpectateFollow,
  updateHUD,
  setRecruitCapMin,
  setRecruitCapMax,
} from './hud.js';
import { showToast } from './menus.js';

const BLOCKING_OVERLAYS = [
  'setup-modal',
  'victory-banner',
  'defeat-banner',
  'disconnect-banner',
  'police-victory-notice',
  'tutorial-welcome',
  'tutorial-complete',
];

function isTextEntryTarget(target) {
  if (!target || typeof target.tagName !== 'string') return false;
  const tag = target.tagName.toUpperCase();
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable === true
  );
}

function isBlockingOverlayOpen() {
  for (const id of BLOCKING_OVERLAYS) {
    const el = document.getElementById(id);
    if (el && !el.classList.contains('hidden')) return true;
  }
  return false;
}

/** HUD label for the SFX toggle, kept readable after clicking. */
export function formatSoundButtonLabel(enabled) {
  return `\u{1F50A} SFX: ${enabled ? 'ON' : 'OFF'}`;
}

/** Spectator follow: activate a leaderboard row from a click or keyboard event. */
export function activateFactionRow(event, actions = {}) {
  if (!state.isSpectating) return false;
  const row = event.target && typeof event.target.closest === 'function'
    ? event.target.closest('[data-faction]')
    : null;
  if (!row) return false;
  const follow = actions.toggleFollow || toggleSpectateFollow;
  const refresh = actions.refreshHUD || updateHUD;
  follow(row.getAttribute('data-faction'));
  refresh();
  return true;
}

/** Enter/Space activation for the keyboard-focusable spectator rows. */
export function handleFactionRowKeyDown(event, actions = {}) {
  if (event.key !== 'Enter' && event.key !== ' ') return false;
  event.preventDefault();
  event.stopPropagation();
  return activateFactionRow(event, actions);
}

// Losing focus can swallow keyup events; clear held keys and send a stop so the
// guest boss never keeps walking into a wall after alt-tab/HUD clicks.
export function releaseAllKeys() {
  const hadInput = state.keys.size > 0 || state.sprintButtonHeld || state.mouseFiring;
  state.keys.clear();
  state.sprintButtonHeld = false;
  state.mouseFiring = false;
  if (hadInput && state.net && state.net.isGuest()) {
    state.net.flushGuestInput();
  }
}

export function initInput() {
function releaseSpectateFollow() {
  if (state.isSpectating) state.spectateFollowFaction = null;
}

function requestSlash() {
  if (!state.gameStarted || !isLocalBossAlive()) return;
  sendOrDispatchCommand({ cmd: 'SLASH' });
}

function requestBuyArmor() {
  if (!state.gameStarted) return;
  if (state.net && state.net.isGuest() && !isLocalBossAlive()) {
    showToast('Your Boss must be alive to equip armor!');
    return;
  }
  sendOrDispatchCommand({ cmd: 'BUY_ARMOR' });
}

function requestShoot(tx, ty) {
  if (!state.gameStarted || state.gameOver || !isLocalBossAlive()) return;
  sendOrDispatchCommand({ cmd: 'SHOOT', tx, ty });
}

function requestAttack(tx, ty) {
  const boss = getLocalBoss();
  if (!boss || !boss.weapon || boss.weapon === 'knife' || boss.weapon === 'none') {
    requestSlash();
    return;
  }
  if (boss.weapon === 'molotov') {
    if (!state.gameStarted || state.gameOver || !isLocalBossAlive()) return;
    if ((boss.bottles || 0) > 0 && (boss.molotovCooldown || 0) <= 0 && state.net && state.net.isGuest()) {
      // Responsive guest feel: the authoritative puddle arrives in a snapshot.
      predictMolotovThrow(boss, tx, ty);
      sfx.playMolotovThrow(boss.x, boss.y);
    }
    sendOrDispatchCommand({ cmd: 'THROW_MOLOTOV', tx, ty });
    return;
  }
  requestShoot(tx, ty);
}

function aimTarget() {
  const boss = getLocalBoss();
  if (!boss) return { x: 0, y: 0 };
  if (state.aimInside) return { x: state.aimWorldX, y: state.aimWorldY };
  const facing = Number.isFinite(boss.facing) ? boss.facing : 0;
  return {
    x: boss.x + Math.cos(facing) * 200,
    y: boss.y + Math.sin(facing) * 200,
  };
}

function requestReload() {
  if (!state.gameStarted || !isLocalBossAlive()) return;
  sendOrDispatchCommand({ cmd: 'RELOAD' });
}

function requestBuyMp9() {
  if (!state.gameStarted) return;
  if (state.net && state.net.isGuest() && !isLocalBossAlive()) {
    showToast('Your Boss must be alive to buy the MP9!');
    return;
  }
  sendOrDispatchCommand({ cmd: 'BUY_MP9' });
}

function requestBuyMolotov() {
  if (!state.gameStarted) return;
  if (state.net && state.net.isGuest() && !isLocalBossAlive()) {
    showToast('Your Boss must be alive to buy molotovs!');
    return;
  }
  sendOrDispatchCommand({ cmd: 'BUY_MOLOTOV' });
}

function requestBuyGlock() {
  if (!state.gameStarted) return;
  if (state.net && state.net.isGuest() && !isLocalBossAlive()) {
    showToast('Your Boss must be alive to buy the Glock 19!');
    return;
  }
  sendOrDispatchCommand({ cmd: 'BUY_GLOCK' });
}

function requestBuyAmmo() {
  if (!state.gameStarted) return;
  if (state.net && state.net.isGuest() && !isLocalBossAlive()) {
    showToast('Your Boss must be alive to buy ammo!');
    return;
  }
  sendOrDispatchCommand({ cmd: 'BUY_AMMO' });
}

function requestSwitchWeapon() {
  if (!state.gameStarted || !isLocalBossAlive()) return;
  sendOrDispatchCommand({ cmd: 'SWITCH_WEAPON' });
}

function requestBuildSafehouse() {
  if (!state.gameStarted || state.gameOver) return;
  const build = safehouseBuildState(getLocalFaction());
  if (!build.canBuild) {
    showToast(build.message || 'Cannot build a Safehouse here.');
    return;
  }
  const started = sendOrDispatchCommand({ cmd: 'BUILD_SAFEHOUSE' });
  if (started) {
    showToast(`Safehouse under construction · ${build.buildTicks} ticks`);
    updateHUD();
  } else {
    showToast('Safehouse construction could not be started.');
  }
}

function setBuyMenuOpen(open) {
  const next = Boolean(open && state.gameStarted);
  if (next) setOrdersMenu(null);
  state.buyMenuOpen = next;
  const menu = document.getElementById('buy-menu');
  const button = document.getElementById('btn-buy-menu');
  if (menu) menu.classList.toggle('hidden', !next);
  if (button) button.setAttribute('aria-expanded', next ? 'true' : 'false');
}

function toggleBuyMenu() {
  if (!state.gameStarted) return;
  setBuyMenuOpen(!state.buyMenuOpen);
}

function setOrdersMenu(scope) {
  const next = scope === 'global' || scope === 'local' ? scope : null;
  state.ordersMenu = state.gameStarted ? next : null;
  for (const name of ['global', 'local']) {
    const open = state.ordersMenu === name;
    const menu = document.getElementById(`orders-${name}-menu`);
    const button = document.getElementById(`btn-order-${name}`);
    if (menu) menu.classList.toggle('hidden', !open);
    if (button) button.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
}

function toggleOrdersMenu(scope) {
  if (!state.gameStarted || !isLocalBossAlive()) return;
  if (state.ordersMenu !== scope) setBuyMenuOpen(false);
  setOrdersMenu(state.ordersMenu === scope ? null : scope);
}

function selectOrder(scope, value) {
  if (!state.gameStarted || !isLocalBossAlive()) return;
  if (scope === 'global') {
    sendOrDispatchCommand({ cmd: 'SET_GLOBAL_STANCE', stance: value });
  } else {
    sendOrDispatchCommand({ cmd: 'SET_LOCAL_ORDER', order: value });
  }
  setOrdersMenu(null);
}

function buyFromMenu(action) {
  action();
}

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (isTextEntryTarget(e.target) || isBlockingOverlayOpen()) return;
  getAudioCtx();
  const k = e.key.toLowerCase();
  const wasDown = state.keys.has(k);
  state.keys.add(k);
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
    e.preventDefault();
  }
  if (!wasDown && state.net && state.net.isGuest()) {
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
      state.net.flushGuestInput();
    }
  }
  if (k === ' ' && !wasDown) {
    const target = aimTarget();
    requestAttack(target.x, target.y);
  }
  if (k === 'q' && !wasDown) requestBuyArmor();
  if (k === 't' && !wasDown) requestBuyAmmo();
  if (k === 'y' && !wasDown) requestBuyMolotov();
  if (k === 'r' && !wasDown) requestReload();
  if (k === 'e' && !wasDown) requestSwitchWeapon();
  if (k === 'c' && !wasDown) requestBuildSafehouse();
  if (k === 'm' && !wasDown) toggleRadarPanel();
  if (k === 'b' && !wasDown) {
    toggleBuyMenu();
  } else if (k === 'g' && !wasDown) {
    toggleOrdersMenu('global');
  } else if (k === 'l' && !wasDown) {
    toggleOrdersMenu('local');
  } else if (state.ordersMenu && !wasDown) {
    if (e.key === '1') {
      selectOrder(
        state.ordersMenu,
        state.ordersMenu === 'global' ? GLOBAL_STANCE.DEFEND : LOCAL_ORDER.GUARD
      );
    } else if (e.key === '2') {
      selectOrder(
        state.ordersMenu,
        state.ordersMenu === 'global' ? GLOBAL_STANCE.EXPAND : LOCAL_ORDER.ATTACK
      );
    } else {
      setOrdersMenu(null);
    }
  } else if (state.buyMenuOpen && !wasDown) {
    if (e.key === '1') buyFromMenu(requestBuyGlock);
    else if (e.key === '2') buyFromMenu(requestBuyMp9);
    else if (e.key === '3') buyFromMenu(requestBuyAmmo);
    else if (e.key === '4') buyFromMenu(requestBuyMolotov);
    else if (e.key === '5') buyFromMenu(requestBuyArmor);
    else setBuyMenuOpen(false);
  }
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  state.keys.delete(k);
  if (state.net && state.net.isGuest()) {
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
      state.net.flushGuestInput();
    }
  }
});

window.addEventListener('blur', releaseAllKeys);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseAllKeys();
});

canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  state.mouse.screenX = e.clientX - rect.left;
  state.mouse.screenY = e.clientY - rect.top;
  state.mouse.inside = true;
});

canvas.addEventListener('mouseleave', () => {
  state.mouse.inside = false;
});

window.addEventListener('mouseup', (e) => {
  if (e.button !== 0 || !state.mouseFiring) return;
  state.mouseFiring = false;
  if (state.net && state.net.isGuest()) state.net.flushGuestInput();
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

function screenToWorld(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const sx = clientX - rect.left;
  const sy = clientY - rect.top;
  return {
    wx: state.camera.x - rect.width / 2 + sx,
    wy: state.camera.y - rect.height / 2 + sy,
  };
}

canvas.addEventListener('mousedown', (e) => {
  getAudioCtx();
  if (!state.gameStarted) return;
  const rect = canvas.getBoundingClientRect();
  state.mouse.screenX = e.clientX - rect.left;
  state.mouse.screenY = e.clientY - rect.top;
  state.mouse.inside = true;
  const { wx, wy } = screenToWorld(e.clientX, e.clientY);

  if (e.button === 0) {
    const boss = getLocalBoss();
    if (!boss || !isLocalBossAlive()) return;
    const weapon = boss.weapon || 'knife';
    state.mouseFiring = weapon === 'mp9';
    requestAttack(wx, wy);
    return;
  }

  if (e.button !== 2) return;

  const { cx, cy } = state.world.worldToTile(wx, wy);
  const chunk = state.world.getChunk(cx, cy);

  if (!chunk) {
    return;
  }

  if (state.net && state.net.isGuest()) {
    if (!isLocalBossAlive()) {
      releaseSpectateFollow();
      state.camera.x = wx;
      state.camera.y = wy;
      return;
    }
  } else if (state.gameOver || !state.player.alive) {
    releaseSpectateFollow();
    state.camera.x = wx;
    state.camera.y = wy;
    return;
  }

  const snapped = state.world.findNearestWalkablePoint(wx, wy, 12);
  if (snapped) {
    sendOrDispatchCommand({ cmd: 'MOVE_TO', x: snapped.x, y: snapped.y });
  } else if (!state.net || !state.net.isGuest()) {
    showToast('Blocked by building');
  }
});

minimapCanvas.addEventListener('mousemove', (e) => {
  if (!state.gameStarted || state.world.chunks.size === 0) {
    setMinimapHover(null);
    return;
  }
  const rect = minimapCanvas.getBoundingClientRect();
  if (!rect.width || !rect.height) {
    setMinimapHover(null);
    return;
  }
  const mx = (e.clientX - rect.left) * (minimapCanvas.width / rect.width);
  const my = (e.clientY - rect.top) * (minimapCanvas.height / rect.height);
  const layout = getMinimapLayout(
    state.world.chunks.values(),
    minimapCanvas.width,
    minimapCanvas.height
  );
  setMinimapHover(minimapCellAt(layout, mx, my));
});

minimapCanvas.addEventListener('mouseleave', () => setMinimapHover(null));

minimapCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

minimapCanvas.addEventListener('mousedown', (e) => {
  if (e.button !== 2) return;
  e.preventDefault();
  getAudioCtx();
  if (!state.gameStarted || state.world.chunks.size === 0) return;
  const rect = minimapCanvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const mx = (e.clientX - rect.left) * (minimapCanvas.width / rect.width);
  const my = (e.clientY - rect.top) * (minimapCanvas.height / rect.height);
  const layout = getMinimapLayout(state.world.chunks.values(), minimapCanvas.width, minimapCanvas.height);
  if (!layout) return;
  const { x: worldX, y: worldY } = minimapToWorld(layout, mx, my);

  if (state.net && state.net.isGuest()) {
    if (!isLocalBossAlive()) {
      releaseSpectateFollow();
      state.camera.x = worldX;
      state.camera.y = worldY;
      return;
    }
  } else if (state.gameOver || !state.player.alive) {
    releaseSpectateFollow();
    state.camera.x = worldX;
    state.camera.y = worldY;
    return;
  }

  const snapped = state.world.findNearestWalkablePoint(worldX, worldY, 12);
  if (snapped) {
    sendOrDispatchCommand({ cmd: 'MOVE_TO', x: snapped.x, y: snapped.y });
    showToast('Boss waypoint set via Radar');
  }
});

// Top HUD Action Buttons
function pushRecruitPrefs() {
  sendOrDispatchCommand({
    cmd: 'RECRUIT_PREF',
    autoSoldier: state.autoRecruitSoldier,
    autoCaptain: state.autoRecruitCaptain,
    autoUnderboss: state.autoRecruitUnderboss,
    caps: { ...state.playerSpawnCaps },
  });
}

function bindCapPresets(key, rank) {
  document.getElementById(`btn-cap-${key}-min`)?.addEventListener('click', () => {
    setRecruitCapMin(rank);
    pushRecruitPrefs();
  });
  document.getElementById(`btn-cap-${key}-max`)?.addEventListener('click', () => {
    setRecruitCapMax(rank);
    pushRecruitPrefs();
  });
}
bindCapPresets('soldier', UnitRank.SOLDIER);
bindCapPresets('captain', UnitRank.CAPTAIN);
bindCapPresets('underboss', UnitRank.UNDERBOSS);

document.getElementById('btn-management-collapse')?.addEventListener('click', () => toggleCrewPanel());
document.getElementById('btn-faction-collapse')?.addEventListener('click', () => toggleFactionBoard());

// Spectator follow: click or keyboard-activate a leaderboard row.
document.getElementById('faction-board-body')?.addEventListener('click', (event) => {
  activateFactionRow(event);
});
document.getElementById('faction-board-body')?.addEventListener('keydown', (event) => {
  handleFactionRowKeyDown(event);
});

document.getElementById('btn-police-alert-toggle')?.addEventListener('click', () => {
  togglePoliceAlertDetails();
});

document.getElementById('btn-event-feed-toggle')?.addEventListener('click', () => {
  toggleEventFeed();
});

// Live feed rows with coordinates pan the spectator camera to the action.
document.getElementById('event-feed')?.addEventListener('click', (e) => {
  if (!state.isSpectating) return;
  const row = e.target.closest('[data-feed-x]');
  if (!row || row.disabled) return;
  const x = Number(row.getAttribute('data-feed-x'));
  const y = Number(row.getAttribute('data-feed-y'));
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  state.spectateFollowFaction = null;
  state.camera.x = x;
  state.camera.y = y;
});

function toggleRadarPanel() {
  const expanded = toggleMinimapExpanded();
  state.radarExpanded = expanded;
  const panel = document.getElementById('radar-panel');
  if (panel) panel.classList.toggle('is-expanded', expanded);
  const btn = document.getElementById('btn-radar-expand');
  if (btn) {
    btn.textContent = expanded ? '⤡' : '⤢';
    btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    btn.setAttribute('aria-label', expanded ? 'Shrink radar' : 'Expand radar');
    btn.title = expanded ? 'Shrink radar' : 'Expand radar';
  }
  return expanded;
}

document.getElementById('btn-radar-expand')?.addEventListener('click', () => {
  toggleRadarPanel();
});
document.getElementById('btn-toggle-soldier').addEventListener('click', () => {
  state.autoRecruitSoldier = !state.autoRecruitSoldier;
  syncRecruitButtonLabels();
  pushRecruitPrefs();
});
document.getElementById('btn-cap-soldier-dec').addEventListener('click', () => {
  state.playerSpawnCaps[UnitRank.SOLDIER]--;
  syncRecruitButtonLabels();
  pushRecruitPrefs();
});
document.getElementById('btn-cap-soldier-inc').addEventListener('click', () => {
  state.playerSpawnCaps[UnitRank.SOLDIER]++;
  syncRecruitButtonLabels();
  pushRecruitPrefs();
});

document.getElementById('btn-toggle-captain').addEventListener('click', () => {
  state.autoRecruitCaptain = !state.autoRecruitCaptain;
  syncRecruitButtonLabels();
  pushRecruitPrefs();
});
document.getElementById('btn-cap-captain-dec').addEventListener('click', () => {
  state.playerSpawnCaps[UnitRank.CAPTAIN]--;
  syncRecruitButtonLabels();
  pushRecruitPrefs();
});
document.getElementById('btn-cap-captain-inc').addEventListener('click', () => {
  state.playerSpawnCaps[UnitRank.CAPTAIN]++;
  syncRecruitButtonLabels();
  pushRecruitPrefs();
});

document.getElementById('btn-toggle-underboss').addEventListener('click', () => {
  state.autoRecruitUnderboss = !state.autoRecruitUnderboss;
  syncRecruitButtonLabels();
  pushRecruitPrefs();
});
document.getElementById('btn-cap-underboss-dec').addEventListener('click', () => {
  state.playerSpawnCaps[UnitRank.UNDERBOSS]--;
  syncRecruitButtonLabels();
  pushRecruitPrefs();
});
document.getElementById('btn-cap-underboss-inc').addEventListener('click', () => {
  state.playerSpawnCaps[UnitRank.UNDERBOSS]++;
  syncRecruitButtonLabels();
  pushRecruitPrefs();
});

document.getElementById('btn-build-safehouse')?.addEventListener('click', () => {
  getAudioCtx();
  requestBuildSafehouse();
});

document.getElementById('btn-buy-armor').addEventListener('click', () => {
  getAudioCtx();
  buyFromMenu(requestBuyArmor);
});
document.getElementById('btn-buy-ammo')?.addEventListener('click', () => {
  getAudioCtx();
  buyFromMenu(requestBuyAmmo);
});
document.getElementById('btn-buy-glock')?.addEventListener('click', () => {
  getAudioCtx();
  buyFromMenu(requestBuyGlock);
});
document.getElementById('btn-buy-mp9')?.addEventListener('click', () => {
  getAudioCtx();
  buyFromMenu(requestBuyMp9);
});
document.getElementById('btn-buy-molotov')?.addEventListener('click', () => {
  getAudioCtx();
  buyFromMenu(requestBuyMolotov);
});
document.getElementById('btn-buy-menu')?.addEventListener('click', () => {
  getAudioCtx();
  toggleBuyMenu();
});
document.getElementById('btn-order-global')?.addEventListener('click', () => {
  getAudioCtx();
  toggleOrdersMenu('global');
});
document.getElementById('btn-order-local')?.addEventListener('click', () => {
  getAudioCtx();
  toggleOrdersMenu('local');
});
for (const option of document.querySelectorAll('.order-option')) {
  option.addEventListener('click', () => {
    getAudioCtx();
    selectOrder(option.dataset.orderScope, Number(option.dataset.orderValue));
  });
}
const weaponButton = document.getElementById('btn-weapon');
if (weaponButton) {
  weaponButton.addEventListener('click', () => {
    getAudioCtx();
    const target = aimTarget();
    requestAttack(target.x, target.y);
  });
}

const sprintButton = document.getElementById('btn-sprint');
if (sprintButton) {
  const startSprint = (event) => {
    event.preventDefault();
    getAudioCtx();
    state.sprintButtonHeld = true;
    if (state.net && state.net.isGuest()) state.net.flushGuestInput();
  };
  const stopSprint = () => {
    if (!state.sprintButtonHeld) return;
    state.sprintButtonHeld = false;
    if (state.net && state.net.isGuest()) state.net.flushGuestInput();
  };
  sprintButton.addEventListener('pointerdown', startSprint);
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) {
    sprintButton.addEventListener(type, stopSprint);
  }
}

window.addEventListener('click', () => prepareCombatSamples(getAudioCtx()), { once: true });

document.getElementById('btn-toggle-music').addEventListener('click', (e) => {
  ensureAudioContext();
  const music = cycleMusicTrack();
  e.target.textContent = music.enabled ? 'Music: ON' : 'Music: OFF';
});

document.getElementById('btn-toggle-sound').addEventListener('click', (e) => {
  const enabled = setSoundEnabled(!isSoundEnabled());
  e.target.textContent = formatSoundButtonLabel(enabled);
});

on('match:initialized', () => {
  setBuyMenuOpen(false);
  setOrdersMenu(null);
});
}


