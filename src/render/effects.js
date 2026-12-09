// Visual-only effects: blood, decals, corpses, tracers, casings, sparks and
// floating combat text. The simulation only calls the spawn helpers.

import { Faction, UnitRank } from '../config/enums.js';
import { DEFAULT_SKIN_COLOR, FACTION_META } from '../config/organizations.js';
import { state } from '../core/state.js';

export const bloodParticles = [];
export const bloodDecals = [];
export const bulletTracers = [];
export const shellCasings = [];
export const sparks = [];
export const slashArcs = [];
export const muzzleFlashes = [];
export const deadBodies = [];
export const MAX_BLOOD_DECALS = 700;
export const MAX_BLOOD_PARTICLES = 600;
export const MAX_DEAD_BODIES = 300;
const MAX_FLOATING_TEXTS = 48;

const TAU = Math.PI * 2;

function rand(min, max) {
  return min + Math.random() * (max - min);
}

// Oxidized blood, not cartoon red: fresh arterial crimson in the air,
// dark venous pools on the ground, and brownish-maroon as it dries.
const AIR_COLORS = ['#a50c10', '#8f0a0e', '#6f090d'];
const DECAL_COLORS = ['rgba(105, 6, 10, 0.86)', 'rgba(88, 5, 9, 0.9)'];

/** Soft, irregular blood sprite baked once; avoids per-decal gradients. */
function createBloodSprite(size, stops, lobes, gloss = null) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gctx = c.getContext('2d');
  const half = size / 2;

  const grad = gctx.createRadialGradient(half, half, 0, half, half, half);
  for (const [offset, color] of stops) grad.addColorStop(offset, color);
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, size, size);

  // Soft lobes break the perfect circle into a liquid splat silhouette.
  for (const [ox, oy, radius] of lobes) {
    const lx = half + ox;
    const ly = half + oy;
    const lobe = gctx.createRadialGradient(lx, ly, 0, lx, ly, radius);
    lobe.addColorStop(0, stops[0][1]);
    lobe.addColorStop(0.65, stops[1][1]);
    lobe.addColorStop(1, stops[stops.length - 1][1]);
    gctx.fillStyle = lobe;
    gctx.beginPath();
    gctx.arc(lx, ly, radius, 0, TAU);
    gctx.fill();
  }

  if (gloss) {
    const gx = half - size * 0.16;
    const gy = half - size * 0.18;
    const shine = gctx.createRadialGradient(gx, gy, 0, gx, gy, size * 0.16);
    shine.addColorStop(0, gloss);
    shine.addColorStop(1, 'rgba(255, 190, 190, 0)');
    gctx.fillStyle = shine;
    gctx.beginPath();
    gctx.arc(gx, gy, size * 0.16, 0, TAU);
    gctx.fill();
  }
  return c;
}

export const bloodFreshSprite = createBloodSprite(
  96,
  [
    [0, 'rgba(132, 8, 12, 0.95)'],
    [0.55, 'rgba(105, 6, 10, 0.82)'],
    [1, 'rgba(80, 4, 8, 0)'],
  ],
  [
    [-14, 3, 22],
    [13, -9, 17],
    [7, 13, 16],
    [-4, -12, 14],
  ],
  'rgba(255, 190, 190, 0.18)'
);

export const bloodDriedSprite = createBloodSprite(
  96,
  [
    [0, 'rgba(48, 5, 7, 0.94)'],
    [0.6, 'rgba(36, 4, 6, 0.8)'],
    [1, 'rgba(26, 3, 5, 0)'],
  ],
  [
    [-13, 4, 21],
    [12, -8, 16],
    [8, 12, 15],
  ]
);

function pushParticle(particle) {
  bloodParticles.push(particle);
  if (bloodParticles.length > MAX_BLOOD_PARTICLES) {
    bloodParticles.splice(0, bloodParticles.length - MAX_BLOOD_PARTICLES);
  }
}

function pushDecal(x, y, radius, stretch, angle, life) {
  bloodDecals.push({
    x,
    y,
    rx: radius,
    ry: radius * 0.6,
    rot: angle,
    stretch,
    color: DECAL_COLORS[Math.random() > 0.38 ? 0 : 1],
    life,
    maxLife: life,
  });
  if (bloodDecals.length > MAX_BLOOD_DECALS) {
    bloodDecals.splice(0, bloodDecals.length - MAX_BLOOD_DECALS);
  }
}

/**
 * Blood spray on a hit.
 * `source`: 'bullet' (tight directional exit cone), 'melee' (wide arc) or
 * omitted for the legacy generic splash. Fire does not call this.
 */
export function spawnBloodSplash(
  x,
  y,
  intensity = 1,
  isKill = false,
  dirAngle = null,
  source = null
) {
  const isBullet = source === 'bullet';
  const isMelee = source === 'melee';
  const baseCount = isKill ? 16 : Math.round(7 * intensity);
  const count = isBullet ? (isKill ? 20 : 13) : isMelee ? (isKill ? 18 : 14) : baseCount;
  const spread = isBullet ? 0.42 : isMelee ? 1.35 : dirAngle !== null ? 1.35 : TAU;
  const hitZ = isBullet || isMelee ? rand(13, 24) : 10 + Math.random() * 16;

  for (let i = 0; i < count; i++) {
    const offset = dirAngle !== null ? (Math.random() - 0.5) * spread : Math.random() * TAU;
    const angle = dirAngle !== null ? dirAngle + offset : offset;
    const speed = isBullet
      ? (isKill ? 150 : 105) + Math.random() * (isKill ? 130 : 95)
      : (isKill ? 70 : 44) + Math.random() * (isKill ? 160 : 100);
    pushParticle({
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 8,
      z: hitZ + rand(-3, 3),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.7,
      vz: rand(65, 190),
      radius: 1.3 + Math.random() * (isKill ? 2.8 : 1.8),
      color: AIR_COLORS[Math.floor(Math.random() * AIR_COLORS.length)],
      life: 0.5 + Math.random() * 0.55,
      maxLife: 1.05,
      isMist: false,
    });
  }

  // Fine mist cloud at the wound.
  const mistCount = isBullet ? 6 : isMelee ? 3 : 0;
  for (let i = 0; i < mistCount; i++) {
    const angle = (dirAngle ?? Math.random() * TAU) + rand(-0.55, 0.55);
    const speed = rand(20, 65);
    pushParticle({
      x,
      y,
      z: hitZ,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.62,
      vz: rand(5, 26),
      radius: rand(3.5, 7.5),
      color: 'rgba(145, 10, 14, 0.42)',
      life: rand(0.2, 0.38),
      maxLife: 0.38,
      isMist: true,
    });
  }

  // Entry back-spatter opposite the bullet direction.
  if (isBullet) {
    for (let i = 0; i < 4; i++) {
      const backAngle = dirAngle + Math.PI + rand(-0.7, 0.7);
      const speed = rand(30, 85);
      pushParticle({
        x,
        y,
        z: hitZ,
        vx: Math.cos(backAngle) * speed,
        vy: Math.sin(backAngle) * speed * 0.62,
        vz: rand(10, 40),
        radius: rand(1, 1.9),
        color: AIR_COLORS[0],
        life: rand(0.3, 0.7),
        maxLife: 0.7,
        isMist: false,
      });
    }
  }

  const poolCount = isBullet || isMelee
    ? isKill
      ? 6
      : 3
    : isKill
      ? 6
      : 3;
  for (let p = 0; p < poolCount; p++) {
    const offsetDist =
      dirAngle !== null
        ? isBullet
          ? 6 + Math.random() * 26
          : 4 + Math.random() * 20
        : (Math.random() - 0.5) * (isKill ? 34 : 22);
    const offsetAng =
      dirAngle !== null ? dirAngle + (Math.random() - 0.5) * 0.9 : Math.random() * TAU;
    const life = isKill ? 80 : 50;
    const radius = (isKill ? 10 : 5) + Math.random() * (isKill ? 11 : 5);
    pushDecal(
      x + Math.cos(offsetAng) * offsetDist,
      y + Math.sin(offsetAng) * offsetDist * 0.72,
      radius,
      isBullet ? 1.5 + Math.random() * 0.8 : 1,
      offsetAng,
      life
    );
  }
}

export function spawnDeadBody(
  x,
  y,
  faction,
  rank,
  facing,
  fallAngle = facing,
  skinColor = null,
  noBlood = false
) {
  const meta = FACTION_META[faction] || FACTION_META[Faction.NEUTRAL];
  const collapseDir = Math.cos(fallAngle) >= 0 ? 1 : -1;
  deadBodies.push({
    x,
    y,
    coatColor: meta.coat,
    accentColor: meta.accent,
    skinColor: skinColor || meta.skins?.[0] || DEFAULT_SKIN_COLOR,
    isBoss: rank === UnitRank.BOSS,
    isUnderboss: rank === UnitRank.UNDERBOSS,
    isCaptain: rank === UnitRank.CAPTAIN,
    collapseDir,
    tiltAngle: (Math.random() - 0.5) * 0.42,
    poolRadius: noBlood ? 0 : 4,
    startPoolRadius: 4,
    maxPoolRadius: noBlood ? 0 : rank === UnitRank.BOSS ? 42 : 31,
    poolAge: 0,
    poolDuration: rank === UnitRank.BOSS ? 3.8 : 3.2,
    noBlood,
    life: 90.0,
    maxLife: 90.0,
  });
  if (deadBodies.length > MAX_DEAD_BODIES) {
    deadBodies.shift();
  }
}

export function spawnSlashArc(x, y, facing, color = '#f43f5e', arc = 150 / 360) {
  slashArcs.push({
    x,
    y: y - 13,
    facing,
    color,
    halfArc: Math.PI * arc,
    life: 0.22,
    maxLife: 0.22,
  });
}

export function spawnMuzzleFlash(x, y, facing) {
  muzzleFlashes.push({
    x,
    y,
    facing,
    life: 0.11,
    maxLife: 0.11,
  });
}

export function spawnSparks(x, y) {
  for (let i = 0; i < 6; i++) {
    const a = Math.random() * TAU;
    const spd = 60 + Math.random() * 120;
    sparks.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      life: 0.18 + Math.random() * 0.12,
    });
  }
}

export function addFloatingText(x, y, text, color = '#fbbf24') {
  if (state.floatingTexts.length >= MAX_FLOATING_TEXTS) {
    state.floatingTexts.shift();
  }
  state.floatingTexts.push({ x, y, text, color, life: 0.9, vy: -30 });
}

export function updateVisualParticles(dt) {
  for (let i = bloodParticles.length - 1; i >= 0; i--) {
    const p = bloodParticles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.vz -= 420 * dt;
    p.life -= dt;

    if (p.isMist) {
      p.vx *= Math.pow(0.12, dt);
      p.vy *= Math.pow(0.12, dt);
      p.radius += dt * 12;
      if (p.life <= 0) bloodParticles.splice(i, 1);
      continue;
    }

    // Droplets that hit the street leave directional, elongated spatter.
    if (p.z <= 0) {
      const speed = Math.hypot(p.vx, p.vy);
      pushDecal(
        p.x,
        p.y,
        p.radius * rand(1.1, 1.7),
        Math.min(2.6, 1 + speed / 130),
        Math.atan2(p.vy, p.vx),
        rand(40, 65)
      );
      bloodParticles.splice(i, 1);
      continue;
    }

    if (p.life <= 0) bloodParticles.splice(i, 1);
  }

  for (let i = bloodDecals.length - 1; i >= 0; i--) {
    bloodDecals[i].life -= dt;
    if (bloodDecals[i].life <= 0) bloodDecals.splice(i, 1);
  }

  for (let i = deadBodies.length - 1; i >= 0; i--) {
    const b = deadBodies[i];
    if (!b.noBlood && b.poolRadius < b.maxPoolRadius) {
      b.poolAge = Math.min(b.poolDuration, (b.poolAge || 0) + dt);
      const progress = b.poolDuration > 0 ? b.poolAge / b.poolDuration : 1;
      const eased = 1 - Math.pow(1 - progress, 3);
      b.poolRadius = b.startPoolRadius + (b.maxPoolRadius - b.startPoolRadius) * eased;
    }
    b.life -= dt;
    if (b.life <= 0) deadBodies.splice(i, 1);
  }

  for (let i = bulletTracers.length - 1; i >= 0; i--) {
    bulletTracers[i].life -= dt;
    if (bulletTracers[i].life <= 0) bulletTracers.splice(i, 1);
  }

  for (let i = slashArcs.length - 1; i >= 0; i--) {
    slashArcs[i].life -= dt;
    if (slashArcs[i].life <= 0) slashArcs.splice(i, 1);
  }

  for (let i = muzzleFlashes.length - 1; i >= 0; i--) {
    muzzleFlashes[i].life -= dt;
    if (muzzleFlashes[i].life <= 0) muzzleFlashes.splice(i, 1);
  }

  for (let i = shellCasings.length - 1; i >= 0; i--) {
    const c = shellCasings[i];
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.z += c.vz * dt;
    c.vz -= 380 * dt;
    c.rot += c.vrot * dt;
    if (c.z <= 0) {
      c.z = 0;
      c.vx *= 0.4;
      c.vy *= 0.4;
      c.vz = 0;
      c.vrot = 0;
    }
    c.life -= dt;
    if (c.life <= 0) shellCasings.splice(i, 1);
  }

  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.life -= dt;
    if (s.life <= 0) sparks.splice(i, 1);
  }

  for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
    const ft = state.floatingTexts[i];
    ft.y += ft.vy * dt;
    ft.life -= dt;
    if (ft.life <= 0) state.floatingTexts.splice(i, 1);
  }
}

/** Ground blood spatter, drawn under units and corpses. */
export function drawBloodDecals(ctx, camLeft, camTop, camRight, camBottom) {
  for (let i = 0; i < bloodDecals.length; i++) {
    const d = bloodDecals[i];
    if (d.x < camLeft - 60 || d.x > camRight + 60 || d.y < camTop - 60 || d.y > camBottom + 60) {
      continue;
    }
    const age = d.maxLife - d.life;
    const dry = Math.min(1, age / 18);
    const fade = d.life > 8 ? 1 : d.life / 8;
    if (fade <= 0.01) continue;

    const w = d.rx * 2 * (d.stretch || 1);
    const h = d.ry * 2;
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.rot);
    if (dry < 1) {
      ctx.globalAlpha = fade * (1 - dry * 0.7);
      ctx.drawImage(bloodFreshSprite, -w * 0.5, -h * 0.5, w, h);
    }
    if (dry > 0) {
      ctx.globalAlpha = fade * dry;
      ctx.drawImage(bloodDriedSprite, -w * 0.5, -h * 0.5, w, h);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

/** Expanding, coagulating death pools drawn under the corpses. */
export function drawBloodPools(ctx, camLeft, camTop, camRight, camBottom) {
  for (let i = 0; i < deadBodies.length; i++) {
    const b = deadBodies[i];
    if (b.noBlood || b.poolRadius <= 0) continue;
    if (b.x < camLeft - 80 || b.x > camRight + 80 || b.y < camTop - 80 || b.y > camBottom + 80) {
      continue;
    }
    const age = b.maxLife - b.life;
    const dry = Math.min(1, age / 22);
    const fade = b.life > 8 ? 1 : b.life / 8;
    if (fade <= 0.01) continue;

    const w = b.poolRadius * 2.2;
    const h = b.poolRadius * 1.32;
    const cx = b.x + b.collapseDir * 2;
    const cy = b.y + 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(b.tiltAngle);
    if (dry < 1) {
      ctx.globalAlpha = fade * (1 - dry * 0.65);
      ctx.drawImage(bloodFreshSprite, -w * 0.5, -h * 0.5, w, h);
    }
    if (dry > 0) {
      ctx.globalAlpha = fade * dry;
      ctx.drawImage(bloodDriedSprite, -w * 0.5, -h * 0.5, w, h);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

/** Airborne mist, droplets and directional streaks, drawn over units. */
export function drawBloodOverlay(ctx) {
  for (let i = 0; i < bloodParticles.length; i++) {
    const p = bloodParticles[i];
    const screenY = p.y - p.z * 0.45;
    const alpha = Math.max(0, p.life / p.maxLife);

    if (p.isMist) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, screenY, p.radius, 0, TAU);
      ctx.fill();
      continue;
    }

    const speed = Math.hypot(p.vx, p.vy);
    const stretch = Math.min(3.2, 1 + speed / 110);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, screenY);
    ctx.rotate(Math.atan2(p.vy - p.vz * 0.45, p.vx));
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, p.radius * stretch, p.radius * 0.75, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

export function resetEffects() {
  bloodParticles.length = 0;
  bloodDecals.length = 0;
  bulletTracers.length = 0;
  shellCasings.length = 0;
  sparks.length = 0;
  slashArcs.length = 0;
  muzzleFlashes.length = 0;
  deadBodies.length = 0;
  state.floatingTexts.length = 0;
}
