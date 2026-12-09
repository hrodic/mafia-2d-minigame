// Headless tutorial scenario. The UI layer renders the coach card and highlights;
// this module only sets up the sandbox, spawns scripted targets and advances steps.

import { Faction, UnitRank } from '../config/enums.js';
import { CHUNK_PX } from '../config/constants.js';
import { FACTION_META } from '../config/organizations.js';
import { GLOBAL_STANCE, LOCAL_ORDER } from '../config/tactics.js';
import {
  TUTORIAL_SETUP,
  TUTORIAL_STEPS,
  TUTORIAL_TRAINING_META,
} from '../config/tutorial.js';
import { state } from '../core/state.js';
import { emit } from '../core/events.js';
import { initWorld } from './match.js';
import { spawnUnitInChunk } from './units.js';

const TRAINING_FACTION = Faction.RIVAL_1;
const PLAYER = Faction.PLAYER;

function createTutorialState() {
  return {
    active: true,
    completed: false,
    stepIndex: 0,
    stepId: null,
    elapsed: 0,
    checkTimer: 0,
    marker: null,
    targetUnitId: null,
    targetChunk: null,
    baseline: {},
    usedSprint: false,
    radarOpened: false,
    movementUnlocked: false,
    waypoints: [],
    waypointIndex: 0,
    currentHighlight: null,
  };
}

function playerNpcCount() {
  return state.npcs.filter((unit) => unit.faction === PLAYER).length;
}

function rivalNpcCount() {
  return state.npcs.filter((unit) => unit.faction === TRAINING_FACTION).length;
}

function walkable(x, y, radius = 12) {
  return state.world?.findNearestWalkablePoint?.(x, y, radius) || { x, y };
}

function markerAt(point, radius = 34, label = 'GO HERE') {
  return { x: point.x, y: point.y, radius, label };
}

function buildWaypoints(from, to, segments = 6) {
  const points = [];
  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const wx = from.x + (to.x - from.x) * t;
    const wy = from.y + (to.y - from.y) * t;
    const point = walkable(wx, wy);
    const last = points[points.length - 1];
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 24) {
      points.push(point);
    }
  }
  if (!points.length) points.push(to);
  return points;
}

function getTrainingDummy(id) {
  const unit = state.npcs.find((n) => n.id === id);
  return unit && unit.hp > 0 ? unit : null;
}

function clearTrainingDummies() {
  let removed = false;
  for (let i = state.npcs.length - 1; i >= 0; i--) {
    if (state.npcs[i]?.tutorialDummy) {
      state.npcs.splice(i, 1);
      removed = true;
    }
  }
  if (removed) state.bucketsDirty = true;
}

function ensureDummy(x, y, hp = 160, label = 'Training Dummy') {
  const point = walkable(x, y);
  const tile = state.world.worldToTile(point.x, point.y);
  const chunk = state.world.getChunk(tile.cx, tile.cy);
  if (!chunk) return null;
  const unit = spawnUnitInChunk(TRAINING_FACTION, chunk, UnitRank.SOLDIER, point);
  if (!unit) return null;
  unit.hp = hp;
  unit.maxHp = hp;
  unit.speed = 0;
  unit.weapon = 'knife';
  unit.tutorialDummy = true;
  unit.tutorialLabel = label;
  unit.goalX = unit.x;
  unit.goalY = unit.y;
  unit.facing = Math.PI;
  return unit;
}

function captureChunk() {
  return state.world?.getChunk?.(1, 0) || null;
}

function startPoint() {
  return { x: state.player.x, y: state.player.y };
}

function setBaseline(step) {
  const t = state.tutorial;
  const dummy = t.targetUnitId ? getTrainingDummy(t.targetUnitId) : null;
  const tactics = state.factionTactics?.[PLAYER] || {};
  t.baseline = {
    x: state.player.x,
    y: state.player.y,
    weapon: state.player.weapon,
    armor: state.player.armor,
    pistolOwned: state.player.pistolOwned,
    pistolMags: state.player.pistolMags || 0,
    pistolAmmo: state.player.pistolAmmo || 0,
    playerNpcs: playerNpcCount(),
    rivalNpcs: rivalNpcCount(),
    targetX: state.player.targetX,
    targetY: state.player.targetY,
    globalStance: tactics.globalStance,
    localOrder: tactics.localOrder,
    dummyHp: dummy ? dummy.hp : 0,
  };
}

function enterStep(index) {
  const t = state.tutorial;
  const step = TUTORIAL_STEPS[index];
  if (!step || !t) return;
  t.stepIndex = index;
  t.stepId = step.id;
  t.elapsed = 0;
  t.checkTimer = 0;
  t.marker = null;
  t.targetUnitId = null;
  t.targetChunk = null;
  t.usedSprint = false;
  t.radarOpened = false;
  t.waypoints = [];
  t.waypointIndex = 0;
  t.currentHighlight = step.highlight || null;
  if (step.id === 'move') t.movementUnlocked = true;

  const start = startPoint();
  switch (step.id) {
    case 'boss':
      t.marker = markerAt(state.player, 32, 'YOU');
      break;
    case 'move':
      t.marker = markerAt(walkable(start.x + 160, start.y), 34, 'MOVE HERE');
      break;
    case 'sprint':
      t.marker = markerAt(walkable(start.x + 380, start.y), 34, 'SPRINT HERE');
      break;
    case 'aim':
    case 'slash': {
      let dummy = getTrainingDummy(t.targetUnitId)
        || state.npcs.find((u) => u.tutorialLabel === 'Slash Target' && u.hp > 0);
      if (!dummy) {
        dummy = ensureDummy(start.x + 220, start.y, 160, 'Slash Target');
        t.targetUnitId = dummy?.id ?? null;
      } else {
        t.targetUnitId = dummy.id;
      }
      if (dummy) t.marker = markerAt(dummy, 24, 'TARGET');
      break;
    }
    case 'pathMove':
      t.marker = markerAt(walkable(start.x + 260, start.y + 180), 34, 'MOVE HERE');
      break;
    case 'shoot':
    case 'reload': {
      if (step.id === 'shoot') clearTrainingDummies();
      let dummy = getTrainingDummy(t.targetUnitId)
        || state.npcs.find((u) => u.tutorialLabel === 'Shoot Target' && u.hp > 0);
      if (!dummy) {
        dummy = ensureDummy(start.x + 260, start.y, 220, 'Shoot Target');
        t.targetUnitId = dummy?.id ?? null;
      } else {
        t.targetUnitId = dummy.id;
      }
      if (dummy) t.marker = markerAt(dummy, 24, 'TARGET');
      break;
    }
    case 'capture': {
      const chunk = captureChunk();
      t.targetChunk = chunk;
      if (chunk) {
        const center = walkable(
          chunk.cx * CHUNK_PX + CHUNK_PX / 2,
          chunk.cy * CHUNK_PX + CHUNK_PX / 2
        );
        t.waypoints = buildWaypoints(state.player, center, 6);
        t.waypointIndex = 0;
        const last = t.waypoints.length === 1;
        t.marker = markerAt(t.waypoints[0], 40, last ? 'CAPTURE' : 'WAYPOINT 1');
      }
      break;
    }
    case 'safehouse':
      t.targetChunk = captureChunk();
      break;
    case 'recruitInfo':
      t.targetChunk = captureChunk();
      break;
    case 'newSoldier': {
      t.targetChunk = captureChunk();
      const point = walkable(state.player.x + 80, state.player.y + 50);
      const unit = t.targetChunk
        ? spawnUnitInChunk(PLAYER, t.targetChunk, UnitRank.SOLDIER, point)
        : null;
      if (unit) {
        unit.tutorialLabel = 'New Soldier';
        unit.tutorialPatrolBaseX = unit.x;
        unit.tutorialPatrolBaseY = unit.y;
        unit.tutorialPatrolT = 0;
        t.targetUnitId = unit.id;
        t.marker = markerAt(unit, 26, 'NEW SOLDIER');
        state.treasuries[PLAYER] = Math.max(0, (state.treasuries[PLAYER] || 0) - 400);
        emit('unit:recruited', {
          unit,
          faction: PLAYER,
          rank: UnitRank.SOLDIER,
          cost: 400,
        });
      }
      break;
    }
    case 'kill': {
      clearTrainingDummies();
      const dummy = ensureDummy(state.player.x + 180, state.player.y, 260, 'Training Enemy');
      t.targetUnitId = dummy?.id ?? null;
      if (dummy) t.marker = markerAt(dummy, 26, 'ENEMY');
      break;
    }
    default:
      break;
  }

  setBaseline(step);
  emit('tutorial:step', {
    ...step,
    index,
    total: TUTORIAL_STEPS.length,
    marker: t.marker,
  });
}

function stepComplete(step) {
  const t = state.tutorial;
  if (!t) return false;
  const baseline = t.baseline;
  const dummy = t.targetUnitId ? getTrainingDummy(t.targetUnitId) : null;
  const tactics = state.factionTactics?.[PLAYER] || {};

  switch (step.id) {
    case 'move':
      return Math.hypot(state.player.x - t.marker.x, state.player.y - t.marker.y) < 60;
    case 'sprint':
      return t.usedSprint
        && Math.hypot(state.player.x - t.marker.x, state.player.y - t.marker.y) < 60;
    case 'aim': {
      if (!state.aimInside || !dummy) return false;
      return Math.hypot(state.aimWorldX - dummy.x, state.aimWorldY - dummy.y) < 90;
    }
    case 'slash':
      return !dummy || dummy.hp < baseline.dummyHp;
    case 'pathMove':
      return Math.hypot(state.player.x - t.marker.x, state.player.y - t.marker.y) < 70;
    case 'radar':
      return t.radarOpened && !state.radarExpanded;
    case 'shopArmor':
      return state.player.armor > baseline.armor;
    case 'glock':
      return Boolean(state.player.pistolOwned);
    case 'ammo':
      return (state.player.pistolMags || 0) > 0;
    case 'shoot':
      return !dummy || dummy.hp < baseline.dummyHp;
    case 'reload':
      return (
        (state.player.reloadTimer || 0) > 0
        || (state.player.pistolAmmo || 0) > baseline.pistolAmmo
      );
    case 'cycleWeapon':
      return state.player.weapon !== baseline.weapon;
    case 'capture':
      return Boolean(
        t.targetChunk
        && t.targetChunk.faction === PLAYER
        && t.waypoints.length > 0
        && t.waypointIndex >= t.waypoints.length - 1
      );
    case 'safehouse':
      return Boolean(t.targetChunk?.safehouse?.status === 'active');
    case 'globalOrder':
      return tactics.globalStance === GLOBAL_STANCE.DEFEND;
    case 'localOrder':
      return tactics.localOrder === LOCAL_ORDER.GUARD;
    case 'kill':
      return !dummy;
    default:
      return false;
  }
}

function completeTutorial() {
  const t = state.tutorial;
  if (!t) return;
  clearTrainingDummies();
  t.active = false;
  t.completed = true;
  t.marker = null;
  emit('tutorial:completed', { steps: TUTORIAL_STEPS.length });
}

function advanceStep() {
  const t = state.tutorial;
  if (!t || !t.active) return;
  if (t.stepIndex + 1 >= TUTORIAL_STEPS.length) {
    completeTutorial();
    return;
  }
  enterStep(t.stepIndex + 1);
}

export function initTutorial() {
  state.net?.cleanup?.(true);
  state.net?.setMode?.('SINGLE');

  initWorld(
    TUTORIAL_SETUP.gridSize,
    true,
    TUTORIAL_SETUP.tickSeconds,
    TUTORIAL_SETUP.incomeTier,
    TUTORIAL_SETUP.factionCount,
    [...TUTORIAL_SETUP.orgRoster],
    TUTORIAL_SETUP.seed,
    null,
    false,
    [...TUTORIAL_SETUP.paletteRoster]
  );

  state.tutorialMode = true;
  state.tickDuration = TUTORIAL_SETUP.tickSeconds;
  state.treasuries[PLAYER] = TUTORIAL_SETUP.startingCash;
  state.npcs.length = 0;
  state.bucketsDirty = true;

  FACTION_META[TRAINING_FACTION] = {
    ...FACTION_META[TRAINING_FACTION],
    ...TUTORIAL_TRAINING_META,
  };

  const capture = captureChunk();
  if (capture) {
    capture.faction = Faction.NEUTRAL;
    capture.captureProgress = 0;
    capture.capturingFaction = null;
    capture.safehouse = null;
  }

  state.player.armor = 0;
  state.player.weapon = 'knife';
  state.player.pistolOwned = false;
  state.player.mp9Owned = false;
  state.player.ammo = 0;
  state.player.pistolAmmo = 0;
  state.player.pistolMags = 0;
  state.player.mp9Ammo = 0;
  state.player.mp9Mags = 0;
  state.player.molotovOwned = false;
  state.player.bottles = 0;
  state.player.molotovCooldown = 0;
  state.player.burnTimer = 0;
  state.player.burnFaction = null;
  state.player.spareMags = 0;
  state.player.reloadTimer = 0;
  state.player.reloadWeapon = null;
  state.player.hp = state.player.maxHp;
  state.player.alive = true;

  state.autoRecruitSoldier = false;
  state.autoRecruitCaptain = false;
  state.autoRecruitUnderboss = false;

  state.tutorial = createTutorialState();
  enterStep(0);
  emit('tutorial:started', { steps: TUTORIAL_STEPS.length });
}

export function updateTutorial(dt) {
  const t = state.tutorial;
  if (!t?.active) return;
  t.elapsed += dt;

  const step = TUTORIAL_STEPS[t.stepIndex];
  if (!step) return;

  if (step.id === 'sprint' && (state.player.sprintTimer > 0 || state.player.isSprinting)) {
    t.usedSprint = true;
  }

  if (step.id === 'radar' && state.radarExpanded && !t.radarOpened) {
    t.radarOpened = true;
    emit('tutorial:step-update', {
      prompt: 'Now press M again to close the radar before you buy.',
      hint: 'The shop sits underneath the expanded map. Close the radar first.',
    });
  }

  const shopTarget =
    step.id === 'shopArmor' ? 'btn-buy-armor'
      : step.id === 'glock' ? 'btn-buy-glock'
        : step.id === 'ammo' ? 'btn-buy-ammo'
          : null;
  const desiredHighlight = shopTarget && state.buyMenuOpen ? shopTarget : step.highlight;
  if (desiredHighlight && desiredHighlight !== t.currentHighlight) {
    t.currentHighlight = desiredHighlight;
    emit('tutorial:step-highlight', { highlight: desiredHighlight });
  }

  if (step.id === 'safehouse') {
    const chunk = t.targetChunk;
    if (chunk?.safehouse?.status === 'building') {
      const tick = state.matchStats?.ticksElapsed || 0;
      chunk.safehouse.readyTick = Math.min(chunk.safehouse.readyTick, tick + 1);
    }
  }

  if (step.id === 'newSoldier') {
    const unit = state.npcs.find((u) => u.id === t.targetUnitId);
    if (unit && unit.hp > 0) {
      unit.tutorialPatrolT = (unit.tutorialPatrolT || 0) + dt;
      unit.x = (unit.tutorialPatrolBaseX || unit.x) + Math.sin(unit.tutorialPatrolT * 2) * 22;
      unit.y = unit.tutorialPatrolBaseY || unit.y;
      unit.isMoving = true;
      unit.walkPhase = (unit.walkPhase || 0) + dt * 8;
      t.marker = markerAt(unit, 26, 'NEW SOLDIER');
      state.bucketsDirty = true;
    }
  }

  if (step.id === 'capture' && t.waypoints.length > 0) {
    let nextIndex = t.waypointIndex;
    for (let i = t.waypoints.length - 1; i >= t.waypointIndex; i--) {
      const point = t.waypoints[i];
      if (Math.hypot(state.player.x - point.x, state.player.y - point.y) < 70) {
        nextIndex = Math.min(i + 1, t.waypoints.length - 1);
        break;
      }
    }
    if (nextIndex !== t.waypointIndex) {
      t.waypointIndex = nextIndex;
      const last = nextIndex === t.waypoints.length - 1;
      t.marker = markerAt(
        t.waypoints[nextIndex],
        40,
        last ? 'CAPTURE' : `WAYPOINT ${nextIndex + 1}`
      );
    }
  }

  t.checkTimer += dt;
  if (t.checkTimer < 0.25) return;
  t.checkTimer = 0;
  if (stepComplete(step)) advanceStep();
}

export function skipTutorialStep() {
  const t = state.tutorial;
  if (!t?.active) return;
  advanceStep();
}

export function stopTutorial() {
  if (!state.tutorial) return;
  clearTrainingDummies();
  state.tutorial.active = false;
  state.tutorial.completed = false;
  state.tutorial.marker = null;
  state.tutorialMode = false;
  state.gameStarted = false;
}

export function getTutorialStep() {
  const t = state.tutorial;
  if (!t?.active) return null;
  return TUTORIAL_STEPS[t.stepIndex] || null;
}

export function isTutorialActive() {
  return Boolean(state.tutorial?.active);
}
