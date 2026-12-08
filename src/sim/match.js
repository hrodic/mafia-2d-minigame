// Match setup: builds a fresh city, factions, economy and rival bosses.

import { Faction, UnitRank } from '../config/enums.js';
import {
  ALL_ORG_IDS,
  FACTION_META,
  ORGANIZATIONS,
  applyPalette,
} from '../config/organizations.js';
import { state, createGameState, getLocalBoss } from '../core/state.js';
import { emit } from '../core/events.js';
import { updateWeatherForHour } from '../core/weather.js';
import { resetDefaultPlayerSpawnCaps, spawnStartingSquad, spawnUnitInChunk } from './units.js';
import { assignCityLandmarks } from '../world/landmarks.js';


export function initWorld(
  gridSize = state.currentGridSize,
  autoStart = true,
  selectedTickSeconds = state.tickDuration,
  selectedIncomeTier = state.currentIncomeTier,
  factionCount = state.activeFactionCount,
  orgRoster = state.selectedFactionOrgs,
  seedOverride = null,
  unitCaps = state.matchUnitCaps,
  spectatorMode = false,
  paletteRoster = null
) {
  Object.assign(
    state,
    createGameState({
      gridSize,
      autoStart,
      tickDuration: selectedTickSeconds,
      incomeTier: selectedIncomeTier,
      factionCount,
      orgRoster,
      paletteRoster,
      seed: seedOverride,
      unitCaps,
      spectatorMode,
      world: state.world,
      net: state.net,
    })
  );

  state.activeFactions.forEach((slot, idx) => {
    const orgId = state.selectedFactionOrgs[idx] || ALL_ORG_IDS[idx];
    FACTION_META[slot] = applyPalette(
      ORGANIZATIONS[orgId] || ORGANIZATIONS.COSA_NOSTRA,
      state.selectedFactionPalettes[idx]
    );
  });

  state.world.generation = {
    seed: state.currentWorldSeed,
    gridSize: state.currentGridSize,
    incomeTier: state.currentIncomeTier,
    activeFactions: state.activeFactions,
  };
  state.world.clear();

  for (let cy = 0; cy < state.currentGridSize; cy++) {
    for (let cx = 0; cx < state.currentGridSize; cx++) {
      state.world.generateChunk(cx, cy);
    }
  }
  assignCityLandmarks(state.world, state.currentWorldSeed, state.currentGridSize);

  const playerSpawn = state.world.findNearestWalkablePoint(
    state.player.x,
    state.player.y,
    state.player.bodyRadius
  );
  if (playerSpawn) {
    state.player.x = playerSpawn.x;
    state.player.y = playerSpawn.y;
  }

  resetDefaultPlayerSpawnCaps();
  updateWeatherForHour(state.weather, state.gameHour);

  const last = state.currentGridSize - 1;
  const cornerCoords = {
    [Faction.RIVAL_1]: { cx: last, cy: 0 },
    [Faction.RIVAL_2]: { cx: 0, cy: last },
    [Faction.RIVAL_3]: { cx: last, cy: last },
  };

  // Every faction starts with its corner turf as an active Safehouse.
  for (const slot of state.activeFactions) {
    const pos = slot === Faction.PLAYER ? { cx: 0, cy: 0 } : cornerCoords[slot];
    const hq = state.world.getChunk(pos.cx, pos.cy);
    if (hq && hq.faction === slot) {
      hq.safehouse = { status: 'active', readyTick: 0 };
    }
  }

  for (const slot of state.activeFactions) {
    if (slot === Faction.PLAYER && !state.spectatorMode) continue;
    const pos = slot === Faction.PLAYER ? { cx: 0, cy: 0 } : cornerCoords[slot];
    const hq = state.world.getChunk(pos.cx, pos.cy);
    if (hq) {
      spawnUnitInChunk(slot, hq, UnitRank.BOSS);
    }
  }

  for (const slot of state.activeFactions) {
    spawnStartingSquad(slot);
  }

  const localBoss = getLocalBoss();
  state.camera.x = localBoss.x;
  state.camera.y = localBoss.y;

  emit('match:initialized', {
    tickDuration: state.tickDuration,
    worldSeed: state.currentWorldSeed,
  });
}
