// World layer tests: deterministic chunk generation, city queries/collision,
// ring expansion and the spatial index. Written before the extraction (TDD).
import { test, assert, assertEqual, assertDeepEqual } from './harness.js';
import { Faction, LandmarkType, TileType, PropType } from '../src/config/enums.js';
import { INCOME_TIERS, LANDMARK_TUNING } from '../src/config/balance.js';
import { CHUNK_SIZE, TILE_SIZE } from '../src/config/constants.js';
import { DistrictChunk } from '../src/world/chunk.js';
import { CityMap, packChunkKey } from '../src/world/city.js';
import { assignCityLandmarks } from '../src/world/landmarks.js';
import { state } from '../src/core/state.js';
import {
  rebuildSpatialBuckets,
  rebuildCollisionBuckets,
  syncAllUnitBuckets,
  COLLISION_CELL_PX,
  packCollisionCell,
} from '../src/core/spatial.js';

const ALL_FACTIONS = [Faction.PLAYER, Faction.RIVAL_1, Faction.RIVAL_2, Faction.RIVAL_3];
const GENERATION = {
  seed: 123456789,
  gridSize: 15,
  incomeTier: 'HIGH',
  activeFactions: ALL_FACTIONS,
};

function chunkSignature(chunk) {
  return JSON.stringify({
    ground: chunk.ground,
    elevation: chunk.elevation,
    buildingStyle: chunk.buildingStyle,
    props: chunk.props,
    propColors: chunk.propColors,
    propVertical: chunk.propVertical,
    propCurbSide: chunk.propCurbSide,
    income: chunk.income,
    faction: chunk.faction,
    solidMask: Array.from(chunk.solidMask),
  });
}

function findTile(chunk, predicate) {
  for (let ly = 0; ly < CHUNK_SIZE; ly++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      if (predicate(chunk.ground[ly][lx], chunk.props[ly][lx], lx, ly)) {
        return { lx, ly };
      }
    }
  }
  return null;
}

function tileCenterWorld(map, cx, cy, lx, ly) {
  return {
    x: (cx * CHUNK_SIZE + lx + 0.5) * TILE_SIZE,
    y: (cy * CHUNK_SIZE + ly + 0.5) * TILE_SIZE,
  };
}

test('world: same seed and coords generate identical chunks', () => {
  const a = new DistrictChunk(2, 3, GENERATION);
  const b = new DistrictChunk(2, 3, GENERATION);
  assertEqual(chunkSignature(a), chunkSignature(b));
});

test('world: different seeds change the generated city', () => {
  const coords = [[0, 0], [1, 0], [0, 1], [1, 1], [2, 2], [3, 3]];
  const seedA = coords.map(([cx, cy]) => chunkSignature(new DistrictChunk(cx, cy, { ...GENERATION, seed: 1 })));
  const seedB = coords.map(([cx, cy]) => chunkSignature(new DistrictChunk(cx, cy, { ...GENERATION, seed: 2 })));
  assert(seedA.some((sig, i) => sig !== seedB[i]), 'seeds 1 and 2 generated identical chunks');
});

test('world: neighborhood income stays inside the selected tier', () => {
  for (const tierName of Object.keys(INCOME_TIERS)) {
    const tier = INCOME_TIERS[tierName];
    for (let cx = 0; cx < 4; cx++) {
      const chunk = new DistrictChunk(cx, 2, { ...GENERATION, incomeTier: tierName });
      assert(chunk.income >= tier.min && chunk.income <= tier.max, `${tierName}: ${chunk.income}`);
      assertEqual(chunk.incomeLabel, `$${chunk.income.toLocaleString()}/hr`);
    }
  }
});

test('world: central blocks earn more than fringe blocks inside the same tier', () => {
  const neutral = { ...GENERATION, activeFactions: [] };
  const center = new DistrictChunk(7, 7, neutral);
  const fringe = new DistrictChunk(0, 0, neutral);
  assert(
    center.income > fringe.income,
    `center ${center.income} should beat fringe ${fringe.income}`
  );
  assert(center.income >= 1325, `center income ${center.income} should be at least 1325`);
  assert(fringe.income <= 1197, `fringe income ${fringe.income} should be at most 1197`);
});

test('world: starting HQ corners use the normal generated income', () => {
  const hq = new DistrictChunk(0, 0, GENERATION);
  const neutralCorner = new DistrictChunk(0, 0, { ...GENERATION, activeFactions: [] });
  assertEqual(
    hq.income,
    neutralCorner.income,
    'an HQ must not receive a special income floor'
  );
  assert(hq.income < 1250, `corner income ${hq.income} should stay below the Mid hard floor`);
});

test('world: every chunk has a two-tile promenade and 3-5 double-tile parking bays', () => {
  const chunk = new DistrictChunk(0, 0, GENERATION);
  const last = CHUNK_SIZE - 1;
  for (let i = 1; i < last; i++) {
    for (let depth = 1; depth <= 2; depth++) {
      assert(chunk.ground[depth][i] !== TileType.BUILDING, `north promenade ${i},${depth}`);
      assert(chunk.ground[last - depth][i] !== TileType.BUILDING, `south promenade ${i},${last - depth}`);
      assert(chunk.ground[i][depth] !== TileType.BUILDING, `west promenade ${depth},${i}`);
      assert(chunk.ground[i][last - depth] !== TileType.BUILDING, `east promenade ${last - depth},${i}`);
    }
  }
  for (let y = 0; y < CHUNK_SIZE; y++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      if (chunk.ground[y][x] !== TileType.BUILDING) continue;
      assert(
        x >= 3 && x <= last - 3 && y >= 3 && y <= last - 3,
        `building ${x},${y} must stay behind the promenade`
      );
    }
  }

  assert(
    chunk.parkingBays.length >= 3 && chunk.parkingBays.length <= 5,
    `parking bays ${chunk.parkingBays.length}`
  );
  assertEqual(
    chunk.parkingSpaces.size,
    chunk.parkingBays.length * 2,
    'every bay must be exactly two tiles long'
  );
  const xs = new Set();
  const ys = new Set();
  for (const key of chunk.parkingSpaces) {
    const [x, y] = key.split(',').map(Number);
    xs.add(x);
    ys.add(y);
    assertEqual(chunk.ground[y][x], TileType.ASPHALT, `bay ${key} should be walkable asphalt`);
    assert(
      x === 1 || x === last - 1 || y === 1 || y === last - 1,
      `bay ${key} must sit on the outer promenade row`
    );
  }
  assert(xs.size === 1 || ys.size === 1, 'every bay must line a single block edge');

  let cars = 0;
  for (let y = 0; y < CHUNK_SIZE; y++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      if (chunk.props[y][x] !== PropType.CAR) continue;
      const key = `${x},${y}`;
      if (chunk.parkingSpaces.has(key)) {
        cars++;
      } else {
        assert(chunk.parkingLotTiles.has(key), `car ${key} must sit in a bay or parking lot`);
      }
    }
  }
  assert(cars >= 1 && cars <= 3, `promenade parked cars ${cars}`);
});

test('world: connected building tiles share one footprint, floor count and entrance', () => {
  const chunk = new DistrictChunk(4, 4, GENERATION);
  assert(chunk.footprints.length > 0, 'chunk should have buildings');
  const doorTiles = new Set();
  for (const footprint of chunk.footprints) {
    assert(footprint.area > 0, 'footprint should have area');
    assert(
      footprint.floors >= 2 && footprint.floors <= 7,
      `footprint floors ${footprint.floors}`
    );
    assert(footprint.doorTile, 'footprint needs one entrance');
    assert(
      footprint.southFace.some(
        (tile) => tile.x === footprint.doorTile.x && tile.y === footprint.doorTile.y
      ),
      'the entrance must sit on the south face'
    );
    for (const { x, y } of footprint.tiles) {
      assertEqual(chunk.elevation[y][x], footprint.floors, `floors ${x},${y}`);
      assertEqual(chunk.buildingStyle[y][x], footprint.style, `style ${x},${y}`);
      assert(
        chunk.footprintByTile.get(`${x},${y}`) === footprint,
        'every tile must map back to its footprint'
      );
    }
    const key = `${footprint.doorTile.x},${footprint.doorTile.y}`;
    assert(!doorTiles.has(key), 'each footprint must own its entrance tile');
    doorTiles.add(key);
  }
});

test('world: floor mix has no 1s, rare 2s and mostly 3-6s', () => {
  const floors = [];
  for (let cy = 0; cy < 5; cy++) {
    for (let cx = 0; cx < 5; cx++) {
      const chunk = new DistrictChunk(cx, cy, GENERATION);
      for (const footprint of chunk.footprints) floors.push(footprint.floors);
    }
  }
  const counts = { 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 };
  for (const value of floors) counts[value] = (counts[value] || 0) + 1;
  const total = floors.length;
  assert(total > 50, `expected a real sample, got ${total}`);
  assertEqual(counts[1] || 0, 0, 'no single-floor buildings');
  const twos = counts[2] || 0;
  assert(twos / total >= 0.01 && twos / total <= 0.09, `2-floor share ${twos}/${total}`);
  const mid = (counts[3] + counts[4] + counts[5] + counts[6]) / total;
  assert(mid >= 0.8, `3-6 floor share ${mid}`);
  assert((counts[7] || 0) / total <= 0.15, '7 floors must stay rare');
});

test('world: layout v2 keeps 4-6 buildings, a 7x9 anchor and a connected graph', () => {
  const failures = [];
  const counts = { 4: 0, 5: 0, 6: 0 };
  for (let cy = 0; cy < 5; cy++) {
    for (let cx = 0; cx < 5; cx++) {
      const chunk = new DistrictChunk(cx, cy, { ...GENERATION, seed: 424242 });
      const buildings = chunk.footprints.length;
      if (buildings < 4 || buildings > 6) {
        failures.push(`count ${buildings} @${cx},${cy}`);
      } else {
        counts[buildings]++;
      }

      let anchor = null;
      for (const footprint of chunk.footprints) {
        const w = footprint.maxX - footprint.minX + 1;
        const h = footprint.maxY - footprint.minY + 1;
        if (w < 2 || h < 2 || footprint.area < 6) {
          failures.push(`sliver ${footprint.area} ${w}x${h} @${cx},${cy}`);
        }
        if (!anchor || footprint.area > anchor.area) anchor = footprint;
        if (!footprint.doorTile) {
          failures.push(`no door @${cx},${cy}`);
        } else {
          const x = footprint.doorTile.x;
          const y = footprint.doorTile.y + 1;
          if (y >= CHUNK_SIZE || chunk.ground[y][x] === TileType.BUILDING) {
            failures.push(`blocked door @${cx},${cy} ${x},${y}`);
          }
        }
      }
      const anchorW = anchor ? anchor.maxX - anchor.minX + 1 : 0;
      const anchorH = anchor ? anchor.maxY - anchor.minY + 1 : 0;
      if (!anchor || anchor.area < 63 || anchorW < 7 || anchorH < 9) {
        failures.push(`anchor ${anchorW}x${anchorH} @${cx},${cy}`);
      }

      const seen = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
      const stack = [[0, 0]];
      while (stack.length > 0) {
        const [x, y] = stack.pop();
        if (x < 0 || y < 0 || x >= CHUNK_SIZE || y >= CHUNK_SIZE) continue;
        const key = y * CHUNK_SIZE + x;
        if (seen[key] || chunk.ground[y][x] === TileType.BUILDING) continue;
        seen[key] = 1;
        stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
      }
      let walkable = 0;
      let reached = 0;
      for (let y = 0; y < CHUNK_SIZE; y++) {
        for (let x = 0; x < CHUNK_SIZE; x++) {
          if (chunk.ground[y][x] === TileType.BUILDING) continue;
          walkable++;
          if (seen[y * CHUNK_SIZE + x]) reached++;
        }
      }
      if (walkable !== reached) {
        failures.push(`flood ${walkable - reached} unreachable @${cx},${cy}`);
      }
    }
  }
  assert(failures.length === 0, failures.slice(0, 8).join('; '));
  assert(counts[4] > 0 && counts[5] > 0 && counts[6] > 0, 'layout should vary 4-6 buildings');
});

test('world: open lots provide grass parks, dirt/sand sites and paved plazas', () => {
  const materials = { grass: 0, dirt: 0, sand: 0, pavers: 0 };
  let parkingLots = 0;
  let parkBenches = 0;
  for (let cy = 0; cy < 5; cy++) {
    for (let cx = 0; cx < 5; cx++) {
      const chunk = new DistrictChunk(cx, cy, { ...GENERATION, seed: 424242 });
      for (let y = 0; y < CHUNK_SIZE; y++) {
        for (let x = 0; x < CHUNK_SIZE; x++) {
          const material = chunk.groundMaterial[y][x];
          if (material) materials[material] = (materials[material] || 0) + 1;
        }
      }
      parkingLots += chunk.parkingLots.length;
      parkBenches += chunk.parkDetails.length;
    }
  }
  assert(materials.grass > 0, 'expected at least one grass park');
  assert(materials.dirt + materials.sand > 0, 'expected a dirt/sand construction lot');
  assert(materials.pavers > 0, 'expected a paved plaza or park path');
  assert(parkingLots > 0, 'expected at least one parking lot');
  assert(parkBenches > 0, 'expected park benches');
});

test('world: starting corners are assigned to the right factions', () => {
  const last = GENERATION.gridSize - 1;
  assertEqual(new DistrictChunk(0, 0, GENERATION).faction, Faction.PLAYER);
  assertEqual(new DistrictChunk(last, 0, GENERATION).faction, Faction.RIVAL_1);
  assertEqual(new DistrictChunk(0, last, GENERATION).faction, Faction.RIVAL_2);
  assertEqual(new DistrictChunk(last, last, GENERATION).faction, Faction.RIVAL_3);
  assertEqual(new DistrictChunk(5, 5, GENERATION).faction, Faction.NEUTRAL);
});

test('world: inactive rival slots do not own corners', () => {
  const generation = { ...GENERATION, activeFactions: [Faction.PLAYER, Faction.RIVAL_3] };
  const last = generation.gridSize - 1;
  assertEqual(new DistrictChunk(last, 0, generation).faction, Faction.NEUTRAL);
  assertEqual(new DistrictChunk(0, last, generation).faction, Faction.NEUTRAL);
  assertEqual(new DistrictChunk(last, last, generation).faction, Faction.RIVAL_3);
});

test('world: solid mask matches buildings and full parked-car bays', () => {
  const chunk = new DistrictChunk(4, 4, GENERATION);
  const carSolid = new Set();
  for (let ly = 0; ly < CHUNK_SIZE; ly++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      if (chunk.props[ly][lx] !== PropType.CAR) continue;
      carSolid.add(`${lx},${ly}`);
      if (chunk.propVertical[ly][lx]) carSolid.add(`${lx},${ly + 1}`);
      else carSolid.add(`${lx + 1},${ly}`);
    }
  }
  for (let ly = 0; ly < CHUNK_SIZE; ly++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const ground = chunk.ground[ly][lx];
      const expected =
        ground === TileType.BUILDING || carSolid.has(`${lx},${ly}`) ? 1 : 0;
      assertEqual(chunk.solidMask[ly * CHUNK_SIZE + lx], expected, `tile ${lx},${ly}`);
    }
  }
});

test('world: CityMap caches generated chunks and reports ownership', () => {
  const map = new CityMap(GENERATION);
  assertEqual(map.hasChunk(0, 0), false);
  const chunk = map.generateChunk(0, 0);
  assertEqual(map.hasChunk(0, 0), true);
  assert(map.generateChunk(0, 0) === chunk, 'generateChunk must return the cached instance');
  assertEqual(map.chunks.size, 1);
  assertEqual(map.getChunk(0, 0), chunk);
  assertEqual(map.getChunk(9, 9), undefined);
});

test('world: worldToTile handles chunk offsets and negative coordinates', () => {
  const map = new CityMap(GENERATION);
  assertDeepEqual(map.worldToTile(0, 0), { cx: 0, cy: 0, lx: 0, ly: 0 });
  assertDeepEqual(map.worldToTile(-1, -1), { cx: -1, cy: -1, lx: CHUNK_SIZE - 1, ly: CHUNK_SIZE - 1 });
  const span = CHUNK_SIZE * TILE_SIZE;
  assertDeepEqual(map.worldToTile(span, span), { cx: 1, cy: 1, lx: 0, ly: 0 });
  assertDeepEqual(map.worldToTile(span + TILE_SIZE * 2, TILE_SIZE), { cx: 1, cy: 0, lx: 2, ly: 1 });
});

test('world: walkability and navigation distinguish buildings from streets', () => {
  const map = new CityMap(GENERATION);
  const chunk = map.generateChunk(0, 0);
  const building = findTile(chunk, (ground) => ground === TileType.BUILDING);
  const street = findTile(chunk, (ground) => ground !== TileType.BUILDING);
  assert(building && street, 'chunk must contain both buildings and streets');

  const b = tileCenterWorld(map, 0, 0, building.lx, building.ly);
  const s = tileCenterWorld(map, 0, 0, street.lx, street.ly);
  assertEqual(map.isWalkable(b.x, b.y), false);
  assertEqual(map.isWalkable(s.x, s.y), true);
  assertEqual(map.isTileNavigable(0 * CHUNK_SIZE + building.lx, 0 * CHUNK_SIZE + building.ly), false);
  assertEqual(map.canMoveTo(b.x, b.y, 11), false);
});

test('world: canMoveTo allows a clear road, cars block and containers do not', () => {
  const map = new CityMap(GENERATION);
  const chunk = map.generateChunk(0, 0);
  const corner = tileCenterWorld(map, 0, 0, 0, 0);
  assertEqual(chunk.ground[0][0], TileType.ASPHALT);
  assertEqual(map.canMoveTo(corner.x, corner.y, 11), true);

  const dumpster = findTile(chunk, (ground, prop) => prop === PropType.DUMPSTER);
  if (dumpster) {
    const d = tileCenterWorld(map, 0, 0, dumpster.lx, dumpster.ly);
    assertEqual(map.canMoveTo(d.x, d.y, 11), true);
    const nearBuilding = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
    ].some(([dx, dy]) => {
      const nx = dumpster.lx + dx;
      const ny = dumpster.ly + dy;
      return nx >= 0 && ny >= 0 && nx < CHUNK_SIZE && ny < CHUNK_SIZE
        && chunk.ground[ny][nx] === TileType.BUILDING;
    });
    assert(nearBuilding, 'containers should sit next to a building');
  }
});

test('world: findNearestWalkablePoint escapes a building tile', () => {
  const map = new CityMap(GENERATION);
  const chunk = map.generateChunk(0, 0);
  const building = findTile(chunk, (ground) => ground === TileType.BUILDING);
  assert(building);
  const inside = tileCenterWorld(map, 0, 0, building.lx, building.ly);
  const snapped = map.findNearestWalkablePoint(inside.x, inside.y, 12);
  assert(snapped, 'expected a nearby walkable point');
  assertEqual(map.canMoveTo(snapped.x, snapped.y, 12), true);
});

test('world: clear() drops chunks and the lookup cache', () => {
  const map = new CityMap(GENERATION);
  map.generateChunk(0, 0);
  map.clear();
  assertEqual(map.chunks.size, 0);
  assertEqual(map.getChunk(0, 0), undefined);
});

test('world: packChunkKey is unique across neighbours', () => {
  const keys = [
    packChunkKey(0, 0),
    packChunkKey(1, 0),
    packChunkKey(0, 1),
    packChunkKey(-1, -1),
    packChunkKey(-1, 0),
    packChunkKey(0, -1),
  ];
  assertEqual(new Set(keys).size, keys.length);
});

test('world: fine collision grid groups units by 64 px cells and recycles arrays', () => {
  const buckets = new Map();
  const pool = [];
  const a = { id: 1, x: 10, y: 10 };
  const b = { id: 2, x: COLLISION_CELL_PX + 10, y: 10 };
  const c = { id: 3, x: 10, y: COLLISION_CELL_PX + 10 };

  rebuildCollisionBuckets([a, b, c], buckets, pool);
  assertEqual(buckets.size, 3);
  assertEqual(buckets.get(packCollisionCell(0, 0))[0], a);
  assertEqual(buckets.get(packCollisionCell(1, 0))[0], b);
  assertEqual(buckets.get(packCollisionCell(0, 1))[0], c);

  rebuildCollisionBuckets([a], buckets, pool);
  assertEqual(buckets.size, 1);
  assertEqual(buckets.get(packCollisionCell(0, 0))[0], a);
  assert(pool.length >= 2, 'recycled collision buckets should return to the pool');
});

test('world: spatial buckets group units by chunk and recycle arrays', () => {
  const buckets = new Map();
  const pool = [];
  const span = CHUNK_SIZE * TILE_SIZE;
  const a = { id: 1, x: 10, y: 10 };
  const b = { id: 2, x: span + 10, y: 10 };
  const c = { id: 3, x: 10, y: span + 10 };

  rebuildSpatialBuckets([a, b, c], buckets, pool);
  assertEqual(buckets.size, 3);
  assertEqual(buckets.get(packChunkKey(0, 0))[0], a);
  assertEqual(buckets.get(packChunkKey(1, 0))[0], b);
  assertEqual(buckets.get(packChunkKey(0, 1))[0], c);

  rebuildSpatialBuckets([a], buckets, pool);
  assertEqual(buckets.size, 1);
  assertEqual(buckets.get(packChunkKey(0, 0))[0], a);
  assert(pool.length >= 2, 'recycled buckets should return to the pool');
});

test('world: incremental bucket sync moves only changed cells and drops removals', () => {
  const keys = [
    'npcs',
    'spatialBuckets',
    'bucketPool',
    'collisionBuckets',
    'collisionBucketPool',
    'bucketedUnits',
    'bucketSeen',
    'bucketSpatialMap',
    'bucketCollisionMap',
    'bucketNpcCount',
    'bucketsDirty',
  ];
  const saved = {};
  for (const key of keys) saved[key] = state[key];
  try {
    state.npcs = [];
    state.spatialBuckets = new Map();
    state.bucketPool = [];
    state.collisionBuckets = new Map();
    state.collisionBucketPool = [];
    state.bucketedUnits = new Set();
    state.bucketSeen = new Set();
    state.bucketSpatialMap = null;
    state.bucketCollisionMap = null;
    state.bucketNpcCount = -1;
    state.bucketsDirty = true;

    const span = CHUNK_SIZE * TILE_SIZE;
    const a = { id: 1, x: 10, y: 10 };
    const b = { id: 2, x: span + 10, y: 10 };
    state.npcs = [a, b];
    syncAllUnitBuckets();
    assertEqual(state.spatialBuckets.get(packChunkKey(0, 0))[0], a);
    assertEqual(state.collisionBuckets.get(packCollisionCell(0, 0))[0], a);

    a.x = COLLISION_CELL_PX + 10;
    syncAllUnitBuckets();
    assert(
      state.spatialBuckets.get(packChunkKey(0, 0)).includes(a),
      'same chunk keeps the unit'
    );
    assert(
      !state.collisionBuckets.has(packCollisionCell(0, 0)),
      'empty old 64 px cell is dropped'
    );
    assert(
      state.collisionBuckets.get(packCollisionCell(1, 0)).includes(a),
      'new 64 px cell is added'
    );

    state.npcs = [a];
    syncAllUnitBuckets();
    assertEqual(
      state.spatialBuckets.get(packChunkKey(1, 0)),
      undefined,
      'empty chunk buckets are dropped'
    );
  } finally {
    for (const key of keys) state[key] = saved[key];
  }
});

function buildLandmarkCity(seed = 98765, gridSize = 15) {
  const map = new CityMap({ ...GENERATION, seed, gridSize });
  for (let cy = 0; cy < gridSize; cy++) {
    for (let cx = 0; cx < gridSize; cx++) map.generateChunk(cx, cy);
  }
  const placed = assignCityLandmarks(map, seed, gridSize);
  return { map, placed };
}

test('world: landmarks exclude HQ corners and respect counts, spacing and income', () => {
  const gridSize = 15;
  const { map } = buildLandmarkCity(98765, gridSize);
  const byType = {};
  for (const chunk of map.chunks.values()) {
    if (!chunk.landmark) continue;
    (byType[chunk.landmark] ||= []).push(chunk);
  }
  const total = gridSize * gridSize;
  for (const type of Object.values(LandmarkType)) {
    const tuning = LANDMARK_TUNING[type];
    const expected = Math.max(1, Math.round(total * tuning.ratio));
    const chunks = byType[type] || [];
    assertEqual(chunks.length, expected, `${type} count`);
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      assertEqual(
        chunk.income,
        Math.round(chunk.baseIncome * tuning.incomeMultiplier),
        `${type} income multiplier`
      );
      for (let j = i + 1; j < chunks.length; j++) {
        const other = chunks[j];
        const distance = Math.max(
          Math.abs(chunk.cx - other.cx),
          Math.abs(chunk.cy - other.cy)
        );
        assert(distance >= LANDMARK_TUNING.minSameTypeDistance, `${type} spacing`);
      }
    }
  }

  const allLandmarks = [...map.chunks.values()].filter((chunk) => chunk.landmark);
  for (let i = 0; i < allLandmarks.length; i++) {
    for (let j = i + 1; j < allLandmarks.length; j++) {
      const a = allLandmarks[i];
      const b = allLandmarks[j];
      const distance = Math.max(Math.abs(a.cx - b.cx), Math.abs(a.cy - b.cy));
      assert(
        distance >= LANDMARK_TUNING.minLandmarkDistance,
        `landmarks ${a.cx},${a.cy} and ${b.cx},${b.cy} are adjacent`
      );
    }
  }

  const last = gridSize - 1;
  for (const [cx, cy] of [[0, 0], [last, 0], [0, last], [last, last]]) {
    assertEqual(map.getChunk(cx, cy).landmark, null, `HQ corner ${cx},${cy} must stay clear`);
  }
});

test('world: landmark placement is deterministic for a seed', () => {
  const a = buildLandmarkCity(555, 15).map;
  const b = buildLandmarkCity(555, 15).map;
  const signature = (map) =>
    [...map.chunks.values()]
      .map((chunk) => `${chunk.cx},${chunk.cy}:${chunk.landmark || ''}`)
      .join('|');
  assertEqual(signature(a), signature(b));
});

test('world: chunk.setLandmark applies the income multiplier from the base income', () => {
  const chunk = new DistrictChunk(2, 2, GENERATION);
  const base = chunk.income;
  assertEqual(chunk.landmark, null);
  assertEqual(chunk.setLandmark(LandmarkType.CASINO), true);
  assertEqual(chunk.landmark, LandmarkType.CASINO);
  assertEqual(chunk.income, Math.round(base * 4));

  const bank = new DistrictChunk(3, 2, GENERATION);
  const bankBase = bank.income;
  bank.setLandmark(LandmarkType.BANK);
  assertEqual(bank.income, Math.round(bankBase * 2));

  const armory = new DistrictChunk(4, 2, GENERATION);
  const armoryBase = armory.income;
  armory.setLandmark(LandmarkType.ARMORY);
  assertEqual(armory.income, armoryBase);
  assertEqual(armory.setLandmark('NOPE'), false);
});

test('world: landmark floors are 4-8 for banks/casinos and 3-6 for the rest', () => {
  const bankFloors = new Set();
  for (let cx = 0; cx < 8; cx++) {
    const bank = new DistrictChunk(cx, 2, GENERATION);
    bank.setLandmark(LandmarkType.BANK);
    const footprint = bank.landmarkFootprint();
    assert(footprint, 'bank needs a landmark footprint');
    assert(
      footprint.floors >= 4 && footprint.floors <= 8,
      `bank floors ${footprint.floors}`
    );
    bankFloors.add(footprint.floors);
    for (const { x, y } of footprint.tiles) {
      assertEqual(bank.elevation[y][x], footprint.floors, `bank tile ${x},${y}`);
    }
    const items = bank.buildingRenderList.filter((item) => item.footprint === footprint);
    assert(items.length > 0, 'bank anchor should have render items');
    for (const item of items) assertEqual(item.elev, footprint.floors, 'bank item floors');
  }
  assert(bankFloors.size > 1, 'bank floors should vary between 4 and 8');

  const casino = new DistrictChunk(3, 2, GENERATION);
  casino.setLandmark(LandmarkType.CASINO);
  const casinoFloors = casino.landmarkFootprint().floors;
  assert(casinoFloors >= 4 && casinoFloors <= 8, `casino floors ${casinoFloors}`);

  for (const type of [LandmarkType.ARMORY, LandmarkType.PRECINCT]) {
    const chunk = new DistrictChunk(4, 2, GENERATION);
    chunk.setLandmark(type);
    const footprint = chunk.landmarkFootprint();
    assert(
      footprint.floors >= 3 && footprint.floors <= 6,
      `${type} floors ${footprint.floors}`
    );
    for (const { x, y } of footprint.tiles) {
      assertEqual(chunk.elevation[y][x], footprint.floors, `${type} tile ${x},${y}`);
    }
  }
});
