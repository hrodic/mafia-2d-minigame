// Spatial hashes: chunk buckets for AI perception (3x3 chunk queries) and a
// finer 64 px grid for collision broad-phase.
//
// Simulation uses `syncAllUnitBuckets`, which updates only units that changed
// cell instead of clearing and repopulating every bucket each step. The full
// rebuild helpers remain for tests and one-off setup.

import { CHUNK_PX } from '../config/constants.js';
import { packChunkKey } from '../world/city.js';
import { state } from './state.js';

export const COLLISION_CELL_PX = 64;

export function packCollisionCell(cx, cy) {
  return ((cx + 2048) << 12) | (cy + 2048);
}

function addToBucket(map, key, unit, pool) {
  let bucket = map.get(key);
  if (!bucket) {
    bucket = pool.pop() || [];
    map.set(key, bucket);
  }
  if (!bucket.includes(unit)) bucket.push(unit);
  return bucket;
}

function removeFromBucket(map, key, unit, pool) {
  if (key === undefined) return;
  const bucket = map.get(key);
  if (!bucket) return;
  const idx = bucket.indexOf(unit);
  if (idx < 0) return;
  bucket[idx] = bucket[bucket.length - 1];
  bucket.pop();
  if (bucket.length === 0) {
    map.delete(key);
    pool.push(bucket);
  }
}

export function addUnitToSpatialBucket(
  unit,
  spatialBuckets = state.spatialBuckets,
  bucketPool = state.bucketPool
) {
  if (!unit) return;
  const key = packChunkKey(
    Math.floor(unit.x / CHUNK_PX),
    Math.floor(unit.y / CHUNK_PX)
  );
  addToBucket(spatialBuckets, key, unit, bucketPool);
  unit.spatialBucketKey = key;
  if (state.bucketedUnits) state.bucketedUnits.add(unit);
}

export function addUnitToCollisionBucket(
  unit,
  collisionBuckets = state.collisionBuckets,
  collisionBucketPool = state.collisionBucketPool
) {
  if (!unit) return;
  const key = packCollisionCell(
    Math.floor(unit.x / COLLISION_CELL_PX),
    Math.floor(unit.y / COLLISION_CELL_PX)
  );
  addToBucket(collisionBuckets, key, unit, collisionBucketPool);
  unit.collisionBucketKey = key;
  if (state.bucketedUnits) state.bucketedUnits.add(unit);
}

/** Add a freshly spawned unit to both hashes. */
export function addUnitToBuckets(unit) {
  addUnitToSpatialBucket(unit);
  addUnitToCollisionBucket(unit);
}

export function removeUnitFromSpatialBucket(
  unit,
  spatialBuckets = state.spatialBuckets,
  bucketPool = state.bucketPool
) {
  if (!unit) return;
  removeFromBucket(spatialBuckets, unit.spatialBucketKey, unit, bucketPool);
  unit.spatialBucketKey = undefined;
}

export function removeUnitFromCollisionBucket(
  unit,
  collisionBuckets = state.collisionBuckets,
  collisionBucketPool = state.collisionBucketPool
) {
  if (!unit) return;
  removeFromBucket(
    collisionBuckets,
    unit.collisionBucketKey,
    unit,
    collisionBucketPool
  );
  unit.collisionBucketKey = undefined;
}

function removeUnitFromBuckets(unit) {
  removeUnitFromSpatialBucket(unit);
  removeUnitFromCollisionBucket(unit);
  if (state.bucketedUnits) state.bucketedUnits.delete(unit);
}

/** Move one unit between cells only when its chunk/64 px key changed. */
export function syncUnitBuckets(
  unit,
  spatialBuckets = state.spatialBuckets,
  bucketPool = state.bucketPool,
  collisionBuckets = state.collisionBuckets,
  collisionBucketPool = state.collisionBucketPool
) {
  if (!unit) return;
  const spatialKey = packChunkKey(
    Math.floor(unit.x / CHUNK_PX),
    Math.floor(unit.y / CHUNK_PX)
  );
  if (unit.spatialBucketKey !== spatialKey) {
    removeFromBucket(spatialBuckets, unit.spatialBucketKey, unit, bucketPool);
    addToBucket(spatialBuckets, spatialKey, unit, bucketPool);
    unit.spatialBucketKey = spatialKey;
  }

  const collisionKey = packCollisionCell(
    Math.floor(unit.x / COLLISION_CELL_PX),
    Math.floor(unit.y / COLLISION_CELL_PX)
  );
  if (unit.collisionBucketKey !== collisionKey) {
    removeFromBucket(
      collisionBuckets,
      unit.collisionBucketKey,
      unit,
      collisionBucketPool
    );
    addToBucket(collisionBuckets, collisionKey, unit, collisionBucketPool);
    unit.collisionBucketKey = collisionKey;
  }
}

/**
 * Reconcile both hashes with the live NPC list, moving only units whose cell
 * changed and removing units that died or were spliced out.
 */
export function syncAllUnitBuckets(
  npcs = state.npcs,
  spatialBuckets = state.spatialBuckets,
  bucketPool = state.bucketPool,
  collisionBuckets = state.collisionBuckets,
  collisionBucketPool = state.collisionBucketPool
) {
  if (!state.bucketedUnits) state.bucketedUnits = new Set();
  if (!state.bucketSeen) state.bucketSeen = new Set();

  const mapsChanged =
    state.bucketSpatialMap !== spatialBuckets ||
    state.bucketCollisionMap !== collisionBuckets;
  const countChanged = state.bucketNpcCount !== npcs.length;

  // Spawn/death/list changes and new match maps use a cheap full reset; normal
  // movement steps only reconcile units whose chunk/64 px cell changed.
  if (state.bucketsDirty || mapsChanged || countChanged) {
    for (const bucket of spatialBuckets.values()) {
      bucket.length = 0;
      bucketPool.push(bucket);
    }
    spatialBuckets.clear();
    for (const bucket of collisionBuckets.values()) {
      bucket.length = 0;
      collisionBucketPool.push(bucket);
    }
    collisionBuckets.clear();
    state.bucketedUnits.clear();

    for (let i = 0; i < npcs.length; i++) {
      const unit = npcs[i];
      if (!unit) continue;
      unit.spatialBucketKey = undefined;
      unit.collisionBucketKey = undefined;
      addUnitToSpatialBucket(unit, spatialBuckets, bucketPool);
      addUnitToCollisionBucket(unit, collisionBuckets, collisionBucketPool);
    }

    state.bucketSpatialMap = spatialBuckets;
    state.bucketCollisionMap = collisionBuckets;
    state.bucketNpcCount = npcs.length;
    state.bucketsDirty = false;
    state.bucketSeen.clear();
    return;
  }

  const seen = state.bucketSeen;
  seen.clear();
  for (let i = 0; i < npcs.length; i++) {
    const unit = npcs[i];
    if (!unit) continue;
    seen.add(unit);
    syncUnitBuckets(
      unit,
      spatialBuckets,
      bucketPool,
      collisionBuckets,
      collisionBucketPool
    );
  }

  for (const old of state.bucketedUnits) {
    if (!seen.has(old)) {
      removeUnitFromSpatialBucket(old, spatialBuckets, bucketPool);
      removeUnitFromCollisionBucket(old, collisionBuckets, collisionBucketPool);
    }
  }

  const previous = state.bucketedUnits;
  state.bucketedUnits = seen;
  state.bucketSeen = previous;
  previous.clear();
  state.bucketNpcCount = npcs.length;
}

export function rebuildSpatialBuckets(
  npcs = state.npcs,
  spatialBuckets = state.spatialBuckets,
  bucketPool = state.bucketPool
) {
  for (const bucket of spatialBuckets.values()) {
    bucket.length = 0;
    bucketPool.push(bucket);
  }
  spatialBuckets.clear();

  for (let i = 0; i < npcs.length; i++) {
    const unit = npcs[i];
    const cx = Math.floor(unit.x / CHUNK_PX);
    const cy = Math.floor(unit.y / CHUNK_PX);
    const key = packChunkKey(cx, cy);
    addToBucket(spatialBuckets, key, unit, bucketPool);
    unit.spatialBucketKey = key;
  }
}

export function rebuildCollisionBuckets(
  npcs = state.npcs,
  collisionBuckets = state.collisionBuckets,
  collisionBucketPool = state.collisionBucketPool
) {
  for (const bucket of collisionBuckets.values()) {
    bucket.length = 0;
    collisionBucketPool.push(bucket);
  }
  collisionBuckets.clear();

  for (let i = 0; i < npcs.length; i++) {
    addUnitToCollisionBucket(npcs[i], collisionBuckets, collisionBucketPool);
  }
}
