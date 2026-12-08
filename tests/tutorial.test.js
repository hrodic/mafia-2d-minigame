// Tutorial scenario tests: config coverage, sandbox setup and step advancement.
import { test, assert, assertEqual } from './harness.js';
import { Faction } from '../src/config/enums.js';
import { FACTION_META } from '../src/config/organizations.js';
import { TUTORIAL_SETUP, TUTORIAL_STEPS } from '../src/config/tutorial.js';
import { state } from '../src/core/state.js';
import { CityMap } from '../src/world/city.js';
import {
  initTutorial,
  skipTutorialStep,
  stopTutorial,
  updateTutorial,
} from '../src/sim/tutorial.js';

function withTutorialState(fn) {
  const savedState = {};
  for (const key of Object.keys(state)) savedState[key] = state[key];
  const savedMeta = {};
  for (const key of Object.keys(FACTION_META)) savedMeta[key] = FACTION_META[key];

  state.world = new CityMap();
  state.net = null;
  try {
    return fn();
  } finally {
    for (const key of Object.keys(state)) delete state[key];
    Object.assign(state, savedState);
    for (const key of Object.keys(FACTION_META)) FACTION_META[key] = savedMeta[key];
  }
}

function skipToStep(id) {
  for (let i = 0; i < TUTORIAL_STEPS.length && state.tutorial.stepId !== id; i++) {
    skipTutorialStep();
  }
  assertEqual(state.tutorial.stepId, id);
}

test('tutorial: step list covers every core control and action', () => {
  const ids = new Set(TUTORIAL_STEPS.map((step) => step.id));
  for (const id of [
    'move', 'sprint', 'aim', 'slash', 'pathMove', 'radar', 'shopArmor', 'glock',
    'ammo', 'shoot', 'reload', 'cycleWeapon', 'capture', 'safehouse',
    'recruitInfo', 'newSoldier',
    'globalOrder', 'localOrder', 'kill',
  ]) {
    assert(ids.has(id), `tutorial is missing the ${id} step`);
  }
  assertEqual(TUTORIAL_SETUP.gridSize, 5);
  assertEqual(TUTORIAL_SETUP.factionCount, 2);
  assertEqual(TUTORIAL_STEPS[0].id, 'boss');
  assertEqual(TUTORIAL_STEPS.filter((step) => step.info).length, 8);
  for (const step of TUTORIAL_STEPS) {
    assert(step.title && step.prompt && step.hint, `${step.id} needs copy and a hint`);
  }
});

test('tutorial: initTutorial builds the controlled sandbox', () => {
  withTutorialState(() => {
    initTutorial();
    assertEqual(state.currentGridSize, 5);
    assertEqual(state.tickDuration, 5);
    assertEqual(state.tutorialMode, true);
    assertEqual(state.tutorial.active, true);
    assertEqual(state.tutorial.stepId, 'boss');
    assertEqual(state.tutorial.stepIndex, 0);
    assertEqual(state.activeFactions.length, 2);
    assertEqual(state.treasuries[Faction.PLAYER], TUTORIAL_SETUP.startingCash);
    assertEqual(FACTION_META[Faction.RIVAL_1].name, 'Training Crew');
    assertEqual(state.npcs.length, 0);
    assert(state.tutorial.marker, 'the first step needs a world marker');
    assert(state.world.getChunk(1, 0).faction === Faction.NEUTRAL);
  });
});

test('tutorial: a satisfied step advances and skip moves to the next step', () => {
  withTutorialState(() => {
    initTutorial();
    assertEqual(state.tutorial.movementUnlocked, false);
    skipToStep('move');
    assertEqual(state.tutorial.movementUnlocked, true);
    const marker = state.tutorial.marker;
    state.player.x = marker.x;
    state.player.y = marker.y;
    updateTutorial(1);
    assertEqual(state.tutorial.stepId, 'sprint');

    skipTutorialStep();
    assertEqual(state.tutorial.stepId, 'aim');

    stopTutorial();
    assertEqual(state.tutorial.active, false);
    assertEqual(state.tutorialMode, false);
    assertEqual(state.gameStarted, false);
  });
});

test('tutorial: sprint waits until the boss reaches the marker', () => {
  withTutorialState(() => {
    initTutorial();
    skipToStep('sprint');
    state.player.sprintTimer = 1;
    updateTutorial(1);
    assertEqual(state.tutorial.stepId, 'sprint');
    assertEqual(state.tutorial.usedSprint, true);

    state.player.x = state.tutorial.marker.x;
    state.player.y = state.tutorial.marker.y;
    updateTutorial(1);
    assertEqual(state.tutorial.stepId, 'aim');
  });
});

test('tutorial: every reach-the-marker step accepts arrival by either method', () => {
  withTutorialState(() => {
    initTutorial();
    skipToStep('pathMove');
    const marker = state.tutorial.marker;
    state.player.x = marker.x;
    state.player.y = marker.y;
    updateTutorial(1);
    assertEqual(state.tutorial.stepId, 'radar');
  });
});

test('tutorial: capture uses waypoints and waits for the turf center', () => {
  withTutorialState(() => {
    initTutorial();
    skipToStep('capture');
    assert(state.tutorial.waypoints.length > 1, 'capture needs intermediate waypoints');
    assert(state.tutorial.marker.label.startsWith('WAYPOINT'));

    const last = state.tutorial.waypoints[state.tutorial.waypoints.length - 1];
    state.player.x = last.x;
    state.player.y = last.y;
    updateTutorial(1);
    assertEqual(state.tutorial.waypointIndex, state.tutorial.waypoints.length - 1);
    assertEqual(state.tutorial.marker.label, 'CAPTURE');

    const chunk = state.world.getChunk(1, 0);
    chunk.faction = 'PLAYER';
    updateTutorial(1);
    assertEqual(state.tutorial.stepId, 'safehouse');
  });
});

test('tutorial: radar must be expanded and closed before the shop step', () => {
  withTutorialState(() => {
    initTutorial();
    skipToStep('radar');
    state.radarExpanded = true;
    updateTutorial(1);
    assertEqual(state.tutorial.stepId, 'radar');
    assertEqual(state.tutorial.radarOpened, true);

    state.radarExpanded = false;
    updateTutorial(1);
    assertEqual(state.tutorial.stepId, 'shopArmor');
  });
});
