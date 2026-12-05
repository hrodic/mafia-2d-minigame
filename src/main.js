// Composition root: wires systems together, owns the net bridge / presentation
// hooks and runs the requestAnimationFrame loop. Keep this file thin.

import {
  DEFAULT_GRID_SIZE,
  SIM_DT,
  MAX_FRAME_DELTA,
  MAX_SIM_STEPS,
} from './config/constants.js';
import { FACTION_META } from './config/organizations.js';
import { state, getLocalFaction } from './core/state.js';
import { on } from './core/events.js';
import { advanceFixedStep } from './core/fixedStep.js';
import { createHiddenSim } from './core/hiddenSim.js';
import { CityMap } from './world/city.js';
import { render, resizeCanvas } from './render/renderer.js';
import { resetEffects } from './render/effects.js';
import * as combatFx from './render/combatFx.js';
import * as recruitFx from './render/recruitFx.js';
import * as territoryFx from './render/territoryFx.js';
import { updateHUD, syncRecruitButtonLabels } from './ui/hud.js';
import {
  initMenus,
  showToast,
  renderFactionSlotsUI,
  updateMapSizePreview,
  resetMatchUI,
  showVictoryBanner,
  showDefeatBanner,
  showPoliceRaidAlert,
  showPoliceVictoryNotice,
  setWorldSeedDisplay,
  setSetupTab,
} from './ui/menus.js';
import { initInput } from './ui/input.js';
import { initSupport } from './ui/support.js';
import { applyVersionLabels } from './ui/version.js';
import { updateHudCadence } from './ui/hudCadence.js';
import { updateActionBar } from './ui/actionBar.js';
import { mpNet } from './net/mpNet.js';
import { readInviteFromLocation, formatInviteCode } from './net/invite.js';
import { sfx } from './audio/sfx.js';
import * as combatSfx from './audio/combatSfx.js';
import { update } from './sim/simulation.js';
import { updateGuest, updatePresentation, updateLocalAim } from './render/presentation.js';

// One shared CityMap instance; match setup (sim/match.js) fills it per game.
state.world = new CityMap();

// Net bridge: state selectors (getLocalFaction/Boss) read state.net. Wired before
// UI initialization so lobby/input handlers can rely on it.
state.net = mpNet;

// Host/single-player simulation fallback while the tab is hidden. Guests never
// simulate; rAF still drives rendering when visible.
const hiddenSim = createHiddenSim({
  update,
  isGameStarted: () => state.gameStarted,
  isGuest: () => Boolean(state.net && state.net.isGuest()),
});

// Combat facts -> presentation subscribers. sim/combat.js only emits events.
on('unit:damaged', combatFx.onUnitDamaged);
on('unit:died', combatFx.onUnitDied);
on('unit:died', combatSfx.onUnitDied);
on('armor:broken', combatFx.onArmorBroken);
on('armor:equipped', combatFx.onArmorEquipped);
on('armor:equipped', combatSfx.onArmorEquipped);
on('armor:equipped', (event) => {
  if (event.isPlayer) updateHUD();
});
on('slash:performed', combatFx.onSlashPerformed);
on('slash:performed', combatSfx.onSlashPerformed);
on('shot:started', combatFx.onShotStarted);
on('shot:started', combatSfx.onShotStarted);
on('shot:fired', combatFx.onShotFired);
on('shot:fired', combatSfx.onShotFired);
on('shot:fired', (event) => {
  if (!state.net || !state.net.isHost()) return;
  state.net.broadcastEvent({
    kind: 'SHOT',
    x1: Math.round(event.x1),
    y1: Math.round(event.y1),
    x2: Math.round(event.x2),
    y2: Math.round(event.y2),
    color: event.color,
    missed: Boolean(event.missed),
    targetX: event.targetX == null ? null : Math.round(event.targetX),
    targetY: event.targetY == null ? null : Math.round(event.targetY),
    impact: event.impact
      ? {
          blocked: Boolean(event.impact.blocked),
          x: event.impact.x == null ? null : Math.round(event.impact.x),
          y: event.impact.y == null ? null : Math.round(event.impact.y),
        }
      : null,
  });
});
on('ui:toast', ({ message }) => showToast(message));
on('police:raid', ({ faction, cops, turfs, specialForces }) => {
  if (state.net && state.net.isHost()) {
    state.net.broadcastEvent({
      kind: 'POLICE_RAID',
      faction,
      cops,
      turfs,
      specialForces,
    });
  }
  if (faction === getLocalFaction()) showPoliceRaidAlert(cops, turfs, specialForces);
});
on('police:raid:alert', ({ cops, turfs, specialForces }) =>
  showPoliceRaidAlert(cops, turfs, specialForces)
);
on('match:police-victory', () => {
  if (state.net && state.net.isHost()) {
    state.net.broadcastEvent({ kind: 'POLICE_VICTORY' });
  }
  showPoliceVictoryNotice();
});
on('unit:recruited', recruitFx.onUnitRecruited);
on('hour:tick', updateHUD);
on('chunk:captured', territoryFx.onChunkCaptured);
on('chunk:captured', updateHUD);
on('faction:eliminated', (event) => {
  sfx.playFactionEliminated();
  const meta = FACTION_META[event.faction];
  showToast(`${meta.ranks.BOSS} (${meta.name}) killed! Their turf is now Neutral.`);
});
on('faction:eliminated', updateHUD);
on('match:victory', ({ faction, blocks, totalBlocks, cash, crew }) => {
  sfx.playVictory();
  const meta = FACTION_META[faction];
  showVictoryBanner(
    `All rival Bosses have been eliminated! ${meta.ranks.BOSS} (${meta.name}) rules ` +
      `${blocks}/${totalBlocks} neighborhoods with $${cash.toLocaleString()} in cash and ` +
      `${crew} surviving crew.`
  );
});
on('match:defeat', () => showDefeatBanner());
on('match:defeat', updateHUD);
on('match:initialized', resetEffects);
on('match:initialized', ({ tickDuration }) => resetMatchUI(tickDuration));
on('match:initialized', ({ worldSeed }) => setWorldSeedDisplay(worldSeed));
on('match:initialized', syncRecruitButtonLabels);
on('match:initialized', updateHUD);

// Main loop: fixed simulation steps, one presentation/render pass per frame.
let lastFrameTime = performance.now();
let simAccumulator = 0;

function gameLoop(now) {
  if (document.hidden) {
    hiddenSim.start();
    lastFrameTime = now;
    requestAnimationFrame(gameLoop);
    return;
  }

  const frameDt = Math.min(MAX_FRAME_DELTA, Math.max(0, (now - lastFrameTime) / 1000));
  lastFrameTime = now;

  if (!state.gameStarted) {
    simAccumulator = 0;
    requestAnimationFrame(gameLoop);
    return;
  }

  if (state.net && state.net.isGuest()) {
    simAccumulator = 0;
    updateGuest(frameDt);
  } else {
    updateLocalAim();
    // Single-player spectator speed: scale the host simulation, never presentation.
    const simSpeed =
      state.isSpectating && !(state.net && state.net.isActive())
        ? Math.max(1, Math.min(4, state.simSpeedMultiplier || 1))
        : 1;
    const advanced = advanceFixedStep(
      simAccumulator,
      frameDt * simSpeed,
      SIM_DT,
      MAX_SIM_STEPS * simSpeed,
      update
    );
    simAccumulator = advanced.accumulator;
    updatePresentation(frameDt);
  }

  updateHudCadence(frameDt, updateHUD);
  updateActionBar();
  render(frameDt);
  requestAnimationFrame(gameLoop);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenSim.start();
  } else {
    hiddenSim.stop();
    lastFrameTime = performance.now();
    simAccumulator = 0;
  }
});
window.addEventListener('pagehide', () => hiddenSim.stop());

// Bootstrap UI, input bindings and invite-link auto-detection.
applyVersionLabels();
initMenus();
initInput();
initSupport();
renderFactionSlotsUI();
updateMapSizePreview(DEFAULT_GRID_SIZE);

const invite = readInviteFromLocation(window.location);
if (invite.roomCode && invite.secret) {
  setSetupTab('join');
  document.getElementById('mp-join-input').value = formatInviteCode(invite.roomCode, invite.secret);
}

window.addEventListener('load', () => {
  resizeCanvas();
  lastFrameTime = performance.now();
  simAccumulator = 0;
  requestAnimationFrame(gameLoop);
});
