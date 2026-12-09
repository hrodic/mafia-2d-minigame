// Presentation orchestration: guest smoothing, camera follow/spectate and particles.
// Runs once per rendered frame, never inside the fixed simulation loop.

import { state, getLocalBoss, isLocalBossAlive, getBossForFaction } from '../core/state.js';
import {
  CAMERA_AIM_DEADZONE_PX,
  CAMERA_AIM_FULL_DISTANCE_PX,
  CAMERA_AIM_WEIGHT,
  CAMERA_FOLLOW_RATE,
  CAMERA_LOOK_AHEAD_DISTANCE,
  CAMERA_MOVE_WEIGHT,
} from '../config/constants.js';
import { getPistolAim } from '../sim/combat.js';
import { canvas } from './canvas.js';
import { stepGuestPresentation } from './interpolation.js';
import { updateVisualParticles } from './effects.js';
import { updateFireFx } from './fireFx.js';

let lastFollowBoss = null;
let lastFollowX = 0;
let lastFollowY = 0;
let lastAimX = 0;
let lastAimY = 0;
let lastAimScale = 0;

/**
 * Weighted look-ahead offset from normalized aim and movement vectors.
 * `aimScale` (0..1) makes farther cursor positions produce a larger lead.
 */
export function computeLookAheadOffset(aimX, aimY, moveX, moveY, aimScale = 1) {
  const aimLen = Math.hypot(aimX, aimY);
  const moveLen = Math.hypot(moveX, moveY);
  const ax = aimLen > 0 ? aimX / aimLen : 0;
  const ay = aimLen > 0 ? aimY / aimLen : 0;
  const mx = moveLen > 0 ? moveX / moveLen : 0;
  const my = moveLen > 0 ? moveY / moveLen : 0;
  const lead = Math.max(0, Math.min(1, aimScale));
  return {
    x: CAMERA_LOOK_AHEAD_DISTANCE * (CAMERA_AIM_WEIGHT * ax * lead + CAMERA_MOVE_WEIGHT * mx),
    y: CAMERA_LOOK_AHEAD_DISTANCE * (CAMERA_AIM_WEIGHT * ay * lead + CAMERA_MOVE_WEIGHT * my),
  };
}

function getLookAheadOffset(boss) {
  if (lastFollowBoss !== boss) {
    lastAimX = 0;
    lastAimY = 0;
    lastAimScale = 0;
  }

  if (state.mouse.inside && canvas && canvas.width > 0 && Number.isFinite(boss.facing)) {
    const rect = canvas.getBoundingClientRect();
    const screenDx = state.mouse.screenX - rect.width / 2;
    const screenDy = state.mouse.screenY - rect.height / 2;
    const screenDist = Math.hypot(screenDx, screenDy);
    if (screenDist >= CAMERA_AIM_DEADZONE_PX) {
      const fullDist = Math.max(
        CAMERA_AIM_DEADZONE_PX + 1,
        CAMERA_AIM_FULL_DISTANCE_PX
      );
      lastAimScale = Math.min(
        1,
        (screenDist - CAMERA_AIM_DEADZONE_PX) / (fullDist - CAMERA_AIM_DEADZONE_PX)
      );
      lastAimX = Math.cos(boss.facing);
      lastAimY = Math.sin(boss.facing);
    } else {
      // A cursor near center is a valid new "no aim lead" state.
      lastAimX = 0;
      lastAimY = 0;
      lastAimScale = 0;
    }
  }
  // Cursor outside the canvas (e.g. over HUD buttons) deliberately keeps the
  // last valid aim lead instead of snapping the camera back to center.

  let moveX = 0;
  let moveY = 0;
  if (lastFollowBoss === boss) {
    const dx = boss.x - lastFollowX;
    const dy = boss.y - lastFollowY;
    if (Math.hypot(dx, dy) > 0.01) {
      moveX = dx;
      moveY = dy;
    }
  }
  lastFollowBoss = boss;
  lastFollowX = boss.x;
  lastFollowY = boss.y;

  return computeLookAheadOffset(lastAimX, lastAimY, moveX, moveY, lastAimScale);
}

function updateSpectatorCamera(dt) {
  let mx = 0;
  let my = 0;
  if (state.keys.has('w') || state.keys.has('arrowup')) my -= 1;
  if (state.keys.has('s') || state.keys.has('arrowdown')) my += 1;
  if (state.keys.has('a') || state.keys.has('arrowleft')) mx -= 1;
  if (state.keys.has('d') || state.keys.has('arrowright')) mx += 1;
  if (mx !== 0 || my !== 0) {
    // Manual panning always breaks the leaderboard follow lock.
    state.spectateFollowFaction = null;
    const len = Math.hypot(mx, my);
    const panSpeed = state.keys.has('shift') ? 820 : 480;
    state.camera.x += (mx / len) * panSpeed * dt;
    state.camera.y += (my / len) * panSpeed * dt;
    return;
  }

  const followFaction = state.spectateFollowFaction;
  if (!followFaction) return;
  const boss = getBossForFaction(followFaction);
  if (!boss) {
    state.spectateFollowFaction = null;
    return;
  }
  const follow = Math.min(1, dt * CAMERA_FOLLOW_RATE);
  state.camera.x += (boss.x - state.camera.x) * follow;
  state.camera.y += (boss.y - state.camera.y) * follow;
}

/** Host/single-player mouse aim: turn the boss toward the cursor in world space. */
export function updateLocalAim() {
  if (!state.mouse.inside || !canvas || canvas.width <= 0) {
    state.aimInside = false;
    return;
  }
  const rect = canvas.getBoundingClientRect();
  const aimWx = state.camera.x - rect.width / 2 + state.mouse.screenX;
  const aimWy = state.camera.y - rect.height / 2 + state.mouse.screenY;
  state.aimWorldX = aimWx;
  state.aimWorldY = aimWy;
  state.aimInside = true;
  state.player.facing = getPistolAim(state.player.x, state.player.y, aimWx, aimWy).angle;
}

/** Guest-only frame step: stream input, smooth snapshots and advance presentation. */
export function updateGuest(dt) {
  if (!state.gameStarted) return;
  state.net.updateGuest(dt);
  stepGuestPresentation(dt);

  state.tickTimer += dt;
  if (state.tickTimer >= state.tickDuration) state.tickTimer %= state.tickDuration;

  updatePresentation(dt);
}

/** Camera, particles and spectator pan; uses render dt for both host and guest. */
export function updatePresentation(dt) {
  if (!state.gameStarted) return;
  updateVisualParticles(dt);
  updateFireFx(dt);

  const localBoss = getLocalBoss();
  if (localBoss && isLocalBossAlive() && !state.isSpectating) {
    const lookAhead = state.tutorialMode
      ? { x: 0, y: 0 }
      : getLookAheadOffset(localBoss);
    const targetX = localBoss.x + lookAhead.x;
    const targetY = localBoss.y + lookAhead.y;
    const follow = Math.min(1, dt * CAMERA_FOLLOW_RATE);
    state.camera.x += (targetX - state.camera.x) * follow;
    state.camera.y += (targetY - state.camera.y) * follow;
  } else {
    updateSpectatorCamera(dt);
  }
}
