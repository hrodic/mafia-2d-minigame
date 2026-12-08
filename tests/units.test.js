// Unit recruitment tests: caps, spawn stats, costs, treasury and recruit limits.
import { test, assert, assertEqual, assertDeepEqual } from './harness.js';
import { Faction, UnitRank, TileType, PropType } from '../src/config/enums.js';
import {
  COST_SOLDIER,
  COST_CAPTAIN,
  COST_UNDERBOSS,
  BOSS_MAX_HP,
  MAX_BOSS_ARMOR,
} from '../src/config/balance.js';
import { ALL_FACTION_SLOTS } from '../src/config/organizations.js';
import { CHUNK_PX, CHUNK_SIZE, TILE_SIZE } from '../src/config/constants.js';
import { GLOBAL_STANCE, createFactionTactics } from '../src/config/tactics.js';
import { state } from '../src/core/state.js';
import { on } from '../src/core/events.js';
import { CityMap, packChunkKey } from '../src/world/city.js';
import {
  COLLISION_CELL_PX,
  packCollisionCell,
} from '../src/core/spatial.js';
import { onUnitRecruited } from '../src/render/recruitFx.js';
import {
  getUnitCaps,
  getFactionSupportedCaps,
  getFactionRankLimit,
  resetDefaultPlayerSpawnCaps,
  clampPlayerSpawnCaps,
  chooseBalancedRecruitRank,
  buildSpawnQueue,
  getFactionOwnedChunks,
  spawnUnitInChunk,
  recruitUnit,
} from '../src/sim/units.js';

const STATE_KEYS = [
  'world',
  'npcs',
  'nextNpcId',
  'treasuries',
  'factionAlive',
  'player',
  'playerSpawnCaps',
  'factionRecruitmentPrefs',
  'matchUnitCaps',
  'net',
  'currentGridSize',
  'floatingTexts',
  'spatialBuckets',
  'collisionBuckets',
  'collisionBucketPool',
  'factionTactics',
];

function withUnitsState(opts, fn) {
  const saved = {};
  for (const key of STATE_KEYS) saved[key] = state[key];

  const map =
    opts.map ||
    new CityMap({ seed: 424242, gridSize: 15, incomeTier: 'HIGH', activeFactions: ALL_FACTION_SLOTS });
  state.world = map;
  state.npcs = [];
  state.nextNpcId = 1;
  state.treasuries = { ...saved.treasuries, ...(opts.treasuries || {}) };
  state.factionAlive = { ...saved.factionAlive, ...(opts.factionAlive || {}) };
  state.player = { ...saved.player, x: 0, y: 0, alive: false, ...(opts.player || {}) };
  state.playerSpawnCaps = { ...saved.playerSpawnCaps, ...(opts.playerSpawnCaps || {}) };
  state.factionRecruitmentPrefs = JSON.parse(JSON.stringify(saved.factionRecruitmentPrefs));
  state.matchUnitCaps = opts.matchUnitCaps ? { ...opts.matchUnitCaps } : null;
  state.net = opts.net || null;
  state.currentGridSize = opts.currentGridSize ?? 15;
  state.floatingTexts = [];
  state.spatialBuckets = new Map();
  state.collisionBuckets = new Map();
  state.collisionBucketPool = [];
  state.factionTactics = {};
  for (const faction of ALL_FACTION_SLOTS) state.factionTactics[faction] = createFactionTactics();

  const events = [];
  const unsubscribers = [
    on('unit:recruited', (payload) => events.push({ type: 'unit:recruited', payload })),
    // Mirror production wiring so the floating-text assertion stays meaningful.
    on('unit:recruited', onUnitRecruited),
  ];

  try {
    return fn({ map, events });
  } finally {
    for (const unsubscribe of unsubscribers) unsubscribe();
    for (const key of STATE_KEYS) state[key] = saved[key];
  }
}

function ownedChunk(map, faction = Faction.PLAYER, cx = 0, cy = 0) {
  const chunk = map.generateChunk(cx, cy);
  chunk.faction = faction;
  // Test-owned turf is treated as an active Safehouse so recruitUnit can spawn.
  chunk.safehouse = { status: 'active', readyTick: 0 };
  return chunk;
}

function eventsOf(events, type) {
  return events.filter((entry) => entry.type === type);
}

function enemyAt(id, x, y) {
  return {
    id,
    faction: Faction.RIVAL_1,
    rank: UnitRank.SOLDIER,
    hp: 10,
    maxHp: 10,
    x,
    y,
  };
}

function spawnedChunk(map, unit) {
  const tile = map.worldToTile(unit.x, unit.y);
  return { cx: tile.cx, cy: tile.cy };
}

test('units: caps scale with controlled turf and the full-map ceiling', () => {
  withUnitsState({ map: { chunks: { size: 100 } } }, () => {
    assertDeepEqual(getUnitCaps(), {
      totalNeighborhoods: 100,
      maxSoldiers: 85,
      maxCaptains: 24,
      maxUnderbosses: 12,
    });
  });
  withUnitsState({ map: { chunks: { size: 0 } }, currentGridSize: 10 }, () => {
    assertEqual(getUnitCaps().totalNeighborhoods, 100);
  });
  withUnitsState({ map: { chunks: { size: 0 } }, currentGridSize: 3 }, () => {
    assertEqual(getUnitCaps().totalNeighborhoods, 25);
  });
});

test('units: full-map caps use the territory support curve', () => {
  withUnitsState({ map: { chunks: { size: 25 } } }, () => {
    assertDeepEqual(getUnitCaps(), {
      totalNeighborhoods: 25,
      maxSoldiers: 22,
      maxCaptains: 6,
      maxUnderbosses: 3,
    });
  });

  withUnitsState({ map: { chunks: { size: 625 } } }, () => {
    assertDeepEqual(getUnitCaps(), {
      totalNeighborhoods: 625,
      maxSoldiers: 463,
      maxCaptains: 132,
      maxUnderbosses: 66,
    });
  });

  withUnitsState(
    {
      map: { chunks: { size: 25 } },
      playerSpawnCaps: {
        [UnitRank.SOLDIER]: 0,
        [UnitRank.CAPTAIN]: 0,
        [UnitRank.UNDERBOSS]: 0,
      },
    },
    () => {
      clampPlayerSpawnCaps();
      assertEqual(state.playerSpawnCaps[UnitRank.SOLDIER], 0);
      assertEqual(state.playerSpawnCaps[UnitRank.CAPTAIN], 0);
      assertEqual(state.playerSpawnCaps[UnitRank.UNDERBOSS], 0);
    }
  );
});

test('units: supported caps follow the turf a faction actually owns', () => {
  withUnitsState(
    {
      map: new CityMap({
        seed: 778899,
        gridSize: 5,
        incomeTier: 'HIGH',
        activeFactions: ALL_FACTION_SLOTS,
      }),
    },
    ({ map }) => {
      for (let cy = 0; cy < 5; cy++) {
        for (let cx = 0; cx < 5; cx++) {
          if (cx === 0 && cy === 0) ownedChunk(map, Faction.PLAYER, cx, cy);
          else map.generateChunk(cx, cy);
        }
      }
      assertDeepEqual(getFactionSupportedCaps(Faction.PLAYER), {
        maxUnderbosses: 0,
        maxCaptains: 0,
        maxSoldiers: 4,
      });
      assertEqual(getFactionRankLimit(Faction.PLAYER, UnitRank.SOLDIER), 4);
      assertEqual(getFactionRankLimit(Faction.PLAYER, UnitRank.CAPTAIN), 0);
      assertEqual(getFactionRankLimit(Faction.PLAYER, UnitRank.UNDERBOSS), 0);

      for (let i = 1; i < 25; i++) {
        const chunk = map.getChunk(i % 5, Math.floor(i / 5));
        chunk.faction = Faction.PLAYER;
      }
      assertDeepEqual(getFactionSupportedCaps(Faction.PLAYER), {
        maxUnderbosses: 2,
        maxCaptains: 5,
        maxSoldiers: 21,
      });
      assertEqual(getFactionRankLimit(Faction.PLAYER, UnitRank.SOLDIER), 21);
      state.playerSpawnCaps[UnitRank.SOLDIER] = 6;
      assertEqual(getFactionRankLimit(Faction.PLAYER, UnitRank.SOLDIER), 6);
    }
  );
});

test('units: match-configured caps lower the grid ceiling', () => {
  withUnitsState(
    {
      map: { chunks: { size: 225 } },
      matchUnitCaps: { maxSoldiers: 140, maxCaptains: 20, maxUnderbosses: 10 },
    },
    () => {
      assertDeepEqual(getUnitCaps(), {
        totalNeighborhoods: 225,
        maxSoldiers: 140,
        maxCaptains: 20,
        maxUnderbosses: 10,
      });
    }
  );

  withUnitsState(
    {
      map: { chunks: { size: 225 } },
      matchUnitCaps: { maxSoldiers: 999, maxCaptains: 999, maxUnderbosses: 999 },
    },
    () => {
      assertDeepEqual(getUnitCaps(), {
        totalNeighborhoods: 225,
        maxSoldiers: 183,
        maxCaptains: 52,
        maxUnderbosses: 26,
      });
    }
  );
});

test('units: clamp keeps player spawn caps within full-map limits and above minimums', () => {
  withUnitsState(
    {
      map: { chunks: { size: 100 } },
      playerSpawnCaps: { [UnitRank.SOLDIER]: 999, [UnitRank.CAPTAIN]: 0, [UnitRank.UNDERBOSS]: 5 },
    },
    () => {
      clampPlayerSpawnCaps();
      assertEqual(state.playerSpawnCaps[UnitRank.SOLDIER], 85);
      assertEqual(state.playerSpawnCaps[UnitRank.CAPTAIN], 0);
      assertEqual(state.playerSpawnCaps[UnitRank.UNDERBOSS], 5);
    }
  );
});

test('units: default caps give every faction the full quota', () => {
  withUnitsState(
    {
      map: { chunks: { size: 100 } },
      net: { isHumanFaction: (faction) => faction === Faction.RIVAL_1 },
    },
    () => {
      resetDefaultPlayerSpawnCaps();
      assertEqual(state.playerSpawnCaps[UnitRank.SOLDIER], 85);
      assertEqual(state.playerSpawnCaps[UnitRank.CAPTAIN], 24);
      assertEqual(state.playerSpawnCaps[UnitRank.UNDERBOSS], 12);

      const prefs = state.factionRecruitmentPrefs;
      assertEqual(prefs[Faction.PLAYER].caps[UnitRank.SOLDIER], 85);
      assertEqual(prefs[Faction.RIVAL_1].caps[UnitRank.SOLDIER], 85);
      assertEqual(prefs[Faction.RIVAL_2].caps[UnitRank.SOLDIER], 85);
      assertEqual(prefs[Faction.RIVAL_2].caps[UnitRank.CAPTAIN], 24);
      assertEqual(prefs[Faction.RIVAL_2].caps[UnitRank.UNDERBOSS], 12);
      assertEqual(prefs[Faction.RIVAL_3].autoSoldier, true);
    }
  );
});

test('units: soldiers and captains spawn with the correct stats', () => {
  withUnitsState({}, ({ map }) => {
    const chunk = map.generateChunk(0, 0);
    const soldier = spawnUnitInChunk(Faction.PLAYER, chunk, UnitRank.SOLDIER);
    assert(soldier, 'soldier should spawn on a road tile');
    assertEqual(soldier.faction, Faction.PLAYER);
    assertEqual(soldier.rank, UnitRank.SOLDIER);
    assertEqual(soldier.hp, 350);
    assertEqual(soldier.maxHp, 350);
    assertEqual(soldier.minDmg, 15);
    assertEqual(soldier.maxDmg, 25);
    assertEqual(soldier.armor, 0);
    assertEqual(soldier.maxArmor, 0);
    assertEqual(soldier.bodyRadius, 11);
    assertEqual(soldier.id, 1);
    assertEqual(soldier.ammo, undefined, 'soldiers do not carry pistol ammo');
    assertEqual(soldier.reloadTimer, undefined, 'soldiers have no reload state');
    assertEqual(state.npcs.length, 1);

    const captain = spawnUnitInChunk(Faction.PLAYER, chunk, UnitRank.CAPTAIN);
    assertEqual(captain.hp, 600);
    assertEqual(captain.armor, 100);
    assertEqual(captain.maxArmor, 100);
    assertEqual(captain.minDmg, 20);
    assertEqual(captain.maxDmg, 30);
    assertEqual(captain.bodyRadius, 12);
    assertEqual(captain.id, 2);
    assertEqual(captain.ammo, undefined, 'captains do not carry pistol ammo');
    assertEqual(captain.reloadTimer, undefined, 'captains have no reload state');
  });
});

test('units: underbosses spawn with armor and higher damage', () => {
  withUnitsState({}, ({ map }) => {
    const chunk = map.generateChunk(0, 0);
    const underboss = spawnUnitInChunk(Faction.PLAYER, chunk, UnitRank.UNDERBOSS);
    assertEqual(underboss.hp, 800);
    assertEqual(underboss.armor, 200);
    assertEqual(underboss.maxArmor, 200);
    assertEqual(underboss.minDmg, 25);
    assertEqual(underboss.maxDmg, 35);
    assertEqual(underboss.bodyRadius, 12.8);
    assertEqual(underboss.ammo, 10);
    assertEqual(underboss.reloadTimer, 0);
  });
});

test('units: cops spawn with a pistol, armor and no upkeep', () => {
  withUnitsState({}, ({ map }) => {
    const chunk = map.generateChunk(0, 0);
    const cop = spawnUnitInChunk(Faction.POLICE, chunk, UnitRank.COP);
    assertEqual(cop.faction, Faction.POLICE);
    assertEqual(cop.rank, UnitRank.COP);
    assertEqual(cop.hp, 450);
    assertEqual(cop.armor, 100);
    assertEqual(cop.maxArmor, 100);
    assertEqual(cop.bodyRadius, 12);
    assertEqual(cop.speed, 130);
    assertEqual(cop.weapon, 'pistol');
    assertEqual(cop.ammo, 10);
    assertEqual(cop.reloadTimer, 0);
    assertEqual(cop.spareMags, undefined, 'cops reload freely like other AI shooters');
    assertEqual(cop.policeTarget, undefined, 'raid assignment is set by the police layer');
  });
});

test('units: special forces spawn with double armor and an MP9', () => {
  withUnitsState({}, ({ map }) => {
    const chunk = map.generateChunk(0, 0);
    const sf = spawnUnitInChunk(Faction.POLICE, chunk, UnitRank.SPECIAL_FORCE);
    assertEqual(sf.faction, Faction.POLICE);
    assertEqual(sf.rank, UnitRank.SPECIAL_FORCE);
    assertEqual(sf.hp, 450);
    assertEqual(sf.armor, 300);
    assertEqual(sf.maxArmor, 300);
    assertEqual(sf.bodyRadius, 12);
    assertEqual(sf.speed, 125);
    assertEqual(sf.weapon, 'mp9');
    assertEqual(sf.ammo, 20);
    assertEqual(sf.reloadTimer, 0);
    assertEqual(sf.mp9Owned, true);
  });
});

test('units: bosses spawn unarmed at 130 whether AI or human-controlled', () => {
  withUnitsState({}, ({ map }) => {
    const chunk = map.generateChunk(14, 0);
    const boss = spawnUnitInChunk(Faction.RIVAL_1, chunk, UnitRank.BOSS);
    assertEqual(boss.hp, BOSS_MAX_HP);
    assertEqual(boss.maxArmor, MAX_BOSS_ARMOR);
    assertEqual(boss.bodyRadius, 13.5);
    assertEqual(boss.speed, 130);
    assertEqual(boss.humanPeerId, null);
    assertEqual(boss.weapon, 'knife');
    assertEqual(boss.pistolOwned, false);
    assertEqual(boss.ammo, 0);
    assertEqual(boss.reloadTimer, 0);
  });
  withUnitsState({ net: { getPeerForFaction: () => 'peer-x' } }, ({ map }) => {
    const chunk = map.generateChunk(14, 0);
    const boss = spawnUnitInChunk(Faction.RIVAL_1, chunk, UnitRank.BOSS);
    assertEqual(boss.speed, 130);
    assertEqual(boss.humanPeerId, 'peer-x');
  });
});

test('units: recruiting charges the treasury and spawns a unit', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map, events }) => {
    ownedChunk(map, Faction.PLAYER);
    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), true);
    assertEqual(state.treasuries[Faction.PLAYER], 10000 - COST_SOLDIER);
    assertEqual(state.npcs.length, 1);
    assertEqual(state.npcs[0].rank, UnitRank.SOLDIER);
    assertEqual(state.floatingTexts.length, 1);

    const recruited = eventsOf(events, 'unit:recruited');
    assertEqual(recruited.length, 1);
    assertEqual(recruited[0].payload.unit, state.npcs[0]);
    assertEqual(recruited[0].payload.faction, Faction.PLAYER);
    assertEqual(recruited[0].payload.rank, UnitRank.SOLDIER);
    assertEqual(recruited[0].payload.cost, COST_SOLDIER);

    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER, true), true);
    assertEqual(state.floatingTexts.length, 1, 'silent recruit should not float text');
    assertEqual(eventsOf(events, 'unit:recruited').length, 1, 'silent recruit should not emit');
    assertEqual(state.treasuries[Faction.PLAYER], 10000 - COST_SOLDIER * 2);
  });
});

test('units: defend reinforcements spawn one block behind a contested threat', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    const threatened = ownedChunk(map, Faction.PLAYER, 0, 0);
    const safeNear = ownedChunk(map, Faction.PLAYER, 1, 0);
    ownedChunk(map, Faction.PLAYER, 10, 10);
    const enemies = [enemyAt(101, 100, 100), enemyAt(102, 120, 100), enemyAt(103, 140, 100)];
    state.npcs.push(...enemies);
    state.spatialBuckets.set(packChunkKey(0, 0), enemies);

    const record = state.factionTactics[Faction.PLAYER];
    record.globalStance = GLOBAL_STANCE.DEFEND;
    record.threatenedChunks = [threatened];

    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), true);
    const unit = state.npcs[state.npcs.length - 1];
    const spawn = spawnedChunk(map, unit);
    assertEqual(spawn.cx, safeNear.cx);
    assertEqual(spawn.cy, safeNear.cy);
  });
});

test('units: defend reinforcements spawn on a safe threatened block', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    const threatened = ownedChunk(map, Faction.PLAYER, 0, 0);
    ownedChunk(map, Faction.PLAYER, 10, 10);

    const record = state.factionTactics[Faction.PLAYER];
    record.globalStance = GLOBAL_STANCE.DEFEND;
    record.threatenedChunks = [threatened];

    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), true);
    const spawn = spawnedChunk(map, state.npcs[state.npcs.length - 1]);
    assertEqual(spawn.cx, 0);
    assertEqual(spawn.cy, 0);
  });
});

test('units: defend reinforcements without a threat spawn on the nearest owned border', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    const near = ownedChunk(map, Faction.PLAYER, 0, 0);
    ownedChunk(map, Faction.PLAYER, 10, 10);

    const record = state.factionTactics[Faction.PLAYER];
    record.globalStance = GLOBAL_STANCE.DEFEND;
    record.bossX = near.cx * CHUNK_PX + CHUNK_PX / 2;
    record.bossY = near.cy * CHUNK_PX + CHUNK_PX / 2;

    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), true);
    const spawn = spawnedChunk(map, state.npcs[state.npcs.length - 1]);
    assertEqual(spawn.cx, 0);
    assertEqual(spawn.cy, 0);
  });
});
test('units: recruitment falls back to another owned chunk when the chosen chunk is full', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    const primary = ownedChunk(map, Faction.PLAYER, 0, 0);
    primary.spawnPoints = [];
    const fallback = ownedChunk(map, Faction.PLAYER, 1, 0);
    state.player = {
      ...state.player,
      alive: true,
      x: primary.cx * CHUNK_PX + CHUNK_PX / 2,
      y: primary.cy * CHUNK_PX + CHUNK_PX / 2,
    };

    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), true);
    const unit = state.npcs[state.npcs.length - 1];
    const tile = map.worldToTile(unit.x, unit.y);
    assertEqual(tile.cx, fallback.cx, 'fallback chunk x');
    assertEqual(tile.cy, fallback.cy, 'fallback chunk y');
  });
});

test('units: recruitment still spawns when every normal spawn tile is full', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    const primary = ownedChunk(map, Faction.PLAYER, 0, 0);
    const fallback = ownedChunk(map, Faction.PLAYER, 1, 0);
    primary.spawnPoints = [];
    fallback.spawnPoints = [];
    state.player = {
      ...state.player,
      alive: true,
      x: primary.cx * CHUNK_PX + CHUNK_PX / 2,
      y: primary.cy * CHUNK_PX + CHUNK_PX / 2,
    };

    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), true);
    assertEqual(state.npcs.length, 1, 'owned turf always gets a last-resort spawn');
    assertEqual(state.treasuries[Faction.PLAYER], 10000 - COST_SOLDIER);
  });
});

test('units: balanced recruitment picks the most under-filled rank relative to caps', () => {
  const limits = {
    [UnitRank.UNDERBOSS]: 1,
    [UnitRank.CAPTAIN]: 2,
    [UnitRank.SOLDIER]: 12,
  };
  const counts = { underbosses: 0, captains: 0, soldiers: 0 };
  assertEqual(chooseBalancedRecruitRank(Faction.PLAYER, counts, limits), UnitRank.SOLDIER);
  counts.soldiers = 12;
  assertEqual(chooseBalancedRecruitRank(Faction.PLAYER, counts, limits), UnitRank.CAPTAIN);
  counts.captains = 2;
  assertEqual(chooseBalancedRecruitRank(Faction.PLAYER, counts, limits), UnitRank.UNDERBOSS);
  counts.underbosses = 1;
  assertEqual(chooseBalancedRecruitRank(Faction.PLAYER, counts, limits), null);
  assertEqual(
    chooseBalancedRecruitRank(Faction.PLAYER, counts, limits, null, new Set([UnitRank.UNDERBOSS])),
    null,
    'blocked ranks are skipped'
  );
});

test('units: Expand spawn queue prioritizes neutral frontier, then enemy frontier, then boss turf', () => {
  withUnitsState({}, ({ map }) => {
    const neutralFrontier = ownedChunk(map, Faction.PLAYER, 2, 2);
    ownedChunk(map, Faction.NEUTRAL, 2, 1);
    const enemyFrontier = ownedChunk(map, Faction.PLAYER, 5, 5);
    ownedChunk(map, Faction.RIVAL_1, 6, 5);
    const bossChunk = ownedChunk(map, Faction.PLAYER, 0, 0);
    const fallback = ownedChunk(map, Faction.PLAYER, 10, 10);
    state.player = {
      ...state.player,
      alive: true,
      x: bossChunk.cx * CHUNK_PX + CHUNK_PX / 2,
      y: bossChunk.cy * CHUNK_PX + CHUNK_PX / 2,
    };
    state.factionTactics[Faction.PLAYER].globalStance = GLOBAL_STANCE.EXPAND;

    const queue = buildSpawnQueue(Faction.PLAYER, getFactionOwnedChunks(Faction.PLAYER));
    assertEqual(queue[0], neutralFrontier);
    assertEqual(queue[1], enemyFrontier);
    assertEqual(queue[2], bossChunk);
    assert(queue.includes(fallback));
  });
});

test('units: Defend spawn queue excludes contested blocks and prioritizes safe support', () => {
  withUnitsState({}, ({ map }) => {
    const mostNeeded = ownedChunk(map, Faction.PLAYER, 2, 2);
    ownedChunk(map, Faction.RIVAL_1, 2, 1);
    const secondNeeded = ownedChunk(map, Faction.PLAYER, 5, 5);
    ownedChunk(map, Faction.RIVAL_1, 6, 5);
    const safeSupport = ownedChunk(map, Faction.PLAYER, 2, 3);
    const enemyFrontier = ownedChunk(map, Faction.PLAYER, 11, 11);
    ownedChunk(map, Faction.RIVAL_1, 12, 11);
    const neutralFrontier = ownedChunk(map, Faction.PLAYER, 8, 8);
    ownedChunk(map, Faction.NEUTRAL, 8, 7);
    const bossChunk = ownedChunk(map, Faction.PLAYER, 0, 0);

    state.spatialBuckets.set(
      packChunkKey(mostNeeded.cx, mostNeeded.cy),
      [101, 102].map((id, i) =>
        enemyAt(id, mostNeeded.cx * CHUNK_PX + 100 + i * 20, mostNeeded.cy * CHUNK_PX + 100)
      )
    );
    state.spatialBuckets.set(
      packChunkKey(secondNeeded.cx, secondNeeded.cy),
      [
        enemyAt(
          103,
          secondNeeded.cx * CHUNK_PX + 100,
          secondNeeded.cy * CHUNK_PX + 100
        ),
      ]
    );
    state.player = {
      ...state.player,
      alive: true,
      x: bossChunk.cx * CHUNK_PX + CHUNK_PX / 2,
      y: bossChunk.cy * CHUNK_PX + CHUNK_PX / 2,
    };
    const record = state.factionTactics[Faction.PLAYER];
    record.globalStance = GLOBAL_STANCE.DEFEND;
    record.threatenedChunks = [secondNeeded, mostNeeded];

    const queue = buildSpawnQueue(Faction.PLAYER, getFactionOwnedChunks(Faction.PLAYER));
    assert(!queue.includes(mostNeeded), 'contested threatened block must not be a spawn target');
    assert(!queue.includes(secondNeeded), 'second contested block must not be a spawn target');
    assertEqual(queue[0], safeSupport);
    assertEqual(queue[1], enemyFrontier);
    assertEqual(queue[2], neutralFrontier);
  });
});

test('units: spawn placement uses friendly separation for same-faction units', () => {
  withUnitsState({}, ({ map }) => {
    const chunk = ownedChunk(map, Faction.PLAYER, 0, 0);
    const x = chunk.cx * CHUNK_PX + TILE_SIZE * 0.5;
    const y = chunk.cy * CHUNK_PX + TILE_SIZE * 0.5;
    chunk.spawnPoints = [{ x, y }];
    const ally = {
      id: 99,
      faction: Faction.PLAYER,
      rank: UnitRank.SOLDIER,
      bodyRadius: 11,
      x: x + 15,
      y,
      hp: 10,
      maxHp: 10,
    };
    state.npcs.push(ally);
    state.spatialBuckets.set(packChunkKey(0, 0), [ally]);

    const unit = spawnUnitInChunk(Faction.PLAYER, chunk, UnitRank.SOLDIER);
    assert(unit, 'friendly half-separation should allow the nearby spawn');
    assertEqual(unit.x, x);
    assertEqual(unit.y, y);
  });
});

test('units: defend fallback skips blocks with any enemy presence', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    const threatened = ownedChunk(map, Faction.PLAYER, 0, 0);
    threatened.spawnPoints = [];
    const unsafeNear = ownedChunk(map, Faction.PLAYER, 1, 0);
    const safeFar = ownedChunk(map, Faction.PLAYER, 5, 5);
    const enemies = [
      enemyAt(201, CHUNK_PX + 100, 100),
      enemyAt(202, CHUNK_PX + 120, 100),
      enemyAt(203, CHUNK_PX + 140, 100),
    ];
    state.npcs.push(...enemies);
    state.spatialBuckets.set(packChunkKey(1, 0), enemies);

    const record = state.factionTactics[Faction.PLAYER];
    record.globalStance = GLOBAL_STANCE.DEFEND;
    record.threatenedChunks = [threatened];

    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), true);
    const unit = state.npcs[state.npcs.length - 1];
    const spawn = map.worldToTile(unit.x, unit.y);
    assertEqual(spawn.cx, safeFar.cx);
    assertEqual(spawn.cy, safeFar.cy);
    assertEqual(unsafeNear.faction, Faction.PLAYER, 'contested block remains owned but is skipped');
  });
});

test('units: spawn points exclude enclosed walkable courtyards', () => {
  withUnitsState({}, ({ map }) => {
    const chunk = ownedChunk(map, Faction.PLAYER, 0, 0);
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        chunk.ground[ly][lx] = TileType.BUILDING;
        chunk.solidMask[ly * CHUNK_SIZE + lx] = 1;
        chunk.props[ly][lx] = PropType.NONE;
      }
    }
    const openTile = (lx, ly) => {
      chunk.ground[ly][lx] = TileType.PLAZA;
      chunk.solidMask[ly * CHUNK_SIZE + lx] = 0;
    };
    openTile(0, 0);
    openTile(7, 7);

    const unit = spawnUnitInChunk(Faction.PLAYER, chunk, UnitRank.SOLDIER);
    assert(unit, 'a unit should spawn on the reachable road tile');
    const tile = map.worldToTile(unit.x, unit.y);
    assertEqual(tile.lx, 0);
    assertEqual(tile.ly, 0);
  });
});

test('units: Expand skips a contested block when a safe owned block exists', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    const primary = ownedChunk(map, Faction.PLAYER, 0, 0);
    const safeFar = ownedChunk(map, Faction.PLAYER, 5, 5);
    const enemies = [
      enemyAt(211, 100, 100),
      enemyAt(212, 120, 100),
      enemyAt(213, 140, 100),
    ];
    state.npcs.push(...enemies);
    state.spatialBuckets.set(packChunkKey(0, 0), enemies);
    state.player = {
      ...state.player,
      alive: true,
      x: primary.cx * CHUNK_PX + CHUNK_PX / 2,
      y: primary.cy * CHUNK_PX + CHUNK_PX / 2,
    };

    assertEqual(state.factionTactics[Faction.PLAYER].globalStance, GLOBAL_STANCE.EXPAND);
    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), true);
    const unit = state.npcs[state.npcs.length - 1];
    const spawn = map.worldToTile(unit.x, unit.y);
    assertEqual(spawn.cx, safeFar.cx);
    assertEqual(spawn.cy, safeFar.cy);
  });
});

test('units: a single living enemy blocks spawn on that block', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    const contested = ownedChunk(map, Faction.PLAYER, 0, 0);
    const safe = ownedChunk(map, Faction.PLAYER, 1, 0);
    const enemy = enemyAt(220, 100, 100);
    state.npcs.push(enemy);
    state.spatialBuckets.set(packChunkKey(0, 0), [enemy]);
    state.player = {
      ...state.player,
      alive: true,
      x: contested.cx * CHUNK_PX + CHUNK_PX / 2,
      y: contested.cy * CHUNK_PX + CHUNK_PX / 2,
    };

    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), true);
    const spawn = spawnedChunk(map, state.npcs[state.npcs.length - 1]);
    assertEqual(spawn.cx, safe.cx);
    assertEqual(spawn.cy, safe.cy);
  });
});

test('units: active capture progress blocks spawn on that block', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    const contested = ownedChunk(map, Faction.PLAYER, 0, 0);
    contested.captureProgress = 0.35;
    contested.capturingFaction = Faction.RIVAL_1;
    const safe = ownedChunk(map, Faction.PLAYER, 1, 0);
    state.player = {
      ...state.player,
      alive: true,
      x: contested.cx * CHUNK_PX + CHUNK_PX / 2,
      y: contested.cy * CHUNK_PX + CHUNK_PX / 2,
    };

    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), true);
    const spawn = spawnedChunk(map, state.npcs[state.npcs.length - 1]);
    assertEqual(spawn.cx, safe.cx);
    assertEqual(spawn.cy, safe.cy);
  });
});

test('units: contested Safehouses block recruitment instead of using arbitrary turf', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    const a = ownedChunk(map, Faction.PLAYER, 0, 0);
    const b = ownedChunk(map, Faction.PLAYER, 1, 0);
    a.captureProgress = 0.2;
    a.capturingFaction = Faction.RIVAL_1;
    b.captureProgress = 0.1;
    b.capturingFaction = Faction.RIVAL_1;
    state.player = {
      ...state.player,
      alive: true,
      x: b.cx * CHUNK_PX + CHUNK_PX / 2,
      y: b.cy * CHUNK_PX + CHUNK_PX / 2,
    };

    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), false);
    assertEqual(state.npcs.length, 0);
    assertEqual(state.treasuries[Faction.PLAYER], 10000);
  });
});

test('units: spawning immediately indexes the new unit in spatial buckets', () => {
  withUnitsState({}, ({ map }) => {
    const chunk = ownedChunk(map, Faction.RIVAL_1, 0, 0);
    const unit = spawnUnitInChunk(Faction.RIVAL_1, chunk, UnitRank.SOLDIER);
    assert(unit, 'unit should spawn');
    const bucket = state.spatialBuckets.get(packChunkKey(0, 0));
    assert(bucket && bucket.includes(unit), 'new unit should be visible to same-step collision');
    const cellBucket = state.collisionBuckets.get(
      packCollisionCell(
        Math.floor(unit.x / COLLISION_CELL_PX),
        Math.floor(unit.y / COLLISION_CELL_PX)
      )
    );
    assert(cellBucket && cellBucket.includes(unit), 'new unit should enter the fine collision grid');
  });
});

test('units: captain and underboss recruitment costs match the balance table', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    for (let cx = 0; cx < 10; cx++) ownedChunk(map, Faction.PLAYER, cx, 0);
    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.CAPTAIN), true);
    assertEqual(state.treasuries[Faction.PLAYER], 10000 - COST_CAPTAIN);
    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.UNDERBOSS), true);
    assertEqual(state.treasuries[Faction.PLAYER], 10000 - COST_CAPTAIN - COST_UNDERBOSS);
  });
});

test('units: recruitment refuses dead factions, poverty and no turf', () => {
  withUnitsState(
    { factionAlive: { [Faction.PLAYER]: false }, treasuries: { [Faction.PLAYER]: 10000 } },
    ({ map }) => {
      ownedChunk(map, Faction.PLAYER);
      assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), false);
    }
  );
  withUnitsState({ treasuries: { [Faction.PLAYER]: 100 } }, ({ map }) => {
    ownedChunk(map, Faction.PLAYER);
    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), false);
    assertEqual(state.treasuries[Faction.PLAYER], 100);
  });
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    ownedChunk(map, Faction.NEUTRAL);
    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), false);
  });
});

test('units: the player spawn cap stops recruitment', () => {
  withUnitsState(
    { treasuries: { [Faction.PLAYER]: 20000 }, playerSpawnCaps: { [UnitRank.SOLDIER]: 10 } },
    ({ map }) => {
      for (let cx = 0; cx < 13; cx++) ownedChunk(map, Faction.PLAYER, cx, 0);
      for (let i = 0; i < 10; i++) {
        assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), true, `soldier ${i + 1}`);
      }
      assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), false);
      assertEqual(state.treasuries[Faction.PLAYER], 20000 - COST_SOLDIER * 10);
    }
  );
});

test('units: remote-human pref caps are honoured', () => {
  withUnitsState(
    {
      treasuries: { [Faction.RIVAL_1]: 20000 },
      net: { isHumanFaction: (faction) => faction === Faction.RIVAL_1 },
    },
    ({ map }) => {
      for (let cx = 0; cx < 13; cx++) ownedChunk(map, Faction.RIVAL_1, cx, 0);
      state.factionRecruitmentPrefs[Faction.RIVAL_1].caps[UnitRank.SOLDIER] = 10;
      for (let i = 0; i < 10; i++) {
        assertEqual(recruitUnit(Faction.RIVAL_1, UnitRank.SOLDIER), true, `soldier ${i + 1}`);
      }
      assertEqual(recruitUnit(Faction.RIVAL_1, UnitRank.SOLDIER), false);
    }
  );
});

test('units: cached counts and owned chunks are updated without rescanning', () => {
  withUnitsState({ treasuries: { [Faction.PLAYER]: 10000 } }, ({ map }) => {
    const chunk = ownedChunk(map, Faction.PLAYER);
    const cachedCounts = {
      [Faction.PLAYER]: { soldiers: 0, captains: 0, underbosses: 0 },
    };
    const cachedOwnedChunks = [chunk];
    assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER, true, cachedCounts, cachedOwnedChunks), true);
    assertEqual(cachedCounts[Faction.PLAYER].soldiers, 1);
    assertEqual(cachedOwnedChunks.length, 1);
  });
});
