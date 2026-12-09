// Simulation step: host/single-player world update and guest presentation loop.

import { Faction, UnitRank } from '../config/enums.js';
import { MP9 } from '../config/balance.js';
import { state } from '../core/state.js';
import { perf } from '../core/perf.js';
import { syncAllUnitBuckets } from '../core/spatial.js';
import {
  moveUnit,
  updateHumanControlledRivalBoss,
  computeSteeringPath,
  separateStaleOverlaps,
} from './movement.js';
import { progressCapture, getCapturePerTick, cleanupStaleCaptures } from './territory.js';
import { processHourlyTick } from './economy.js';
import { updateNpcAi } from './ai.js';
import { updateFactionTactics } from './tactics.js';
import { performBossPistolShot, tickWeapon } from './combat.js';
import { tickFires } from './fire.js';
import { regenUnit } from './regen.js';

/** One fixed host/single-player simulation step. No presentation work here. */
export function update(dt) {
  if (!state.gameStarted) return;

  state.astarBudgetThisFrame = 0;
  perf.start('simBuckets');
  syncAllUnitBuckets();
  perf.end('simBuckets');

  // Drop capture progress whose unit died or left before this step's movement.
  perf.start('simCleanup');
  cleanupStaleCaptures(dt);
  perf.end('simCleanup');

  perf.start('simTactics');
  updateFactionTactics(dt);
  perf.end('simTactics');

  perf.start('simPlayer');
  if (state.player.attackCooldown > 0) state.player.attackCooldown = Math.max(0, state.player.attackCooldown - dt);
  tickWeapon(state.player, dt);
  if (state.player.slashAnimTimer > 0) state.player.slashAnimTimer = Math.max(0, state.player.slashAnimTimer - dt);
  if (state.player.muzzleFlashTimer > 0) state.player.muzzleFlashTimer = Math.max(0, state.player.muzzleFlashTimer - dt);
  if (state.player.hitFlashTimer > 0) state.player.hitFlashTimer = Math.max(0, state.player.hitFlashTimer - dt);
  if (state.player.armorCooldown > 0) state.player.armorCooldown = Math.max(0, state.player.armorCooldown - dt);
  if ((state.player.dryFireCooldown || 0) > 0) {
    state.player.dryFireCooldown = Math.max(0, state.player.dryFireCooldown - dt);
  }
  if ((state.player.molotovCooldown || 0) > 0) {
    state.player.molotovCooldown = Math.max(0, state.player.molotovCooldown - dt);
  }

  if (state.player.alive) {
    let moveX = 0;
    let moveY = 0;
    const wantsSprint = state.keys.has('shift') || state.sprintButtonHeld;
    if (state.keys.has('w') || state.keys.has('arrowup')) moveY -= 1;
    if (state.keys.has('s') || state.keys.has('arrowdown')) moveY += 1;
    if (state.keys.has('a') || state.keys.has('arrowleft')) moveX -= 1;
    if (state.keys.has('d') || state.keys.has('arrowright')) moveX += 1;

    if (moveX !== 0 || moveY !== 0) {
      state.player.targetX = null;
      state.player.targetY = null;
      state.player.path = null;
      state.player.pathTimer = 0;
    } else if (state.player.targetX !== null && state.player.targetY !== null) {
      const steer = computeSteeringPath(state.player, state.player.targetX, state.player.targetY, dt);
      const dx = steer.x - state.player.x;
      const dy = steer.y - state.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 6 && (!state.player.path || state.player.path.length === 0)) {
        state.player.targetX = null;
        state.player.targetY = null;
        state.player.path = null;
      } else if (dist > 0.01) {
        moveX = dx / dist;
        moveY = dy / dist;
      }
    }

    // Tutorial: hold the boss still during the welcome/HUD tour, then lock
    // movement again on the sprint lesson until Shift is actually held.
    const tutorialMovementLock =
      state.tutorialMode
      && state.tutorial?.active
      && (
        !state.tutorial.movementUnlocked
        || (state.tutorial.stepId === 'sprint' && !wantsSprint)
      );
    if (tutorialMovementLock) {
      moveX = 0;
      moveY = 0;
      state.player.targetX = null;
      state.player.targetY = null;
      state.player.path = null;
    }

    moveUnit(
      state.player,
      {
        mx: moveX,
        my: moveY,
        sprint: wantsSprint,
        ignorePlayer: true,
        ignoreNpcId: -1,
      },
      dt
    );

    const pTile = state.world.worldToTile(state.player.x, state.player.y);
    const pChunk = state.world.getChunk(pTile.cx, pTile.cy);
    progressCapture(pChunk, Faction.PLAYER, dt, getCapturePerTick(state.player.rank));

    // MP9 is the only automatic weapon: hold LMB to keep firing at 0.1s cadence.
    if (state.player.weapon === 'mp9' && state.mouseFiring && state.aimInside) {
      performBossPistolShot(state.player, true, state.aimWorldX, state.aimWorldY);
    }
  }
  perf.end('simPlayer');

  // Fire zones tick before AI so burn damage and fire avoidance are current.
  perf.start('simFire');
  tickFires(dt);
  perf.end('simFire');

  // Update NPCs & Human-Controlled Rival Bosses
  perf.start('simNpcs');
  for (let i = state.npcs.length - 1; i >= 0; i--) {
    const u = state.npcs[i];
    if (!u) continue;

    if (u.attackCooldown > 0) u.attackCooldown = Math.max(0, u.attackCooldown - dt);
    tickWeapon(u, dt);
    if (u.slashAnimTimer > 0) u.slashAnimTimer = Math.max(0, u.slashAnimTimer - dt);
    if (u.muzzleFlashTimer > 0) u.muzzleFlashTimer = Math.max(0, u.muzzleFlashTimer - dt);
    if (u.hitFlashTimer > 0) u.hitFlashTimer = Math.max(0, u.hitFlashTimer - dt);
    if (u.armorCooldown > 0) u.armorCooldown = Math.max(0, u.armorCooldown - dt);
    if ((u.dryFireCooldown || 0) > 0) u.dryFireCooldown = Math.max(0, u.dryFireCooldown - dt);
    if ((u.molotovCooldown || 0) > 0) u.molotovCooldown = Math.max(0, u.molotovCooldown - dt);

    if (u.rank === UnitRank.BOSS && u.humanPeerId) {
      updateHumanControlledRivalBoss(u, dt);
      if (u.weapon === 'mp9' && state.net && state.net.getPeerInput) {
        const input = state.net.getPeerInput(u.humanPeerId);
        if (input && input.fire) {
          performBossPistolShot(
            u,
            false,
            u.x + Math.cos(u.facing) * MP9.range,
            u.y + Math.sin(u.facing) * MP9.range
          );
        }
      }
      regenUnit(u, dt);
      continue;
    }

    if (perf.enabled) {
      perf.start('simAi');
      updateNpcAi(u, dt);
      perf.end('simAi');
    } else {
      updateNpcAi(u, dt);
    }
    regenUnit(u, dt);
  }
  perf.end('simNpcs');

  // Player regen after all NPC attacks, so a hit this frame suppresses it immediately.
  perf.start('simRegen');
  regenUnit(state.player, dt);
  perf.end('simRegen');

  // Low-frequency cleanup for any stale friendly overlaps.
  perf.start('simCleanup');
  separateStaleOverlaps(dt);
  perf.end('simCleanup');

  // Hourly Economy & Auto-Recruitment Tick
  perf.start('simEconomy');
  state.tickTimer += dt;
  if (state.tickTimer >= state.tickDuration) {
    state.tickTimer -= state.tickDuration;
    processHourlyTick();
  }
  perf.end('simEconomy');

  perf.start('simNet');
  if (state.net && state.net.isHost()) {
    state.net.updateHost(dt);
  }
  perf.end('simNet');
}
