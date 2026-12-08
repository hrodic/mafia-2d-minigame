// Intersection semaphores: one signal per internal intersection, facing
// south-to-north traffic. Every signal shares one green/amber/red cycle.
import { TILE_SIZE } from '../config/constants.js';
import { state } from '../core/state.js';
import { ctx } from './canvas.js';

export const SEMAPHORE_GREEN_SECONDS = 10;
export const SEMAPHORE_AMBER_SECONDS = 2;
export const SEMAPHORE_RED_SECONDS = 10;
const CYCLE_SECONDS =
  SEMAPHORE_GREEN_SECONDS + SEMAPHORE_AMBER_SECONDS + SEMAPHORE_RED_SECONDS;

const LIGHT_ROWS = [
  ['red', '#ef4444', '#421618'],
  ['amber', '#f59e0b', '#42300a'],
  ['green', '#22c55e', '#143a22'],
];

let originHour = null;
let lastHour = null;
let dayOffset = 0;

function advanceClock(hour) {
  if (originHour === null) {
    originHour = hour;
    lastHour = hour;
    return;
  }
  if (hour === lastHour) return;
  const wrapped = lastHour === 23 && hour === 0;
  if (!wrapped && (hour < lastHour || hour > lastHour + 1)) {
    // A rematch or a clock reset starts the shared cycle from green again.
    originHour = hour;
    lastHour = hour;
    dayOffset = 0;
    return;
  }
  if (wrapped) dayOffset += 24;
  lastHour = hour;
}

/** Pure phase helper: 0-10s green, 10-12s amber, 12-22s red, then repeat. */
export function semaphorePhaseAt(seconds) {
  const value = Number(seconds) || 0;
  const t = ((value % CYCLE_SECONDS) + CYCLE_SECONDS) % CYCLE_SECONDS;
  if (t < SEMAPHORE_GREEN_SECONDS) return 'green';
  if (t < SEMAPHORE_GREEN_SECONDS + SEMAPHORE_AMBER_SECONDS) return 'amber';
  return 'red';
}

/**
 * All semaphores share this phase, derived from the replicated match clock so
 * the host and every guest switch lights together.
 */
export function semaphorePhase() {
  const hour = Number(state.gameHour) || 0;
  advanceClock(hour);
  const tick = Number(state.tickDuration) || 15;
  const elapsed =
    (dayOffset + hour - originHour) * tick + (Number(state.tickTimer) || 0);
  return semaphorePhaseAt(elapsed);
}

/** One mast signal on the sidewalk corner, its lit face toward south-to-north cars. */
export function drawSemaphore(item, phase) {
  if (!item) return;
  const cx = item.wx + TILE_SIZE * 0.36;
  const baseY = item.wy + TILE_SIZE * 0.78;
  const topY = baseY - 46;
  const housingW = 18;
  const housingH = 32;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.beginPath();
  ctx.ellipse(cx + 2, baseY + 2, 9, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#3f3f46';
  ctx.fillRect(cx - 2, topY + 18, 4, baseY - topY - 18);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(cx - 2, topY + 18, 1, baseY - topY - 18);

  const hx = cx - housingW / 2;
  ctx.fillStyle = '#111318';
  ctx.beginPath();
  ctx.roundRect(hx, topY, housingW, housingH, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(113, 113, 122, 0.75)';
  ctx.lineWidth = 1;
  ctx.stroke();

  for (let i = 0; i < LIGHT_ROWS.length; i++) {
    const [name, lit, dark] = LIGHT_ROWS[i];
    const y = topY + 7 + i * 9.5;
    const active = phase === name;
    if (active) {
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = lit;
      ctx.beginPath();
      ctx.arc(cx, y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = active ? lit : dark;
    ctx.beginPath();
    ctx.arc(cx, y, 3.8, 0, Math.PI * 2);
    ctx.fill();
    if (active) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.beginPath();
      ctx.arc(cx - 1.2, y - 1.2, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
