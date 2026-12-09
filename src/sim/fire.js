// Molotov cocktail: arc impact, persistent fire zones and the lingering burn.
// Host-authoritative like every other sim system: guests read fires from the
// snapshot and never tick them. Fire ignores armor and damages every faction.

import { MOLOTOV } from '../config/balance.js';
import { state, forEachUnit } from '../core/state.js';
import { emit } from '../core/events.js';
import { applyDamageToNpc } from './combat.js';

/** True when a point has no generated chunk, i.e. river/sea outside the city. */
function isWaterPoint(x, y) {
  if (!state.world || !state.world.worldToTile || !state.world.getChunk) return false;
  const tile = state.world.worldToTile(x, y);
  return !state.world.getChunk(tile.cx, tile.cy);
}

/**
 * Walk the throw line and stop at the last walkable point. Only buildings (and
 * the city edge/water) are solid for a lobbed bottle; units, cars and props are
 * flown over. Returns the impact point plus whether it landed in water.
 */
export function traceMolotovImpact(unit, tx, ty) {
  const dx = tx - unit.x;
  const dy = ty - unit.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= 0.001) {
    return { x: unit.x, y: unit.y, dist: 0, blocked: false, water: isWaterPoint(unit.x, unit.y) };
  }
  const clamped = Math.min(dist, MOLOTOV.throwRange);
  const ux = dx / dist;
  const uy = dy / dist;
  const step = 8;
  let lastX = unit.x;
  let lastY = unit.y;
  for (let d = 12; d <= clamped + 0.001; d += step) {
    const px = unit.x + ux * d;
    const py = unit.y + uy * d;
    if (!state.world.isWalkable(px, py)) {
      return {
        x: lastX,
        y: lastY,
        dist: Math.max(0, d - step),
        blocked: true,
        water: isWaterPoint(px, py),
      };
    }
    lastX = px;
    lastY = py;
  }
  const targetX = unit.x + ux * clamped;
  const targetY = unit.y + uy * clamped;
  if (!state.world.isWalkable(targetX, targetY)) {
    return { x: lastX, y: lastY, dist: clamped, blocked: true, water: isWaterPoint(targetX, targetY) };
  }
  return {
    x: targetX,
    y: targetY,
    dist: clamped,
    blocked: false,
    water: isWaterPoint(targetX, targetY),
  };
}

function rainActive() {
  return Boolean(state.weather && state.weather.raining);
}

function pushFire(fire) {
  if (state.fires.length >= MOLOTOV.maxActiveFires) {
    const dropped = state.fires.shift();
    if (dropped) {
      emit('molotov:extinguished', { x: dropped.x, y: dropped.y, reason: 'limit' });
    }
  }
  state.fires.push(fire);
}

/** True when the unit currently stands inside an active (landed) fire. */
export function getFireAtUnit(unit) {
  if (!unit) return null;
  for (let i = 0; i < state.fires.length; i++) {
    const fire = state.fires[i];
    if (fire.delay > 0) continue;
    const dx = unit.x - fire.x;
    const dy = unit.y - fire.y;
    if (dx * dx + dy * dy <= fire.radius * fire.radius) return fire;
  }
  return null;
}

export function isUnitInFire(unit) {
  return Boolean(getFireAtUnit(unit));
}

/**
 * Throw the active molotov at a world point. The bottle only travels as a
 * delayed fire (so damage starts when it lands); host simulation owns it.
 */
export function throwMolotov(unit, tx, ty) {
  if (!unit || !state.gameStarted) return false;
  if (unit.weapon !== 'molotov') return false;
  if (!unit.molotovOwned || (unit.bottles || 0) <= 0) return false;
  if ((unit.molotovCooldown || 0) > 0) return false;
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return false;

  const impact = traceMolotovImpact(unit, tx, ty);
  unit.bottles -= 1;
  unit.molotovCooldown = MOLOTOV.throwCooldown;
  unit.facing = Math.atan2(impact.y - unit.y, impact.x - unit.x);
  const isPlayer = unit === state.player;

  emit('molotov:thrown', {
    x1: unit.x,
    y1: unit.y,
    x2: impact.x,
    y2: impact.y,
    flightTime: MOLOTOV.flightTime,
    faction: unit.faction,
    isPlayer,
    water: impact.water,
  });

  if (impact.water) return true;

  const raining = rainActive();
  const duration = MOLOTOV.duration * (raining ? MOLOTOV.rainDurationMultiplier : 1);
  const fire = {
    id: state.nextFireId++,
    x: impact.x,
    y: impact.y,
    startX: unit.x,
    startY: unit.y,
    radius: MOLOTOV.radius,
    duration,
    remaining: duration,
    delay: MOLOTOV.flightTime,
    faction: unit.faction,
  };
  pushFire(fire);
  return true;
}

/** Apply one 0.5 s damage tick to every unit inside a fire or still burning. */
function applyFireDamageTick() {
  const units = [];
  forEachUnit((unit) => units.push(unit));
  const burnDuration = MOLOTOV.burnDuration * (rainActive() ? MOLOTOV.rainBurnMultiplier : 1);

  for (const unit of units) {
    const fire = getFireAtUnit(unit);
    if (fire) {
      unit.burnTimer = burnDuration;
      unit.burnFaction = fire.faction;
      applyDamageToNpc(
        unit,
        MOLOTOV.damagePerTick,
        '#fb923c',
        '🔥',
        null,
        fire.faction,
        false,
        { ignoreArmor: true, source: 'fire' }
      );
      continue;
    }
    if ((unit.burnTimer || 0) > 0) {
      applyDamageToNpc(
        unit,
        MOLOTOV.burnDamagePerTick,
        '#f97316',
        '🔥',
        null,
        unit.burnFaction || null,
        false,
        { ignoreArmor: true, source: 'fire' }
      );
    }
  }
}

/** Per-step fire tick: flight delays, lifetimes, burn decay and damage pulses. */
export function tickFires(dt) {
  for (let i = state.fires.length - 1; i >= 0; i--) {
    const fire = state.fires[i];
    if (fire.delay > 0) {
      fire.delay = Math.max(0, fire.delay - dt);
      if (fire.delay === 0) {
        emit('molotov:ignited', {
          x: fire.x,
          y: fire.y,
          radius: fire.radius,
          faction: fire.faction,
        });
      }
      continue;
    }
    fire.remaining -= dt;
    if (fire.remaining <= 0) {
      state.fires.splice(i, 1);
      emit('molotov:extinguished', { x: fire.x, y: fire.y, reason: 'expired' });
    }
  }

  forEachUnit((unit) => {
    if ((unit.burnTimer || 0) > 0) {
      unit.burnTimer = Math.max(0, unit.burnTimer - dt);
      if (unit.burnTimer === 0) unit.burnFaction = null;
    }
  });

  state.fireTickTimer -= dt;
  if (state.fireTickTimer <= 0) {
    // Keep the remainder so long frames do not lose pulses.
    state.fireTickTimer += MOLOTOV.tickInterval;
    if (state.fireTickTimer <= 0) state.fireTickTimer = MOLOTOV.tickInterval;
    applyFireDamageTick();
  }
}

/**
 * Nearest walkable point outside every fire currently covering the unit.
 * Used by AI (all ranks) to step out instead of cooking in place.
 */
export function findFireEscapePoint(unit) {
  if (!unit) return null;
  let rx = 0;
  let ry = 0;
  let maxRadius = 0;
  let count = 0;
  for (let i = 0; i < state.fires.length; i++) {
    const fire = state.fires[i];
    if (fire.delay > 0) continue;
    const dx = unit.x - fire.x;
    const dy = unit.y - fire.y;
    if (dx * dx + dy * dy > fire.radius * fire.radius) continue;
    count++;
    maxRadius = Math.max(maxRadius, fire.radius);
    const len = Math.hypot(dx, dy);
    if (len > 0.001) {
      rx += dx / len;
      ry += dy / len;
    }
  }
  if (count === 0) return null;
  if (Math.hypot(rx, ry) < 0.001) {
    rx = Math.cos(unit.facing || 0);
    ry = Math.sin(unit.facing || 0);
  }
  const len = Math.hypot(rx, ry) || 1;
  const body = unit.bodyRadius ?? 12;
  const distance = maxRadius + body + 28;
  const x = unit.x + (rx / len) * distance;
  const y = unit.y + (ry / len) * distance;
  if (state.world && state.world.findNearestWalkablePoint) {
    return state.world.findNearestWalkablePoint(x, y, body) || { x, y };
  }
  return { x, y };
}
