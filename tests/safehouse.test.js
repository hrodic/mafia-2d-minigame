// Safehouse tests: build validation, construction, capture, upkeep and spawn gating.
import { test, assert, assertEqual, assertClose } from './harness.js';
import { Faction, UnitRank } from '../src/config/enums.js';
import { SAFEHOUSE_TUNING, safehouseLimit } from '../src/config/balance.js';
import { ALL_FACTION_SLOTS } from '../src/config/organizations.js';
import { CHUNK_PX } from '../src/config/constants.js';
import { state } from '../src/core/state.js';
import { addUnitToBuckets } from '../src/core/spatial.js';
import { CityMap } from '../src/world/city.js';
import { progressCapture } from '../src/sim/territory.js';
import {
  countActiveSafehouses,
  countFactionSafehouses,
  getFactionSafehouses,
  hasSafeSpawnPoint,
  processSafehouseConstruction,
  safehouseBuildCostForChunk,
  safehouseBuildState,
  safehouseUpkeepForChunk,
  safehouseUpkeepForFaction,
  tryStartSafehouseForBoss,
} from '../src/sim/safehouse.js';
import { buildSafehouseSpawnQueue, recruitUnit } from '../src/sim/units.js';
import { processHourlyTick } from '../src/sim/economy.js';
import { dispatchCommand } from '../src/sim/commands.js';

const KEYS = [
  'world',
  'npcs',
  'player',
  'treasuries',
  'factionAlive',
  'activeFactions',
  'playerSpawnCaps',
  'factionRecruitmentPrefs',
  'matchUnitCaps',
  'net',
  'currentGridSize',
  'floatingTexts',
  'spatialBuckets',
  'collisionBuckets',
  'matchStats',
  'tickDuration',
  'factionKillHeat',
  'policeRaids',
  'weather',
  'minimapCacheTimer',
  'economySummaryDirty',
  'economySummaryCache',
  'gameStarted',
  'gameOver',
];

function makeMap() {
  return new CityMap({
    seed: 515151,
    gridSize: 5,
    incomeTier: 'HIGH',
    activeFactions: ALL_FACTION_SLOTS,
  });
}

function prepareChunks(map) {
  for (let cy = 0; cy < 5; cy++) {
    for (let cx = 0; cx < 5; cx++) map.generateChunk(cx, cy);
  }
}

function own(map, faction, cx, cy, safehouse = null) {
  const chunk = map.getChunk(cx, cy);
  chunk.faction = faction;
  chunk.captureProgress = 0;
  chunk.capturingFaction = null;
  chunk.safehouse = safehouse;
  return chunk;
}

function bossOn(chunk) {
  state.player.x = (chunk.cx + 0.5) * CHUNK_PX;
  state.player.y = (chunk.cy + 0.5) * CHUNK_PX;
  state.player.alive = true;
}

function withSafehouseState(fn, opts = {}) {
  const saved = {};
  for (const key of KEYS) saved[key] = state[key];
  const map = opts.map || makeMap();
  prepareChunks(map);
  const zero = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
  };
  state.world = map;
  state.npcs = [];
  state.player = {
    ...saved.player,
    faction: Faction.PLAYER,
    rank: UnitRank.BOSS,
    x: (0.5) * CHUNK_PX,
    y: (0.5) * CHUNK_PX,
    hp: 800,
    maxHp: 800,
    alive: true,
    bodyRadius: 13.5,
  };
  state.treasuries = {
    [Faction.PLAYER]: 10000,
    [Faction.RIVAL_1]: 10000,
    [Faction.RIVAL_2]: 10000,
    [Faction.RIVAL_3]: 10000,
    ...(opts.treasuries || {}),
  };
  state.factionAlive = {
    [Faction.PLAYER]: true,
    [Faction.RIVAL_1]: true,
    [Faction.RIVAL_2]: true,
    [Faction.RIVAL_3]: true,
    ...(opts.factionAlive || {}),
  };
  state.activeFactions = [...ALL_FACTION_SLOTS];
  state.playerSpawnCaps = {
    [UnitRank.SOLDIER]: 16,
    [UnitRank.CAPTAIN]: 3,
    [UnitRank.UNDERBOSS]: 2,
  };
  state.factionRecruitmentPrefs = saved.factionRecruitmentPrefs;
  state.matchUnitCaps = saved.matchUnitCaps;
  state.net = null;
  state.currentGridSize = 5;
  state.floatingTexts = [];
  state.spatialBuckets = new Map();
  state.collisionBuckets = new Map();
  state.matchStats = {
    ticksElapsed: 0,
    peakTurf: { ...zero },
    totalCashEarned: { ...zero },
    raidsSurvived: { ...zero },
    landmarksCaptured: { ...zero },
  };
  state.tickDuration = 1;
  state.factionKillHeat = { ...zero };
  state.policeRaids = {};
  state.weather = saved.weather || { raining: false };
  state.minimapCacheTimer = 0;
  state.economySummaryDirty = true;
  state.economySummaryCache = null;
  state.gameStarted = true;
  state.gameOver = false;

  try {
    return fn({ map });
  } finally {
    for (const key of KEYS) state[key] = saved[key];
  }
}

test('safehouse: tuning and cap formula are locked', () => {
  assertEqual(SAFEHOUSE_TUNING.buildCostIncomeMultiplier, 2);
  assertEqual(SAFEHOUSE_TUNING.buildTicks, 3);
  assertEqual(SAFEHOUSE_TUNING.upkeepIncomePercent, 15);
  assertEqual(SAFEHOUSE_TUNING.captureTimeMultiplier, 4);
  assertEqual(SAFEHOUSE_TUNING.maxCount, 12);
  assertEqual(safehouseLimit(0), 1);
  assertEqual(safehouseLimit(1), 1);
  assertEqual(safehouseLimit(14), 1);
  assertEqual(safehouseLimit(15), 2);
  assertEqual(safehouseLimit(225), 12);
  assertEqual(safehouseLimit(9999), 12);
});

test('safehouse: build cost and upkeep scale with the underlying turf income', () => {
  withSafehouseState(({ map }) => {
    const low = own(map, Faction.PLAYER, 0, 0);
    const casino = own(map, Faction.PLAYER, 1, 0);
    low.income = 500;
    casino.income = 2500;
    assertEqual(safehouseBuildCostForChunk(low), 1000);
    assertEqual(safehouseBuildCostForChunk(casino), 5000);
    assertEqual(safehouseUpkeepForChunk(low), 75);
    assertEqual(safehouseUpkeepForChunk(casino), 375);
  });
});

test('safehouse: build validation and construction lifecycle', () => {
  withSafehouseState(({ map }) => {
    const chunk = own(map, Faction.PLAYER, 0, 0);
    bossOn(chunk);
    const cost = safehouseBuildCostForChunk(chunk);
    const upkeep = safehouseUpkeepForChunk(chunk);

    const before = safehouseBuildState(Faction.PLAYER);
    assert(before.canBuild, before.message);
    assertEqual(before.count, 0);
    assertEqual(before.limit, 1);
    assertEqual(before.cost, cost);
    assertEqual(before.upkeep, upkeep);

    assertEqual(tryStartSafehouseForBoss(Faction.PLAYER), true);
    assertEqual(state.treasuries[Faction.PLAYER], 10000 - cost);
    assertEqual(chunk.safehouse.status, 'building');
    assertEqual(chunk.safehouse.readyTick, 3);
    assertEqual(countFactionSafehouses(Faction.PLAYER), 1);
    assertEqual(countActiveSafehouses(Faction.PLAYER), 0);

    state.matchStats.ticksElapsed = 1;
    processSafehouseConstruction();
    assertEqual(chunk.safehouse.status, 'building');
    state.matchStats.ticksElapsed = 2;
    processSafehouseConstruction();
    assertEqual(chunk.safehouse.status, 'building');
    state.matchStats.ticksElapsed = 3;
    processSafehouseConstruction();
    assertEqual(chunk.safehouse.status, 'active');
    assertEqual(countActiveSafehouses(Faction.PLAYER), 1);
    assertEqual(safehouseUpkeepForFaction(Faction.PLAYER), upkeep);
  });
});

test('safehouse: BUILD_SAFEHOUSE command starts the project', () => {
  withSafehouseState(({ map }) => {
    const chunk = own(map, Faction.PLAYER, 0, 0);
    bossOn(chunk);
    const cost = safehouseBuildCostForChunk(chunk);
    assertEqual(dispatchCommand(Faction.PLAYER, { cmd: 'BUILD_SAFEHOUSE' }), true);
    assertEqual(chunk.safehouse.status, 'building');
    assertEqual(state.treasuries[Faction.PLAYER], 10000 - cost);
  });
});

test('safehouse: one project at a time and the cap counts the HQ', () => {
  withSafehouseState(({ map }) => {
    for (let cx = 0; cx < 15; cx++) own(map, Faction.PLAYER, cx % 5, Math.floor(cx / 5));
    const first = map.getChunk(0, 0);
    bossOn(first);
    assertEqual(safehouseBuildState(Faction.PLAYER).limit, 2);
    assertEqual(tryStartSafehouseForBoss(Faction.PLAYER), true);

    const second = map.getChunk(1, 0);
    bossOn(second);
    const blocked = safehouseBuildState(Faction.PLAYER);
    assertEqual(blocked.canBuild, false);
    assertEqual(blocked.reason, 'already-building');

    state.matchStats.ticksElapsed = 3;
    processSafehouseConstruction();
    assertEqual(tryStartSafehouseForBoss(Faction.PLAYER), true);
    assertEqual(countFactionSafehouses(Faction.PLAYER), 2);
    state.matchStats.ticksElapsed = 6;
    processSafehouseConstruction();

    bossOn(map.getChunk(2, 0));
    const atLimit = safehouseBuildState(Faction.PLAYER);
    assertEqual(atLimit.canBuild, false);
    assertEqual(atLimit.reason, 'limit');
  });
});

test('safehouse: enemy or active capture blocks construction', () => {
  withSafehouseState(({ map }) => {
    const chunk = own(map, Faction.PLAYER, 0, 0);
    bossOn(chunk);
    chunk.captureProgress = 0.4;
    assertEqual(safehouseBuildState(Faction.PLAYER).reason, 'capture');
    chunk.captureProgress = 0;
    chunk.capturingFaction = null;

    const enemy = {
      id: 90,
      faction: Faction.RIVAL_1,
      rank: UnitRank.SOLDIER,
      hp: 100,
      maxHp: 100,
      x: chunk.cx * CHUNK_PX + 20,
      y: chunk.cy * CHUNK_PX + 20,
    };
    state.npcs.push(enemy);
    addUnitToBuckets(enemy);
    assertEqual(safehouseBuildState(Faction.PLAYER).reason, 'enemy');
  });
});

test('safehouse: capture destroys an active Safehouse', () => {
  withSafehouseState(({ map }) => {
    const chunk = own(map, Faction.PLAYER, 0, 0, {
      status: 'active',
      readyTick: 0,
    });
    assertEqual(countActiveSafehouses(Faction.PLAYER), 1);
    state.player.alive = false;
    for (let i = 0; i < 3; i++) progressCapture(chunk, Faction.RIVAL_1, 1, 1);
    assertEqual(chunk.faction, Faction.PLAYER, 'Safehouse capture takes four normal ticks');
    progressCapture(chunk, Faction.RIVAL_1, 1, 1);
    assertEqual(chunk.faction, Faction.RIVAL_1);
    assertEqual(chunk.safehouse, null);
    assertEqual(countActiveSafehouses(Faction.PLAYER), 0);
  });
});

test('safehouse: recruitment only uses active Safehouse spawn points', () => {
  withSafehouseState(({ map }) => {
    const safe = own(map, Faction.PLAYER, 0, 0, { status: 'active', readyTick: 0 });
    own(map, Faction.PLAYER, 1, 0);
    state.treasuries[Faction.PLAYER] = 10000;
    const queue = buildSafehouseSpawnQueue(Faction.PLAYER);
    assertEqual(queue.length, 1);
    assertEqual(queue[0], safe);
    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER, true), true);
    assertEqual(state.npcs.length, 1);
    assertEqual(Math.floor(state.npcs[0].x / CHUNK_PX), 0);
    assertEqual(Math.floor(state.npcs[0].y / CHUNK_PX), 0);

    safe.safehouse = null;
    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER, true), false);
    assertEqual(state.npcs.length, 1, 'no Safehouse means no spawn');
  });
});

test('safehouse: a contested active Safehouse is not a safe spawn point', () => {
  withSafehouseState(({ map }) => {
    const chunk = own(map, Faction.PLAYER, 0, 0, { status: 'active', readyTick: 0 });
    assertEqual(hasSafeSpawnPoint(Faction.PLAYER), true);
    const enemy = {
      id: 91,
      faction: Faction.RIVAL_1,
      rank: UnitRank.SOLDIER,
      hp: 100,
      maxHp: 100,
      x: chunk.cx * CHUNK_PX + 20,
      y: chunk.cy * CHUNK_PX + 20,
    };
    state.npcs.push(enemy);
    addUnitToBuckets(enemy);
    assertEqual(hasSafeSpawnPoint(Faction.PLAYER), false);
  });
});

test('safehouse: active upkeep is charged in the hourly economy summary', () => {
  withSafehouseState(({ map }) => {
    const safehouse = own(map, Faction.PLAYER, 0, 0, { status: 'active', readyTick: 0 });
    for (let i = 1; i < 10; i++) {
      own(map, Faction.PLAYER, i % 5, Math.floor(i / 5));
    }
    processHourlyTick();
    const summary = state.economySummaryCache?.summary;
    assert(summary, 'summary cached after the tick');
    const row = summary.factions[Faction.PLAYER];
    assertEqual(row.safehouseCount, 1);
    assertEqual(row.activeSafehouseCount, 1);
    assertEqual(row.safehouseUpkeep, safehouseUpkeepForChunk(safehouse));
    assertEqual(
      row.totalExpenses,
      row.upkeep +
        row.safehouseUpkeep +
        row.legalAdminCost +
        row.crewCorruptionCost +
        row.turfAdminCost
    );
  });
});
