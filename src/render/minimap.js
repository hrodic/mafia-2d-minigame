// City radar: cached faction territory layer plus live unit dots and viewport.

import { Faction, UnitRank } from '../config/enums.js';
import { CHUNK_PX } from '../config/constants.js';
import { LANDMARK_TUNING, SAFEHOUSE_TUNING } from '../config/balance.js';
import { FACTION_META } from '../config/organizations.js';
import { state, getLocalBoss, getLocalFaction } from '../core/state.js';
import { canvas, minimapCanvas, minimapCtx } from './canvas.js';
import {
  boostColor,
  factionMarkerColor,
  factionMarkerOutline,
} from './markerColor.js';
import {
  getMinimapLayout,
  chunkToMinimap,
  worldToMinimap,
} from './minimapLayout.js';

const minimapCacheCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
const minimapCacheCtx = minimapCacheCanvas ? minimapCacheCanvas.getContext('2d') : null;
const minimapUnitsCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
const minimapUnitsCtx = minimapUnitsCanvas ? minimapUnitsCanvas.getContext('2d') : null;
if (minimapCacheCanvas && minimapCanvas) {
  minimapCacheCanvas.width = minimapCanvas.width;
  minimapCacheCanvas.height = minimapCanvas.height;
}
if (minimapUnitsCanvas && minimapCanvas) {
  minimapUnitsCanvas.width = minimapCanvas.width;
  minimapUnitsCanvas.height = minimapCanvas.height;
}
const coordsEl = typeof document !== 'undefined' ? document.getElementById('minimap-coords') : null;
let hoverCell = null;
let minimapExpanded = false;
let minimapUnitsTimer = 1;

/** Resize the radar between its default 168px and expanded 672px backing store. */
export function setMinimapExpanded(expanded) {
  minimapExpanded = Boolean(expanded);
  const size = minimapExpanded ? 672 : 168;
  if (minimapCanvas) {
    minimapCanvas.width = size;
    minimapCanvas.height = size;
  }
  if (minimapCacheCanvas) {
    minimapCacheCanvas.width = size;
    minimapCacheCanvas.height = size;
  }
  if (minimapUnitsCanvas) {
    minimapUnitsCanvas.width = size;
    minimapUnitsCanvas.height = size;
  }
  state.minimapCacheTimer = 1;
  minimapUnitsTimer = 1;
  return minimapExpanded;
}

export function isMinimapExpanded() {
  return minimapExpanded;
}

export function toggleMinimapExpanded() {
  return setMinimapExpanded(!minimapExpanded);
}

/** Highlight one radar cell while the pointer is over the minimap. */
export function setMinimapHover(cell) {
  hoverCell = cell && Number.isFinite(cell.cx) && Number.isFinite(cell.cy)
    ? { cx: cell.cx, cy: cell.cy }
    : null;
}


// Shared boss marker: every boss (player, AI or remote human) uses the same
// white-glowing circle filled with its faction accent.
function drawBossDot(ctx, x, y, accent) {
  ctx.save();
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 10;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(x, y, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

export function renderMinimap(dt = 1 / 60) {
  if (state.world.chunks.size === 0) return;

  const layout = getMinimapLayout(
    state.world.chunks.values(),
    minimapCanvas.width,
    minimapCanvas.height
  );
  if (!layout) return;
  const { cellSize } = layout;

  state.minimapCacheTimer += dt;
  if (state.minimapCacheTimer >= 0.4) {
    state.minimapCacheTimer = 0;
    minimapCacheCtx.fillStyle = '#09090b';
    minimapCacheCtx.fillRect(0, 0, minimapCacheCanvas.width, minimapCacheCanvas.height);

    for (const chunk of state.world.chunks.values()) {
      const pos = chunkToMinimap(layout, chunk.cx, chunk.cy);
      const rx = pos.x;
      const ry = pos.y;
      const meta = FACTION_META[chunk.faction] || FACTION_META[Faction.NEUTRAL];
      minimapCacheCtx.globalAlpha = 0.68;
      minimapCacheCtx.fillStyle = chunk.faction === Faction.NEUTRAL ? '#34343a' : meta.badge;
      minimapCacheCtx.fillRect(rx, ry, cellSize, cellSize);
      minimapCacheCtx.globalAlpha = 1;
      if (chunk.landmark) {
        const tuning = LANDMARK_TUNING[chunk.landmark];
        if (tuning) {
          const bx = rx + cellSize / 2;
          const by = ry + cellSize / 2;
          const markerColor = factionMarkerColor(chunk.faction);
          minimapCacheCtx.save();
          minimapCacheCtx.font = `bold ${Math.max(
            6,
            Math.round(cellSize * 0.66 * (tuning.glyphScale || 1))
          )}px Inter, sans-serif`;
          minimapCacheCtx.textAlign = 'center';
          minimapCacheCtx.textBaseline = 'middle';
          minimapCacheCtx.lineJoin = 'round';
          minimapCacheCtx.strokeStyle = factionMarkerOutline(chunk.faction);
          minimapCacheCtx.lineWidth = 2;
          minimapCacheCtx.strokeText(tuning.glyph, bx, by + 0.5);
          minimapCacheCtx.fillStyle = markerColor;
          minimapCacheCtx.fillText(tuning.glyph, bx, by + 0.5);
          minimapCacheCtx.restore();
        }
      }
      if (chunk.safehouse) {
        const building = chunk.safehouse.status === 'building';
        minimapCacheCtx.save();
        minimapCacheCtx.strokeStyle = SAFEHOUSE_TUNING.color;
        minimapCacheCtx.lineWidth = building ? 1 : 1.5;
        if (building) minimapCacheCtx.setLineDash([2, 2]);
        minimapCacheCtx.strokeRect(
          rx + 0.5,
          ry + 0.5,
          Math.max(1, cellSize - 1),
          Math.max(1, cellSize - 1)
        );
        minimapCacheCtx.setLineDash([]);
        const gx = chunk.landmark ? rx + cellSize - 2 : rx + cellSize / 2;
        const gy = chunk.landmark ? ry + cellSize - 2 : ry + cellSize / 2;
        minimapCacheCtx.font = `bold ${Math.max(5, Math.round(cellSize * 0.55))}px Inter, sans-serif`;
        minimapCacheCtx.textAlign = 'center';
        minimapCacheCtx.textBaseline = 'middle';
        minimapCacheCtx.fillStyle = building ? 'rgba(248, 250, 252, 0.6)' : SAFEHOUSE_TUNING.color;
        minimapCacheCtx.fillText(SAFEHOUSE_TUNING.glyph, gx, gy + 0.5);
        minimapCacheCtx.restore();
      }
    }

    // Crisp 1px gridlines on top of the cached territory colors.
    minimapCacheCtx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    minimapCacheCtx.lineWidth = 1;
    minimapCacheCtx.beginPath();
    for (let i = 0; i <= layout.cols; i++) {
      const x = Math.round(layout.offsetX + i * cellSize) + 0.5;
      minimapCacheCtx.moveTo(x, layout.offsetY);
      minimapCacheCtx.lineTo(x, layout.offsetY + layout.rows * cellSize);
    }
    for (let i = 0; i <= layout.rows; i++) {
      const y = Math.round(layout.offsetY + i * cellSize) + 0.5;
      minimapCacheCtx.moveTo(layout.offsetX, y);
      minimapCacheCtx.lineTo(layout.offsetX + layout.cols * cellSize, y);
    }
    minimapCacheCtx.stroke();
  }

  minimapCtx.drawImage(minimapCacheCanvas, 0, 0);

  // Unit dots move every frame but redrawing hundreds of marks at 60 Hz is
  // wasted work on a 168 px radar. Cache the dot layer at 10 Hz and composite it.
  if (minimapUnitsCanvas && minimapUnitsCtx) {
    minimapUnitsTimer += dt;
    if (minimapUnitsTimer >= 0.1) {
      minimapUnitsTimer = 0;
      minimapUnitsCtx.clearRect(
        0,
        0,
        minimapUnitsCanvas.width,
        minimapUnitsCanvas.height
      );
      for (let i = 0; i < state.npcs.length; i++) {
        const u = state.npcs[i];
        if (u.rank === UnitRank.BOSS) continue;
        const pos = worldToMinimap(layout, u.x, u.y);
        const accent = boostColor(
          FACTION_META[u.faction]?.accent || '#a1a1aa',
          0.35
        );
        minimapUnitsCtx.fillStyle = accent;
        minimapUnitsCtx.fillRect(pos.x - 1.75, pos.y - 1.75, 3.5, 3.5);
      }
    }
    minimapCtx.drawImage(minimapUnitsCanvas, 0, 0);
  }

  // Boss dots stay live: there are only a handful, and they carry the glow.
  for (let i = 0; i < state.npcs.length; i++) {
    const u = state.npcs[i];
    if (u.rank !== UnitRank.BOSS) continue;
    const pos = worldToMinimap(layout, u.x, u.y);
    const accent = FACTION_META[u.faction]?.accent || '#a1a1aa';
    drawBossDot(minimapCtx, pos.x, pos.y, accent);
  }
  if (state.player.alive) {
    const pos = worldToMinimap(layout, state.player.x, state.player.y);
    const localMeta =
      FACTION_META[getLocalFaction()] || FACTION_META[Faction.PLAYER];
    drawBossDot(minimapCtx, pos.x, pos.y, localMeta.accent);
  }

  if (hoverCell) {
    const pos = chunkToMinimap(layout, hoverCell.cx, hoverCell.cy);
    minimapCtx.save();
    minimapCtx.fillStyle = 'rgba(251, 191, 36, 0.22)';
    minimapCtx.fillRect(pos.x, pos.y, cellSize, cellSize);
    minimapCtx.strokeStyle = 'rgba(251, 191, 36, 0.95)';
    minimapCtx.lineWidth = 1;
    minimapCtx.strokeRect(
      Math.round(pos.x) + 0.5,
      Math.round(pos.y) + 0.5,
      Math.max(1, Math.round(cellSize) - 1),
      Math.max(1, Math.round(cellSize) - 1)
    );
    minimapCtx.restore();
  }

  // Camera viewport reticle: white core over a warm glow.
  const camTopLeft = worldToMinimap(
    layout,
    state.camera.x - canvas.width / 2,
    state.camera.y - canvas.height / 2
  );
  const camW = (canvas.width / CHUNK_PX) * cellSize;
  const camH = (canvas.height / CHUNK_PX) * cellSize;
  minimapCtx.save();
  minimapCtx.shadowColor = '#fbbf24';
  minimapCtx.shadowBlur = 8;
  minimapCtx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
  minimapCtx.lineWidth = 1.5;
  minimapCtx.strokeRect(camTopLeft.x, camTopLeft.y, camW, camH);
  minimapCtx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
  minimapCtx.lineWidth = 1;
  minimapCtx.strokeRect(camTopLeft.x, camTopLeft.y, camW, camH);
  minimapCtx.restore();

  const localBoss = getLocalBoss();
  const bTile = state.world.worldToTile(localBoss.x, localBoss.y);
  if (coordsEl) coordsEl.textContent = `(${bTile.cx}, ${bTile.cy})`;
}
