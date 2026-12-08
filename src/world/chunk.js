// District blocks: seeded 21x21 urban layouts with buildings, props and render lists.

import { CHUNK_SIZE, TILE_SIZE, CHUNK_PX, DEFAULT_GRID_SIZE } from '../config/constants.js';
import { TileType, PropType, Faction, LandmarkType } from '../config/enums.js';
import { INCOME_TIERS, LANDMARK_TUNING } from '../config/balance.js';
import { ALL_FACTION_SLOTS } from '../config/organizations.js';
import { hashChunkSeed, createMulberry32 } from '../core/rng.js';
import { getCarFootprint } from './geometry.js';

const CAR_PALETTE = [
  '#0b0f14', '#1f2937', '#4b5563', '#9ca3af', '#e5e7eb', '#b91c1c',
  '#7f1d1d', '#1d4ed8', '#1e3a8a', '#166534', '#0f766e', '#b45309',
];
const CAR_SPAN_TILES = 2;
export const ASPHALT_COLOR = '#111318';

function streetHash(seed, gx, gy, salt = 0) {
  let h = (seed
    ^ Math.imul(gx + 512, 374761393)
    ^ Math.imul(gy + 512, 668265263)
    ^ Math.imul(salt + 1, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}


export class DistrictChunk {
  constructor(cx, cy, generation = {}, forcedFaction = null) {
    this.cx = cx;
    this.cy = cy;
    this.generation = {
      seed: generation.seed ?? null,
      gridSize: generation.gridSize ?? DEFAULT_GRID_SIZE,
      incomeTier: generation.incomeTier ?? 'HIGH',
      activeFactions: generation.activeFactions ?? ALL_FACTION_SLOTS,
    };
    this.key = `${cx},${cy}`;

    this.ground = Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill(TileType.ASPHALT));
    this.elevation = Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill(0));
    this.buildingStyle = Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill(0));
    this.groundMaterial = Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill(null));
    this.props = Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill(PropType.NONE));
    this.propRects = Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill(null));
    this.propColors = Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill('#18181b'));
    this.propVertical = Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill(false));
    this.propCurbSide = Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill('N'));
    this.solidMask = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
    this.faction = forcedFaction || this.determineInitialFaction(cx, cy);
    this.captureProgress = 0;
    this.capturingFaction = null;
    this.buildingRenderList = [];
    this.propRenderList = [];
    this.footprints = [];
    this.footprintByTile = new Map();

    const chunkSeed = this.generation.seed !== null ? hashChunkSeed(this.generation.seed, cx, cy) : null;
    const rng = chunkSeed !== null ? createMulberry32(chunkSeed) : Math.random;
    const tier = INCOME_TIERS[this.generation.incomeTier] || INCOME_TIERS.HIGH;
    // Rent gradient: a block near the map center is worth more than one on the
    // fringe, with a small seeded roll so equal-distance blocks still differ.
    const size = Math.max(1, Number(this.generation.gridSize) || DEFAULT_GRID_SIZE);
    const centerBias =
      1 -
      Math.min(
        1,
        Math.hypot((cx + 0.5) / size - 0.5, (cy + 0.5) / size - 0.5) / Math.SQRT1_2
      );
    const roll = 0.65 * centerBias + 0.35 * rng();
    this.income = Math.min(
      tier.max,
      tier.min + Math.floor(roll * (tier.max - tier.min + 1))
    );
    this.incomeLabel = `$${this.income.toLocaleString()}/hr`;
    this.baseIncome = this.income;
    this.landmark = null;
    this.safehouse = null;
    this.generateUrbanBlock(rng);

    this.buildSolidMask();
    this.buildPropRects();
    this.buildBuildingFootprints();
    this.buildStaticRenderLists();
    this.buildStreetDetailList();
    this.buildSemaphoreList();
  }

  /** Assign a landmark after worldgen and apply its income multiplier and floors. */
  setLandmark(type) {
    const tuning = LANDMARK_TUNING[type];
    if (!tuning) return false;
    this.landmark = type;
    this.income = Math.round(this.baseIncome * (tuning.incomeMultiplier || 1));
    this.incomeLabel = `$${this.income.toLocaleString()}/hr`;
    const footprint = this.landmarkFootprint();
    if (footprint) {
      const floorRoll =
        streetHash(
          Number(this.generation.seed ?? 1) >>> 0,
          this.cx * CHUNK_SIZE + footprint.minX,
          this.cy * CHUNK_SIZE + footprint.minY,
          171
        ) % 5;
      const floors =
        type === LandmarkType.BANK || type === LandmarkType.CASINO
          ? 4 + floorRoll
          : 3 + (floorRoll % 4);
      this.setFootprintFloors(footprint, floors);
    }
    return true;
  }

  /** Largest footprint with a south face; landmarks always use this anchor. */
  landmarkFootprint() {
    let best = null;
    for (const footprint of this.footprints) {
      if (!footprint.doorTile) continue;
      if (!best || footprint.area > best.area) best = footprint;
    }
    return best;
  }

  /** Apply a storey count to every tile of one footprint and drop cached sprites. */
  setFootprintFloors(footprint, floors) {
    if (!footprint) return;
    footprint.floors = floors;
    for (const { x, y } of footprint.tiles) {
      this.elevation[y][x] = floors;
    }
    for (const item of this.buildingRenderList) {
      if (item.footprint !== footprint) continue;
      item.elev = floors;
      item.sprite = null;
      item.cutawaySprite = null;
    }
  }

  /**
   * Group connected building tiles into footprints so a multi-tile building
   * reads as one mass: one height, one style, one entrance and one roof plane.
   * The footprint seed also assigns the remaining floors: 2 floors are rare,
   * 3-6 dominate and only large footprints reach 7.
   */
  buildBuildingFootprints() {
    this.footprints.length = 0;
    this.footprintByTile.clear();
    const seed = Number(this.generation.seed ?? 1) >>> 0;
    const seen = new Set();
    const isBuilding = (x, y) => (
      x >= 0 && y >= 0 && x < CHUNK_SIZE && y < CHUNK_SIZE
      && this.ground[y][x] === TileType.BUILDING
    );

    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        if (this.ground[ly][lx] !== TileType.BUILDING) continue;
        const startKey = `${lx},${ly}`;
        if (seen.has(startKey)) continue;

        const stack = [[lx, ly]];
        const tiles = [];
        let minX = lx;
        let maxX = lx;
        let minY = ly;
        let maxY = ly;
        while (stack.length > 0) {
          const [x, y] = stack.pop();
          const key = `${x},${y}`;
          if (seen.has(key) || !isBuilding(x, y)) continue;
          seen.add(key);
          tiles.push({ x, y });
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
        }

        const area = tiles.length;
        const centerGx = this.cx * CHUNK_SIZE + Math.floor((minX + maxX) / 2);
        const centerGy = this.cy * CHUNK_SIZE + Math.floor((minY + maxY) / 2);
        const floorRoll = streetHash(seed, centerGx, centerGy, 71) % 100;
        let floors =
          floorRoll < 5 ? 2
            : floorRoll < 30 ? 3
              : floorRoll < 60 ? 4
                : floorRoll < 80 ? 5
                  : floorRoll < 94 ? 6
                    : 7;
        const cap = area <= 12 ? 4 : area <= 24 ? 6 : 7;
        if (floors > cap) floors = cap;

        const styleCounts = [0, 0, 0, 0];
        for (const { x, y } of tiles) {
          const style = this.buildingStyle[y][x];
          if (style >= 0 && style < styleCounts.length) styleCounts[style]++;
        }
        const style = styleCounts.indexOf(Math.max(...styleCounts));

        const southFace = tiles.filter(
          ({ x, y }) => y + 1 >= CHUNK_SIZE || this.ground[y + 1][x] !== TileType.BUILDING
        );
        const blockCenter = (minX + maxX + 1) / 2;
        const chunkCenter = CHUNK_SIZE / 2;
        southFace.sort(
          (a, b) =>
            Math.abs(a.x + 0.5 - blockCenter) - Math.abs(b.x + 0.5 - blockCenter)
            || Math.abs(a.x + 0.5 - chunkCenter) - Math.abs(b.x + 0.5 - chunkCenter)
            || a.x - b.x
        );

        const footprint = {
          minX,
          maxX,
          minY,
          maxY,
          tiles,
          area,
          floors,
          style,
          doorTile: southFace[0] || null,
          southFace,
        };
        for (const { x, y } of tiles) {
          this.elevation[y][x] = floors;
          this.buildingStyle[y][x] = style;
          this.footprintByTile.set(`${x},${y}`, footprint);
        }
        this.footprints.push(footprint);
      }
    }
  }

  buildStaticRenderLists() {
    const chunkOriginX = this.cx * CHUNK_PX;
    const chunkOriginY = this.cy * CHUNK_PX;
    this.buildingRenderList.length = 0;
    this.propRenderList.length = 0;

    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const tile = this.ground[ly][lx];
        const wx = chunkOriginX + lx * TILE_SIZE;
        const wy = chunkOriginY + ly * TILE_SIZE;

        if (tile === TileType.BUILDING) {
          const footprint = this.footprintByTile.get(`${lx},${ly}`) || null;
          this.buildingRenderList.push({
            type: 'building',
            sortY: wy + TILE_SIZE,
            wx,
            wy,
            seed: this.generation.seed ?? 0,
            elev: this.elevation[ly][lx],
            style: this.buildingStyle[ly][lx],
            footprint,
            isDoorTile: Boolean(
              footprint && footprint.doorTile
              && footprint.doorTile.x === lx && footprint.doorTile.y === ly
            ),
            hasNorthBuilding: ly - 1 >= 0 && this.ground[ly - 1][lx] === TileType.BUILDING,
            hasSouthBuilding: ly + 1 < CHUNK_SIZE && this.ground[ly + 1][lx] === TileType.BUILDING,
            hasEastBuilding: lx + 1 < CHUNK_SIZE && this.ground[ly][lx + 1] === TileType.BUILDING,
            hasWestBuilding: lx - 1 >= 0 && this.ground[ly][lx - 1] === TileType.BUILDING,
          });
        }

        const prop = this.props[ly][lx];
        if (prop !== PropType.NONE) {
          let propSortY = wy + TILE_SIZE * 0.72;
          if (prop === PropType.CAR) {
            const carRect = getCarFootprint(
              wx,
              wy,
              this.propVertical[ly][lx],
              this.propCurbSide[ly][lx],
              CAR_SPAN_TILES
            );
            propSortY = carRect.y + carRect.h;
          } else if (prop === PropType.STREETLIGHT || prop === PropType.TREE) {
            propSortY = wy + TILE_SIZE * 0.6;
          } else if (prop === PropType.DUMPSTER) {
            propSortY = wy + TILE_SIZE * 0.72;
          }
          this.propRenderList.push({
            type: 'prop',
            sortY: propSortY,
            wx,
            wy,
            prop,
            color: this.propColors[ly][lx],
            vertical: this.propVertical[ly][lx],
            curbSide: this.propCurbSide[ly][lx],
            span: prop === PropType.CAR ? CAR_SPAN_TILES : 1,
          });
        }
      }
    }
  }

  buildSolidMask() {
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const idx = ly * CHUNK_SIZE + lx;
        const g = this.ground[ly][lx];
        const p = this.props[ly][lx];
        this.solidMask[idx] = g === TileType.BUILDING || p === PropType.CAR ? 1 : 0;
      }
    }
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        if (this.props[ly][lx] !== PropType.CAR) continue;
        // A parked car spans its two-tile bay, so both tiles are non-navigable.
        const idx = ly * CHUNK_SIZE + lx;
        if (this.propVertical[ly][lx]) {
          if (ly + 1 < CHUNK_SIZE) this.solidMask[idx + CHUNK_SIZE] = 1;
        } else if (lx + 1 < CHUNK_SIZE) {
          this.solidMask[idx + 1] = 1;
        }
      }
    }
  }

  /** Cache the static car footprints used by CityMap.canMoveTo. */
  buildPropRects() {
    const originX = this.cx * CHUNK_PX;
    const originY = this.cy * CHUNK_PX;
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        if (this.props[ly][lx] !== PropType.CAR) continue;
        const wx = originX + lx * TILE_SIZE;
        const wy = originY + ly * TILE_SIZE;
        this.propRects[ly][lx] = getCarFootprint(
          wx,
          wy,
          this.propVertical[ly][lx],
          this.propCurbSide[ly][lx],
          CAR_SPAN_TILES
        );
      }
    }
  }

  determineInitialFaction(cx, cy) {
    const last = this.generation.gridSize - 1;
    if (cx === 0 && cy === 0 && this.generation.activeFactions.includes(Faction.PLAYER)) return Faction.PLAYER;
    if (cx === last && cy === 0 && this.generation.activeFactions.includes(Faction.RIVAL_1)) return Faction.RIVAL_1;
    if (cx === 0 && cy === last && this.generation.activeFactions.includes(Faction.RIVAL_2)) return Faction.RIVAL_2;
    if (cx === last && cy === last && this.generation.activeFactions.includes(Faction.RIVAL_3)) return Faction.RIVAL_3;
    return Faction.NEUTRAL;
  }

  drawGroundDirect(targetCtx, originX, originY, viewLeft, viewRight, viewTop, viewBottom, grainTile = null) {
    const seed = Number(this.generation.seed ?? 1) >>> 0;
    const grainPattern = grainTile && targetCtx.createPattern
      ? targetCtx.createPattern(grainTile, 'repeat')
      : null;
    const minLx = Math.max(0, Math.floor((viewLeft - originX) / TILE_SIZE));
    const maxLx = Math.min(CHUNK_SIZE - 1, Math.floor((viewRight - originX) / TILE_SIZE));
    const minLy = Math.max(0, Math.floor((viewTop - originY) / TILE_SIZE));
    const maxLy = Math.min(CHUNK_SIZE - 1, Math.floor((viewBottom - originY) / TILE_SIZE));
    if (minLx > maxLx || minLy > maxLy) return;

    for (let ly = minLy; ly <= maxLy; ly++) {
      for (let lx = minLx; lx <= maxLx; lx++) {
        const tile = this.ground[ly][lx];
        const wx = originX + lx * TILE_SIZE;
        const wy = originY + ly * TILE_SIZE;

        if (tile === TileType.ASPHALT) {
          targetCtx.fillStyle = ASPHALT_COLOR;
          targetCtx.fillRect(wx, wy, TILE_SIZE, TILE_SIZE);
          if (grainPattern) {
            targetCtx.fillStyle = grainPattern;
            targetCtx.fillRect(wx, wy, TILE_SIZE, TILE_SIZE);
          }

          if ((ly === 0 || ly === CHUNK_SIZE - 1) && lx > 1 && lx < CHUNK_SIZE - 2 && lx % 2 === 0) {
            targetCtx.fillStyle = '#ca8a04';
            targetCtx.fillRect(wx + 10, wy + TILE_SIZE / 2 - 1.5, 22, 3);
          }
          if ((lx === 0 || lx === CHUNK_SIZE - 1) && ly > 1 && ly < CHUNK_SIZE - 2 && ly % 2 === 0) {
            targetCtx.fillStyle = '#ca8a04';
            targetCtx.fillRect(wx + TILE_SIZE / 2 - 1.5, wy + 10, 3, 22);
          }

          if ((lx === 0 || lx === CHUNK_SIZE - 1) && (ly === 1 || ly === CHUNK_SIZE - 2)) {
            targetCtx.fillStyle = 'rgba(244, 244, 245, 0.32)';
            for (let s = 4; s < TILE_SIZE - 4; s += 8) {
              targetCtx.fillRect(wx + s, wy + 4, 4, TILE_SIZE - 8);
            }
          }
          if ((ly === 0 || ly === CHUNK_SIZE - 1) && (lx === 1 || lx === CHUNK_SIZE - 2)) {
            targetCtx.fillStyle = 'rgba(244, 244, 245, 0.32)';
            for (let s = 4; s < TILE_SIZE - 4; s += 8) {
              targetCtx.fillRect(wx + 4, wy + s, TILE_SIZE - 8, 4);
            }
          }

          if (this.props[ly][lx] === PropType.CAR) {
            const side = this.propCurbSide[ly][lx];
            const rect = getCarFootprint(
              wx,
              wy,
              this.propVertical[ly][lx],
              side,
              CAR_SPAN_TILES
            );
            targetCtx.fillStyle = 'rgba(9, 9, 11, 0.45)';
            targetCtx.fillRect(rect.x + 2, rect.y + 3, rect.w, rect.h);
          }
        } else {
          const material =
            (this.groundMaterial && this.groundMaterial[ly][lx]) ||
            (tile === TileType.PLAZA
              ? 'pavers'
              : tile === TileType.ALLEY
                ? 'alley'
                : 'concrete');
          if (material === 'grass' || material === 'dirt' || material === 'sand') {
            this.paintFlatGround(targetCtx, material, wx, wy, lx, ly, seed);
          } else {
            const curbLift = 4;
            targetCtx.fillStyle = '#3f3f46';
            targetCtx.fillRect(wx, wy + TILE_SIZE - curbLift, TILE_SIZE, curbLift);

            if (tile === TileType.SIDEWALK || tile === TileType.BUILDING) {
              targetCtx.fillStyle = '#64748b';
            } else if (tile === TileType.PLAZA) {
              targetCtx.fillStyle = '#78716c';
            } else {
              targetCtx.fillStyle = '#27272a';
            }
            targetCtx.fillRect(wx, wy - curbLift, TILE_SIZE, TILE_SIZE);
            if (tile !== TileType.BUILDING) {
              this.paintPavedGround(
                targetCtx,
                material,
                wx,
                wy - curbLift,
                lx,
                ly,
                seed
              );
            }
          }
        }
      }
    }
    this.drawParkingLots(targetCtx, originX, originY, minLx, maxLx, minLy, maxLy);
    this.drawParkingBays(targetCtx, originX, originY, minLx, maxLx, minLy, maxLy);
    this.drawStreetMarkings(targetCtx, originX, originY, minLx, maxLx, minLy, maxLy);
  }

  /** Flat natural ground: grass, dirt or sand with subtle per-tile noise. */
  paintFlatGround(targetCtx, material, wx, wy, lx, ly, seed) {
    const hash = streetHash(
      seed,
      this.cx * CHUNK_SIZE + lx,
      this.cy * CHUNK_SIZE + ly,
      400
    );
    targetCtx.fillStyle =
      material === 'grass' ? '#3f5a3a' : material === 'sand' ? '#b59a6a' : '#8a7356';
    targetCtx.fillRect(wx, wy, TILE_SIZE, TILE_SIZE);

    if (material === 'grass') {
      for (let i = 0; i < 8; i++) {
        const h = (hash >>> (i * 3)) & 0xffff;
        const x = wx + 3 + (h % (TILE_SIZE - 6));
        const y = wy + 3 + ((h >>> 8) % (TILE_SIZE - 6));
        targetCtx.fillStyle =
          i % 3 === 0 ? 'rgba(47, 74, 44, 0.5)' : 'rgba(96, 130, 80, 0.45)';
        targetCtx.fillRect(x, y, 1, 2 + (i % 2));
      }
      for (let i = 0; i < 3; i++) {
        const x = wx + 8 + ((hash >>> (i * 5)) % (TILE_SIZE - 16));
        const y = wy + 10 + ((hash >>> (i * 7)) % (TILE_SIZE - 20));
        targetCtx.fillStyle = 'rgba(110, 145, 90, 0.4)';
        targetCtx.fillRect(x, y, 1, 3);
      }
      return;
    }

    const dark = material === 'sand' ? 'rgba(235, 220, 180, 0.5)' : 'rgba(60, 45, 30, 0.45)';
    const light = material === 'sand' ? 'rgba(255, 245, 210, 0.35)' : 'rgba(190, 160, 120, 0.35)';
    for (let i = 0; i < 12; i++) {
      const h = (hash >>> (i * 3)) & 0xffff;
      const x = wx + 2 + (h % (TILE_SIZE - 4));
      const y = wy + 2 + ((h >>> 8) % (TILE_SIZE - 4));
      targetCtx.fillStyle = i % 3 === 0 ? light : dark;
      targetCtx.fillRect(x, y, i % 4 === 0 ? 2 : 1, 1);
    }
  }

  /** Paved ground: concrete slab joints, brick/cobble pavers or stained alley. */
  paintPavedGround(targetCtx, material, wx, wy, lx, ly, seed) {
    const hash = streetHash(
      seed,
      this.cx * CHUNK_SIZE + lx,
      this.cy * CHUNK_SIZE + ly,
      410
    );
    if (material === 'pavers') {
      targetCtx.fillStyle = '#5f5a55';
      targetCtx.fillRect(wx + 1, wy + 1, TILE_SIZE - 2, TILE_SIZE - 2);
      const rowH = 11;
      let row = 0;
      for (let y = 0; y < TILE_SIZE - 1; y += rowH, row++) {
        const offset = row % 2 ? 10 : 0;
        for (let col = -10; col < TILE_SIZE; col += 20) {
          const bx = col + offset;
          const x0 = Math.max(1, bx + 1);
          const x1 = Math.min(TILE_SIZE - 2, bx + 19);
          if (x1 <= x0) continue;
          targetCtx.fillStyle =
            (row + Math.floor((col + 30) / 20)) % 2 === 0 ? '#7c746b' : '#857d74';
          targetCtx.fillRect(wx + x0, wy + y + 1, x1 - x0, rowH - 2);
        }
      }
      targetCtx.fillStyle = 'rgba(15, 23, 42, 0.05)';
      targetCtx.fillRect(wx + 4 + (hash % 40), wy + 4 + ((hash >>> 8) % 40), 12, 3);
      return;
    }
    if (material === 'alley') {
      targetCtx.fillStyle = 'rgba(255, 255, 255, 0.035)';
      for (let i = 0; i < 5; i++) {
        const x = wx + 4 + ((hash >>> (i * 5)) % (TILE_SIZE - 12));
        const y = wy + 4 + ((hash >>> (i * 7 + 3)) % (TILE_SIZE - 12));
        targetCtx.fillRect(x, y, 2, 1);
      }
      targetCtx.fillStyle = 'rgba(0, 0, 0, 0.18)';
      targetCtx.fillRect(wx + 4 + (hash % 34), wy + 8 + ((hash >>> 8) % 34), 18, 6);
      return;
    }

    targetCtx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    targetCtx.fillRect(wx, wy + TILE_SIZE - 1, TILE_SIZE, 1);
    targetCtx.fillRect(wx + TILE_SIZE - 1, wy, 1, TILE_SIZE);
    targetCtx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    for (let i = 0; i < 4; i++) {
      const x = wx + 3 + ((hash >>> (i * 5)) % (TILE_SIZE - 10));
      const y = wy + 3 + ((hash >>> (i * 7 + 4)) % (TILE_SIZE - 10));
      targetCtx.fillRect(x, y, 1 + (i % 2) * 2, 1);
    }
    targetCtx.fillStyle = 'rgba(15, 23, 42, 0.05)';
    targetCtx.fillRect(wx + 6 + (hash % 30), wy + 10 + ((hash >>> 8) % 30), 10, 2);
  }

  /** Painted stalls for open parking lots, with dividers every two tiles. */
  drawParkingLots(targetCtx, originX, originY, minLx, maxLx, minLy, maxLy) {
    if (!this.parkingLots || this.parkingLots.length === 0) return;
    targetCtx.strokeStyle = 'rgba(244, 244, 245, 0.28)';
    targetCtx.lineWidth = 1.5;
    for (const lot of this.parkingLots) {
      if (lot.x1 < minLx || lot.x0 > maxLx || lot.y1 < minLy || lot.y0 > maxLy) continue;
      const wx = originX + lot.x0 * TILE_SIZE;
      const wy = originY + lot.y0 * TILE_SIZE;
      const w = (lot.x1 - lot.x0 + 1) * TILE_SIZE;
      const h = (lot.y1 - lot.y0 + 1) * TILE_SIZE;
      targetCtx.strokeRect(wx + 4.5, wy + 4.5, w - 9, h - 9);
      if (w >= h) {
        for (let x = lot.x0 + 2; x <= lot.x1; x += 2) {
          const px = originX + x * TILE_SIZE;
          targetCtx.beginPath();
          targetCtx.moveTo(px, wy + 4.5);
          targetCtx.lineTo(px, wy + h - 4.5);
          targetCtx.stroke();
        }
      } else {
        for (let y = lot.y0 + 2; y <= lot.y1; y += 2) {
          const py = originY + y * TILE_SIZE;
          targetCtx.beginPath();
          targetCtx.moveTo(wx + 4.5, py);
          targetCtx.lineTo(wx + w - 4.5, py);
          targetCtx.stroke();
        }
      }
    }
  }

  /** Painted two-tile parking bays, open toward the road they serve. */
  drawParkingBays(targetCtx, originX, originY, minLx, maxLx, minLy, maxLy) {
    if (!this.parkingBays) return;
    targetCtx.strokeStyle = 'rgba(244, 244, 245, 0.3)';
    targetCtx.lineWidth = 1.5;
    const len = CAR_SPAN_TILES * TILE_SIZE;
    for (const bay of this.parkingBays) {
      if (bay.x < minLx - CAR_SPAN_TILES || bay.x > maxLx + 1) continue;
      if (bay.y < minLy - CAR_SPAN_TILES || bay.y > maxLy + 1) continue;
      const wx = originX + bay.x * TILE_SIZE;
      const wy = originY + bay.y * TILE_SIZE;
      const x0 = wx + 4.5;
      const y0 = wy + 4.5;
      const x1 = bay.vertical ? wx + TILE_SIZE - 4.5 : wx + len - 4.5;
      const y1 = bay.vertical ? wy + len - 4.5 : wy + TILE_SIZE - 4.5;
      targetCtx.beginPath();
      if (bay.sideIndex === 0) {
        // Road above: leave the top edge open.
        targetCtx.moveTo(x0, y0);
        targetCtx.lineTo(x0, y1);
        targetCtx.lineTo(x1, y1);
        targetCtx.lineTo(x1, y0);
      } else if (bay.sideIndex === 1) {
        // Road right: leave the right edge open.
        targetCtx.moveTo(x1, y0);
        targetCtx.lineTo(x0, y0);
        targetCtx.lineTo(x0, y1);
        targetCtx.lineTo(x1, y1);
      } else if (bay.sideIndex === 2) {
        // Road below: leave the bottom edge open.
        targetCtx.moveTo(x0, y1);
        targetCtx.lineTo(x0, y0);
        targetCtx.lineTo(x1, y0);
        targetCtx.lineTo(x1, y1);
      } else {
        // Road left: leave the left edge open.
        targetCtx.moveTo(x0, y0);
        targetCtx.lineTo(x1, y0);
        targetCtx.lineTo(x1, y1);
        targetCtx.lineTo(x0, y1);
      }
      targetCtx.stroke();
    }
  }

  /** Flat street details that complement the existing painted pedestrian walks. */
  drawStreetMarkings(targetCtx, originX, originY, minLx, maxLx, minLy, maxLy) {
    const seed = Number(this.generation.seed ?? 1) >>> 0;

    for (let ly = minLy; ly <= maxLy; ly++) {
      for (let lx = minLx; lx <= maxLx; lx++) {
        const tile = this.ground[ly][lx];
        if (this.props[ly][lx] !== PropType.NONE) continue;
        // The existing pedestrian walk stripes stay untouched.
        if (
          (lx === 0 || lx === CHUNK_SIZE - 1) &&
          (ly === 1 || ly === CHUNK_SIZE - 2)
        ) {
          continue;
        }
        if (this.parkingSpaces && this.parkingSpaces.has(`${lx},${ly}`)) continue;
        if (this.parkingLotTiles && this.parkingLotTiles.has(`${lx},${ly}`)) continue;
        const material = this.groundMaterial && this.groundMaterial[ly][lx];
        if (material === 'grass' || material === 'dirt' || material === 'sand') continue;
        const wx = originX + lx * TILE_SIZE;
        const wy = originY + ly * TILE_SIZE;
        const hash = streetHash(
          seed,
          this.cx * CHUNK_SIZE + lx,
          this.cy * CHUNK_SIZE + ly,
          5
        );

        if (tile === TileType.ASPHALT && hash % 61 === 0) {
          const cx = wx + TILE_SIZE * 0.5;
          const cy = wy + TILE_SIZE * 0.55;
          targetCtx.fillStyle = 'rgba(9, 9, 11, 0.72)';
          targetCtx.beginPath();
          targetCtx.arc(cx, cy, 6, 0, Math.PI * 2);
          targetCtx.fill();
          targetCtx.strokeStyle = 'rgba(161, 161, 170, 0.3)';
          targetCtx.lineWidth = 1;
          targetCtx.beginPath();
          targetCtx.arc(cx, cy, 4, 0, Math.PI * 2);
          targetCtx.stroke();
          targetCtx.fillStyle = 'rgba(9, 9, 11, 0.8)';
          targetCtx.fillRect(cx - 3, cy - 0.5, 6, 1);
          targetCtx.fillRect(cx - 0.5, cy - 3, 1, 6);
        } else if (
          (tile === TileType.SIDEWALK || tile === TileType.PLAZA) &&
          (lx === 1 || lx === CHUNK_SIZE - 2 || ly === 1 || ly === CHUNK_SIZE - 2) &&
          hash % 29 === 0
        ) {
          targetCtx.fillStyle = 'rgba(9, 9, 11, 0.6)';
          targetCtx.fillRect(wx + 18, wy + TILE_SIZE - 14, 28, 7);
          targetCtx.fillStyle = 'rgba(148, 163, 184, 0.25)';
          for (let s = 20; s < 44; s += 5) targetCtx.fillRect(wx + s, wy + TILE_SIZE - 13, 1, 5);
        } else if (tile === TileType.SIDEWALK && hash % 47 === 0) {
          targetCtx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
          targetCtx.lineWidth = 1;
          targetCtx.beginPath();
          targetCtx.moveTo(wx + 8 + (hash % 12), wy + 10);
          targetCtx.lineTo(wx + 22 + (hash % 18), wy + 28);
          targetCtx.lineTo(wx + 16 + (hash % 22), wy + 44);
          targetCtx.stroke();
        } else if (tile === TileType.SIDEWALK && hash % 73 === 0) {
          targetCtx.fillStyle = hash % 2 === 0 ? 'rgba(120, 113, 108, 0.5)' : 'rgba(63, 63, 70, 0.55)';
          targetCtx.fillRect(wx + 26 + (hash % 10), wy + 30 + (hash % 14), 3, 2);
          targetCtx.fillRect(wx + 34 + (hash % 8), wy + 38 + (hash % 10), 2, 2);
        }
      }
    }
  }

  /** Static sidewalk furniture: hydrants, benches, bins, meters, news boxes. */
  buildStreetDetailList() {
    this.streetDetailList = [];
    const seed = Number(this.generation.seed ?? 1) >>> 0;
    const kinds = ['hydrant', 'bench', 'trash', 'meter', 'newsbox'];
    let count = 0;
    for (let ly = 1; ly < CHUNK_SIZE - 1 && count < 7; ly++) {
      for (let lx = 1; lx < CHUNK_SIZE - 1 && count < 7; lx++) {
        // The north-west corner carries the intersection semaphore.
        if (lx === 1 && ly === 1) continue;
        const tile = this.ground[ly][lx];
        if (tile !== TileType.SIDEWALK && tile !== TileType.PLAZA) continue;
        if (this.props[ly][lx] !== PropType.NONE) continue;
        const material = this.groundMaterial[ly][lx];
        if (material === 'grass' || material === 'dirt' || material === 'sand') continue;
        const hash = streetHash(
          seed,
          this.cx * CHUNK_SIZE + lx,
          this.cy * CHUNK_SIZE + ly,
          9
        );
        if (hash % 13 !== 0) continue;
        const kind = kinds[hash % kinds.length];
        const wx = this.cx * CHUNK_PX + lx * TILE_SIZE;
        const wy = this.cy * CHUNK_PX + ly * TILE_SIZE;
        this.streetDetailList.push({
          type: 'streetDetail',
          kind,
          wx,
          wy,
          sortY: wy + TILE_SIZE * 0.7,
          seed: hash,
        });
        count++;
      }
    }
    for (const detail of this.parkDetails || []) {
      this.streetDetailList.push(detail);
    }
  }

  /**
   * One semaphore per internal intersection. This chunk owns the north-west
   * corner it meets with three neighbours, so a semaphore is never duplicated.
   * It sits on the south-east sidewalk corner, facing northbound traffic.
   */
  buildSemaphoreList() {
    this.semaphoreList = [];
    if (this.cx < 1 || this.cy < 1) return;
    const wx = this.cx * CHUNK_PX + TILE_SIZE;
    const wy = this.cy * CHUNK_PX + TILE_SIZE;
    this.semaphoreList.push({
      type: 'semaphore',
      wx,
      wy,
      sortY: wy + TILE_SIZE * 0.8,
    });
  }

  /**
   * One promenade edge becomes a parking lane: 3-5 two-tile bays (6-10 tiles)
   * and 1-3 deterministic parked cars. Bays stay walkable asphalt so the lane
   * is never a wall, and cars never touch a building.
   */
  generateParkingStrip() {
    this.parkingSpaces = this.parkingSpaces || new Set();
    this.parkingBays = [];
    const LAST = CHUNK_SIZE - 1;
    const seed = Number(this.generation.seed ?? 1) >>> 0;
    const side = streetHash(seed, this.cx, this.cy, 21) % 4; // N/E/S/W
    this.parkingSide = side;
    const bays = 3 + (streetHash(seed, this.cx, this.cy, 22) % 3); // 3-5
    const tiles = bays * CAR_SPAN_TILES;
    const start = 4 + Math.floor((10 - tiles) / 2);
    const vertical = side === 1 || side === 3;
    for (let i = 0; i < bays; i++) {
      const along = start + i * CAR_SPAN_TILES;
      const x = vertical ? (side === 1 ? LAST - 1 : 1) : along;
      const y = vertical ? along : side === 0 ? 1 : LAST - 1;
      this.parkingBays.push({ x, y, vertical, sideIndex: side });
      for (let s = 0; s < CAR_SPAN_TILES; s++) {
        const tx = vertical ? x : x + s;
        const ty = vertical ? y + s : y;
        this.ground[ty][tx] = TileType.ASPHALT;
        this.elevation[ty][tx] = 0;
        this.props[ty][tx] = PropType.NONE;
        this.parkingSpaces.add(`${tx},${ty}`);
      }
    }

    const carCount = 1 + (streetHash(seed, this.cx, this.cy, 23) % 3);
    // Footprint helper hugs the opposite edge for a positive curb label.
    const curbSide = side === 0 ? 'S' : side === 2 ? 'N' : side === 1 ? 'W' : 'E';
    const usedBays = new Set();
    const usedColors = new Set();
    for (let c = 0; c < carCount; c++) {
      let index = streetHash(seed, this.cx, this.cy, 30 + c) % bays;
      while (usedBays.has(index)) index = (index + 1) % bays;
      usedBays.add(index);
      const bay = this.parkingBays[index];
      this.props[bay.y][bay.x] = PropType.CAR;
      let color = streetHash(seed, this.cx, this.cy, 40 + c) % CAR_PALETTE.length;
      while (usedColors.has(color)) color = (color + 1) % CAR_PALETTE.length;
      usedColors.add(color);
      this.propColors[bay.y][bay.x] = CAR_PALETTE[color];
      this.propVertical[bay.y][bay.x] = bay.vertical;
      this.propCurbSide[bay.y][bay.x] = curbSide;
    }
  }

  /** Place 1-3 cars inside an open parking lot. Stall lines are drawn later. */
  fillParkingLot(lot, salt) {
    const w = lot.x1 - lot.x0 + 1;
    const h = lot.y1 - lot.y0 + 1;
    const horizontal = w >= h;
    const stalls = Math.floor((horizontal ? w : h) / 2);
    if (stalls <= 0) return;
    const seed = Number(this.generation.seed ?? 1) >>> 0;
    const count = Math.min(
      1 + (streetHash(seed, this.cx, this.cy, 200 + salt) % 3),
      stalls
    );
    const used = new Set();
    for (let c = 0; c < count; c++) {
      let stall = streetHash(seed, this.cx, this.cy, 210 + salt * 7 + c) % stalls;
      while (used.has(stall)) stall = (stall + 1) % stalls;
      used.add(stall);
      const x = horizontal
        ? lot.x0 + stall * 2
        : lot.x0 + (streetHash(seed, this.cx, this.cy, 220 + salt * 7 + c) % w);
      const y = horizontal
        ? lot.y0 + (streetHash(seed, this.cx, this.cy, 230 + salt * 7 + c) % h)
        : lot.y0 + stall * 2;
      this.props[y][x] = PropType.CAR;
      this.propColors[y][x] =
        CAR_PALETTE[
          streetHash(seed, this.cx, this.cy, 240 + salt * 7 + c) % CAR_PALETTE.length
        ];
      this.propVertical[y][x] = !horizontal;
      this.propCurbSide[y][x] = horizontal ? 'S' : 'W';
    }
  }

  generateUrbanBlock(rng) {
    const LAST = CHUNK_SIZE - 1;
    const INNER = 2;
    const OFFSET = 3;
    const INTERIOR = CHUNK_SIZE - OFFSET * 2; // 15x15 buildable interior
    const seed = Number(this.generation.seed ?? 1) >>> 0;

    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const isRoad = lx === 0 || lx === LAST || ly === 0 || ly === LAST;
        if (!isRoad) {
          this.ground[ly][lx] = TileType.SIDEWALK;
          this.elevation[ly][lx] = 1;
        }
      }
    }

    const placeBuildingRect = (x0, y0, x1, y1, style) => {
      for (let y = y0 + OFFSET; y <= y1 + OFFSET; y++) {
        for (let x = x0 + OFFSET; x <= x1 + OFFSET; x++) {
          this.ground[y][x] = TileType.BUILDING;
          this.elevation[y][x] = 1;
          this.buildingStyle[y][x] = style;
        }
      }
    };

    const carveGroundRect = (x0, y0, x1, y1, type) => {
      for (let y = y0 + OFFSET; y <= y1 + OFFSET; y++) {
        for (let x = x0 + OFFSET; x <= x1 + OFFSET; x++) {
          this.ground[y][x] = type;
          this.elevation[y][x] = 1;
        }
      }
    };
    const carvePlazaRect = (x0, y0, x1, y1) => carveGroundRect(x0, y0, x1, y1, TileType.PLAZA);
    const carveAlleyRect = (x0, y0, x1, y1) => carveGroundRect(x0, y0, x1, y1, TileType.ALLEY);
    const setMaterial = (x, y, material) => {
      this.groundMaterial[y + OFFSET][x + OFFSET] = material;
    };
    const setMaterialRect = (x0, y0, x1, y1, material) => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) setMaterial(x, y, material);
      }
    };

    this.parkingSpaces = new Set();
    this.parkingLotTiles = new Set();
    this.parkingLots = [];
    this.parkDetails = [];

    // Hierarchical parcels: one guaranteed 7-8 x 9-10 anchor, a 3-lot side
    // strip, and one or two end lots. Main alleys are 2-3 tiles wide; side/end
    // lot gaps stay 2 tiles. 0-2 lots become plazas or parking lots, leaving
    // 4-6 building footprints per turf.
    const h = streetHash(seed, this.cx, this.cy, 91);
    const corner = h % 4;
    const anchorW = 7 + ((h >>> 2) & 1);
    const anchorH = 9 + ((h >>> 3) & 1);
    const alleyWidth = 2 + ((h >>> 4) & 1);
    const anchorX = corner === 1 || corner === 3 ? INTERIOR - anchorW : 0;
    const anchorY = corner >= 2 ? INTERIOR - anchorH : 0;
    placeBuildingRect(
      anchorX,
      anchorY,
      anchorX + anchorW - 1,
      anchorY + anchorH - 1,
      streetHash(seed, this.cx, this.cy, 120) % 4
    );

    const sideIsWest = anchorX > 0;
    const sideX0 = sideIsWest ? 0 : anchorX + anchorW + alleyWidth;
    const sideX1 = sideIsWest ? anchorX - alleyWidth - 1 : INTERIOR - 1;
    const gapX0 = sideIsWest ? anchorX - alleyWidth : anchorX + anchorW;
    carveAlleyRect(gapX0, 0, gapX0 + alleyWidth - 1, INTERIOR - 1);

    const endIsNorth = anchorY > 0;
    const endY0 = endIsNorth ? 0 : anchorY + anchorH + alleyWidth;
    const endY1 = endIsNorth ? anchorY - alleyWidth - 1 : INTERIOR - 1;
    const endH = endY1 - endY0 + 1;
    const gapY0 = endIsNorth ? anchorY - alleyWidth : anchorY + anchorH;
    carveAlleyRect(anchorX, gapY0, anchorX + anchorW - 1, gapY0 + alleyWidth - 1);

    const sideLots = [[0, 3], [6, 9], [12, 14]];
    carveAlleyRect(sideX0, 4, sideX1, 5);
    carveAlleyRect(sideX0, 10, sideX1, 11);

    const endLots = [];
    if (endH >= 3) {
      const endWidths = anchorW === 7 ? [3, 2] : [3, 3];
      let cursor = anchorX;
      for (const w of endWidths) {
        endLots.push([cursor, cursor + w - 1]);
        cursor += w + 2;
      }
      carveAlleyRect(endLots[0][1] + 1, endY0, endLots[1][0] - 1, endY1);
    }

    const canOpen = endH >= 3;
    const openCount = canOpen ? h % 3 : 0;
    const openSide = (h >>> 8) % 3;
    const openEnd = (h >>> 10) & 1;
    const isOpen = (kind, index) =>
      (openCount > 0 && kind === 'side' && index === openSide) ||
      (openCount > 1 && kind === 'end' && index === openEnd);

    const addOpenLot = (x0, y0, x1, y1, salt) => {
      const kind = streetHash(seed, this.cx, this.cy, 300 + salt) % 4;
      if (kind === 0) {
        carveGroundRect(x0, y0, x1, y1, TileType.ASPHALT);
        const lot = {
          x0: x0 + OFFSET,
          y0: y0 + OFFSET,
          x1: x1 + OFFSET,
          y1: y1 + OFFSET,
        };
        this.parkingLots.push(lot);
        for (let ly = lot.y0; ly <= lot.y1; ly++) {
          for (let lx = lot.x0; lx <= lot.x1; lx++) {
            this.parkingLotTiles.add(`${lx},${ly}`);
          }
        }
        this.fillParkingLot(lot, salt);
        return;
      }

      carvePlazaRect(x0, y0, x1, y1);
      if (kind === 3) {
        setMaterialRect(x0, y0, x1, y1, 'pavers');
        return;
      }
      if (kind === 2) {
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const gx = this.cx * CHUNK_SIZE + x;
            const gy = this.cy * CHUNK_SIZE + y;
            const material =
              streetHash(seed, gx, gy, 320 + salt) % 7 === 0 ? 'sand' : 'dirt';
            setMaterial(x, y, material);
          }
        }
        const dx = x0 + OFFSET;
        const dy = y0 + OFFSET;
        if (this.props[dy][dx] === PropType.NONE) {
          this.props[dy][dx] = PropType.DUMPSTER;
        }
        return;
      }

      // Park: grass with a one-tile paved path and a couple of trees/benches.
      setMaterialRect(x0, y0, x1, y1, 'grass');
      const w = x1 - x0 + 1;
      const h = y1 - y0 + 1;
      const used = new Set();
      const addTree = (x, y) => {
        const px = x + OFFSET;
        const py = y + OFFSET;
        if (this.props[py][px] !== PropType.NONE) return false;
        this.props[py][px] = PropType.TREE;
        used.add(`${x},${y}`);
        return true;
      };
      const addBench = (x, y) => {
        if (used.has(`${x},${y}`)) return false;
        const wx = this.cx * CHUNK_PX + (x + OFFSET) * TILE_SIZE;
        const wy = this.cy * CHUNK_PX + (y + OFFSET) * TILE_SIZE;
        this.parkDetails.push({
          type: 'streetDetail',
          kind: 'bench',
          wx,
          wy,
          sortY: wy + TILE_SIZE * 0.7,
          seed: streetHash(seed, this.cx * CHUNK_SIZE + x, this.cy * CHUNK_SIZE + y, 340 + salt),
        });
        used.add(`${x},${y}`);
        return true;
      };

      if (w >= h) {
        const py = y0 + Math.floor(h / 2);
        for (let x = x0; x <= x1; x++) setMaterial(x, py, 'pavers');
        const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].filter(
          ([, y]) => y !== py
        );
        for (let i = 0; i < Math.min(2, corners.length); i++) {
          addTree(corners[i][0], corners[i][1]);
        }
        for (const [x, y] of corners) {
          if (!addBench(x, y)) continue;
          break;
        }
      } else {
        const px = x0 + Math.floor(w / 2);
        for (let y = y0; y <= y1; y++) setMaterial(px, y, 'pavers');
        const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].filter(
          ([x]) => x !== px
        );
        for (let i = 0; i < Math.min(2, corners.length); i++) {
          addTree(corners[i][0], corners[i][1]);
        }
        for (const [x, y] of corners) {
          if (!addBench(x, y)) continue;
          break;
        }
      }
    };

    for (let i = 0; i < sideLots.length; i++) {
      const [ly0, ly1] = sideLots[i];
      if (isOpen('side', i)) {
        addOpenLot(sideX0, ly0, sideX1, ly1, 10 + i);
      } else {
        placeBuildingRect(
          sideX0,
          ly0,
          sideX1,
          ly1,
          streetHash(
            seed,
            this.cx * CHUNK_SIZE + sideX0,
            this.cy * CHUNK_SIZE + ly0,
            140 + i
          ) % 4
        );
      }
    }

    if (endH >= 3) {
      for (let i = 0; i < endLots.length; i++) {
        const [x0, x1] = endLots[i];
        if (isOpen('end', i)) {
          addOpenLot(x0, endY0, x1, endY1, 20 + i);
        } else {
          placeBuildingRect(
            x0,
            endY0,
            x1,
            endY1,
            streetHash(
              seed,
              this.cx * CHUNK_SIZE + x0,
              this.cy * CHUNK_SIZE + endY0,
              160 + i
            ) % 4
          );
        }
      }
    } else {
      addOpenLot(anchorX, endY0, anchorX + anchorW - 1, endY1, 30);
    }

    this.generateParkingStrip();

    const lampSpots = [
      [INNER, INNER],
      [CHUNK_SIZE - 3, INNER],
      [INNER, CHUNK_SIZE - 3],
      [CHUNK_SIZE - 3, CHUNK_SIZE - 3],
    ];
    for (const [lx, ly] of lampSpots) {
      if (this.ground[ly][lx] === TileType.SIDEWALK && rng() < 0.78) {
        this.props[ly][lx] = PropType.STREETLIGHT;
      }
    }

    const nextToBuilding = (x, y) => (
      (x + 1 < CHUNK_SIZE && this.ground[y][x + 1] === TileType.BUILDING)
      || (x - 1 >= 0 && this.ground[y][x - 1] === TileType.BUILDING)
      || (y + 1 < CHUNK_SIZE && this.ground[y + 1][x] === TileType.BUILDING)
      || (y - 1 >= 0 && this.ground[y - 1][x] === TileType.BUILDING)
    );

    for (let ly = INNER; ly <= CHUNK_SIZE - 3; ly++) {
      for (let lx = INNER; lx <= CHUNK_SIZE - 3; lx++) {
        if (this.props[ly][lx] !== PropType.NONE) continue;
        const g = this.ground[ly][lx];
        if (g === TileType.ALLEY && nextToBuilding(lx, ly) && rng() < 0.07) {
          this.props[ly][lx] = PropType.DUMPSTER;
        } else if (
          (g === TileType.SIDEWALK || g === TileType.PLAZA) &&
          (lx === INNER || lx === CHUNK_SIZE - 3 || ly === INNER || ly === CHUNK_SIZE - 3) &&
          rng() < 0.08
        ) {
          this.props[ly][lx] = PropType.TREE;
        }
      }
    }
  }
}
