// Perimeter city limit belt drawn outside the playable grid.
// The world already makes these chunks impassable (they do not exist); this is
// purely visual, so the player reads the edge as city infrastructure instead of void.
//
// Each side gets a deterministic theme from the world seed: highway, solid
// building block, river quay, open sea or rail yard. The four sides always use
// four different themes, and the inner edge always has a physical barrier.

import { CHUNK_PX, TILE_SIZE } from '../config/constants.js';
import { state } from '../core/state.js';
import { createMulberry32, hashChunkSeed } from '../core/rng.js';

const BAND_WIDTH = TILE_SIZE * 4;
const THEMES = ['highway', 'building', 'river', 'sea', 'rail'];
const HAZARD_HEIGHT = 10;

let cachedThemeSeed = null;
let cachedThemes = null;

function gridSide() {
  const configured = Number(state.currentGridSize);
  if (Number.isFinite(configured) && configured > 0) return configured;
  const generated = Number(state.world?.generation?.gridSize);
  if (Number.isFinite(generated) && generated > 0) return generated;
  return 15;
}

function visible(x, y, w, h, left, top, right, bottom) {
  return x < right && x + w > left && y < bottom && y + h > top;
}

export function edgeThemesForSeed(seed) {
  const rng = createMulberry32(hashChunkSeed(Number(seed) >>> 0 || 1, 881, 337));
  const order = [...THEMES];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const selected = order.slice(0, 4);
  const isWater = (theme) => theme === 'river' || theme === 'sea';
  const touching = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
  ];
  for (const [a, b] of touching) {
    if (isWater(selected[a]) && isWater(selected[b])) {
      // River and sea are different themes, but two adjacent water sides read
      // as the same border. Swap one for the omitted theme so water never touches water.
      selected[b] = order[4];
      break;
    }
  }
  return {
    top: selected[0],
    right: selected[1],
    bottom: selected[2],
    left: selected[3],
  };
}

function edgeThemes() {
  const seed = Number(state.currentWorldSeed ?? state.world?.generation?.seed ?? 1) >>> 0;
  if (seed === cachedThemeSeed && cachedThemes) return cachedThemes;
  cachedThemeSeed = seed;
  cachedThemes = edgeThemesForSeed(seed);
  return cachedThemes;
}

function drawFog(ctx, length) {
  const fog = ctx.createLinearGradient(0, 0, 0, BAND_WIDTH);
  fog.addColorStop(0, 'rgba(6, 6, 8, 0)');
  fog.addColorStop(0.55, 'rgba(6, 6, 8, 0.14)');
  fog.addColorStop(1, 'rgba(6, 6, 8, 0.84)');
  ctx.fillStyle = fog;
  ctx.fillRect(0, 0, length, BAND_WIDTH);
}

function drawHazardBarrier(ctx, length) {
  ctx.fillStyle = '#3f3f46';
  ctx.fillRect(0, 0, length, HAZARD_HEIGHT);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillRect(0, 0, length, 1);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.fillRect(0, HAZARD_HEIGHT - 2, length, 2);
  let stripe = 0;
  for (let u = 0; u < length; u += 36, stripe++) {
    ctx.fillStyle = stripe % 2 === 0 ? '#eab308' : '#18181b';
    ctx.fillRect(u + 4, 2, 18, HAZARD_HEIGHT - 4);
  }
}

function drawFence(ctx, length, baseHeight = 8) {
  ctx.fillStyle = '#3f3f46';
  ctx.fillRect(0, 0, length, 3);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let u = 0; u < length; u += 40) {
    ctx.moveTo(u + 0.5, 3);
    ctx.lineTo(u + 0.5, baseHeight + 10);
  }
  ctx.moveTo(0, baseHeight + 10);
  ctx.lineTo(length, baseHeight + 10);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.beginPath();
  for (let u = 0; u < length; u += 40) {
    ctx.moveTo(u, 3);
    ctx.lineTo(u + 40, baseHeight + 10);
    ctx.moveTo(u + 40, 3);
    ctx.lineTo(u, baseHeight + 10);
  }
  ctx.stroke();
}

function drawQuay(ctx, length) {
  ctx.fillStyle = '#3f3f46';
  ctx.fillRect(0, 0, length, 14);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(0, 0, length, 1);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(0, 12, length, 2);
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 7);
  ctx.lineTo(length, 7);
  ctx.stroke();
  ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
  for (let u = 0; u < length; u += 46) ctx.fillRect(u, 3, 2, 10);
}

function drawLamp(ctx, x, y) {
  ctx.fillStyle = 'rgba(9, 9, 11, 0.45)';
  ctx.beginPath();
  ctx.ellipse(x + 2, y + 3, 5, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#52525b';
  ctx.fillRect(x - 1, y - 12, 2, 16);
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.arc(x, y - 13, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(253, 230, 138, 0.16)';
  ctx.beginPath();
  ctx.arc(x, y - 13, 7, 0, Math.PI * 2);
  ctx.fill();
}

function drawHighway(ctx, length) {
  ctx.fillStyle = '#0b0d12';
  ctx.fillRect(0, 0, length, BAND_WIDTH);

  const laneA = BAND_WIDTH * 0.3;
  const laneB = BAND_WIDTH * 0.7;
  ctx.fillStyle = 'rgba(250, 250, 250, 0.2)';
  for (let u = 0; u < length; u += 72) {
    ctx.fillRect(u, laneA, 34, 2);
    ctx.fillRect(u, laneB, 34, 2);
  }

  const mid = BAND_WIDTH * 0.5;
  ctx.fillStyle = '#27272a';
  ctx.fillRect(0, mid - 5, length, 10);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(0, mid - 5, length, 1);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(0, mid + 4, length, 2);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, BAND_WIDTH - 3);
  ctx.lineTo(length, BAND_WIDTH - 3);
  ctx.stroke();
  ctx.fillStyle = 'rgba(113, 113, 122, 0.55)';
  for (let u = 0; u < length; u += 42) ctx.fillRect(u, BAND_WIDTH - 6, 2, 6);

  drawFog(ctx, length);
  drawHazardBarrier(ctx, length);
  for (let u = 80; u < length; u += 280) drawLamp(ctx, u, mid);
}

function drawBuildingBlock(ctx, length, side) {
  ctx.fillStyle = '#0e0f13';
  ctx.fillRect(0, 0, length, BAND_WIDTH);

  const north = side === 'top';
  const wallBase = 8;
  const wallHeight = north ? 58 : 26;
  const wallTop = wallBase + wallHeight;

  if (north) {
    // South-facing facade: base at the playable edge, roof extending outward.
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(0, wallBase, length, wallHeight);

    let bay = 0;
    for (let u = 0; u < length; u += 96, bay++) {
      ctx.fillStyle = bay % 2 === 0 ? '#243244' : '#1b2735';
      ctx.fillRect(u + 4, wallBase + 4, 88, wallHeight - 8);
      for (let r = 0; r < 3; r++) {
        const wy = wallBase + 24 + r * 15;
        if (wy + 10 > wallTop - 4) continue;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.fillRect(u + 14, wy, 18, 10);
        ctx.fillRect(u + 52, wy, 18, 10);
        if ((bay + r) % 3 === 0) {
          ctx.fillStyle = 'rgba(245, 194, 107, 0.35)';
          ctx.fillRect(u + 15, wy + 1, 16, 8);
        }
      }
      // Ground-floor door sits on the playable edge; windows stay above it.
      ctx.fillStyle = '#0b0d12';
      ctx.fillRect(u + 38, wallBase, 20, 18);
      ctx.fillStyle = bay % 3 === 0 ? '#7f1d1d' : '#1e3a5f';
      ctx.fillRect(u + 32, wallBase + 18, 32, 4);
      ctx.fillStyle = '#d4a017';
      ctx.fillRect(u + 54, wallBase + 9, 2, 2);
    }

    ctx.fillStyle = '#111827';
    ctx.fillRect(0, wallTop, length, BAND_WIDTH - wallTop);
    for (let u = 0; u < length; u += 120) {
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(u + 6, wallTop + 8, 108, BAND_WIDTH - wallTop - 16);
      ctx.fillStyle = '#0b0d12';
      ctx.fillRect(u + 18, wallTop + 20, 28, 14);
      ctx.fillStyle = '#334155';
      ctx.fillRect(u + 58, wallTop + 16, 36, 10);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(u + 58, wallTop + 28, 36, 3);
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fillRect(0, wallTop, length, 1);
  } else {
    // Side/south blocks are seen from behind: roof and parapets only, no doors
    // or windows, because the game's perspective only shows south-facing walls.
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, wallBase, length, BAND_WIDTH - wallBase);
    for (let u = 0; u < length; u += 120) {
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(u + 6, wallBase + 8, 108, BAND_WIDTH - wallBase - 16);
      ctx.fillStyle = '#0b0d12';
      ctx.fillRect(u + 18, wallBase + 22, 28, 14);
      ctx.fillStyle = '#334155';
      ctx.fillRect(u + 58, wallBase + 18, 36, 10);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(u + 58, wallBase + 30, 36, 3);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(u + 6, wallBase + 8, 108, 1);
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(0, wallBase, length, 1);
  }

  drawFog(ctx, length);

  // Solid compound wall at the playable edge: no gate, no passage.
  ctx.fillStyle = '#27272a';
  ctx.fillRect(0, 0, length, 8);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.fillRect(0, 0, length, 1);
  ctx.fillStyle = '#18181b';
  for (let u = 0; u < length; u += 32) ctx.fillRect(u + 6, 2, 2, 6);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let u = 0; u < length; u += 18) {
    ctx.moveTo(u, 10);
    ctx.lineTo(u + 9, 14);
    ctx.lineTo(u + 18, 10);
  }
  ctx.stroke();
}

function drawRiver(ctx, length) {
  ctx.fillStyle = '#071822';
  ctx.fillRect(0, 0, length, BAND_WIDTH);

  for (let v = BAND_WIDTH * 0.18; v < BAND_WIDTH * 0.92; v += 24) {
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let u = (v * 3) % 80; u < length; u += 160) {
      ctx.moveTo(u, v);
      ctx.lineTo(u + 54, v);
    }
    ctx.stroke();
  }

  // A moored barge on the outer water.
  const bargeTop = BAND_WIDTH * 0.58;
  const bargeH = BAND_WIDTH * 0.28;
  const bargeX = length * 0.22;
  ctx.fillStyle = '#27272a';
  ctx.fillRect(bargeX, bargeTop, 190, bargeH);
  ctx.fillStyle = '#3f3f46';
  ctx.fillRect(bargeX + 8, bargeTop + 8, 174, bargeH - 16);
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#7f1d1d' : '#1e3a5f';
    ctx.fillRect(bargeX + 18 + i * 40, bargeTop + 14, 30, bargeH - 28);
  }
  ctx.fillStyle = 'rgba(251, 191, 36, 0.12)';
  ctx.fillRect(bargeX + 12, bargeTop + bargeH - 6, 166, 2);

  for (let u = 40; u < length; u += 220) {
    ctx.fillStyle = '#3f3f46';
    ctx.beginPath();
    ctx.arc(u, 20, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  drawFog(ctx, length);
  drawQuay(ctx, length);
}

function drawSea(ctx, length) {
  ctx.fillStyle = '#04121b';
  ctx.fillRect(0, 0, length, BAND_WIDTH);

  for (let v = BAND_WIDTH * 0.16; v < BAND_WIDTH * 0.92; v += 36) {
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let u = (v * 5) % 120; u < length; u += 260) {
      ctx.moveTo(u, v);
      ctx.quadraticCurveTo(u + 34, v - 5, u + 74, v);
      ctx.quadraticCurveTo(u + 114, v + 5, u + 154, v);
    }
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(226, 232, 240, 0.22)';
  for (let u = 40; u < length; u += 190) {
    ctx.fillRect(u, BAND_WIDTH * 0.3, 26, 2);
    ctx.fillRect(u + 70, BAND_WIDTH * 0.7, 34, 2);
  }

  // A cargo ship heading along the sea.
  const shipX = length * 0.56;
  const shipY = BAND_WIDTH * 0.58;
  const shipW = 280;
  const shipH = 46;
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(shipX, shipY, shipW, shipH);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(shipX + 10, shipY + 7, shipW - 20, shipH - 14);
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#7f1d1d' : '#1e3a5f';
    ctx.fillRect(shipX + 24 + i * 44, shipY + 12, 32, shipH - 24);
  }
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(shipX + shipW - 8, shipY - 18, 16, 22);
  ctx.fillStyle = 'rgba(251, 191, 36, 0.14)';
  ctx.fillRect(shipX + 10, shipY + shipH - 4, shipW - 20, 2);

  drawFog(ctx, length);
  drawQuay(ctx, length);
}

function drawRail(ctx, length) {
  ctx.fillStyle = '#15161a';
  ctx.fillRect(0, 0, length, BAND_WIDTH);

  const tracks = [0.4, 0.68];
  for (const t of tracks) {
    const v = BAND_WIDTH * t;
    ctx.fillStyle = '#27272a';
    for (let u = 0; u < length; u += 28) ctx.fillRect(u, v - 8, 14, 18);
    ctx.fillStyle = 'rgba(203, 213, 225, 0.35)';
    ctx.fillRect(0, v - 6, length, 2);
    ctx.fillRect(0, v + 6, length, 2);
  }

  for (let u = length * 0.18; u < length; u += 300) {
    const v = BAND_WIDTH * tracks[1] - 18;
    ctx.fillStyle = '#3f3f46';
    ctx.fillRect(u, v, 116, 36);
    ctx.fillStyle = '#52525b';
    ctx.fillRect(u + 5, v + 5, 106, 8);
    ctx.fillStyle = '#18181b';
    ctx.fillRect(u + 12, v + 26, 10, 8);
    ctx.fillRect(u + 94, v + 26, 10, 8);
  }

  drawFog(ctx, length);
  drawFence(ctx, length);
}

function drawTheme(ctx, theme, length, side) {
  if (theme === 'building') drawBuildingBlock(ctx, length, side);
  else if (theme === 'river') drawRiver(ctx, length);
  else if (theme === 'sea') drawSea(ctx, length);
  else if (theme === 'rail') drawRail(ctx, length);
  else drawHighway(ctx, length);
}

function drawSide(ctx, side, theme, gridPx, camLeft, camTop, camRight, camBottom) {
  let x;
  let y;
  let w;
  let h;
  let length;
  if (side === 'top') {
    x = -BAND_WIDTH;
    y = -BAND_WIDTH;
    w = gridPx + BAND_WIDTH * 2;
    h = BAND_WIDTH;
    length = w;
  } else if (side === 'bottom') {
    x = -BAND_WIDTH;
    y = gridPx;
    w = gridPx + BAND_WIDTH * 2;
    h = BAND_WIDTH;
    length = w;
  } else if (side === 'left') {
    x = -BAND_WIDTH;
    y = 0;
    w = BAND_WIDTH;
    h = gridPx;
    length = gridPx;
  } else {
    x = gridPx;
    y = 0;
    w = BAND_WIDTH;
    h = gridPx;
    length = gridPx;
  }
  if (!visible(x, y, w, h, camLeft, camTop, camRight, camBottom)) return;

  ctx.save();
  if (side === 'top') {
    ctx.translate(-BAND_WIDTH, 0);
    ctx.scale(1, -1);
  } else if (side === 'bottom') {
    ctx.translate(-BAND_WIDTH, gridPx);
  } else if (side === 'left') {
    ctx.transform(0, 1, -1, 0, 0, 0);
  } else {
    ctx.transform(0, 1, 1, 0, gridPx, 0);
  }
  drawTheme(ctx, theme, length, side);
  ctx.restore();
}

/** Draw the themed city limit belt in world space. Mechanics remain unchanged. */
export function drawCityEdge(ctx, camLeft, camTop, viewW, viewH) {
  if (!ctx) return;
  const side = gridSide();
  const gridPx = side * CHUNK_PX;
  const camRight = camLeft + viewW;
  const camBottom = camTop + viewH;
  const themes = edgeThemes();
  drawSide(ctx, 'top', themes.top, gridPx, camLeft, camTop, camRight, camBottom);
  drawSide(ctx, 'bottom', themes.bottom, gridPx, camLeft, camTop, camRight, camBottom);
  drawSide(ctx, 'left', themes.left, gridPx, camLeft, camTop, camRight, camBottom);
  drawSide(ctx, 'right', themes.right, gridPx, camLeft, camTop, camRight, camBottom);
}
