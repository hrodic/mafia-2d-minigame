// Distinct landmark frontages drawn over selected south-facing building tiles.
// Render-only: landmark placement, collision and snapshots stay unchanged.

import { LandmarkType, TileType } from '../config/enums.js';
import { LANDMARK_TUNING } from '../config/balance.js';
import { CHUNK_PX, CHUNK_SIZE, TILE_SIZE } from '../config/constants.js';
import { buildingWallHeight } from './world.js';
import { state } from '../core/state.js';
import { ctx } from './canvas.js';

const facadeByChunk = new WeakMap();

function distanceToChunkCenter(item, chunk) {
  const cx = chunk.cx * CHUNK_PX + CHUNK_PX / 2;
  const cy = chunk.cy * CHUNK_PX + CHUNK_PX / 2;
  return Math.hypot(item.wx + TILE_SIZE / 2 - cx, item.wy + TILE_SIZE / 2 - cy);
}

/**
 * Landmarks favour the largest footprint with a south face; the returned set
 * covers that whole frontage and the centre tile carries the sign and entrance.
 * Synthetic chunks without a footprint registry fall back to the old
 * nearest-south-facing block search.
 */
export function landmarkFacadeInfo(chunk) {
  if (!chunk) return null;
  const cached = facadeByChunk.get(chunk);
  if (cached !== undefined) return cached;

  const list = Array.isArray(chunk.buildingRenderList) ? chunk.buildingRenderList : [];
  const originX = chunk.cx * CHUNK_PX;
  const originY = chunk.cy * CHUNK_PX;
  const centerX = chunk.cx * CHUNK_PX + CHUNK_PX / 2;
  const byTile = new Map();
  for (const item of list) {
    const lx = Math.round((item.wx - originX) / TILE_SIZE);
    const ly = Math.round((item.wy - originY) / TILE_SIZE);
    byTile.set(`${lx},${ly}`, item);
  }

  let selected = null;
  let tiles = [];
  let blockCenterX = centerX;
  if (Array.isArray(chunk.footprints) && chunk.footprints.length > 0) {
    for (const footprint of chunk.footprints) {
      if (!footprint.doorTile || footprint.tiles.length === 0) continue;
      if (!selected || footprint.area > selected.area) selected = footprint;
    }
    if (selected) {
      tiles = selected.southFace
        .map(({ x, y }) => byTile.get(`${x},${y}`))
        .filter((item) => item && item.elev > 0);
      blockCenterX =
        originX + ((selected.minX + selected.maxX + 1) * TILE_SIZE) / 2;
    }
  }

  if (tiles.length === 0 && chunk.ground) {
    const candidates = list
      .filter((item) => !item.hasSouthBuilding && item.elev > 0)
      .sort(
        (a, b) =>
          distanceToChunkCenter(a, chunk) - distanceToChunkCenter(b, chunk) ||
          a.wx - b.wx ||
          a.wy - b.wy
      );
    const seedItem = candidates[0];
    if (!seedItem) {
      facadeByChunk.set(chunk, null);
      return null;
    }

    const startX = Math.round((seedItem.wx - originX) / TILE_SIZE);
    const startY = Math.round((seedItem.wy - originY) / TILE_SIZE);
    const stack = [[startX, startY]];
    const seen = new Set();
    const footprintItems = [];
    let minX = startX;
    let maxX = startX;
    while (stack.length > 0) {
      const [x, y] = stack.pop();
      if (x < 0 || y < 0 || x >= CHUNK_SIZE || y >= CHUNK_SIZE) continue;
      const key = `${x},${y}`;
      if (seen.has(key)) continue;
      if (chunk.ground[y][x] !== TileType.BUILDING) continue;
      seen.add(key);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      const item = byTile.get(key);
      if (item) footprintItems.push(item);
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }

    const southEdge = footprintItems.filter(
      (item) => !item.hasSouthBuilding && item.elev > 0
    );
    tiles = southEdge.length > 0 ? southEdge : [seedItem];
    blockCenterX = originX + ((minX + maxX + 1) * TILE_SIZE) / 2;
  }

  if (tiles.length === 0) {
    facadeByChunk.set(chunk, null);
    return null;
  }
  tiles.sort(
    (a, b) =>
      Math.abs(a.wx + TILE_SIZE / 2 - blockCenterX) -
        Math.abs(b.wx + TILE_SIZE / 2 - blockCenterX) ||
      Math.abs(a.wx + TILE_SIZE / 2 - centerX) - Math.abs(b.wx + TILE_SIZE / 2 - centerX)
  );
  const info = { tiles: new Set(tiles), centerTile: tiles[0], footprint: selected };
  facadeByChunk.set(chunk, info);
  return info;
}

/** Central south-facing tile of the landmark building block. */
export function landmarkBuildingForChunk(chunk) {
  return landmarkFacadeInfo(chunk)?.centerTile || null;
}

function drawSign(text, x, y, w, accent, textColor, height = 12, fontSize = 7) {
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = accent;
  ctx.fillRect(x - 3, y - 3, w + 6, height + 6);
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(9, 9, 11, 0.94)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, height, 3);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.font = `bold ${fontSize}px Inter, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textColor;
  ctx.fillText(text, x + w / 2, y + height / 2 + 0.5);
  ctx.restore();
}

function facadeMetrics(wallTop, wallHeight, compact) {
  const base = wallTop + wallHeight;
  const signH = compact ? (wallHeight < 24 ? 7 : 9) : 12;
  const signY = wallTop + (compact ? 1 : 9);
  const doorH = compact
    ? Math.max(5, Math.min(12, wallHeight - signH - 3))
    : 22;
  return { base, signH, signY, doorH, doorY: base - doorH };
}

function drawBank(item, wallTop, wallHeight, center, compact) {
  const x = item.wx;
  const m = facadeMetrics(wallTop, wallHeight, compact);
  ctx.fillStyle = '#d6d3d1';
  ctx.fillRect(x, wallTop, TILE_SIZE, wallHeight);
  ctx.fillStyle = '#a8a29e';
  ctx.fillRect(x, wallTop, TILE_SIZE, 4);
  ctx.fillRect(x, m.base - 4, TILE_SIZE, 4);

  for (const colX of [x + 6, x + 52]) {
    ctx.fillStyle = '#f5f5f4';
    ctx.fillRect(colX, wallTop + 6, compact ? 4 : 8, wallHeight - (compact ? 10 : 12));
    ctx.fillStyle = 'rgba(120, 113, 108, 0.35)';
    ctx.fillRect(colX + (compact ? 3 : 6), wallTop + 6, 1, wallHeight - (compact ? 10 : 12));
  }
  if (center) {
    drawSign('BANK', x + 5, m.signY, 56, '#fbbf24', '#fef3c7', m.signH, compact ? 6 : 7);
    const doorW = compact ? 14 : 24;
    const doorX = x + (TILE_SIZE - doorW) / 2;
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(doorX, m.doorY, doorW, m.doorH);
    ctx.fillStyle = '#d4a017';
    ctx.fillRect(doorX + doorW - 6, m.doorY + m.doorH / 2, 2, 2);
  } else if (!compact) {
    ctx.fillStyle = 'rgba(28, 25, 23, 0.7)';
    ctx.fillRect(x + 22, wallTop + 14, 22, wallHeight - 24);
    ctx.fillStyle = 'rgba(245, 245, 244, 0.12)';
    ctx.fillRect(x + 23, wallTop + 15, 20, 2);
    for (let ly = wallTop + 24; ly < m.base - 24; ly += 18) {
      ctx.fillStyle = 'rgba(245, 245, 244, 0.08)';
      ctx.fillRect(x + 22, ly, 22, 1);
    }
  } else {
    ctx.fillStyle = 'rgba(28, 25, 23, 0.65)';
    ctx.fillRect(x + 24, m.signY + m.signH + 2, 18, 7);
  }
}

function drawCasino(item, wallTop, wallHeight, center, compact) {
  const x = item.wx;
  const m = facadeMetrics(wallTop, wallHeight, compact);
  ctx.fillStyle = '#2e1065';
  ctx.fillRect(x, wallTop, TILE_SIZE, wallHeight);
  ctx.fillStyle = '#3b0764';
  ctx.fillRect(x + 3, m.signY, TILE_SIZE - 6, m.signH + 4);
  if (center) {
    drawSign(
      'CASINO',
      x + 4,
      m.signY,
      TILE_SIZE - 8,
      '#f0abfc',
      '#fdf4ff',
      m.signH,
      compact ? 6 : 7
    );
  }
  ctx.fillStyle = '#fbbf24';
  for (let bx = x + 8; bx < x + TILE_SIZE - 6; bx += 10) {
    ctx.beginPath();
    ctx.arc(bx, m.signY + m.signH + 5, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (center) {
    const doorW = compact ? 14 : 24;
    const doorX = x + (TILE_SIZE - doorW) / 2;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(doorX, m.doorY, doorW, m.doorH);
    ctx.fillStyle = 'rgba(240, 171, 252, 0.25)';
    ctx.fillRect(doorX + 1, m.doorY + 2, doorW - 2, 2);
    if (!compact) {
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(x + 20, m.base, 26, 6);
      ctx.fillStyle = '#d4a017';
      ctx.fillRect(x + 17, m.base - 4, 2, 10);
      ctx.fillRect(x + 47, m.base - 4, 2, 10);
    } else {
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(x + 20, m.base - 3, 26, 3);
    }
  } else {
    ctx.fillStyle = 'rgba(240, 171, 252, 0.18)';
    ctx.fillRect(x + 16, m.signY + m.signH + 8, 34, Math.max(0, wallHeight - m.signH - 14));
    for (let ly = wallTop + 24; ly < m.base - 24; ly += 18) {
      ctx.fillStyle = 'rgba(240, 171, 252, 0.08)';
      ctx.fillRect(x + 16, ly, 34, 1);
    }
  }
}

function drawArmory(item, wallTop, wallHeight, center, compact) {
  const x = item.wx;
  const m = facadeMetrics(wallTop, wallHeight, compact);
  ctx.fillStyle = '#3f3f46';
  ctx.fillRect(x, wallTop, TILE_SIZE, wallHeight);
  for (let y = wallTop + 6; y < m.base - 4; y += 6) {
    ctx.fillStyle = 'rgba(24, 24, 27, 0.7)';
    ctx.fillRect(x + 5, y, TILE_SIZE - 10, 2);
  }
  if (center) {
    drawSign('ARMORY', x + 4, m.signY, TILE_SIZE - 8, '#f59e0b', '#fde68a', m.signH, compact ? 6 : 7);
    for (let bx = x + 4; bx < x + TILE_SIZE - 6; bx += 12) {
      ctx.fillStyle = Math.floor((bx - x) / 12) % 2 === 0 ? '#eab308' : '#18181b';
      ctx.fillRect(bx, m.base - 6, 10, 6);
    }
    if (!compact) {
      ctx.fillStyle = '#292524';
      ctx.beginPath();
      ctx.ellipse(x + 20, m.base + 2, 7, 3.5, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 46, m.base + 2, 7, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawPrecinct(item, wallTop, wallHeight, center, compact) {
  const x = item.wx;
  const m = facadeMetrics(wallTop, wallHeight, compact);
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(x, wallTop, TILE_SIZE, wallHeight);
  ctx.fillStyle = '#dbeafe';
  ctx.fillRect(x, wallTop, TILE_SIZE, 4);
  if (center) {
    drawSign('POLICE', x + 4, m.signY, TILE_SIZE - 8, '#60a5fa', '#eff6ff', m.signH, compact ? 6 : 7);
    if (!compact) {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(x + 13, wallTop + 4, 16, 3);
      ctx.fillStyle = '#3b82f6';
      ctx.fillRect(x + 37, wallTop + 4, 16, 3);
    }
    const doorW = compact ? 16 : 24;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x + (TILE_SIZE - doorW) / 2, m.doorY, doorW, m.doorH);
  } else {
    ctx.fillStyle = 'rgba(219, 234, 254, 0.18)';
    ctx.fillRect(x + 22, m.signY + m.signH + 4, 22, Math.max(0, wallHeight - m.signH - 10));
    for (let ly = wallTop + 24; ly < m.base - 24; ly += 18) {
      ctx.fillStyle = 'rgba(219, 234, 254, 0.08)';
      ctx.fillRect(x + 22, ly, 22, 1);
    }
  }
  for (let bx = x + 4; bx < x + TILE_SIZE - 6; bx += 12) {
    ctx.fillStyle = Math.floor((bx - x) / 12) % 2 === 0 ? '#f4f4f5' : '#1e3a8a';
    ctx.fillRect(bx, m.base - 6, 10, 6);
  }
}

/** Draw the special frontage on every south-facing tile of the landmark block. */
export function drawLandmarkFacade(item) {
  if (!ctx || !item) return;
  const chunk = state.world?.getChunk(
    Math.floor(item.wx / CHUNK_PX),
    Math.floor(item.wy / CHUNK_PX)
  );
  if (!chunk || !chunk.landmark) return;
  const info = landmarkFacadeInfo(chunk);
  if (!info || !info.tiles.has(item)) return;
  const tuning = LANDMARK_TUNING[chunk.landmark];
  if (!tuning) return;
  const wallHeight = Math.max(0, buildingWallHeight(item.elev));
  if (wallHeight <= 0) return;
  const wallTop = item.wy + TILE_SIZE - wallHeight;
  const center = item === info.centerTile;
  const compact = wallHeight < 42;

  if (chunk.landmark === LandmarkType.BANK) drawBank(item, wallTop, wallHeight, center, compact);
  else if (chunk.landmark === LandmarkType.CASINO) drawCasino(item, wallTop, wallHeight, center, compact);
  else if (chunk.landmark === LandmarkType.ARMORY) drawArmory(item, wallTop, wallHeight, center, compact);
  else if (chunk.landmark === LandmarkType.PRECINCT) drawPrecinct(item, wallTop, wallHeight, center, compact);
}
