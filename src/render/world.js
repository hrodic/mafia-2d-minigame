// Static world drawing: buildings (pseudo-3D roofs/walls) and street props.

import { FLOOR_HEIGHT_PX, GROUND_FLOOR_HEIGHT_PX, TILE_SIZE } from '../config/constants.js';
import { PropType } from '../config/enums.js';
import { createMulberry32 } from '../core/rng.js';
import { state } from '../core/state.js';
import { ctx } from './canvas.js';
import { lampIntensityAt } from './weather.js';
import { getPropFootprint } from '../world/geometry.js';

const BUILDING_SPRITE_PAD = 12;
const UNIT_OCCLUSION_HEIGHT = 54;
const WALL_PALETTE = ['#1e293b', '#292524', '#1f2937', '#1e3a5f'];
const ROOF_PALETTE = ['#334155', '#44403c', '#374151', '#334b63'];

/** Wall height for a storey count: tall ground floor plus 18 px upper floors. */
export function buildingWallHeight(floors) {
  const count = Math.max(0, Math.floor(Number(floors) || 0));
  if (count === 0) return 0;
  return GROUND_FLOOR_HEIGHT_PX + (count - 1) * FLOOR_HEIGHT_PX;
}

/** Roof rectangle for a building: the part that covers units standing north of it. */
export function getBuildingRoofBounds(item) {
  const wallHeight = Math.max(0, buildingWallHeight(item.elev));
  return {
    x: item.wx,
    y: item.wy - wallHeight,
    w: TILE_SIZE,
    h: TILE_SIZE,
    wallHeight,
  };
}

/**
 * True when a building's roof covers a unit standing north of its footprint.
 * Units beside or south of the building are not treated as occluded, so a
 * nearby unit cannot make an entire tile disappear.
 */
export function buildingOccludesUnit(building, unitX, unitY) {
  if (!building) return false;
  if (unitY > building.wy) return false;
  // Only a unit directly north of the tile may fade its roof. A unit on the
  // neighbouring sidewalk or beside the building must not trigger it.
  if (unitX < building.wx + 2 || unitX > building.wx + TILE_SIZE - 2) return false;
  const roof = getBuildingRoofBounds(building);
  const uy = unitY - UNIT_OCCLUSION_HEIGHT;
  return uy < roof.y + roof.h && uy + UNIT_OCCLUSION_HEIGHT > roof.y;
}

function currentHour() {
  return (state.gameHour || 0) + (state.tickTimer || 0) / (state.tickDuration || 15);
}

let lampGlowSprite = null;

function getLampGlowSprite() {
  if (lampGlowSprite) return lampGlowSprite;
  if (typeof document === 'undefined') return null;
  const size = 256;
  const spriteCanvas = document.createElement('canvas');
  spriteCanvas.width = size;
  spriteCanvas.height = size;
  const g = spriteCanvas.getContext('2d');
  if (!g) return null;
  const half = size / 2;
  const gradient = g.createRadialGradient(half, half, 0, half, half, half);
  gradient.addColorStop(0, 'rgba(253, 224, 71, 0.38)');
  gradient.addColorStop(0.45, 'rgba(245, 158, 11, 0.18)');
  gradient.addColorStop(1, 'rgba(245, 158, 11, 0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, size, size);
  lampGlowSprite = spriteCanvas;
  return spriteCanvas;
}

/** Warm light pools for visible streetlights, drawn before buildings and units. */
export function drawStreetlightGlows(items) {
  if (!items || items.length === 0) return;
  const intensity = lampIntensityAt(currentHour());
  if (intensity <= 0.01) return;
  const sprite = getLampGlowSprite();
  if (!sprite) return;
  const half = sprite.width / 2;
  ctx.save();
  ctx.globalAlpha = intensity;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const cx = item.wx + TILE_SIZE / 2;
    const cy = item.wy + TILE_SIZE * 0.6;
    ctx.drawImage(sprite, cx - half, cy - half);
  }
  ctx.restore();
}

/** Deterministic per-window hash used by facade lighting. */
function hashWindow(seed, wx, wy, row, col) {
  let h = (seed
    ^ Math.imul(wx + 512, 374761393)
    ^ Math.imul(wy + 512, 668265263)
    ^ Math.imul(row + 1, 2246822519)
    ^ Math.imul(col + 1, 3266489917)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** 15-25% of facade windows are lit, with the exact share drifting by in-game hour. */
export function isWindowLit(seed, wx, wy, row, col, hour) {
  const hash = hashWindow(seed, wx, wy, row, col);
  const threshold = 20 + 5 * Math.sin(hour * 0.7 + (hash % 628) / 100);
  return (hash % 100) < threshold;
}

/** Subtle amber flicker for a lit window. */
export function windowLightAlpha(hash, hour, tickTimer, tickDuration = 15) {
  const elapsed = hour * tickDuration + tickTimer;
  const flicker = 0.5 + 0.5 * Math.sin(elapsed * (Math.PI * 2 / 10) + (hash % 1000) * 0.01);
  return 0.35 + flicker * 0.45;
}

/** Upper-floor window layout; one band per storey above the tall ground floor. */
function windowLayout(item, wallHeight) {
  const seed = ((item.seed ?? 0)
    ^ Math.imul(item.wx + 512, 374761393)
    ^ Math.imul(item.wy + 512, 668265263)) >>> 0;
  const floors = Math.max(1, Math.round(Number(item.elev) || 1));
  const rows = [];
  for (let floor = 1; floor < floors; floor++) {
    const y = wallHeight - GROUND_FLOOR_HEIGHT_PX - floor * FLOOR_HEIGHT_PX + 5;
    if (y >= 0) rows.push(y);
  }
  return {
    rows,
    columns: [9 + (seed % 2), 43 + (seed % 2)],
    width: 13 + (seed % 3),
    height: 8,
  };
}

function doorLayout(wallHeight, width = 18) {
  const height = Math.min(20, GROUND_FLOOR_HEIGHT_PX - 4);
  return { x: (TILE_SIZE - width) / 2, y: wallHeight - height, w: width, h: height };
}

export function createAsphaltGrainTile(seed = 1) {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const g = tile.getContext('2d');
  if (!g) return null;
  const rng = createMulberry32((seed ^ 0x9e3779b9) >>> 0);
  for (let i = 0; i < 240; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    const w = rng() < 0.2 ? 2 : 1;
    g.fillStyle = rng() < 0.55 ? 'rgba(255, 255, 255, 0.025)' : 'rgba(0, 0, 0, 0.18)';
    g.fillRect(x, y, w, 1);
  }
  return tile;
}

function paintRoofDetails(g, item) {
  const seed = ((item.seed ?? 0)
    ^ Math.imul(item.wx + 512, 374761393)
    ^ Math.imul(item.wy + 512, 668265263)) >>> 0;
  const rng = createMulberry32(seed);
  // Subtle gravel/asphalt grain, patched stains and an occasional tar seam.
  for (let i = 0; i < 8; i++) {
    const x = Math.floor(rng() * TILE_SIZE);
    const y = Math.floor(rng() * TILE_SIZE);
    g.fillStyle = i % 3 === 0 ? 'rgba(255, 255, 255, 0.025)' : 'rgba(0, 0, 0, 0.035)';
    g.fillRect(x, y, 1 + (i % 2), 1);
  }
  if (rng() < 0.28) {
    const x = 4 + Math.floor(rng() * (TILE_SIZE - 24));
    const y = 4 + Math.floor(rng() * (TILE_SIZE - 18));
    g.fillStyle = 'rgba(15, 23, 42, 0.07)';
    g.fillRect(x, y, 14, 7);
    g.fillStyle = 'rgba(255, 255, 255, 0.025)';
    g.fillRect(x + 1, y + 1, 12, 1);
  }
  if (rng() < 0.18) {
    const y = 6 + Math.floor(rng() * (TILE_SIZE - 12));
    g.fillStyle = 'rgba(9, 9, 11, 0.18)';
    g.fillRect(2, y, TILE_SIZE - 4, 1);
  }
  const roll = rng();
  if (roll > 0.62) return;
  const count = roll < 0.16 ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const x = 6 + Math.floor(rng() * (TILE_SIZE - 18));
    const y = 6 + Math.floor(rng() * (TILE_SIZE - 18));
    const kind = Math.floor(rng() * 3);
    if (kind === 0) {
      g.fillStyle = 'rgba(30, 41, 59, 0.75)';
      g.fillRect(x, y, 11, 7);
      g.fillStyle = 'rgba(148, 163, 184, 0.2)';
      g.fillRect(x + 1, y + 1, 9, 1);
      g.fillStyle = 'rgba(15, 23, 42, 0.45)';
      g.fillRect(x + 2, y + 3, 7, 1);
      g.fillRect(x + 2, y + 5, 7, 1);
    } else if (kind === 1) {
      g.fillStyle = 'rgba(45, 70, 95, 0.65)';
      g.fillRect(x, y, 10, 8);
      g.strokeStyle = 'rgba(148, 197, 235, 0.25)';
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, 9, 7);
      g.fillStyle = 'rgba(186, 230, 253, 0.14)';
      g.fillRect(x + 2, y + 2, 6, 1);
    } else {
      g.fillStyle = 'rgba(24, 24, 27, 0.75)';
      g.fillRect(x, y, 8, 8);
      g.strokeStyle = 'rgba(113, 113, 122, 0.45)';
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, 7, 7);
      g.fillStyle = 'rgba(161, 161, 170, 0.28)';
      g.fillRect(x + 2, y + 2, 4, 1);
    }
  }
}

function paintBuildingSprite(g, item, wallHeight, cutaway = false) {
  const { style, hasNorthBuilding, hasSouthBuilding, hasEastBuilding, hasWestBuilding } = item;
  const wallY = TILE_SIZE;
  const showDoor = item.isDoorTile !== false;
  const door = doorLayout(wallHeight, 18);
  const groundTop = wallHeight - GROUND_FLOOR_HEIGHT_PX;

  g.fillStyle = 'rgba(0, 0, 0, 0.3)';
  g.fillRect(4, wallY + wallHeight - 1, TILE_SIZE + 2, 5);

  if (!hasSouthBuilding) {
    g.fillStyle = WALL_PALETTE[style] || WALL_PALETTE[0];
    g.fillRect(0, wallY, TILE_SIZE, wallHeight);

    g.fillStyle = 'rgba(251, 191, 36, 0.06)';
    g.fillRect(3, wallY + 2, TILE_SIZE - 6, Math.max(0, wallHeight - 4));

    const windows = windowLayout(item, wallHeight);
    for (const y of windows.rows) {
      for (const x of windows.columns) {
        g.fillStyle = 'rgba(15, 23, 42, 0.62)';
        g.fillRect(x, wallY + y, windows.width, windows.height);
        g.strokeStyle = 'rgba(15, 23, 42, 0.5)';
        g.lineWidth = 1;
        g.strokeRect(x + 0.5, wallY + y + 0.5, windows.width - 1, windows.height - 1);
        g.fillStyle = 'rgba(255, 255, 255, 0.07)';
        g.fillRect(x + 1, wallY + y + 1, windows.width - 2, 1);
      }
    }

    if (showDoor) {
      const doorHash = hashWindow(item.seed ?? 0, item.wx, item.wy, 9, 9);
      const doorColors = ['#3f2418', '#18181b', '#7f1d1d', '#1e3a5f'];
      g.fillStyle = 'rgba(0, 0, 0, 0.35)';
      g.fillRect(door.x - 2, wallY + door.y - 2, door.w + 4, door.h + 2);
      g.fillStyle = doorColors[doorHash % doorColors.length];
      g.fillRect(door.x, wallY + door.y, door.w, door.h);
      g.fillStyle = 'rgba(255, 255, 255, 0.1)';
      g.fillRect(door.x + 1, wallY + door.y + 1, door.w - 2, 1);
      g.fillStyle = '#d4a017';
      g.fillRect(door.x + door.w - 4, wallY + door.y + door.h * 0.55, 1.5, 2);
      g.fillStyle = 'rgba(148, 163, 184, 0.35)';
      g.fillRect(door.x - 2, wallY + door.y + door.h - 1, door.w + 4, 2);
      if (doorHash % 3 === 0) {
        g.fillStyle = doorHash % 2 === 0 ? '#7f1d1d' : '#1e3a5f';
        g.fillRect(door.x - 4, wallY + door.y - 8, door.w + 8, 4);
        g.fillStyle = 'rgba(255, 255, 255, 0.12)';
        g.fillRect(door.x - 4, wallY + door.y - 8, door.w + 8, 1);
      }
    } else {
      // Only one entrance per footprint. Other south tiles become a shopfront
      // (commercial styles) or ground-floor windows (residential style).
      if (style === 1) {
        for (const x of windows.columns) {
          g.fillStyle = 'rgba(15, 23, 42, 0.62)';
          g.fillRect(x, wallY + groundTop + 8, windows.width, windows.height);
          g.strokeStyle = 'rgba(15, 23, 42, 0.5)';
          g.lineWidth = 1;
          g.strokeRect(
            x + 0.5,
            wallY + groundTop + 8.5,
            windows.width - 1,
            windows.height - 1
          );
          g.fillStyle = 'rgba(255, 255, 255, 0.07)';
          g.fillRect(x + 1, wallY + groundTop + 9, windows.width - 2, 1);
        }
      } else {
        const shopY = wallY + wallHeight - 18;
        g.fillStyle = 'rgba(15, 23, 42, 0.6)';
        g.fillRect(5, shopY, TILE_SIZE - 10, 13);
        g.fillStyle = 'rgba(125, 211, 252, 0.13)';
        g.fillRect(6, shopY + 1, TILE_SIZE - 12, 2);
        g.fillStyle = 'rgba(9, 9, 11, 0.45)';
        for (let mx = 15; mx < TILE_SIZE - 10; mx += 12) {
          g.fillRect(mx, shopY + 1, 1, 12);
        }
        g.fillStyle = 'rgba(212, 160, 23, 0.7)';
        g.fillRect(5, shopY - 2, TILE_SIZE - 10, 2);
      }
    }

    g.fillStyle = 'rgba(0, 0, 0, 0.22)';
    g.fillRect(0, wallY + wallHeight - 3, TILE_SIZE, 3);
    g.fillStyle = 'rgba(255, 255, 255, 0.08)';
    g.fillRect(0, wallY, TILE_SIZE, 1);
  }

  if (cutaway) g.globalAlpha = 0.9;
  g.fillStyle = ROOF_PALETTE[style] || ROOF_PALETTE[0];
  g.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
  paintRoofDetails(g, item);
  if (cutaway) {
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(226, 232, 240, 0.3)';
    g.lineWidth = 1;
    if (!hasNorthBuilding) {
      g.beginPath();
      g.moveTo(0, 0.5);
      g.lineTo(TILE_SIZE, 0.5);
      g.stroke();
    }
    if (!hasSouthBuilding) {
      g.beginPath();
      g.moveTo(0, TILE_SIZE - 0.5);
      g.lineTo(TILE_SIZE, TILE_SIZE - 0.5);
      g.stroke();
    }
    if (!hasWestBuilding) {
      g.beginPath();
      g.moveTo(0.5, 0);
      g.lineTo(0.5, TILE_SIZE);
      g.stroke();
    }
    if (!hasEastBuilding) {
      g.beginPath();
      g.moveTo(TILE_SIZE - 0.5, 0);
      g.lineTo(TILE_SIZE - 0.5, TILE_SIZE);
      g.stroke();
    }
  }

  g.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  g.lineWidth = 1.5;
  if (!hasNorthBuilding) {
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(TILE_SIZE, 0);
    g.stroke();
  }
  if (!hasEastBuilding) {
    g.beginPath();
    g.moveTo(TILE_SIZE, 0);
    g.lineTo(TILE_SIZE, TILE_SIZE);
    g.stroke();
  }
  if (!hasWestBuilding) {
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, TILE_SIZE);
    g.stroke();
  }

  g.fillStyle = 'rgba(255, 255, 255, 0.1)';
  if (!hasNorthBuilding) g.fillRect(0, 0, TILE_SIZE, 1);
  if (!hasWestBuilding) g.fillRect(0, 0, 1, TILE_SIZE);
}

function getBuildingSprite(item, cutaway = false) {
  if (!cutaway && item.sprite) return item.sprite;
  if (cutaway && item.cutawaySprite) return item.cutawaySprite;
  if (typeof document === 'undefined') return null;
  const wallHeight = Math.max(0, buildingWallHeight(item.elev));
  const sprite = document.createElement('canvas');
  sprite.width = TILE_SIZE + BUILDING_SPRITE_PAD * 2;
  sprite.height = TILE_SIZE + wallHeight + BUILDING_SPRITE_PAD * 2;
  const g = sprite.getContext('2d');
  if (!g) return null;
  g.translate(BUILDING_SPRITE_PAD, BUILDING_SPRITE_PAD);
  paintBuildingSprite(g, item, wallHeight, cutaway);
  if (cutaway) item.cutawaySprite = sprite;
  else item.sprite = sprite;
  return sprite;
}

function drawWindowLights(item, wallHeight) {
  const wallTop = item.wy + TILE_SIZE - wallHeight;
  const hour = state.gameHour || 0;
  const tickTimer = state.tickTimer || 0;
  const layout = windowLayout(item, wallHeight);
  for (let row = 0; row < layout.rows.length; row++) {
    for (let col = 0; col < layout.columns.length; col++) {
      const hash = hashWindow(item.seed ?? 0, item.wx, item.wy, row, col);
      if (!isWindowLit(item.seed ?? 0, item.wx, item.wy, row, col, hour)) continue;
      const alpha = windowLightAlpha(hash, hour, tickTimer, state.tickDuration || 15);
      ctx.fillStyle = `rgba(245, 194, 107, ${alpha.toFixed(2)})`;
      ctx.fillRect(
        item.wx + layout.columns[col],
        wallTop + layout.rows[row],
        layout.width,
        layout.height
      );
    }
  }
}

export function drawBuilding(item, cutaway = false) {
  const wallHeight = Math.max(0, buildingWallHeight(item.elev));
  const sprite = getBuildingSprite(item, cutaway);
  if (!sprite) return;
  ctx.drawImage(sprite, item.wx - BUILDING_SPRITE_PAD, item.wy - wallHeight - BUILDING_SPRITE_PAD);
  if (!item.hasSouthBuilding && wallHeight > 0) drawWindowLights(item, wallHeight);
}

export function drawProp(item) {
  const { wx, wy, prop, color, vertical, curbSide } = item;
  const rect = getPropFootprint(prop, wx, wy, vertical, curbSide, item.span || 1);
  if (prop === PropType.CAR && rect) {
    const { x: rx, y: ry, w: rw, h: rh } = rect;
    const horizontal = !vertical;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.roundRect(rx + 2, ry + 4, rw, rh, 7);
    ctx.fill();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 9);
    ctx.fill();

    const cabinX = horizontal ? rx + rw * 0.28 : rx + 8;
    const cabinY = horizontal ? ry + 8 : ry + rh * 0.28;
    const cabinW = horizontal ? rw * 0.44 : rw - 16;
    const cabinH = horizontal ? rh - 16 : rh * 0.44;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
    ctx.beginPath();
    ctx.roundRect(cabinX, cabinY, cabinW, cabinH, 4);
    ctx.fill();

    ctx.fillStyle = 'rgba(125, 211, 252, 0.26)';
    if (horizontal) {
      // Rear glass then a wider windshield at the front of the cabin.
      ctx.fillRect(cabinX + 2, cabinY + 3, 4, cabinH - 6);
      ctx.fillRect(cabinX + cabinW - 8, cabinY + 3, 6, cabinH - 6);
    } else {
      ctx.fillRect(cabinX + 3, cabinY + 2, cabinW - 6, 4);
      ctx.fillRect(cabinX + 3, cabinY + cabinH - 8, cabinW - 6, 6);
    }

    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(rx + 5, ry + 2, Math.max(0, rw - 10), 1);

    ctx.fillStyle = 'rgba(9, 9, 11, 0.65)';
    if (horizontal) {
      ctx.fillRect(rx + 9, ry - 1, 6, 3);
      ctx.fillRect(rx + rw - 15, ry - 1, 6, 3);
      ctx.fillRect(rx + 9, ry + rh - 2, 6, 3);
      ctx.fillRect(rx + rw - 15, ry + rh - 2, 6, 3);
    } else {
      ctx.fillRect(rx - 1, ry + 9, 3, 6);
      ctx.fillRect(rx + rw - 2, ry + 9, 3, 6);
      ctx.fillRect(rx - 1, ry + rh - 15, 3, 6);
      ctx.fillRect(rx + rw - 2, ry + rh - 15, 3, 6);
    }

    // Two warm headlights at the front and two dim red taillights at the rear.
    ctx.fillStyle = 'rgba(255, 244, 214, 0.95)';
    if (horizontal) {
      ctx.fillRect(rx + rw - 3, ry + rh * 0.18, 2, 5);
      ctx.fillRect(rx + rw - 3, ry + rh * 0.74, 2, 5);
    } else {
      ctx.fillRect(rx + rw * 0.18, ry + rh - 3, 5, 2);
      ctx.fillRect(rx + rw * 0.74, ry + rh - 3, 5, 2);
    }
    ctx.fillStyle = 'rgba(220, 38, 38, 0.55)';
    if (horizontal) {
      ctx.fillRect(rx + 1, ry + rh * 0.18, 2, 5);
      ctx.fillRect(rx + 1, ry + rh * 0.74, 2, 5);
    } else {
      ctx.fillRect(rx + rw * 0.18, ry + 1, 5, 2);
      ctx.fillRect(rx + rw * 0.74, ry + 1, 5, 2);
    }
  } else if (prop === PropType.DUMPSTER && rect) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.fillRect(rect.x + 1, rect.y + 2, rect.w, rect.h);
    ctx.fillStyle = '#14532d';
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 2);
    ctx.fill();
    ctx.fillStyle = '#09090b';
    ctx.fillRect(rect.x + 1, rect.y + 1, rect.w - 2, 3);
    ctx.fillStyle = 'rgba(74, 222, 128, 0.18)';
    ctx.fillRect(rect.x + 1, rect.y + rect.h - 2, rect.w - 2, 1);
  } else if (prop === PropType.STREETLIGHT) {
    const cx = wx + TILE_SIZE / 2;
    const intensity = lampIntensityAt(currentHour());
    ctx.fillStyle = '#52525b';
    ctx.fillRect(cx - 2, wy + 6, 4, 28);
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(cx, wy + 6, 3.5, 0, Math.PI * 2);
    ctx.fill();
    if (intensity > 0.01) {
      ctx.save();
      ctx.globalAlpha = intensity;
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(cx, wy + 6, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (prop === PropType.TREE) {
    const cx = wx + TILE_SIZE / 2;
    const cy = wy + TILE_SIZE * 0.62;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 9, 16.5, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#713f12';
    ctx.fillRect(cx - 3, cy - 15, 6, 18);
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.arc(cx, cy - 19.5, 16.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#166534';
    ctx.beginPath();
    ctx.arc(cx - 4.5, cy - 22.5, 10.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Decorative sidewalk furniture; no collision or snapshot state. */
export function drawStreetDetail(item) {
  if (!item) return;
  const cx = item.wx + TILE_SIZE / 2;
  const cy = item.wy + TILE_SIZE * 0.7;
  const { kind, seed = 0 } = item;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 3, 10, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  if (kind === 'hydrant') {
    ctx.fillStyle = seed % 2 === 0 ? '#b91c1c' : '#1d4ed8';
    ctx.fillRect(cx - 4, cy - 14, 8, 14);
    ctx.beginPath();
    ctx.arc(cx, cy - 15, 4, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#f4f4f5';
    ctx.fillRect(cx - 5, cy - 11, 10, 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fillRect(cx - 3, cy - 13, 2, 8);
  } else if (kind === 'bench') {
    const horizontal = seed % 2 === 0;
    ctx.fillStyle = '#713f12';
    if (horizontal) {
      ctx.fillRect(cx - 16, cy - 8, 32, 5);
      ctx.fillRect(cx - 16, cy - 1, 32, 5);
      ctx.fillStyle = '#3f3f46';
      ctx.fillRect(cx - 13, cy + 4, 3, 6);
      ctx.fillRect(cx + 10, cy + 4, 3, 6);
    } else {
      ctx.fillRect(cx - 8, cy - 16, 5, 32);
      ctx.fillRect(cx - 1, cy - 16, 5, 32);
      ctx.fillStyle = '#3f3f46';
      ctx.fillRect(cx - 12, cy - 13, 6, 3);
      ctx.fillRect(cx - 12, cy + 10, 6, 3);
    }
  } else if (kind === 'trash') {
    ctx.fillStyle = seed % 2 === 0 ? '#18181b' : '#14532d';
    ctx.beginPath();
    ctx.roundRect(cx - 6, cy - 12, 12, 14, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(cx - 5, cy - 11, 10, 2);
    ctx.fillStyle = '#3f3f46';
    ctx.fillRect(cx - 7, cy - 14, 14, 3);
  } else if (kind === 'meter') {
    ctx.fillStyle = '#52525b';
    ctx.fillRect(cx - 1.5, cy - 18, 3, 18);
    ctx.fillStyle = '#a1a1aa';
    ctx.beginPath();
    ctx.roundRect(cx - 5, cy - 28, 10, 12, 3);
    ctx.fill();
    ctx.fillStyle = seed % 3 === 0 ? '#fbbf24' : '#3f3f46';
    ctx.fillRect(cx - 3, cy - 25, 6, 5);
  } else if (kind === 'newsbox') {
    ctx.fillStyle = seed % 2 === 0 ? '#1e3a5f' : '#7f1d1d';
    ctx.fillRect(cx - 7, cy - 16, 14, 17);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.25)';
    ctx.fillRect(cx - 4, cy - 13, 8, 7);
    ctx.fillStyle = '#d4a017';
    ctx.fillRect(cx - 2, cy - 4, 4, 2);
  }
}
