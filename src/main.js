// Composition root: wires systems together, owns the net bridge / presentation
// hooks and runs the requestAnimationFrame loop. Keep this file thin.

import {
  CHUNK_PX,
  DEFAULT_GRID_SIZE,
  SIM_DT,
  MAX_FRAME_DELTA,
  MAX_SIM_STEPS,
} from './config/constants.js';
import { Faction } from './config/enums.js';
import { LANDMARK_TUNING } from './config/balance.js';
import { FACTION_META } from './config/organizations.js';
import { state, getLocalFaction } from './core/state.js';
import { isRaining } from './core/weather.js';
import { createRainPlayer } from './audio/rain.js';
import { on } from './core/events.js';
import { advanceFixedStep } from './core/fixedStep.js';
import { createHiddenSim } from './core/hiddenSim.js';
import { CityMap } from './world/city.js';
import { render, resizeCanvas } from './render/renderer.js';
import { preloadArt } from './render/art.js';
import { prepareCrew } from './render/figures.js';
import { resetEffects } from './render/effects.js';
import * as combatFx from './render/combatFx.js';
import * as fireFx from './render/fireFx.js';
import * as recruitFx from './render/recruitFx.js';
import * as territoryFx from './render/territoryFx.js';
import { factionMarkerColor } from './render/markerColor.js';
import { updateHUD, syncRecruitButtonLabels, pushEventFeed } from './ui/hud.js';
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
  showCityFreeNotice,
  setWorldSeedDisplay,
  setSetupTab,
} from './ui/menus.js';
import { initTutorialVideo, videoPausesMatch } from './ui/tutorialVideo.js';
import { initInput, releaseAllKeys } from './ui/input.js';
import { initSupport } from './ui/support.js';
import { initTutorialUI } from './ui/tutorial.js';
import { updateTutorial } from './sim/tutorial.js';
import { applyVersionLabels } from './ui/version.js';
import { updateHudCadence } from './ui/hudCadence.js';
import { updateActionBar } from './ui/actionBar.js';
import { mpNet } from './net/mpNet.js';
import { readInviteFromLocation, formatInviteCode } from './net/invite.js';
import { sfx } from './audio/sfx.js';
import * as combatSfx from './audio/combatSfx.js';
import { update } from './sim/simulation.js';
import { invalidateEconomySummary } from './sim/economy.js';
import { countActiveSafehouses } from './sim/safehouse.js';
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
  isGameStarted: () => state.gameStarted && !videoPausesMatch(),
  isGuest: () => Boolean(state.net && state.net.isGuest()),
});

function factionLabel(faction) {
  const meta = FACTION_META[faction];
  return meta ? meta.name : String(faction);
}

function feedBossKill(event) {
  if (!event.isBoss) return;
  const meta = FACTION_META[event.faction];
  pushEventFeed({
    kind: 'boss',
    faction: event.faction,
    color: factionMarkerColor(event.faction),
    text: `${meta ? meta.ranks.BOSS : 'Boss'} (${factionLabel(event.faction)}) was killed`,
    x: event.x,
    y: event.y,
  });
}

function feedChunkCaptured(event) {
  const chunk = event.chunk;
  if (!chunk) return;
  const x = (chunk.cx + 0.5) * CHUNK_PX;
  const y = (chunk.cy + 0.5) * CHUNK_PX;
  const coords = `${chunk.cx}, ${chunk.cy}`;
  if (chunk.landmark) {
    const tuning = LANDMARK_TUNING[chunk.landmark];
    const label = tuning ? tuning.label : 'Landmark';
    pushEventFeed({
      kind: 'landmark',
      faction: event.faction,
      icon: tuning ? tuning.glyph : null,
      iconScale: tuning ? tuning.glyphScale : null,
      color: factionMarkerColor(event.faction),
      text: `${label} at (${coords}) seized by ${factionLabel(event.faction)}`,
      x,
      y,
    });
    return;
  }
  if (event.faction === Faction.NEUTRAL) {
    pushEventFeed({
      kind: 'raid',
      faction: event.faction,
      color: factionMarkerColor(event.faction),
      text: `Police cleared turf at (${coords})`,
      x,
      y,
    });
    return;
  }
  pushEventFeed({
    kind: 'capture',
    faction: event.faction,
    color: factionMarkerColor(event.faction),
    text: `${factionLabel(event.faction)} took a block at (${coords})`,
    x,
    y,
  });
}

function feedSafehouseEvent(event, kind) {
  const chunk = event.chunk;
  if (!chunk) return;
  const x = (chunk.cx + 0.5) * CHUNK_PX;
  const y = (chunk.cy + 0.5) * CHUNK_PX;
  const coords = `${chunk.cx}, ${chunk.cy}`;
  const faction = event.faction || chunk.faction;
  const owner = factionLabel(faction);
  const text =
    kind === 'started'
      ? `${owner} started a Safehouse at (${coords})`
      : kind === 'completed'
        ? `${owner}'s Safehouse is online at (${coords})`
        : `Safehouse at (${coords}) destroyed`;
  pushEventFeed({
    kind: 'safehouse',
    faction,
    color: factionMarkerColor(faction),
    text,
    x,
    y,
  });
}

function onSafehouseDestroyed(event) {
  feedSafehouseEvent(event, 'destroyed');
  if (
    event.faction &&
    state.factionAlive?.[event.faction] &&
    countActiveSafehouses(event.faction) === 0
  ) {
    if (event.faction === getLocalFaction()) {
      showToast('Your last Safehouse is gone — recruitment halted until you build another.');
    }
    pushEventFeed({
      kind: 'safehouse',
      faction: event.faction,
      color: factionMarkerColor(event.faction),
      text: `${factionLabel(event.faction)} has no active Safehouse — recruitment halted`,
      x: null,
      y: null,
    });
  }
}

// Economy cache invalidation must run before any HUD refresh triggered by these facts.
on('unit:died', invalidateEconomySummary);
on('unit:recruited', invalidateEconomySummary);
on('hour:tick', invalidateEconomySummary);
on('chunk:captured', invalidateEconomySummary);
on('faction:eliminated', invalidateEconomySummary);
on('safehouse:started', invalidateEconomySummary);
on('safehouse:completed', invalidateEconomySummary);
on('safehouse:destroyed', invalidateEconomySummary);
on('match:initialized', invalidateEconomySummary);

// Combat facts -> presentation subscribers. sim/combat.js only emits events.
on('unit:damaged', combatFx.onUnitDamaged);
on('unit:died', combatFx.onUnitDied);
on('unit:died', combatSfx.onUnitDied);
on('unit:died', feedBossKill);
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
on('molotov:thrown', fireFx.onMolotovThrown);
on('molotov:thrown', combatSfx.onMolotovThrown);
on('molotov:ignited', fireFx.onMolotovIgnited);
on('molotov:ignited', combatSfx.onMolotovIgnited);
on('weapon:reloadStarted', combatSfx.onReloadStarted);
on('weapon:dryFire', combatSfx.onDryFire);
on('shop:purchase', combatSfx.onShopPurchase);
on('molotov:thrown', (event) => {
  if (!state.net || !state.net.isHost()) return;
  state.net.broadcastEvent({
    kind: 'MOLOTOV',
    phase: 'THROW',
    x1: Math.round(event.x1),
    y1: Math.round(event.y1),
    x2: Math.round(event.x2),
    y2: Math.round(event.y2),
    flightTime: event.flightTime,
    faction: event.faction,
    water: Boolean(event.water),
  });
});
on('molotov:ignited', (event) => {
  if (!state.net || !state.net.isHost()) return;
  state.net.broadcastEvent({
    kind: 'MOLOTOV',
    phase: 'IGNITE',
    x: Math.round(event.x),
    y: Math.round(event.y),
    radius: event.radius,
    faction: event.faction,
  });
});
on('weapon:reloadStarted', (event) => {
  if (!state.net || !state.net.isHost()) return;
  state.net.broadcastEvent({
    kind: 'RELOAD',
    faction: event.faction,
    weapon: event.weapon,
    x: Math.round(event.x),
    y: Math.round(event.y),
  });
});
on('weapon:dryFire', (event) => {
  if (!state.net || !state.net.isHost()) return;
  state.net.broadcastEvent({
    kind: 'DRY_FIRE',
    faction: event.faction,
    x: Math.round(event.x),
    y: Math.round(event.y),
  });
});
on('shop:purchase', (event) => {
  if (!state.net || !state.net.isHost()) return;
  // Each guest filters by its own faction, so only its own purchase is audible.
  state.net.broadcastEvent({
    kind: 'PURCHASE',
    faction: event.faction,
    item: event.item,
    x: Math.round(event.x),
    y: Math.round(event.y),
  });
});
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
    weapon: event.weapon || 'pistol',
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
on('police:raid', ({ faction, cops, turfs, specialForces, x, y }) => {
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
  const force = specialForces > 0
    ? `${cops} cops + ${specialForces} Special Force`
    : `${cops} cops`;
  pushEventFeed({
    kind: 'raid',
    faction,
    color: factionMarkerColor(faction),
    text: `Raid on ${factionLabel(faction)}: ${force}`,
    x,
    y,
  });
});
on('police:raid:alert', ({ cops, turfs, specialForces }) =>
  showPoliceRaidAlert(cops, turfs, specialForces)
);
on('police:squad:cleared', ({ faction }) => {
  pushEventFeed({
    kind: 'raid-cleared',
    faction,
    color: factionMarkerColor(faction),
    text: `${factionLabel(faction)} police raid cleared`,
  });
});
on('match:police-victory', () => {
  if (state.net && state.net.isHost()) {
    state.net.broadcastEvent({ kind: 'POLICE_VICTORY' });
  }
  showPoliceVictoryNotice();
});
on('match:city-free', () => {
  if (state.net && state.net.isHost()) {
    state.net.broadcastEvent({ kind: 'CITY_FREE' });
  }
  showCityFreeNotice();
});
on('unit:recruited', recruitFx.onUnitRecruited);
on('hour:tick', updateHUD);
on('safehouse:started', updateHUD);
on('safehouse:started', (event) => feedSafehouseEvent(event, 'started'));
on('safehouse:completed', updateHUD);
on('safehouse:completed', (event) => feedSafehouseEvent(event, 'completed'));
on('safehouse:destroyed', updateHUD);
on('safehouse:destroyed', onSafehouseDestroyed);
on('chunk:captured', territoryFx.onChunkCaptured);
on('chunk:captured', updateHUD);
on('chunk:captured', feedChunkCaptured);
on('faction:eliminated', (event) => {
  sfx.playFactionEliminated();
  const meta = FACTION_META[event.faction];
  showToast(`${meta.ranks.BOSS} (${meta.name}) killed! Their turf is now Neutral.`);
  pushEventFeed({
    kind: 'eliminated',
    faction: event.faction,
    color: factionMarkerColor(event.faction),
    text: `${meta.name} eliminated — turf neutral`,
  });
});
on('faction:eliminated', updateHUD);
on('match:victory', (result) => {
  sfx.playVictory();
  if (state.net && state.net.isHost()) {
    state.net.broadcastEvent({ kind: 'MATCH_VICTORY', ...result });
  }
  showVictoryBanner(result);
});
on('match:defeat', () => showDefeatBanner());
on('match:defeat', updateHUD);
on('match:initialized', resetEffects);
on('match:initialized', () => prepareCrew(state.activeFactions.map(slot => FACTION_META[slot])));
on('match:initialized', fireFx.resetFireFx);
on('match:initialized', ({ tickDuration }) => resetMatchUI(tickDuration));
on('match:initialized', ({ worldSeed }) => setWorldSeedDisplay(worldSeed));
on('match:initialized', syncRecruitButtonLabels);
on('match:initialized', updateHUD);

// Main loop: fixed simulation steps, one presentation/render pass per frame.
const updateRainAudio = createRainPlayer();
const tutorialVideo = document.getElementById('tutorial-video');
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

  updateRainAudio(state.gameStarted && !state.gameOver && !tutorialVideo.open && isRaining(state.weather));
  if (!state.gameStarted || videoPausesMatch()) {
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

  updateTutorial(frameDt);
  updateHudCadence(frameDt, updateHUD);
  updateActionBar();
  render(frameDt);
  requestAnimationFrame(gameLoop);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    updateRainAudio(false);
    hiddenSim.start();
  } else {
    hiddenSim.stop();
    lastFrameTime = performance.now();
    simAccumulator = 0;
  }
});
window.addEventListener('pagehide', () => hiddenSim.stop());

// Bootstrap UI, input bindings and invite-link auto-detection.
preloadArt();
applyVersionLabels();
initMenus();
initTutorialUI();
initTutorialVideo(releaseAllKeys);
initInput();
initSupport();
renderFactionSlotsUI();
updateMapSizePreview(DEFAULT_GRID_SIZE);

const invite = readInviteFromLocation(window.location);
if (invite.roomCode && invite.secret) {
  setSetupTab('join');
  document.getElementById('mp-join-input').value = formatInviteCode(invite.roomCode, invite.secret);
}

// Start the loop as soon as the document is parsed. Never gate it on `load`:
// that event also waits for deferred third-party scripts (analytics, tip
// widget), so a stalled CDN request could hold the first frame hostage.
let loopStarted = false;
function startGameLoop() {
  if (loopStarted) return;
  loopStarted = true;
  resizeCanvas();
  lastFrameTime = performance.now();
  simAccumulator = 0;
  requestAnimationFrame(gameLoop);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startGameLoop, { once: true });
} else {
  startGameLoop();
}
