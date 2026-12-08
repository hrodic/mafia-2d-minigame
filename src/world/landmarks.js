// Deterministic city landmark placement. Runs after every chunk exists so the
// base chunk generator and its golden hashes stay untouched.

import { LandmarkType } from '../config/enums.js';
import { LANDMARK_TUNING } from '../config/balance.js';
import { createMulberry32, hashChunkSeed } from '../core/rng.js';

const LANDMARK_ORDER = [
  LandmarkType.ARMORY,
  LandmarkType.PRECINCT,
  LandmarkType.CASINO,
  LandmarkType.BANK,
];

function targetCount(totalBlocks, ratio) {
  return Math.max(1, Math.round(totalBlocks * ratio));
}

function isHqCorner(cx, cy, last) {
  return (cx === 0 || cx === last) && (cy === 0 || cy === last);
}

function tooCloseToSameType(chunk, placed) {
  const minDistance = LANDMARK_TUNING.minSameTypeDistance;
  for (const other of placed) {
    if (
      Math.max(Math.abs(other.cx - chunk.cx), Math.abs(other.cy - chunk.cy)) <
      minDistance
    ) {
      return true;
    }
  }
  return false;
}

function tooCloseToAny(chunk, placed) {
  const minDistance = LANDMARK_TUNING.minLandmarkDistance ?? 2;
  for (const other of placed) {
    if (
      Math.max(Math.abs(other.cx - chunk.cx), Math.abs(other.cy - chunk.cy)) <
      minDistance
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Greedily assign ARMORY, PRECINCT, CASINO and BANK blocks.
 * Uses its own seeded PRNG so normal chunk generation is unchanged.
 */
export function assignCityLandmarks(world, seed, gridSize) {
  const placed = [];
  if (!world || !world.chunks || !world.getChunk) return placed;
  const size = Math.max(1, Number(gridSize) || 1);
  const last = size - 1;
  const rng = createMulberry32(hashChunkSeed(seed ?? 1, 999, 999));

  const candidates = [];
  for (let cy = 0; cy < size; cy++) {
    for (let cx = 0; cx < size; cx++) {
      if (isHqCorner(cx, cy, last)) continue;
      const chunk = world.getChunk(cx, cy);
      if (chunk) candidates.push(chunk);
    }
  }

  // Deterministic Fisher-Yates shuffle.
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  const totalBlocks = size * size;
  for (const type of LANDMARK_ORDER) {
    const tuning = LANDMARK_TUNING[type];
    const wanted = targetCount(totalBlocks, tuning.ratio);
    const placedOfType = [];
    for (const chunk of candidates) {
      if (placedOfType.length >= wanted) break;
      if (chunk.landmark) continue;
      if (tooCloseToAny(chunk, placed)) continue;
      if (tooCloseToSameType(chunk, placedOfType)) continue;
      if (chunk.setLandmark(type)) {
        placedOfType.push(chunk);
        placed.push(chunk);
      }
    }
  }
  return placed;
}
