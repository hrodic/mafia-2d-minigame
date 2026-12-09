// Molotov visuals: toss arcs, glass shards, organic ground scorch, additive
// particle flames, embers, smoke, night glow and landing preview.

import { MOLOTOV } from '../config/balance.js';
import { Faction } from '../config/enums.js';
import { state } from '../core/state.js';
import { isDayHour } from '../core/weather.js';
import { traceMolotovImpact } from '../sim/fire.js';
import { FACTION_META } from '../config/organizations.js';
import { canvas } from './canvas.js';

const TAU = Math.PI * 2;
const MAX_FLAMES = 420;
const MAX_EMBERS = 280;
const MAX_SMOKE = 140;
const MAX_SHARDS = 120;

const bottles = [];
const flames = [];
const embers = [];
const smoke = [];
const shards = [];
let elapsed = 0;
let emitTimer = 0;

function fireColor(faction) {
  return (FACTION_META[faction] || FACTION_META[Faction.NEUTRAL]).accent;
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

// --- OFF-SCREEN PROCEDURAL SPRITES (generated once for high FPS) ---
function createSoftSprite(size, stops) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gctx = c.getContext('2d');
  const half = size / 2;
  const grad = gctx.createRadialGradient(half, half, 0, half, half, half);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, size, size);
  return c;
}

// Hot core, mid orange and outer red glow sprites for additive stacking.
const flameCoreSprite = createSoftSprite(64, [
  [0.0, 'rgba(255, 252, 220, 0.95)'],
  [0.35, 'rgba(255, 190, 60, 0.65)'],
  [0.7, 'rgba(234, 88, 12, 0.22)'],
  [1.0, 'rgba(180, 20, 0, 0)'],
]);

const flameBodySprite = createSoftSprite(64, [
  [0.0, 'rgba(255, 150, 30, 0.75)'],
  [0.45, 'rgba(220, 55, 10, 0.42)'],
  [0.8, 'rgba(140, 20, 5, 0.12)'],
  [1.0, 'rgba(80, 0, 0, 0)'],
]);

const scorchSprite = createSoftSprite(128, [
  [0.0, 'rgba(12, 8, 5, 0.72)'],
  [0.5, 'rgba(28, 14, 6, 0.45)'],
  [0.8, 'rgba(45, 20, 8, 0.15)'],
  [1.0, 'rgba(0, 0, 0, 0)'],
]);

const smokeSprite = createSoftSprite(64, [
  [0.0, 'rgba(30, 28, 28, 0.35)'],
  [0.5, 'rgba(40, 38, 38, 0.18)'],
  [1.0, 'rgba(40, 38, 38, 0)'],
]);

export function resetFireFx() {
  bottles.length = 0;
  flames.length = 0;
  embers.length = 0;
  smoke.length = 0;
  shards.length = 0;
  elapsed = 0;
  emitTimer = 0;
}

export function onMolotovThrown({ x1, y1, x2, y2, flightTime, faction }) {
  bottles.push({
    x1,
    y1,
    x2,
    y2,
    life: Math.max(0.1, flightTime || MOLOTOV.flightTime),
    maxLife: Math.max(0.1, flightTime || MOLOTOV.flightTime),
    color: fireColor(faction),
  });
  if (bottles.length > 12) bottles.shift();
}

function spawnFlameParticle(x, y, radius, intensity = 1) {
  if (flames.length >= MAX_FLAMES) return;
  // Cluster bias toward the center plus scattered liquid tendrils.
  const angle = rand(0, TAU);
  const dist = Math.pow(Math.random(), 0.75) * radius * 0.92;
  const px = x + Math.cos(angle) * dist;
  const py = y + Math.sin(angle) * dist * 0.6; // isometric street squash

  flames.push({
    x: px,
    y: py,
    vx: rand(-10, 10),
    vy: rand(-55, -24) * intensity,
    size: rand(16, 34) * (0.7 + intensity * 0.3),
    stretchY: rand(1.15, 1.75),
    life: rand(0.28, 0.58),
    maxLife: 0.58,
    wobblePhase: rand(0, TAU),
    wobbleSpeed: rand(7, 13),
    isCore: Math.random() < 0.45,
  });
}

export function onMolotovIgnited({ x, y, radius = MOLOTOV.radius, faction }) {
  // Initial burst of flames on splash.
  for (let i = 0; i < 28; i++) {
    spawnFlameParticle(x, y, radius, 1.25);
  }

  for (let i = 0; i < 18; i++) {
    const angle = rand(0, TAU);
    const speed = rand(40, 180);
    shards.push({
      x,
      y: y - 12,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.7,
      vz: rand(40, 120),
      z: rand(0, 14),
      rot: rand(0, TAU),
      vrot: rand(-8, 8),
      life: rand(0.35, 0.7),
      maxLife: 0.7,
      color: i % 3 === 0 ? fireColor(faction) : '#d6e4f0',
    });
  }

  for (let i = 0; i < 8; i++) {
    smoke.push({
      x: x + rand(-radius * 0.4, radius * 0.4),
      y: y + rand(-radius * 0.25, radius * 0.25),
      vx: rand(-10, 10),
      vy: rand(-24, -10),
      radius: rand(14, 26),
      life: rand(0.9, 1.6),
      maxLife: 1.6,
    });
  }
  if (shards.length > MAX_SHARDS) shards.splice(0, shards.length - MAX_SHARDS);
}

/** Guest-only predicted toss: immediate arc, no authoritative fire. */
export function predictMolotovThrow(unit, tx, ty) {
  if (!unit) return;
  let impactX = tx;
  let impactY = ty;
  if (state.world && state.world.isWalkable) {
    const impact = traceMolotovImpact(unit, tx, ty);
    impactX = impact.x;
    impactY = impact.y;
  }
  onMolotovThrown({
    x1: unit.x,
    y1: unit.y,
    x2: impactX,
    y2: impactY,
    flightTime: MOLOTOV.flightTime,
    faction: unit.faction,
  });
}

function pushEmber(x, y, strength = 1) {
  if (embers.length >= MAX_EMBERS) return;
  embers.push({
    x: x + rand(-8, 8),
    y: y + rand(-5, 5),
    vx: rand(-22, 22),
    vy: rand(-65, -20) * strength,
    life: rand(0.4, 0.95),
    maxLife: 0.95,
    radius: rand(0.9, 2.2),
    color: Math.random() > 0.35 ? '#fef08a' : '#fb923c',
  });
}

/** Called by combatFx for fire damage so burns do not spawn blood. */
export function spawnFireHit(x, y) {
  for (let i = 0; i < 5; i++) pushEmber(x, y - 8, 1.2);
}

export function updateFireFx(dt) {
  elapsed += dt;

  for (let i = bottles.length - 1; i >= 0; i--) {
    const b = bottles[i];
    b.life -= dt;
    if (b.life <= 0) bottles.splice(i, 1);
  }

  for (let i = shards.length - 1; i >= 0; i--) {
    const s = shards[i];
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.z += s.vz * dt;
    s.vz -= 360 * dt;
    if (s.z < 0) {
      s.z = 0;
      s.vx *= 0.4;
      s.vy *= 0.4;
      s.vz = 0;
    }
    s.rot += s.vrot * dt;
    s.life -= dt;
    if (s.life <= 0) shards.splice(i, 1);
  }

  // Rising flame particles with turbulent horizontal curl.
  for (let i = flames.length - 1; i >= 0; i--) {
    const f = flames[i];
    f.wobblePhase += f.wobbleSpeed * dt;
    f.x += (f.vx + Math.sin(f.wobblePhase) * 24) * dt;
    f.y += f.vy * dt;
    f.size *= Math.pow(0.45, dt); // taper as the flame rises
    f.life -= dt;
    if (f.life <= 0) flames.splice(i, 1);
  }

  for (let i = embers.length - 1; i >= 0; i--) {
    const e = embers[i];
    e.x += (e.vx + Math.sin(elapsed * 9 + i) * 14) * dt;
    e.y += e.vy * dt;
    e.vy -= 14 * dt;
    e.life -= dt;
    if (e.life <= 0) embers.splice(i, 1);
  }

  for (let i = smoke.length - 1; i >= 0; i--) {
    const s = smoke[i];
    s.x += (s.vx + Math.sin(elapsed * 2 + i) * 6) * dt;
    s.y += s.vy * dt;
    s.radius += dt * 16;
    s.life -= dt;
    if (s.life <= 0) smoke.splice(i, 1);
  }

  // Continuous emission from active fire puddles.
  emitTimer -= dt;
  if (emitTimer <= 0) {
    emitTimer = 0.032; // ~30 spawns/sec per puddle for continuous licking flames
    for (let i = 0; i < state.fires.length; i++) {
      const fire = state.fires[i];
      if (fire.delay > 0) continue;
      const lifeRatio = fire.duration > 0 ? Math.min(1, fire.remaining / fire.duration) : 1;
      const intensity = 0.55 + lifeRatio * 0.45;

      // Several overlapping flame tongues per puddle.
      const count = lifeRatio > 0.25 ? 4 : 2;
      for (let c = 0; c < count; c++) {
        spawnFlameParticle(fire.x, fire.y, fire.radius, intensity);
      }

      if (Math.random() < 0.75) {
        pushEmber(
          fire.x + rand(-1, 1) * fire.radius * 0.7,
          fire.y + rand(-1, 1) * fire.radius * 0.4,
          intensity
        );
      }
      if (Math.random() < 0.28 && smoke.length < MAX_SMOKE) {
        smoke.push({
          x: fire.x + rand(-fire.radius * 0.5, fire.radius * 0.5),
          y: fire.y + rand(-fire.radius * 0.3, fire.radius * 0.3) - 10,
          vx: rand(-8, 8),
          vy: rand(-26, -12),
          radius: rand(12, 22),
          life: rand(0.8, 1.5),
          maxLife: 1.5,
        });
      }
    }

    // Burning units shed flame particles and embers.
    const burners = [];
    if (state.player && state.player.burnTimer > 0) burners.push(state.player);
    for (let i = 0; i < state.npcs.length; i++) {
      const u = state.npcs[i];
      if (u && u.burnTimer > 0) burners.push(u);
    }
    for (let i = 0; i < burners.length; i++) {
      spawnFlameParticle(burners[i].x, burners[i].y - 4, 8, 0.75);
      if (Math.random() < 0.5) pushEmber(burners[i].x, burners[i].y - 6, 1.1);
    }
  }
}

/** Ground layer: irregular liquid fuel splatter plus burning asphalt glow. */
export function drawFireGround(ctx) {
  for (let i = 0; i < state.fires.length; i++) {
    const fire = state.fires[i];
    if (fire.delay > 0) continue;
    const life = fire.duration > 0 ? Math.min(1, fire.remaining / fire.duration) : 1;
    const flicker = 0.92 + Math.sin(elapsed * 18 + i * 3) * 0.08;

    ctx.save();
    // 1. Irregular multi-lobe scorch/fuel splatter.
    const lobes = 7;
    for (let l = 0; l < lobes; l++) {
      const seedAngle = (l / lobes) * TAU + ((fire.id * 1.7 + l * 2.3) % TAU);
      const dist = l === 0 ? 0 : fire.radius * (0.28 + ((fire.id + l * 19) % 10) * 0.032);
      const lx = fire.x + Math.cos(seedAngle) * dist;
      const ly = fire.y + Math.sin(seedAngle) * dist * 0.6;
      const lRad = fire.radius * (l === 0 ? 0.85 : 0.48);

      ctx.drawImage(
        scorchSprite,
        lx - lRad,
        ly - lRad * 0.62,
        lRad * 2,
        lRad * 1.24
      );
    }

    // 2. Additive glowing fuel veins on the pavement.
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(
      fire.x,
      fire.y,
      fire.radius * 0.05,
      fire.x,
      fire.y,
      fire.radius * 0.95
    );
    glow.addColorStop(0, `rgba(255, 190, 70, ${0.42 * life * flicker})`);
    glow.addColorStop(0.45, `rgba(234, 88, 12, ${0.26 * life * flicker})`);
    glow.addColorStop(1, 'rgba(127, 29, 29, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(fire.x, fire.y, fire.radius * 0.95, fire.radius * 0.58, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

/** Overlay layer: bottles, smoke, additive flames, shards and glowing embers. */
export function drawFireOverlay(ctx) {
  // Bottles in flight.
  for (let i = 0; i < bottles.length; i++) {
    const b = bottles[i];
    const t = 1 - Math.max(0, b.life / b.maxLife);
    const x = b.x1 + (b.x2 - b.x1) * t;
    const y = b.y1 + (b.y2 - b.y1) * t - Math.sin(t * Math.PI) * 78;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 7);
    ctx.fillStyle = '#d4d4d8';
    ctx.fillRect(-2.4, -6, 4.8, 11);
    ctx.fillStyle = '#166534';
    ctx.fillRect(-2.4, -12, 4.8, 5);
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(0, -14, 2.6 + Math.random(), 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Dark smoke behind/above the flames for contrast.
  for (let i = 0; i < smoke.length; i++) {
    const s = smoke[i];
    const alpha = Math.sin((s.life / s.maxLife) * Math.PI) * 0.55;
    if (alpha <= 0.01) continue;
    ctx.globalAlpha = alpha;
    ctx.drawImage(smokeSprite, s.x - s.radius, s.y - s.radius, s.radius * 2, s.radius * 2);
  }
  ctx.globalAlpha = 1;

  // ADDITIVE FIRE LAYER (overlapping particles turn white-hot automatically).
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < flames.length; i++) {
    const f = flames[i];
    const ratio = Math.max(0, f.life / f.maxLife);
    // Smooth fade-in and fade-out.
    const alpha = ratio > 0.8 ? (1 - ratio) * 5 : ratio * 1.1;
    if (alpha <= 0.01) continue;

    ctx.globalAlpha = Math.min(1, alpha);
    const sprite = f.isCore && ratio > 0.35 ? flameCoreSprite : flameBodySprite;
    const w = f.size * 2;
    const h = f.size * 2 * f.stretchY;
    ctx.drawImage(sprite, f.x - w * 0.5, f.y - h * 0.72, w, h);
  }

  // Hot glowing embers.
  for (let i = 0; i < embers.length; i++) {
    const e = embers[i];
    const alpha = Math.max(0, e.life / e.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = e.color;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.radius, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  ctx.globalAlpha = 1;

  // Glass shards.
  for (let i = 0; i < shards.length; i++) {
    const s = shards[i];
    const alpha = Math.max(0, s.life / s.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(s.x, s.y - s.z * 0.45);
    ctx.rotate(s.rot);
    ctx.fillStyle = s.color;
    ctx.fillRect(-1.4, -0.8, 2.8, 1.6);
    ctx.restore();
  }
}

/** Screen-space additive glow drawn after the night/rain atmosphere pass. */
export function drawFireLight(ctx, camLeft, camTop) {
  if (!state.fires.length) return;
  const night = !isDayHour(state.gameHour);
  const baseAlpha = night ? 0.45 : 0.14;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < state.fires.length; i++) {
    const fire = state.fires[i];
    if (fire.delay > 0) continue;
    const flicker = 0.94 + Math.sin(elapsed * 22 + i * 5) * 0.06;
    const sx = fire.x - camLeft;
    const sy = fire.y - camTop;
    const gradient = ctx.createRadialGradient(sx, sy, 4, sx, sy, fire.radius * 1.6);
    gradient.addColorStop(0, `rgba(255, 200, 80, ${baseAlpha * flicker})`);
    gradient.addColorStop(0.45, `rgba(249, 115, 22, ${baseAlpha * 0.55 * flicker})`);
    gradient.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(sx, sy, fire.radius * 1.6, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/** Landing preview while the molotov is the active weapon. */
export function drawMolotovAim(ctx, boss) {
  if (!boss || boss.weapon !== 'molotov' || (boss.bottles || 0) <= 0) return;
  if (!state.mouse.inside || !canvas || canvas.width <= 0) return;
  if (!state.world || !state.world.isWalkable) return;
  const rect = canvas.getBoundingClientRect();
  const aimWx = state.camera.x - rect.width / 2 + state.mouse.screenX;
  const aimWy = state.camera.y - rect.height / 2 + state.mouse.screenY;
  const impact = traceMolotovImpact(boss, aimWx, aimWy);

  ctx.save();
  ctx.strokeStyle = 'rgba(251, 146, 60, 0.16)';
  ctx.setLineDash([6, 7]);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(boss.x, boss.y, MOLOTOV.throwRange, 0, TAU);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(boss.x, boss.y);
  ctx.quadraticCurveTo(
    (boss.x + impact.x) / 2,
    (boss.y + impact.y) / 2 - 46,
    impact.x,
    impact.y
  );
  ctx.stroke();

  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = impact.water ? 'rgba(148, 163, 184, 0.85)' : 'rgba(251, 146, 60, 0.9)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(impact.x, impact.y, MOLOTOV.radius, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = impact.water ? 'rgba(148, 163, 184, 0.09)' : 'rgba(249, 115, 22, 0.12)';
  ctx.beginPath();
  ctx.arc(impact.x, impact.y, MOLOTOV.radius, 0, TAU);
  ctx.fill();
  ctx.restore();
}
