// Frame renderer: viewport culling, depth sorting, world/character/effect layers.

import { CHUNK_PX, CHUNK_SIZE, TILE_SIZE } from '../config/constants.js';
import { Faction, UnitRank, PropType } from '../config/enums.js';
import { SLASH, LANDMARK_TUNING, SAFEHOUSE_TUNING } from '../config/balance.js';
import {
  DEFAULT_SINGLE_BOSS_NAME,
  FACTION_META,
  defaultAiBossName,
  defaultHumanBossName,
  sanitizeBossName,
  skinColorFor,
} from '../config/organizations.js';
import { state, getLocalFaction, getLocalBoss, isLocalBossAlive } from '../core/state.js';
import { perf } from '../core/perf.js';
import { getPistolAim, getWeaponAccuracyInfo, getWeaponStats } from '../sim/combat.js';
import { factionMarkerColor, factionMarkerOutline } from './markerColor.js';
import {
  bloodParticles,
  bloodDecals,
  bulletTracers,
  slashArcs,
  muzzleFlashes,
  deadBodies,
  sparks,
  shellCasings,
} from './effects.js';
import { canvas, ctx } from './canvas.js';
import { drawBuilding, drawProp, drawStreetlightGlows, createAsphaltGrainTile, buildingOccludesUnit, drawStreetDetail, buildingWallHeight } from './world.js';
import { drawSemaphore, semaphorePhase } from './semaphore.js';
import { drawCharacter, drawCharacterBadge, drawDeadBody } from './characters.js';
import { drawCityBackdrop } from './backdrop.js';
import { drawCityEdge } from './cityEdge.js';
import { drawLandmarkFacade } from './landmarkFacade.js';
import { renderMinimap } from './minimap.js';
import { updateAndDrawRain, drawAmbientLight } from './weather.js';
import { isRaining } from '../core/weather.js';
import {
  drawFireGround,
  drawFireLight,
  drawFireOverlay,
  drawMolotovAim,
} from './fireFx.js';


/** Boss label format: title, name in angle brackets, then the full syndicate. */
export function formatBossLabel(title, name, syndicate) {
  return `${title} <${sanitizeBossName(name, 'Player')}> (${syndicate})`;
}

function netActive() {
  return Boolean(state.net && state.net.isActive());
}

function aliasForFaction(faction) {
  return netActive() ? state.net.getAliasForFaction(faction) : null;
}

/** Local player's display name: single-player input or the multiplayer seat name. */
function localPlayerName(faction) {
  if (!netActive()) {
    return sanitizeBossName(state.playerBossName, DEFAULT_SINGLE_BOSS_NAME);
  }
  const slotIdx = Math.max(0, state.activeFactions.indexOf(faction));
  return sanitizeBossName(aliasForFaction(faction), defaultHumanBossName(slotIdx));
}

/** Human alias when present, otherwise the 1-based AI seat name. */
function npcBossName(faction) {
  const alias = aliasForFaction(faction);
  if (alias) return sanitizeBossName(alias);
  let aiIndex = 0;
  for (const f of state.activeFactions) {
    const human = netActive()
      ? Boolean(aliasForFaction(f))
      : f === Faction.PLAYER && !state.spectatorMode;
    if (!human) aiIndex += 1;
    if (f === faction) break;
  }
  return defaultAiBossName(aiIndex || 1);
}

export function resizeCanvas() {
  const parent = canvas.parentElement;
  const rect = parent ? parent.getBoundingClientRect() : canvas.getBoundingClientRect();
  const w = Math.max(320, Math.floor(rect.width || window.innerWidth));
  const h = Math.max(240, Math.floor(rect.height || window.innerHeight - 52));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}
window.addEventListener('resize', resizeCanvas);

const renderables = [];
const ambientLamps = [];
const badgeDraws = [];
const unitOccluders = [];
const GROUND_PATCH_TILES = 7;
const GROUND_PATCH_PX = GROUND_PATCH_TILES * TILE_SIZE;
const GROUND_PATCH_BLEED = 8;
const MAX_GROUND_PATCHES = 48;
const groundPatches = new Map();
let grainTile = null;
let grainTileSeed = null;

function getGrainTile() {
  const seed = state.currentWorldSeed ?? 0;
  if (seed !== grainTileSeed) {
    grainTileSeed = seed;
    grainTile = createAsphaltGrainTile(seed);
  }
  return grainTile;
}

/**
 * Cache one 7x7-tile ground patch. The chunk ground used to be one
 * CHUNK_PX canvas per chunk (16 caches); patches keep the same detail with a
 * bounded ~41 MB worst case and are ready for the 21-tile chunk step.
 */
function getGroundPatch(chunk, px, py) {
  if (typeof document === 'undefined') return null;
  const seed = state.currentWorldSeed ?? 0;
  const key = `${seed}:${chunk.cx},${chunk.cy}:${px},${py}`;
  const cached = groundPatches.get(key);
  if (cached) {
    groundPatches.delete(key);
    groundPatches.set(key, cached);
    return cached;
  }
  const startLx = px * GROUND_PATCH_TILES;
  const startLy = py * GROUND_PATCH_TILES;
  const tilesX = Math.min(GROUND_PATCH_TILES, CHUNK_SIZE - startLx);
  const tilesY = Math.min(GROUND_PATCH_TILES, CHUNK_SIZE - startLy);
  if (tilesX <= 0 || tilesY <= 0) return null;
  // Sidewalk tiles paint 4 px above their row for the curb. A small bleed on
  // the top/left edge lets the next patch cover that overhang instead of
  // leaving a bright horizontal seam at the patch boundary.
  const bleedX = startLx > 0 ? GROUND_PATCH_BLEED : 0;
  const bleedY = startLy > 0 ? GROUND_PATCH_BLEED : 0;
  const patch = document.createElement('canvas');
  patch.width = tilesX * TILE_SIZE + bleedX;
  patch.height = tilesY * TILE_SIZE + bleedY;
  const g = patch.getContext('2d');
  if (!g) return null;
  const originX = -(startLx * TILE_SIZE - bleedX);
  const originY = -(startLy * TILE_SIZE - bleedY);
  chunk.drawGroundDirect(
    g,
    originX,
    originY,
    0,
    patch.width - 0.001,
    0,
    patch.height - 0.001,
    getGrainTile()
  );
  const entry = {
    canvas: patch,
    dx: startLx * TILE_SIZE - bleedX,
    dy: startLy * TILE_SIZE - bleedY,
  };
  groundPatches.set(key, entry);
  if (groundPatches.size > MAX_GROUND_PATCHES) {
    groundPatches.delete(groundPatches.keys().next().value);
  }
  return entry;
}

/** Ground-cache diagnostics for tests and the performance log. */
export function getGroundCacheStats() {
  let bytes = 0;
  for (const patch of groundPatches.values()) {
    bytes += patch.canvas.width * patch.canvas.height * 4;
  }
  return { patches: groundPatches.size, max: MAX_GROUND_PATCHES, bytes };
}

export function render(dt = 1 / 60) {
  perf.start('render');
  resizeCanvas();
  const viewW = canvas.width;
  const viewH = canvas.height;
  const camLeft = state.camera.x - viewW / 2;
  const camTop = state.camera.y - viewH / 2;
  const camRight = camLeft + viewW;
  const camBottom = camTop + viewH;

  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, viewW, viewH);

  ctx.save();
  ctx.translate(-camLeft, -camTop);

  // Decorative city outside the generated/playable chunks.
  drawCityBackdrop(ctx, camLeft, camTop, viewW, viewH);
  drawCityEdge(ctx, camLeft, camTop, viewW, viewH);

  const minCx = Math.floor(camLeft / CHUNK_PX) - 1;
  const maxCx = Math.floor(camRight / CHUNK_PX) + 1;
  const minCy = Math.floor(camTop / CHUNK_PX) - 1;
  const maxCy = Math.floor(camBottom / CHUNK_PX) + 1;

  renderables.length = 0;
  ambientLamps.length = 0;
  badgeDraws.length = 0;
  unitOccluders.length = 0;

  // 1. Ground tiles + Faction territory overlays & borders
  perf.start('renderWorld');
  for (let cy = minCy; cy <= maxCy; cy++) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      const chunk = state.world.getChunk(cx, cy);
      if (!chunk) continue;
      const ox = cx * CHUNK_PX;
      const oy = cy * CHUNK_PX;

      const localLeft = Math.max(0, camLeft - ox);
      const localRight = Math.min(CHUNK_PX, camRight - ox);
      const localTop = Math.max(0, camTop - oy);
      const localBottom = Math.min(CHUNK_PX, camBottom - oy);
      if (typeof document === 'undefined') {
        chunk.drawGroundDirect(ctx, ox, oy, camLeft, camRight, camTop, camBottom);
      } else if (localRight > localLeft && localBottom > localTop) {
        const minPx = Math.max(0, Math.floor(localLeft / GROUND_PATCH_PX));
        const maxPx = Math.min(
          Math.ceil(CHUNK_SIZE / GROUND_PATCH_TILES) - 1,
          Math.floor((localRight - 0.001) / GROUND_PATCH_PX)
        );
        const minPy = Math.max(0, Math.floor(localTop / GROUND_PATCH_PX));
        const maxPy = Math.min(
          Math.ceil(CHUNK_SIZE / GROUND_PATCH_TILES) - 1,
          Math.floor((localBottom - 0.001) / GROUND_PATCH_PX)
        );
        for (let py = minPy; py <= maxPy; py++) {
          for (let px = minPx; px <= maxPx; px++) {
            const patch = getGroundPatch(chunk, px, py);
            if (patch) {
              ctx.drawImage(patch.canvas, ox + patch.dx, oy + patch.dy);
            }
          }
        }
      }

      const meta = FACTION_META[chunk.faction] || FACTION_META[Faction.NEUTRAL];
      if (chunk.faction !== Faction.NEUTRAL) {
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = meta.tint;
        ctx.fillRect(ox, oy, CHUNK_PX, CHUNK_PX);
        ctx.restore();
      }

      for (let i = 0; i < chunk.buildingRenderList.length; i++) {
        const b = chunk.buildingRenderList[i];
        if (b.wx + TILE_SIZE >= camLeft && b.wx <= camRight && b.wy + TILE_SIZE >= camTop && b.wy - (buildingWallHeight(b.elev) + TILE_SIZE * 1.5) <= camBottom) {
          renderables.push(b);
        }
      }
      for (let i = 0; i < chunk.propRenderList.length; i++) {
        const p = chunk.propRenderList[i];
        // Cars span two tiles, so keep a wider margin on both axes when culling.
        if (p.wx + TILE_SIZE * 2 >= camLeft && p.wx - TILE_SIZE <= camRight && p.wy + TILE_SIZE * 2 >= camTop && p.wy - TILE_SIZE * 2 <= camBottom) {
          if (p.prop === PropType.STREETLIGHT) ambientLamps.push(p);
          renderables.push(p);
        }
      }
      const streetDetails = chunk.streetDetailList || [];
      for (let i = 0; i < streetDetails.length; i++) {
        const d = streetDetails[i];
        if (d.wx + TILE_SIZE >= camLeft && d.wx <= camRight && d.wy + TILE_SIZE >= camTop && d.wy - TILE_SIZE <= camBottom) {
          renderables.push(d);
        }
      }
      const semaphores = chunk.semaphoreList || [];
      for (let i = 0; i < semaphores.length; i++) {
        const s = semaphores[i];
        if (s.wx + TILE_SIZE * 2 >= camLeft && s.wx - TILE_SIZE <= camRight && s.wy + TILE_SIZE * 2 >= camTop && s.wy - TILE_SIZE * 2 <= camBottom) {
          renderables.push(s);
        }
      }
    }
  }

  // 1b. Warm lamp pools stay under buildings, props and units for ambient depth.
  drawStreetlightGlows(ambientLamps);
  perf.end('renderWorld');

  // 2. Ground blood decals & persistent dead bodies
  perf.start('renderBodies');
  for (let i = 0; i < bloodDecals.length; i++) {
    const d = bloodDecals[i];
    if (d.x < camLeft - 40 || d.x > camRight + 40 || d.y < camTop - 40 || d.y > camBottom + 40) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, d.life / 5.0);
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, d.rx, d.ry, d.rot, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (let i = 0; i < deadBodies.length; i++) {
    const b = deadBodies[i];
    if (b.x < camLeft - 50 || b.x > camRight + 50 || b.y < camTop - 50 || b.y > camBottom + 50) continue;
    drawDeadBody(b);
  }
  perf.end('renderBodies');

  // 2b. Burning ground under units and bodies.
  drawFireGround(ctx);

  // 3. Waypoint marker & weapon range ring for the local boss
  perf.start('renderMarkers');
  const localBoss = getLocalBoss();
  if (localBoss && isLocalBossAlive()) {
    const localWeapon = getWeaponStats(localBoss);
    if (localBoss.targetX !== null && localBoss.targetY !== null) {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(localBoss.targetX, localBoss.targetY, 10, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (localWeapon && state.mouse.inside) {
      const rect = canvas.getBoundingClientRect();
      const aimWx = state.camera.x - rect.width / 2 + state.mouse.screenX;
      const aimWy = state.camera.y - rect.height / 2 + state.mouse.screenY;
      const aim = getPistolAim(localBoss.x, localBoss.y, aimWx, aimWy);
      const aimDist = Math.hypot(aimWx - aim.muzzleX, aimWy - aim.muzzleY);
      const accInfo = getWeaponAccuracyInfo(aimDist, localWeapon);

      ctx.save();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.14)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(localBoss.x, localBoss.y, localWeapon.range, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Aim guide starts at the same muzzle and uses the same angle as the bullet.
      const guideLength = Math.min(aimDist, localWeapon.range);
      ctx.save();
      ctx.strokeStyle = accInfo.color;
      ctx.globalAlpha = 0.5;
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(aim.muzzleX, aim.muzzleY);
      ctx.lineTo(
        aim.muzzleX + Math.cos(aim.angle) * guideLength,
        aim.muzzleY + Math.sin(aim.angle) * guideLength
      );
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = accInfo.color;
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(aimWx, aimWy, 4, 0, Math.PI * 2);
      ctx.moveTo(aimWx - 9, aimWy);
      ctx.lineTo(aimWx - 3, aimWy);
      ctx.moveTo(aimWx + 3, aimWy);
      ctx.lineTo(aimWx + 9, aimWy);
      ctx.moveTo(aimWx, aimWy - 9);
      ctx.lineTo(aimWx, aimWy - 3);
      ctx.moveTo(aimWx, aimWy + 3);
      ctx.lineTo(aimWx, aimWy + 9);
      ctx.stroke();
      ctx.restore();

      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = accInfo.color;
      ctx.fillText(accInfo.label, aimWx + 12, aimWy - 10);
    }

    drawMolotovAim(ctx, localBoss);
  }
  perf.end('renderMarkers');

  // 4. Collect active characters into depth-sorted render list
  perf.start('renderCollect');
  if (state.player.alive) {
    renderables.push({ type: 'player', sortY: state.player.y });
    unitOccluders.push({ x: state.player.x, y: state.player.y });
  }
  for (let i = 0; i < state.npcs.length; i++) {
    const u = state.npcs[i];
    if (u.x < camLeft - 60 || u.x > camRight + 60 || u.y < camTop - 60 || u.y > camBottom + 60) continue;
    renderables.push({ type: 'npc', sortY: u.y, unit: u });
    // Any visible unit behind a footprint can cut its roof away.
    unitOccluders.push({ x: u.x, y: u.y });
  }
  perf.end('renderCollect');

  perf.start('renderSort');
  const occludingBuildings = new Set();
  const occludingFootprints = new Set();
  for (let i = 0; i < renderables.length; i++) {
    const item = renderables[i];
    if (item.type !== 'building') continue;
    for (let u = 0; u < unitOccluders.length; u++) {
      const unit = unitOccluders[u];
      if (buildingOccludesUnit(item, unit.x, unit.y)) {
        occludingBuildings.add(item);
        if (item.footprint) occludingFootprints.add(item.footprint);
        break;
      }
    }
  }
  renderables.sort((a, b) => a.sortY - b.sortY);
  perf.end('renderSort');

  perf.start('renderObjects');
  const semPhase = semaphorePhase();
  for (let i = 0; i < renderables.length; i++) {
    const item = renderables[i];
    if (item.type === 'building') {
      const cutaway = occludingBuildings.has(item)
        || Boolean(item.footprint && occludingFootprints.has(item.footprint));
      drawBuilding(item, cutaway);
      drawLandmarkFacade(item);
    } else if (item.type === 'prop') {
      drawProp(item);
    } else if (item.type === 'streetDetail') {
      drawStreetDetail(item);
    } else if (item.type === 'semaphore') {
      drawSemaphore(item, semPhase);
    } else if (item.type === 'player') {
      const localFaction = getLocalFaction();
      const pMeta = FACTION_META[localFaction];
      const config = {
        coatColor: pMeta.coat,
        accentColor: pMeta.accent,
        skinColor: skinColorFor(localFaction, state.player.id ?? 0),
        style: pMeta.style,
        label: formatBossLabel(pMeta.ranks.BOSS, localPlayerName(localFaction), pMeta.name),
        hp: state.player.hp,
        maxHp: state.player.maxHp,
        armor: state.player.armor,
        maxArmor: state.player.maxArmor,
        facing: state.player.facing,
        isBoss: true,
        isAttacking: state.player.slashAnimTimer > 0,
        slashProgress: state.player.slashAnimTimer > 0 ? 1 - state.player.slashAnimTimer / 0.18 : 0,
        slashArc: SLASH.humanBoss.arc,
        isShooting: state.player.muzzleFlashTimer > 0,
        hitFlash: state.player.hitFlashTimer > 0,
        isMoving: state.player.isMoving,
        walkPhase: state.player.walkPhase || 0,
        weapon: state.player.weapon,
      };
      drawCharacter(state.player.x, state.player.y, config);
      badgeDraws.push({ x: state.player.x, y: state.player.y, config });
    } else if (item.type === 'npc') {
      const u = item.unit;
      const meta = FACTION_META[u.faction] || FACTION_META[Faction.NEUTRAL];
      const isBoss = u.rank === UnitRank.BOSS;
      const isSpecialForce = u.rank === UnitRank.SPECIAL_FORCE;
      const slashProfile = isBoss
        ? SLASH.humanBoss
        : SLASH.aiMeleeByRank[u.rank] || SLASH.aiMelee;
      const rankName = meta.ranks[u.rank] || u.rank;
      const label = isBoss
        ? formatBossLabel(rankName, npcBossName(u.faction), meta.name)
        : u.tutorialLabel || rankName;

      const config = {
        coatColor: isSpecialForce ? '#000000' : meta.coat,
        accentColor: meta.accent,
        skinColor: skinColorFor(u.faction, u.id),
        style: meta.style,
        label,
        hp: u.hp,
        maxHp: u.maxHp,
        armor: u.armor,
        maxArmor: u.maxArmor,
        facing: u.facing,
        isBoss,
        isUnderboss: u.rank === UnitRank.UNDERBOSS,
        isCaptain: u.rank === UnitRank.CAPTAIN,
        isCop: u.rank === UnitRank.COP,
        isSpecialForce,
        isAttacking: u.slashAnimTimer > 0,
        slashProgress: u.slashAnimTimer > 0 ? 1 - u.slashAnimTimer / 0.18 : 0,
        slashArc: slashProfile.arc,
        isShooting: u.muzzleFlashTimer > 0,
        hitFlash: u.hitFlashTimer > 0,
        isMoving: u.isMoving,
        walkPhase: u.walkPhase || 0,
        weapon: u.weapon,
      };
      drawCharacter(u.x, u.y, config);
      badgeDraws.push({ x: u.x, y: u.y, config });
    }
  }
  perf.end('renderObjects');

  // Fire flames, bottles in flight, embers and smoke above the characters.
  drawFireOverlay(ctx);

  // Tutorial target marker: one moving ring/diamond in world space.
  const tutorialMarker = state.tutorial?.active ? state.tutorial.marker : null;
  if (tutorialMarker) {
    const pulse = Math.sin((state.tutorial.elapsed || 0) * 4.2);
    const radius = tutorialMarker.radius + pulse * 4;
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.92)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([7, 5]);
    ctx.lineDashOffset = -(state.tutorial.elapsed || 0) * 18;
    ctx.beginPath();
    ctx.arc(tutorialMarker.x, tutorialMarker.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(251, 191, 36, 0.9)';
    ctx.beginPath();
    ctx.moveTo(tutorialMarker.x, tutorialMarker.y - 6);
    ctx.lineTo(tutorialMarker.x + 6, tutorialMarker.y);
    ctx.lineTo(tutorialMarker.x, tutorialMarker.y + 6);
    ctx.lineTo(tutorialMarker.x - 6, tutorialMarker.y);
    ctx.closePath();
    ctx.fill();
    ctx.font = '800 10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(9, 9, 11, 0.85)';
    ctx.fillText(tutorialMarker.label, tutorialMarker.x + 1, tutorialMarker.y - radius - 7);
    ctx.fillStyle = '#fde68a';
    ctx.fillText(tutorialMarker.label, tutorialMarker.x, tutorialMarker.y - radius - 8);
    ctx.restore();
  }

  // 4b. Turf income labels (visible overlay, drawn above buildings/characters).
  perf.start('renderLabels');
  ctx.save();
  ctx.font = 'bold 10px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let cy = minCy; cy <= maxCy; cy++) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      const chunk = state.world.getChunk(cx, cy);
      if (!chunk) continue;
      const meta = FACTION_META[chunk.faction] || FACTION_META[Faction.NEUTRAL];
      const landmark = chunk.landmark ? LANDMARK_TUNING[chunk.landmark] : null;
      const label = chunk.incomeLabel;
      const safehouseSuffix = chunk.safehouse
        ? ` · ${SAFEHOUSE_TUNING.label}${chunk.safehouse.status === 'building' ? ' (building)' : ''}`
        : '';
      const factionSuffix =
        chunk.faction === Faction.NEUTRAL ? '' : ` (${meta.name})`;
      const centerX = cx * CHUNK_PX + CHUNK_PX / 2;
      const labelY = cy * CHUNK_PX + CHUNK_PX / 2;
      const pillH = 16;

      // Capture progress is anchored to the turf centre, above the income label.
      if (chunk.captureProgress > 0 && chunk.capturingFaction) {
        const capMeta =
          FACTION_META[chunk.capturingFaction] || FACTION_META[Faction.NEUTRAL];
        const barW = 88;
        const barH = 7;
        const bx = centerX - barW / 2;
        const by = labelY - 30;
        ctx.fillStyle = 'rgba(9, 9, 11, 0.85)';
        ctx.fillRect(bx, by, barW, barH);
        ctx.fillStyle = capMeta.badge;
        ctx.fillRect(bx + 1, by + 1, (barW - 2) * Math.min(1, chunk.captureProgress), barH - 2);
      }

      ctx.font = 'bold 10px Inter, sans-serif';
      ctx.textAlign = 'center';
      if (!landmark) {
        const baseLabel = `${label}${safehouseSuffix}`;
        const gap = 4;
        const baseWidth = ctx.measureText(baseLabel).width;
        ctx.font = 'bold 9px Inter, sans-serif';
        const factionWidth = factionSuffix ? ctx.measureText(factionSuffix).width : 0;
        const contentW = baseWidth + (factionSuffix ? gap + factionWidth : 0);
        const pillW = contentW + 12;
        const left = centerX - pillW / 2;
        ctx.beginPath();
        ctx.roundRect(left, labelY - pillH / 2, pillW, pillH, 5);
        ctx.fillStyle = 'rgba(9, 9, 11, 0.82)';
        ctx.fill();
        ctx.strokeStyle = chunk.safehouse
          ? 'rgba(248, 250, 252, 0.75)'
          : 'rgba(251, 191, 36, 0.34)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.font = 'bold 10px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillStyle = chunk.faction === Faction.NEUTRAL ? '#d4d4d8' : meta.accent;
        ctx.fillText(baseLabel, left + 6, labelY);
        if (factionSuffix) {
          ctx.font = 'bold 9px Inter, sans-serif';
          ctx.fillStyle = chunk.faction === Faction.NEUTRAL ? '#d4d4d8' : meta.accent;
          ctx.fillText(factionSuffix, left + 6 + baseWidth + gap, labelY + 0.5);
        }
        ctx.textAlign = 'center';
      } else {
        const mapLabel = landmark.mapLabel || landmark.label;
        const gap = 6;
        ctx.font = 'bold 9px Inter, sans-serif';
        const mapLabelW = ctx.measureText(mapLabel).width;
        const suffixW = safehouseSuffix ? ctx.measureText(safehouseSuffix).width : 0;
        const factionW = factionSuffix ? ctx.measureText(factionSuffix).width : 0;
        ctx.font = 'bold 10px Inter, sans-serif';
        const incomeW = ctx.measureText(label).width;
        const pillW =
          mapLabelW +
          gap +
          incomeW +
          (safehouseSuffix ? gap + suffixW : 0) +
          (factionSuffix ? gap + factionW : 0) +
          12;
        const left = centerX - pillW / 2;
        const markerColor = factionMarkerColor(chunk.faction);
        const markerOutline = factionMarkerOutline(chunk.faction);
        const borderColor = chunk.safehouse
          ? 'rgba(248, 250, 252, 0.85)'
          : chunk.faction === Faction.NEUTRAL
            ? 'rgba(244, 244, 245, 0.38)'
            : markerColor;

        ctx.beginPath();
        ctx.roundRect(left, labelY - pillH / 2, pillW, pillH, 5);
        ctx.fillStyle = 'rgba(9, 9, 11, 0.9)';
        ctx.fill();
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = chunk.safehouse ? 1.4 : 1;
        ctx.stroke();

        ctx.font = 'bold 9px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = markerOutline;
        ctx.lineWidth = 2.2;
        ctx.strokeText(mapLabel, left + 6, labelY + 0.5);
        ctx.fillStyle = markerColor;
        ctx.fillText(mapLabel, left + 6, labelY + 0.5);

        ctx.font = 'bold 10px Inter, sans-serif';
        ctx.fillStyle = chunk.faction === Faction.NEUTRAL ? '#d4d4d8' : meta.accent;
        const incomeX = left + 6 + mapLabelW + gap;
        ctx.fillText(label, incomeX, labelY);
        if (safehouseSuffix) {
          ctx.font = 'bold 9px Inter, sans-serif';
          ctx.fillStyle = SAFEHOUSE_TUNING.color;
          ctx.fillText(safehouseSuffix, incomeX + incomeW + gap, labelY + 0.5);
        }
        if (factionSuffix) {
          const factionX =
            incomeX + incomeW + gap + (safehouseSuffix ? suffixW + gap : 0);
          ctx.font = 'bold 9px Inter, sans-serif';
          ctx.fillStyle = chunk.faction === Faction.NEUTRAL ? '#d4d4d8' : meta.accent;
          ctx.fillText(factionSuffix, factionX, labelY + 0.5);
        }
        ctx.textAlign = 'center';
      }
    }
  }
  ctx.restore();
  perf.end('renderLabels');

  // 5. Subtle residual slash arcs, muzzle blasts, tracers, blood droplets & floating texts
  perf.start('renderEffects');
  for (let i = 0; i < slashArcs.length; i++) {
    const s = slashArcs[i];
    const t = Math.max(0, s.life / s.maxLife);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.facing);
    ctx.globalAlpha = t * 0.45;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 20, -s.halfArc, s.halfArc);
    ctx.stroke();

    ctx.globalAlpha = t * 0.55;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(0, 0, 22, -s.halfArc * 0.8, s.halfArc * 0.8);
    ctx.stroke();
    ctx.restore();
  }

  for (let i = 0; i < muzzleFlashes.length; i++) {
    const m = muzzleFlashes[i];
    const t = Math.max(0, m.life / m.maxLife);
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.facing);
    ctx.globalAlpha = t * 0.85;
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(14 * t, -4 * t);
    ctx.lineTo(18 * t, 0);
    ctx.lineTo(14 * t, 4 * t);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  for (let i = 0; i < bulletTracers.length; i++) {
    const tr = bulletTracers[i];
    const alpha = Math.max(0, tr.life / tr.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.strokeStyle = tr.color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(tr.x1, tr.y1);
    ctx.lineTo(tr.x2, tr.y2);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(tr.x1, tr.y1);
    ctx.lineTo(tr.x2, tr.y2);
    ctx.stroke();
    ctx.restore();
  }

  for (let i = 0; i < bloodParticles.length; i++) {
    const p = bloodParticles[i];
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y - p.z * 0.45, p.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < sparks.length; i++) {
    const s = sparks[i];
    ctx.fillStyle = '#fde047';
    ctx.fillRect(s.x - 1.5, s.y - 1.5, 3, 3);
  }

  for (let i = 0; i < shellCasings.length; i++) {
    const casing = shellCasings[i];
    ctx.save();
    ctx.translate(casing.x, casing.y - casing.z * 0.45);
    ctx.rotate(casing.rot);
    ctx.fillStyle = '#d4a017';
    ctx.fillRect(-1.6, -0.8, 3.2, 1.6);
    ctx.restore();
  }

  for (let i = 0; i < state.floatingTexts.length; i++) {
    const ft = state.floatingTexts[i];
    ctx.save();
    ctx.globalAlpha = Math.min(1, ft.life * 1.4);
    ctx.font = 'bold 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(9, 9, 11, 0.88)';
    ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
    ctx.restore();
  }
  perf.end('renderEffects');

  ctx.restore();
  perf.start('renderAtmosphere');
  const atmosphereHour = (state.gameHour || 0) + (state.tickTimer || 0) / (state.tickDuration || 15);
  drawAmbientLight(ctx, viewW, viewH, atmosphereHour);
  updateAndDrawRain(ctx, viewW, viewH, dt, isRaining(state.weather));
  drawFireLight(ctx, camLeft, camTop);
  perf.end('renderAtmosphere');

  // Unit badges are a deliberate HUD-like overlay: above buildings, labels and weather.
  perf.start('renderBadges');
  ctx.save();
  ctx.translate(-camLeft, -camTop);
  for (let i = 0; i < badgeDraws.length; i++) {
    const badge = badgeDraws[i];
    drawCharacterBadge(badge.x, badge.y, badge.config);
  }
  ctx.restore();
  perf.end('renderBadges');

  perf.start('renderMinimap');
  renderMinimap(dt);
  perf.end('renderMinimap');
  perf.end('render');
}
