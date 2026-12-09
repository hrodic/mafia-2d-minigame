// AI decision tests: perception counts and patrol target selection (headless).
import { test, assert, assertEqual } from './harness.js';
import { Faction, LandmarkType, UnitRank } from '../src/config/enums.js';
import { FACTION_META } from '../src/config/organizations.js';
import { state } from '../src/core/state.js';
import { perf } from '../src/core/perf.js';
import { on } from '../src/core/events.js';
import { packChunkKey } from '../src/world/city.js';
import { CHUNK_PX } from '../src/config/constants.js';
import { scanNearby, choosePatrolChunk, chooseBossPatrolChunk, chooseDefendChunk, choosePolicePatrolChunk, updateNpcAi } from '../src/sim/ai.js';
import { GLOBAL_STANCE, LOCAL_ORDER, TACTICS, createFactionTactics } from '../src/config/tactics.js';

const STATE_KEYS = [
  'world',
  'player',
  'npcs',
  'spatialBuckets',
  'treasuries',
  'factionTactics',
  'factionAlive',
  'gameHour',
  'weather',
];

function defaultTactics() {
  return {
    [Faction.PLAYER]: createFactionTactics(),
    [Faction.RIVAL_1]: createFactionTactics(),
    [Faction.RIVAL_2]: createFactionTactics(),
    [Faction.RIVAL_3]: createFactionTactics(),
  };
}

function withAiState(opts, fn) {
  const saved = {};
  for (const key of STATE_KEYS) saved[key] = state[key];
  state.world = opts.world || { chunks: new Map(), getChunk: () => null };
  state.player = opts.player || { x: 100, y: 100, faction: Faction.PLAYER, alive: true };
  state.npcs = opts.npcs || [];
  state.spatialBuckets = opts.spatialBuckets || new Map();
  state.factionTactics = defaultTactics();
  state.treasuries = saved.treasuries;
  state.factionAlive = {
    ...saved.factionAlive,
    [Faction.PLAYER]: true,
    [Faction.RIVAL_1]: true,
    [Faction.RIVAL_2]: true,
    [Faction.RIVAL_3]: true,
    [Faction.POLICE]: true,
    ...(opts.factionAlive || {}),
  };
  state.gameHour = opts.gameHour ?? 12;
  state.weather = opts.weather || { raining: false };
  if (opts.treasuries) {
    state.treasuries = { ...saved.treasuries, ...opts.treasuries };
  }
  try {
    return fn();
  } finally {
    for (const key of STATE_KEYS) state[key] = saved[key];
  }
}

function npc(overrides = {}) {
  return {
    id: 1,
    x: 130,
    y: 100,
    faction: Faction.RIVAL_1,
    rank: UnitRank.SOLDIER,
    bodyRadius: 11,
    ammo: 10,
    reloadTimer: 0,
    ...overrides,
  };
}

test('ai: scan finds the nearest enemy and counts allies/enemies', () => {
  const unit = npc();
  const ally = npc({ id: 2, x: 120, y: 100 });
  const enemyNpc = npc({ id: 3, x: 110, y: 100, faction: Faction.RIVAL_2 });
  withAiState(
    {
      npcs: [unit, ally, enemyNpc],
      spatialBuckets: new Map([[packChunkKey(0, 0), [unit, ally, enemyNpc]]]),
    },
    () => {
      const scan = scanNearby(unit);
      assertEqual(scan.nearbyAllyCount, 1);
      assertEqual(scan.nearbyEnemyCount, 2);
      assertEqual(scan.nearestEnemy.entity, enemyNpc);
      assertEqual(scan.nearestEnemy.isPlayer, false);
      assertEqual(scan.nearestEnemyDist, 20);
    }
  );
});

test('ai: scan can skip group counts for non-boss callers', () => {
  const unit = npc();
  const ally = npc({ id: 2, x: 120, y: 100 });
  const enemyNpc = npc({ id: 3, x: 110, y: 100, faction: Faction.RIVAL_2 });
  withAiState(
    {
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [unit, ally, enemyNpc],
      spatialBuckets: new Map([[packChunkKey(0, 0), [unit, ally, enemyNpc]]]),
    },
    () => {
      const scan = scanNearby(unit, false);
      assertEqual(scan.nearbyAllyCount, 0);
      assertEqual(scan.nearbyEnemyCount, 0);
      assertEqual(scan.nearestEnemy.entity, enemyNpc);
      assertEqual(scan.nearestEnemyDist, 20);
    }
  );
});

test('ai: a player is the nearest enemy when no rival is closer', () => {
  const unit = npc();
  withAiState(
    {
      npcs: [unit],
      spatialBuckets: new Map([[packChunkKey(0, 0), [unit]]]),
    },
    () => {
      const scan = scanNearby(unit);
      assertEqual(scan.nearestEnemy.isPlayer, true);
      assertEqual(scan.nearestEnemy.entity, state.player);
      assertEqual(scan.nearestEnemyDist, 30);
      assertEqual(scan.nearbyEnemyCount, 1);
    }
  );
});

test('ai: patrol chooses the nearest non-owned chunk in scan range', () => {
  const chunks = [
    { cx: 0, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 1, cy: 0, faction: Faction.PLAYER },
    { cx: 0, cy: 1, faction: Faction.NEUTRAL },
    { cx: 2, cy: 0, faction: Faction.NEUTRAL },
  ];
  const map = new Map(chunks.map((c) => [`${c.cx},${c.cy}`, c]));
  const unit = npc();
  withAiState(
    {
      world: {
        chunks: map,
        getChunk: (cx, cy) => map.get(`${cx},${cy}`) || null,
      },
    },
    () => {
      const target = choosePatrolChunk(unit, 0, 0);
      assert(target);
      assertEqual(target.cx, 1);
      assertEqual(target.cy, 0);
    }
  );
});

test('ai: patrol slightly prefers unowned landmark blocks', () => {
  const chunks = [
    { cx: 0, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 0, cy: 1, faction: Faction.NEUTRAL },
    { cx: 1, cy: 1, faction: Faction.NEUTRAL, landmark: LandmarkType.CASINO },
  ];
  const map = new Map(chunks.map((c) => [`${c.cx},${c.cy}`, c]));
  const unit = npc({ x: 0, y: 0 });
  withAiState(
    {
      world: {
        chunks: map,
        getChunk: (cx, cy) => map.get(`${cx},${cy}`) || null,
      },
    },
    () => {
      const target = choosePatrolChunk(unit, 0, 0);
      assert(target);
      assertEqual(target.landmark, LandmarkType.CASINO);
    }
  );
});

test('ai: a safe boss missing gear chooses the nearest owned shop', () => {
  const boss = npc({
    rank: UnitRank.BOSS,
    faction: Faction.RIVAL_1,
    x: 0,
    y: 0,
    hp: 800,
    maxHp: 800,
    armor: 0,
    maxArmor: 600,
    pistolOwned: false,
  });
  const chunks = [
    { cx: 0, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 1, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 0, cy: 1, faction: Faction.RIVAL_1, landmark: LandmarkType.CASINO },
    { cx: 1, cy: 1, faction: Faction.RIVAL_1, landmark: LandmarkType.PRECINCT },
    { cx: 0, cy: 2, faction: Faction.RIVAL_1, safehouse: { status: 'active' } },
    { cx: 0, cy: 3, faction: Faction.RIVAL_1, landmark: LandmarkType.ARMORY },
  ];
  const map = new Map(chunks.map((c) => [`${c.cx},${c.cy}`, c]));
  withAiState(
    {
      npcs: [boss],
      world: {
        chunks: map,
        getChunk: (cx, cy) => map.get(`${cx},${cy}`) || null,
      },
    },
    () => {
      state.factionTactics[Faction.RIVAL_1].bossInDanger = false;
      const target = chooseBossPatrolChunk(boss, 0, 0);
      assert(target);
      assertEqual(target.landmark, LandmarkType.PRECINCT, 'Casino is ignored and Precinct is closest');
      assertEqual(target.cx, 1);
      assertEqual(target.cy, 1);
    }
  );
});

test('ai: a boss that needs gear targets the nearest owned shop', () => {
  const boss = madeBoss({
    x: 0,
    y: 0,
    pistolOwned: false,
    armor: 0,
    aiTimer: 0,
    shopTimer: 10,
  });
  const chunks = [
    { cx: 0, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 2, cy: 0, faction: Faction.RIVAL_1, safehouse: { status: 'active' } },
    { cx: 0, cy: 2, faction: Faction.RIVAL_1, landmark: LandmarkType.PRECINCT },
    { cx: 1, cy: 1, faction: Faction.RIVAL_1, landmark: LandmarkType.CASINO },
  ];
  const map = new Map(chunks.map((c) => [`${c.cx},${c.cy}`, c]));
  const world = {
    chunks: map,
    getChunk: (cx, cy) => map.get(`${cx},${cy}`) || null,
    worldToTile: (x, y) => ({
      cx: Math.floor(x / CHUNK_PX),
      cy: Math.floor(y / CHUNK_PX),
    }),
    findNearestWalkablePoint: (x, y) => ({ x, y }),
    isWalkable: () => true,
    isTileNavigable: () => true,
    canMoveTo: () => true,
  };
  withAiState(
    {
      world,
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(Math.floor(boss.goalX / CHUNK_PX), 2, 'goal should enter the Safehouse chunk');
      assertEqual(Math.floor(boss.goalY / CHUNK_PX), 0);
    }
  );
});

test('ai: idle units keep their heading when nothing moves', () => {
  const unit = npc({ id: 2, x: 100, y: 100, facing: 1.1, aiTimer: 1 });
  unit.goalX = unit.x;
  unit.goalY = unit.y;
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [unit],
    },
    () => {
      updateNpcAi(unit, 0.016);
      assertEqual(unit.isMoving, false);
      assertEqual(unit.facing, 1.1, 'no enemy and no movement must not rotate the unit');
    }
  );
});

test('ai: turning toward a live target is rate-limited', () => {
  const unit = npc({ id: 2, x: 100, y: 100, facing: 0, aiTimer: 1 });
  const enemy = npc({ id: 3, faction: Faction.RIVAL_2, x: 100, y: 300, hp: 100 });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [unit, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [unit, enemy]]]),
    },
    () => {
      updateNpcAi(unit, 0.016);
      assert(unit.facing > 0, 'unit should start turning toward the target');
      assert(
        unit.facing < Math.PI / 2,
        `heading must not snap instantly, facing=${unit.facing}`
      );
    }
  );
});

test('ai: ranged units back away when the enemy is inside the hold band', () => {
  const shooter = npc({
    id: 2,
    rank: UnitRank.UNDERBOSS,
    x: 100,
    y: 100,
    facing: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    aiTimer: 1,
  });
  const enemy = npc({ id: 3, faction: Faction.RIVAL_2, x: 200, y: 100, hp: 100 });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [shooter, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [shooter, enemy]]]),
    },
    () => {
      const startX = shooter.x;
      updateNpcAi(shooter, 0.016);
      assert(shooter.backoffTimer > 0, 'shooter should queue a backoff');
      assert(
        shooter.goalX < startX,
        `backoff should move away, goalX=${shooter.goalX}, startX=${startX}`
      );
    }
  );
});

test('ai: ranged units hold their preferred firing band', () => {
  const shooter = npc({
    id: 2,
    rank: UnitRank.UNDERBOSS,
    x: 100,
    y: 100,
    facing: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    aiTimer: 1,
  });
  const enemy = npc({ id: 3, faction: Faction.RIVAL_2, x: 350, y: 100, hp: 100 });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [shooter, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [shooter, enemy]]]),
    },
    () => {
      updateNpcAi(shooter, 0.016);
      assertEqual(shooter.goalX, shooter.x, 'in-band shooter should hold position');
      assertEqual(shooter.goalY, shooter.y);
    }
  );
});

test('ai: ranged units advance when the enemy is beyond the band', () => {
  const shooter = npc({
    id: 2,
    rank: UnitRank.UNDERBOSS,
    x: 100,
    y: 100,
    facing: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    aiTimer: 1,
  });
  const enemy = npc({ id: 3, faction: Faction.RIVAL_2, x: 500, y: 100, hp: 100 });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [shooter, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [shooter, enemy]]]),
    },
    () => {
      const startX = shooter.x;
      updateNpcAi(shooter, 0.016);
      assert(
        shooter.goalX > startX,
        `shooter should advance toward the target, goalX=${shooter.goalX}, startX=${startX}`
      );
    }
  );
});

test('ai: an out-of-ammo boss advances instead of holding the ranged band', () => {
  const boss = madeBoss({
    hp: 800,
    armor: 0,
    x: 100,
    y: 100,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 0,
    spareMags: 0,
    pistolMags: 0,
    shopTimer: 10,
  });
  const enemy = npc({ id: 3, faction: Faction.RIVAL_2, x: 350, y: 100, hp: 100 });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [boss, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, enemy]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      const startX = boss.x;
      updateNpcAi(boss, 0.016);
      assert(boss.goalX > startX, `dry boss should close in, goalX=${boss.goalX}`);
    }
  );
});

test('ai: a ranged unit with no line of sight advances to fix the engagement', () => {
  const world = pistolTestWorld(Faction.RIVAL_1);
  world.isWalkable = (x) => !(x > 150 && x < 200);
  const shooter = npc({
    id: 2,
    rank: UnitRank.UNDERBOSS,
    x: 100,
    y: 100,
    facing: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    aiTimer: 1,
  });
  const enemy = npc({ id: 3, faction: Faction.RIVAL_2, x: 300, y: 100, hp: 100 });
  withAiState(
    {
      world,
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [shooter, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [shooter, enemy]]]),
    },
    () => {
      const startX = shooter.x;
      updateNpcAi(shooter, 0.016);
      assert(shooter.goalX > startX, `blocked shooter should advance, goalX=${shooter.goalX}`);
    }
  );
});

test('ai: a valid path is reused until the goal moves', () => {
  const unit = npc({
    id: 2,
    x: 100,
    y: 100,
    goalX: 500,
    goalY: 100,
    path: [{ x: 200, y: 100 }],
    pathTimer: 0,
    pathGoalX: 500,
    pathGoalY: 100,
    speed: 150,
    aiTimer: 10,
  });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [unit],
      spatialBuckets: new Map([[packChunkKey(0, 0), [unit]]]),
    },
    () => {
      const wasEnabled = perf.enabled;
      perf.enabled = true;
      perf.reset();
      try {
        updateNpcAi(unit, 0.016);
        assertEqual(perf.snapshot().aiPathRequests || 0, 0, 'unchanged goal reuses path');

        unit.goalX = 700;
        unit.pathTimer = 0;
        updateNpcAi(unit, 0.016);
        assert(
          (perf.snapshot().aiPathRequests || 0) > 0,
          `a significant goal move requests a new path: ${JSON.stringify(perf.snapshot())}`
        );
      } finally {
        perf.enabled = wasEnabled;
        perf.reset();
      }
    }
  );
});

test('ai: perception scan is cached between decision ticks', () => {
  const unit = npc({ id: 2, x: 100, y: 100, aiTimer: 10 });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [unit],
      spatialBuckets: new Map([[packChunkKey(0, 0), [unit]]]),
    },
    () => {
      const wasEnabled = perf.enabled;
      perf.enabled = true;
      perf.reset();
      try {
        updateNpcAi(unit, 0.016);
        const first = perf.snapshot().scanNearbyCalls || 0;
        updateNpcAi(unit, 0.016);
        const second = perf.snapshot().scanNearbyCalls || 0;
        assertEqual(second, first, 'the second tick should reuse the scan cache');
        updateNpcAi(unit, 0.12);
        const third = perf.snapshot().scanNearbyCalls || 0;
        assert(third > first, 'the cache should refresh after the decision interval');
      } finally {
        perf.enabled = wasEnabled;
        perf.reset();
      }
    }
  );
});

test('ai: melee soldier attacks an adjacent player with accent color and full cooldown', () => {
  const unit = npc({
    id: 42,
    rank: UnitRank.SOLDIER,
    faction: Faction.RIVAL_1,
    x: 0,
    y: 0,
    hp: 180,
    maxHp: 180,
    speed: 128,
    minDmg: 10,
    maxDmg: 10,
    attackCooldown: 0,
    goalX: 0,
    goalY: 0,
    aiTimer: 1,
    pathTimer: 1,
    dodgeDir: 1,
  });
  const player = {
    id: 0,
    faction: Faction.PLAYER,
    rank: UnitRank.BOSS,
    control: 'local',
    bodyRadius: 13.5,
    x: 10,
    y: 0,
    hp: 400,
    maxHp: 400,
    armor: 0,
    alive: true,
    facing: 0,
    hitFlashTimer: 0,
  };
  const events = [];
  const unsubscribe = on('slash:performed', (payload) => events.push({ type: 'slash:performed', payload }));
  const unsubscribeHit = on('unit:damaged', (payload) => events.push({ type: 'unit:damaged', payload }));
  try {
    withAiState(
      {
        world: { chunks: new Map(), worldToTile: () => ({ cx: 0, cy: 0 }), getChunk: () => null },
        player,
        npcs: [unit],
        spatialBuckets: new Map(),
      },
      () => {
        updateNpcAi(unit, 0.016);
        assert(state.player.hp < 400, `player should be slashed, hp=${state.player.hp}`);
        assertEqual(unit.attackCooldown, 1.5);
        assertEqual(unit.slashAnimTimer, 0.18);
        assertEqual(events.length, 2);
        assertEqual(events[0].type, 'slash:performed');
        assertEqual(events[0].payload.color, FACTION_META[Faction.RIVAL_1].accent);
        assertEqual(events[0].payload.hitCount, 1);
        assertEqual(events[1].type, 'unit:damaged');
        assertEqual(events[1].payload.textColor, FACTION_META[Faction.RIVAL_1].accent);
        assertEqual(events[1].payload.suffix, '');
      }
    );
  } finally {
    unsubscribe();
    unsubscribeHit();
  }
});

function pistolTestWorld(chunkFaction = Faction.NEUTRAL) {
  return {
    chunks: new Map(),
    isWalkable: () => true,
    isTileNavigable: () => true,
    canMoveTo: () => true,
    worldToTile: () => ({ cx: 0, cy: 0, lx: 0, ly: 0 }),
    getChunk: () => ({
      faction: chunkFaction,
      props: [[0]],
      propVertical: [[0]],
      propCurbSide: [[0]],
    }),
    findNearestWalkablePoint: (x, y) => ({ x, y }),
  };
}

function walledPistolTestWorld() {
  return { ...pistolTestWorld(), isWalkable: (x) => x >= 100 };
}

/** Flat world with a full prop grid so long bullet traces stay valid. */
function openPistolWorld(chunkFaction = Faction.NEUTRAL) {
  const world = pistolTestWorld(chunkFaction);
  const grid = Array.from({ length: 21 }, () => Array(21).fill(0));
  world.getChunk = () => ({
    faction: chunkFaction,
    props: grid,
    propVertical: grid,
    propCurbSide: grid,
  });
  return world;
}

function pistolTestPlayer(overrides = {}) {
  return {
    id: 0,
    faction: Faction.PLAYER,
    rank: UnitRank.BOSS,
    control: 'local',
    bodyRadius: 13.5,
    x: 200,
    y: 0,
    hp: 400,
    maxHp: 400,
    armor: 0,
    alive: true,
    facing: 0,
    hitFlashTimer: 0,
    ...overrides,
  };
}

function remoteUnit(rank, id = 42) {
  return npc({
    id,
    rank,
    x: 0,
    y: 0,
    hp: 180,
    maxHp: 180,
    attackCooldown: 0,
    aiTimer: 1,
    pathTimer: 1,
    goalX: 0,
    goalY: 0,
    dodgeDir: 1,
  });
}

function madeBoss(overrides = {}) {
  const boss = remoteUnit(UnitRank.BOSS, 80);
  return Object.assign(boss, {
    x: 500,
    y: 500,
    hp: 800,
    maxHp: 800,
    armor: 600,
    maxArmor: 600,
    armorCooldown: 0,
    bodyRadius: 13.5,
    speed: 130,
    facing: 0,
    sprintTimer: 0,
    sprintCooldown: 0,
    isSprinting: false,
    ...overrides,
  });
}

test('ai: only bosses, underbosses and cops fire the pistol', () => {
  for (const rank of [UnitRank.BOSS, UnitRank.UNDERBOSS, UnitRank.COP]) {
    const unit = remoteUnit(rank);
    if (rank === UnitRank.BOSS) {
      Object.assign(unit, {
        weapon: 'pistol',
        pistolOwned: true,
        ammo: 10,
        spareMags: 0,
        pistolMags: 0,
        mp9Owned: false,
        shopTimer: 10,
      });
    }
    withAiState(
      {
        world: pistolTestWorld(),
        player: pistolTestPlayer(),
        npcs: [unit],
        spatialBuckets: new Map([[packChunkKey(0, 0), [unit]]]),
      },
      () => {
        updateNpcAi(unit, 0.016);
        assertEqual(unit.ammo, 9, `${rank} should spend one round`);
        assertEqual(unit.attackCooldown, 0.2, `${rank} should start the fire cadence`);
      }
    );
  }

  for (const rank of [UnitRank.CAPTAIN, UnitRank.SOLDIER]) {
    const unit = remoteUnit(rank);
    withAiState(
      {
        world: pistolTestWorld(),
        player: pistolTestPlayer(),
        npcs: [unit],
        spatialBuckets: new Map([[packChunkKey(0, 0), [unit]]]),
      },
      () => {
        updateNpcAi(unit, 0.016);
        assertEqual(unit.ammo, 10, `${rank} must not fire`);
        assertEqual(unit.attackCooldown, 0, `${rank} must not start a shot cooldown`);
        assertEqual(state.player.hp, 400, `${rank} must not damage the player at range`);
      }
    );
  }

  const blocked = remoteUnit(UnitRank.UNDERBOSS, 44);
  withAiState(
    {
      world: walledPistolTestWorld(),
      player: pistolTestPlayer(),
      npcs: [blocked],
      spatialBuckets: new Map([[packChunkKey(0, 0), [blocked]]]),
    },
    () => {
      updateNpcAi(blocked, 0.016);
      assertEqual(blocked.ammo, 10, 'a building between shooter and target must block the shot');
      assertEqual(blocked.attackCooldown, 0, 'blocked line of sight must not start a cooldown');
      assertEqual(state.player.hp, 400, 'blocked line of sight must not damage the player');
    }
  );
});

test('ai: shooters hold fire when an ally is in the bullet path', () => {
  const shooter = remoteUnit(UnitRank.UNDERBOSS, 60);
  const ally = remoteUnit(UnitRank.SOLDIER, 61);
  ally.x = 100;
  ally.y = 0;
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer(),
      npcs: [shooter, ally],
      spatialBuckets: new Map([[packChunkKey(0, 0), [shooter, ally]]]),
    },
    () => {
      updateNpcAi(shooter, 0.016);
      assertEqual(shooter.ammo, 10, 'ally in the path must block the shot');
      assertEqual(shooter.attackCooldown, 0, 'blocked friendly fire must not start a cooldown');
      assertEqual(state.player.hp, 400, 'no damage should be dealt');
    }
  );

  const shooter2 = remoteUnit(UnitRank.UNDERBOSS, 62);
  const allyBehind = remoteUnit(UnitRank.SOLDIER, 63);
  allyBehind.x = 260;
  allyBehind.y = 0;
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer(),
      npcs: [shooter2, allyBehind],
      spatialBuckets: new Map([[packChunkKey(0, 0), [shooter2, allyBehind]]]),
    },
    () => {
      updateNpcAi(shooter2, 0.016);
      assertEqual(shooter2.ammo, 9, 'ally behind the target does not block the shot');
      assertEqual(shooter2.attackCooldown, 0.2);
    }
  );
});

test('ai: ranged underbosses fire and back off inside the old 110px minimum', () => {
  const shooter = remoteUnit(UnitRank.UNDERBOSS, 700);
  shooter.weapon = 'pistol';
  shooter.pistolOwned = true;
  shooter.ammo = 10;
  shooter.speed = 135;
  shooter.shopTimer = 10;
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 80, y: 0 }),
      npcs: [shooter],
      spatialBuckets: new Map([[packChunkKey(0, 0), [shooter]]]),
    },
    () => {
      updateNpcAi(shooter, 0.016);
      assertEqual(shooter.ammo, 9, 'underboss should fire below 110 px');
      assertEqual(shooter.attackCooldown, 0.2, 'underboss should start the fire cadence');
      assert(shooter.backoffTimer > 0, 'underboss should commit to a backoff');
      assert(
        shooter.goalX < shooter.x - 10,
        `underboss should back away from the enemy, x=${shooter.x}, goalX=${shooter.goalX}, backoff=${shooter.backoffTimer}`
      );
    }
  );
});

test('ai: healthy armed bosses keep their distance and fire', () => {
  const boss = madeBoss({
    x: 0,
    y: 0,
    hp: 800,
    armor: 300,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    shopTimer: 10,
  });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player: pistolTestPlayer({ x: 80, y: 0 }),
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.retreatTimer, 0, 'healthy boss should not retreat');
      assert(boss.backoffTimer > 0, 'armed boss should keep its firing distance');
      assertEqual(boss.ammo, 9, 'healthy boss should fire while spacing');
      assert(boss.goalX < boss.x, `boss should move away, goalX=${boss.goalX}`);
    }
  );
});

test('ai: a lone boss keeps answering a ranged threat inside its gun range', () => {
  const boss = madeBoss({
    x: 0,
    y: 0,
    hp: 800,
    armor: 600,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    spareMags: 0,
    pistolMags: 0,
    minDmg: 30,
    maxDmg: 40,
    shopTimer: 10,
  });
  withAiState(
    {
      world: openPistolWorld(Faction.RIVAL_1),
      player: pistolTestPlayer({
        x: 450,
        y: 0,
        weapon: 'pistol',
        pistolOwned: true,
        ammo: 10,
      }),
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.ammo, 9, 'lone boss should return fire at 450px');
    }
  );
});

test('ai: a reloading boss knives a point-blank enemy instead of standing', () => {
  const boss = madeBoss({
    x: 0,
    y: 0,
    hp: 800,
    armor: 600,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 0,
    reloadTimer: 2,
    reloadWeapon: 'pistol',
    spareMags: 1,
    pistolMags: 1,
    minDmg: 30,
    maxDmg: 40,
    shopTimer: 10,
  });
  withAiState(
    {
      world: openPistolWorld(Faction.RIVAL_1),
      player: pistolTestPlayer({
        x: 30,
        y: 0,
        weapon: 'pistol',
        pistolOwned: true,
        ammo: 10,
      }),
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assert(state.player.hp < state.player.maxHp, 'boss should knife at point blank');
    }
  );
});

test('ai: a boss blocked by an ally fires at a clear secondary target', () => {
  const boss = madeBoss({
    x: 0,
    y: 0,
    hp: 800,
    armor: 600,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    spareMags: 0,
    pistolMags: 0,
    minDmg: 30,
    maxDmg: 40,
    shopTimer: 10,
  });
  const ally = npc({ id: 2, x: 30, y: 0, faction: Faction.RIVAL_1 });
  const secondary = npc({
    id: 3,
    x: 0,
    y: 90,
    faction: Faction.RIVAL_2,
    rank: UnitRank.CAPTAIN,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    hp: 600,
    maxHp: 600,
  });
  withAiState(
    {
      world: openPistolWorld(Faction.RIVAL_1),
      player: pistolTestPlayer({
        x: 60,
        y: 0,
        weapon: 'pistol',
        pistolOwned: true,
        ammo: 10,
      }),
      npcs: [boss, ally, secondary],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, ally, secondary]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.ammo, 9, 'boss should fire at the clear secondary target');
    }
  );
});

test('ai: underbosses never knife at close range; they fire and back off', () => {
  const shooter = remoteUnit(UnitRank.UNDERBOSS, 710);
  shooter.weapon = 'pistol';
  shooter.pistolOwned = true;
  shooter.ammo = 10;
  shooter.minDmg = 25;
  shooter.maxDmg = 35;
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 45, y: 0 }),
      npcs: [shooter],
      spatialBuckets: new Map([[packChunkKey(0, 0), [shooter]]]),
    },
    () => {
      const slashes = [];
      const unsub = on('slash:performed', (payload) => slashes.push(payload));
      try {
        updateNpcAi(shooter, 0.016);
        assertEqual(shooter.ammo, 9, 'underboss should fire, not slash');
        assert(shooter.backoffTimer > 0, 'underboss should back off to its band');
        assertEqual(slashes.length, 0, 'underboss must not use the knife');
      } finally {
        unsub();
      }
    }
  );
});

test('ai: a dry boss with no reserve falls back to the knife in reach', () => {
  const boss = madeBoss({
    hp: 800,
    armor: 0,
    x: 0,
    y: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 0,
    spareMags: 0,
    pistolMags: 0,
    minDmg: 30,
    maxDmg: 40,
    shopTimer: 10,
  });
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 40, y: 0 }),
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assert(state.player.hp < 400, `dry boss should knife, hp=${state.player.hp}`);
      assertEqual(boss.ammo, 0, 'the knife does not create ammo');
    }
  );
});

test('ai: wounded unarmored bosses sprint away instead of suiciding', () => {
  const boss = madeBoss({ hp: 100, armor: 0, armorCooldown: 0, speed: 130 });
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 600, y: 500 }),
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assert(boss.retreatTimer > 0, 'wounded unarmored boss should commit to a retreat');
      assert(boss.goalX < boss.x, `retreat goal should move away from the player, goalX=${boss.goalX}`);
      assert(Math.abs(boss.facing) < 0.05, `boss should keep facing the player while retreating, facing=${boss.facing}`);
      assertEqual(boss.isSprinting, true, 'retreat should use the sprint burst');
    }
  );
});

test('ai: retreating bosses keep shooting while they have ammo', () => {
  const boss = madeBoss({
    hp: 100,
    armor: 0,
    armorCooldown: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    retreatTimer: 5,
    retreatX: 0,
    retreatY: 500,
    shopTimer: 10,
  });
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 600, y: 500 }),
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.ammo, 9, 'a loaded retreating boss should fire at the pursuer');
      assert(Math.abs(boss.facing) < 0.05, `retreating shooter faces the enemy, facing=${boss.facing}`);
      assertEqual(boss.isSprinting, true, 'the retreat still uses sprint');
    }
  );
});

test('ai: dry retreating bosses face the escape path and run forward', () => {
  const boss = madeBoss({
    hp: 100,
    armor: 0,
    armorCooldown: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 0,
    retreatTimer: 5,
    retreatX: 0,
    retreatY: 500,
    shopTimer: 10,
  });
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 600, y: 500 }),
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.ammo, 0, 'a dry boss has nothing to fire');
      assert(
        Math.cos(boss.facing) < -0.9,
        `a dry retreating boss should face the escape path, facing=${boss.facing}`
      );
      assertEqual(boss.isSprinting, true, 'the forward escape still sprints');
    }
  );
});

test('ai: retreating bosses shoot pursuers instead of knifing while loaded', () => {
  const boss = madeBoss({
    hp: 100,
    armor: 0,
    armorCooldown: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    minDmg: 30,
    maxDmg: 40,
    retreatTimer: 5,
    retreatX: 0,
    retreatY: 500,
    shopTimer: 10,
  });
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 540, y: 500 }),
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      const slashes = [];
      const unsub = on('slash:performed', (payload) => slashes.push(payload));
      try {
        updateNpcAi(boss, 0.016);
        assertEqual(boss.ammo, 9, 'a loaded retreating boss fires instead of knifing');
        assertEqual(slashes.length, 0, 'a loaded retreating boss must not use the knife');
      } finally {
        unsub();
      }
    }
  );
});

test('ai: a boss knifes when a point-blank shot is blocked', () => {
  const boss = madeBoss({
    hp: 800,
    armor: 300,
    armorCooldown: 0,
    x: 500,
    y: 500,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    minDmg: 30,
    maxDmg: 40,
    shopTimer: 10,
  });
  const world = pistolTestWorld();
  world.isWalkable = (x, y) => !(x > 500 && x < 540 && Math.abs(y - 500) < 20);
  withAiState(
    {
      world,
      player: pistolTestPlayer({ x: 540, y: 500 }),
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      const slashes = [];
      const unsub = on('slash:performed', (payload) => slashes.push(payload));
      try {
        updateNpcAi(boss, 0.016);
        assert(state.player.hp < 400, `blocked point-blank boss should knife, hp=${state.player.hp}`);
        assertEqual(boss.ammo, 10, 'the knife does not spend ammo');
        assertEqual(slashes.length, 1, 'the knife fallback fires once');
      } finally {
        unsub();
      }
    }
  );
});

test('ai: a dry retreating boss runs instead of stopping to knife', () => {
  const boss = madeBoss({
    hp: 100,
    armor: 0,
    armorCooldown: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 0,
    minDmg: 30,
    maxDmg: 40,
    retreatTimer: 5,
    retreatX: 0,
    retreatY: 500,
    shopTimer: 10,
  });
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 540, y: 500 }),
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(state.player.hp, 400, 'a dry retreating boss prioritizes escape over the knife');
      assert(
        Math.cos(boss.facing) < -0.9,
        `a dry retreating boss should face the escape path, facing=${boss.facing}`
      );
      assertEqual(boss.isSprinting, true, 'the forward escape sprints');
    }
  );
});

test('ai: threat-aware danger counts ranged enemies beyond 420 px', () => {
  const boss = madeBoss({ hp: 800, armor: 0, armorCooldown: 0, x: 0, y: 0 });
  const squad = [remoteUnit(UnitRank.UNDERBOSS, 91), remoteUnit(UnitRank.UNDERBOSS, 92), remoteUnit(UnitRank.UNDERBOSS, 93)];
  for (let i = 0; i < squad.length; i++) {
    squad[i].faction = Faction.RIVAL_2;
    squad[i].x = 550;
    squad[i].y = -20 + i * 20;
    squad[i].weapon = 'pistol';
    squad[i].pistolOwned = true;
    squad[i].ammo = 10;
  }
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: -1000, y: -1000 }),
      npcs: [boss, ...squad],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, ...squad]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assert(boss.retreatTimer > 0, 'three pistol threats at 550 px should trigger a retreat');
      assertEqual(boss.bossThreatCount, 3);
    }
  );
});

test('ai: a wall blocks a ranged threat from counting', () => {
  const boss = madeBoss({ hp: 800, armor: 0, armorCooldown: 0, x: 0, y: 0 });
  const squad = [remoteUnit(UnitRank.UNDERBOSS, 94), remoteUnit(UnitRank.UNDERBOSS, 95), remoteUnit(UnitRank.UNDERBOSS, 96)];
  for (let i = 0; i < squad.length; i++) {
    squad[i].faction = Faction.RIVAL_2;
    squad[i].x = 550;
    squad[i].y = -20 + i * 20;
    squad[i].weapon = 'pistol';
    squad[i].pistolOwned = true;
    squad[i].ammo = 10;
  }
  withAiState(
    {
      world: walledPistolTestWorld(),
      player: pistolTestPlayer({ x: -1000, y: -1000 }),
      npcs: [boss, ...squad],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, ...squad]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.retreatTimer, 0, 'blocked ranged threats should not count');
      assertEqual(boss.bossThreatCount, 0);
    }
  );
});

test('ai: empty guns fall back to the melee threat range', () => {
  const boss = madeBoss({ hp: 800, armor: 0, armorCooldown: 0, x: 0, y: 0 });
  const squad = [remoteUnit(UnitRank.UNDERBOSS, 97), remoteUnit(UnitRank.UNDERBOSS, 98), remoteUnit(UnitRank.UNDERBOSS, 99)];
  for (let i = 0; i < squad.length; i++) {
    squad[i].faction = Faction.RIVAL_2;
    squad[i].x = 550;
    squad[i].y = -20 + i * 20;
    squad[i].weapon = 'pistol';
    squad[i].pistolOwned = true;
    squad[i].ammo = 0;
  }
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: -1000, y: -1000 }),
      npcs: [boss, ...squad],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, ...squad]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.retreatTimer, 0, 'dry guns at 550 px are not ranged threats');
      assertEqual(boss.bossThreatCount, 0);
    }
  );
});

test('ai: outnumbered unarmored bosses retreat even at full HP', () => {
  const boss = madeBoss({ hp: 800, armor: 0, armorCooldown: 0 });
  const squad = [
    remoteUnit(UnitRank.SOLDIER, 81),
    remoteUnit(UnitRank.SOLDIER, 82),
  ];
  squad[0].faction = Faction.RIVAL_2;
  squad[0].x = 600;
  squad[0].y = 480;
  squad[1].faction = Faction.RIVAL_2;
  squad[1].x = 600;
  squad[1].y = 520;
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 600, y: 500 }),
      npcs: [boss, ...squad],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, ...squad]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assert(boss.retreatTimer > 0, 'outnumbered unarmored boss should retreat');
      assertEqual(boss.isSprinting, true);
    }
  );
});

test('ai: critical bosses keep retreating while the danger persists', () => {
  const boss = madeBoss({ hp: 100, armor: 300, speed: 130 });
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 600, y: 500 }),
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assert(boss.retreatTimer > 0, 'critical boss should start retreating');
      for (let i = 0; i < 150; i++) updateNpcAi(boss, 0.016);
      assert(boss.retreatTimer > 0, 'critical boss should re-commit as the danger persists');
      assert(boss.goalX < boss.x, 'retreat goal should remain away from the player');
    }
  );
});

test('ai: armored critical bosses still retreat instead of fighting', () => {
  const boss = madeBoss({ hp: 100, armor: 0, armorCooldown: 0 });
  const world = pistolTestWorld(Faction.RIVAL_1);
  const baseGetChunk = world.getChunk;
  world.getChunk = () => ({ ...baseGetChunk(), safehouse: { status: 'active' } });
  withAiState(
    {
      world,
      player: pistolTestPlayer({ x: 600, y: 500 }),
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 4000 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.armor, 600, 'boss should refresh armor when threatened');
      assert(boss.retreatTimer > 0, 'armor must not cancel a survival retreat');
      assert(boss.goalX < boss.x, `retreat goal should move away, goalX=${boss.goalX}`);
      assertEqual(boss.isSprinting, true, 'retreat should use the sprint burst');
    }
  );
});

test('ai: pistol shooters sidestep when an ally blocks the line of fire', () => {
  const shooter = remoteUnit(UnitRank.UNDERBOSS, 90);
  shooter.speed = 135;
  shooter.facing = 0;
  const ally = remoteUnit(UnitRank.SOLDIER, 91);
  ally.x = 100;
  ally.y = 0;
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer(),
      npcs: [shooter, ally],
      spatialBuckets: new Map([[packChunkKey(0, 0), [shooter, ally]]]),
    },
    () => {
      updateNpcAi(shooter, 0.016);
      assertEqual(shooter.ammo, 10, 'blocked shooter must not spend a round');
      assert(shooter.flankTimer > 0, 'blocked shooter should commit to a sidestep');
      assert(Math.abs(shooter.goalY) > 30, `sidestep should leave the firing line, goalY=${shooter.goalY}`);

      ally.x = 260;
      ally.y = 0;
      updateNpcAi(shooter, 0.016);
      assertEqual(shooter.ammo, 9, 'shooter should fire once the lane is clear');
    }
  );
});

test('ai: close-range knife attacks ignore intervening allies', () => {
  const shooter = remoteUnit(UnitRank.SOLDIER, 92);
  shooter.speed = 135;
  shooter.minDmg = 25;
  shooter.maxDmg = 35;
  const ally = remoteUnit(UnitRank.SOLDIER, 93);
  ally.x = 20;
  ally.y = 0;
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 40, y: 0 }),
      npcs: [shooter, ally],
      spatialBuckets: new Map([[packChunkKey(0, 0), [shooter, ally]]]),
    },
    () => {
      updateNpcAi(shooter, 0.016);
      assert(state.player.hp < 400, `knife should still hit the enemy, hp=${state.player.hp}`);
      assertEqual(ally.hp, 180, 'knife must not damage the ally');
    }
  );
});

test('ai: patrol falls back to any non-owned chunk', () => {
  const chunks = [
    { cx: 0, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 20, cy: 20, faction: Faction.NEUTRAL },
  ];
  const map = new Map(chunks.map((c) => [`${c.cx},${c.cy}`, c]));
  const unit = npc();
  withAiState(
    {
      world: {
        chunks: map,
        getChunk: (cx, cy) => map.get(`${cx},${cy}`) || null,
      },
    },
    () => {
      const target = choosePatrolChunk(unit, 0, 0);
      assertEqual(target.cx, 20);
      assertEqual(target.cy, 20);
    }
  );
});

function defendWorld(chunks) {
  const map = new Map(chunks.map((c) => [`${c.cx},${c.cy}`, c]));
  return {
    chunks: map,
    getChunk: (cx, cy) => map.get(`${cx},${cy}`) || null,
    worldToTile: (x, y) => ({
      cx: Math.floor(x / CHUNK_PX),
      cy: Math.floor(y / CHUNK_PX),
      lx: 0,
      ly: 0,
    }),
    findNearestWalkablePoint: (x, y) => ({ x, y }),
    canMoveTo: () => true,
    isWalkable: () => true,
    isTileNavigable: () => true,
  };
}

test('ai: defend destinations stay on owned turf and prefer threatened blocks', () => {
  const owned = { cx: 0, cy: 0, faction: Faction.RIVAL_1 };
  const threatened = { cx: 3, cy: 0, faction: Faction.RIVAL_1 };
  const neutral = { cx: 1, cy: 0, faction: Faction.NEUTRAL };
  const unit = npc({ x: 100, y: 100 });
  withAiState({ world: defendWorld([owned, threatened, neutral]) }, () => {
    state.factionTactics[Faction.RIVAL_1].threatenedChunks = [threatened];
    assertEqual(chooseDefendChunk(unit), threatened);
  });
});

test('ai: defend border patrol never targets the owned interior', () => {
  const interior = { cx: 0, cy: 0, faction: Faction.RIVAL_1 };
  const ring = [
    { cx: -1, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 1, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 0, cy: -1, faction: Faction.RIVAL_1 },
    { cx: 0, cy: 1, faction: Faction.RIVAL_1 },
  ];
  const neutralRing = [
    { cx: 2, cy: 0, faction: Faction.NEUTRAL },
    { cx: -2, cy: 0, faction: Faction.NEUTRAL },
    { cx: 0, cy: 2, faction: Faction.NEUTRAL },
    { cx: 0, cy: -2, faction: Faction.NEUTRAL },
  ];
  const unit = npc({ x: 100, y: 100 });
  withAiState({ world: defendWorld([interior, ...ring, ...neutralRing]) }, () => {
    const target = chooseDefendChunk(unit);
    assert(target, 'defend should find an owned border block');
    assert(target !== interior, 'interior block should not be the border target');
    assertEqual(target.faction, Faction.RIVAL_1);
  });
});

test('ai: defend returns null when the faction owns no turf', () => {
  const unit = npc({ x: 100, y: 100 });
  withAiState({ world: defendWorld([{ cx: 1, cy: 0, faction: Faction.NEUTRAL }]) }, () => {
    assertEqual(chooseDefendChunk(unit), null);
  });
});

test('ai: global Defend applies outside the aura and is ignored inside it', () => {
  const owned = { cx: 0, cy: 0, faction: Faction.RIVAL_1 };
  const neutral = { cx: 1, cy: 0, faction: Faction.NEUTRAL };
  const unit = npc({ x: 100, y: 100, aiTimer: 0 });
  const farPlayer = {
    id: 0,
    faction: Faction.PLAYER,
    alive: true,
    x: 5000,
    y: 5000,
    hp: 400,
    maxHp: 400,
  };
  withAiState(
    {
      world: defendWorld([owned, neutral]),
      player: farPlayer,
      npcs: [unit],
      spatialBuckets: new Map([[packChunkKey(0, 0), [unit]]]),
    },
    () => {
      state.factionTactics[Faction.RIVAL_1].globalStance = GLOBAL_STANCE.DEFEND;
      unit.inBossAura = false;
      unit.goalX = CHUNK_PX * 1.5;
      unit.goalY = CHUNK_PX * 0.5;
      updateNpcAi(unit, 0.016);
      assert(
        Math.floor(unit.goalX / CHUNK_PX) === 0,
        `defend goal should stay owned, got ${unit.goalX}`
      );

      unit.aiTimer = 0;
      unit.inBossAura = true;
      updateNpcAi(unit, 0.016);
      assertEqual(
        Math.floor(unit.goalX / CHUNK_PX),
        1,
        'inside the aura the local Attack behavior keeps expanding'
      );
    }
  );
});

function guardState(opts = {}) {
  const record = state.factionTactics[Faction.RIVAL_1];
  record.localOrder = opts.order ?? LOCAL_ORDER.GUARD;
  record.bossId = opts.bossId ?? 1;
  record.bossX = opts.bossX ?? 500;
  record.bossY = opts.bossY ?? 500;
  record.bossInDanger = Boolean(opts.danger);
  record.localFocusId = opts.focus ? opts.focus.id : null;
  record.localFocus = opts.focus || null;
  const guardActive =
    record.localOrder === LOCAL_ORDER.GUARD ||
    (record.localOrder === LOCAL_ORDER.ATTACK && record.bossInDanger);
  if (opts.assignGuard !== false) {
    for (const unit of state.npcs) {
      if (unit.rank !== UnitRank.BOSS && unit.faction === Faction.RIVAL_1) {
        unit.guardAssigned = guardActive;
      }
    }
  }
  return record;
}

function guardBoss(overrides = {}) {
  return npc({
    id: 1,
    rank: UnitRank.BOSS,
    x: 500,
    y: 500,
    hp: 400,
    maxHp: 400,
    ...overrides,
  });
}

test('ai: Guard scatters melee allies 100-300 px around the boss instead of patrolling', () => {
  const boss = guardBoss();
  const soldier = npc({ id: 2, x: 500, y: 650, aiTimer: 0, inBossAura: true });
  const neutral = { cx: 1, cy: 0, faction: Faction.NEUTRAL };
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }, neutral]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier]]]),
    },
    () => {
      guardState();
      updateNpcAi(soldier, 0.016);
      const dist = Math.hypot(soldier.goalX - 500, soldier.goalY - 500);
      assert(
        dist >= TACTICS.guardMeleeMinDistance - 1 &&
          dist <= TACTICS.guardMeleeMaxDistance + 1,
        `melee guard post must stay in 100-300 px, got ${dist}`
      );
      const goalChunk = Math.floor(soldier.goalX / CHUNK_PX);
      assertEqual(goalChunk, 0, 'Guard must not patrol into the neutral block');
    }
  );
});

test('ai: Guard melee focuses a local threat inside the leash', () => {
  const boss = guardBoss();
  const soldier = npc({ id: 2, x: 500, y: 600, aiTimer: 0, inBossAura: true });
  const enemy = npc({ id: 3, x: 800, y: 500, faction: Faction.RIVAL_2, hp: 100 });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier, enemy]]]),
    },
    () => {
      guardState({ focus: enemy });
      updateNpcAi(soldier, 0.016);
      assertEqual(soldier.goalX, enemy.x);
      assertEqual(soldier.goalY, enemy.y);
    }
  );
});

test('ai: Guard ignores a focus pulled beyond the 360 px leash', () => {
  const boss = guardBoss();
  const soldier = npc({ id: 2, x: 500, y: 600, aiTimer: 0, inBossAura: true });
  const enemy = npc({ id: 3, x: 1000, y: 500, faction: Faction.RIVAL_2, hp: 100 });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier, enemy]]]),
    },
    () => {
      guardState({ focus: enemy });
      updateNpcAi(soldier, 0.016);
      const dist = Math.hypot(soldier.goalX - 500, soldier.goalY - 500);
      assert(
        dist >= TACTICS.guardMeleeMinDistance - 1 &&
          dist <= TACTICS.guardMeleeMaxDistance + 1,
        `guard should return to its 100-300 px ring, got ${dist}`
      );
      assert(soldier.goalX < enemy.x, 'guard goal must not be the out-of-leash enemy');
    }
  );
});

test('ai: Guard underboss holds a scattered 200-300 px ring around the boss', () => {
  const boss = guardBoss();
  const underboss = npc({
    id: 3,
    rank: UnitRank.UNDERBOSS,
    x: 500,
    y: 500,
    aiTimer: 0,
    inBossAura: true,
    weapon: 'pistol',
    ammo: 10,
  });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, underboss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, underboss]]]),
    },
    () => {
      guardState();
      updateNpcAi(underboss, 0.016);
      const dist = Math.hypot(underboss.goalX - 500, underboss.goalY - 500);
      assert(
        dist >= TACTICS.guardUnderbossMinDistance - 1 &&
          dist <= TACTICS.guardUnderbossMaxDistance + 1,
        `underboss guard post must stay in 200-300 px, got ${dist}`
      );
    }
  );
});

test('ai: Guard keeps a stable ring slot instead of orbiting the boss', () => {
  const boss = guardBoss();
  const soldier = npc({ id: 2, x: 500, y: 650, aiTimer: 0, inBossAura: true });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier]]]),
    },
    () => {
      guardState();
      updateNpcAi(soldier, 0.016);
      const firstX = soldier.goalX;
      const firstY = soldier.goalY;
      const slot = soldier.guardSlotAngle;

      // Move the unit to a different bearing; the assigned slot must not rotate.
      soldier.x = 650;
      soldier.y = 500;
      soldier.aiTimer = 0;
      updateNpcAi(soldier, 0.016);

      assertEqual(soldier.guardSlotAngle, slot, 'slot angle must stay cached');
      assertEqual(soldier.goalX, firstX, 'guard post X must stay stable');
      assertEqual(soldier.goalY, firstY, 'guard post Y must stay stable');
    }
  );
});

test('ai: Guard still engages a nearby enemy with no shared focus', () => {
  const boss = guardBoss();
  const soldier = npc({ id: 2, x: 500, y: 600, aiTimer: 0, inBossAura: true, attackCooldown: 0 });
  const enemy = npc({ id: 3, x: 500, y: 700, faction: Faction.RIVAL_2, hp: 100 });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier, enemy]]]),
    },
    () => {
      guardState();
      updateNpcAi(soldier, 0.016);
      assertEqual(soldier.goalX, enemy.x, 'guard should advance on the nearby enemy');
      assertEqual(soldier.goalY, enemy.y);
    }
  );
});

test('ai: Guard underboss fires at a nearby enemy even without a shared focus', () => {
  const boss = guardBoss();
  const underboss = npc({
    id: 3,
    rank: UnitRank.UNDERBOSS,
    x: 700,
    y: 500,
    aiTimer: 0,
    inBossAura: true,
    attackCooldown: 0,
    weapon: 'pistol',
    ammo: 10,
  });
  const enemy = npc({ id: 4, x: 700, y: 900, faction: Faction.RIVAL_2, hp: 200 });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, underboss, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, underboss, enemy]]]),
    },
    () => {
      guardState();
      updateNpcAi(underboss, 0.016);
      assert(underboss.ammo < 10, `underboss should fire, ammo=${underboss.ammo}`);
    }
  );
});

test('ai: an assigned guard outside the aura returns to its post', () => {
  const boss = guardBoss();
  const soldier = npc({
    id: 2,
    x: 900,
    y: 500,
    aiTimer: 0,
    inBossAura: false,
    guardAssigned: true,
  });
  const neutral = { cx: 1, cy: 0, faction: Faction.NEUTRAL };
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }, neutral]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier]]]),
    },
    () => {
      guardState();
      updateNpcAi(soldier, 0.016);
      const dist = Math.hypot(soldier.goalX - 500, soldier.goalY - 500);
      assert(
        dist >= TACTICS.guardMeleeMinDistance - 1 &&
          dist <= TACTICS.guardMeleeMaxDistance + 1,
        `recalled guard should head back to its 50-150 px post, got ${dist}`
      );
    }
  );
});

test('ai: a non-assigned unit outside the aura follows the global order', () => {
  const boss = guardBoss();
  const soldier = npc({
    id: 2,
    x: 900,
    y: 500,
    aiTimer: 0,
    inBossAura: false,
    guardAssigned: false,
  });
  const neutral = { cx: 1, cy: 0, faction: Faction.NEUTRAL };
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }, neutral]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier]]]),
    },
    () => {
      guardState({ assignGuard: false });
      updateNpcAi(soldier, 0.016);
      assert(
        soldier.goalX > 900,
        `non-assigned guard should patrol globally, got goalX=${soldier.goalX}`
      );
    }
  );
});

test('ai: ranged aggro is weapon range + 100 px', () => {
  const makeBoss = (weapon, ammo) =>
    npc({
      id: 1,
      rank: UnitRank.BOSS,
      faction: Faction.RIVAL_1,
      x: 0,
      y: 0,
      hp: 400,
      maxHp: 400,
      bodyRadius: 13.5,
      speed: 130,
      facing: 0,
      aiTimer: 0,
      pathTimer: 0,
      dodgeDir: 1,
      goalX: 0,
      goalY: 0,
      attackCooldown: 0,
      shopTimer: 1,
      weapon,
      pistolOwned: true,
      mp9Owned: weapon === 'mp9',
      ammo,
      pistolMags: 1,
      mp9Mags: weapon === 'mp9' ? 1 : 0,
      reloadTimer: 0,
    });
  const player = { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 };
  const enemyAt = (x) => npc({ id: 2, x, y: 0, faction: Faction.RIVAL_2, hp: 200 });
  const escort = () => [
    npc({ id: 10, x: -80, y: 80, faction: Faction.RIVAL_1, hp: 100 }),
    npc({ id: 11, x: -80, y: -80, faction: Faction.RIVAL_1, hp: 100 }),
    npc({ id: 12, x: 0, y: 80, faction: Faction.RIVAL_1, hp: 100 }),
  ];

  const mp9Boss = makeBoss('mp9', 20);
  const enemy690 = enemyAt(690);
  const mp9Escort = escort();
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player,
      npcs: [mp9Boss, enemy690, ...mp9Escort],
      spatialBuckets: new Map([[packChunkKey(0, 0), [mp9Boss, enemy690, ...mp9Escort]]]),
    },
    () => {
      updateNpcAi(mp9Boss, 0.016);
      assert(mp9Boss.ammo < 20, 'MP9 boss should fire at 690 px');
    }
  );

  const mp9Far = makeBoss('mp9', 20);
  const enemy790 = enemyAt(790);
  const mp9FarEscort = escort();
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player,
      npcs: [mp9Far, enemy790, ...mp9FarEscort],
      spatialBuckets: new Map([[packChunkKey(0, 0), [mp9Far, enemy790, ...mp9FarEscort]]]),
    },
    () => {
      updateNpcAi(mp9Far, 0.016);
      assertEqual(mp9Far.ammo, 20, '790 px is inside 800 aggro but outside 700 weapon range');
      assertEqual(mp9Far.goalX, 790, 'MP9 boss should close to weapon range');
    }
  );

  const pistolBoss = makeBoss('pistol', 10);
  const enemy690Pistol = enemyAt(690);
  const pistolEscort = escort();
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player,
      npcs: [pistolBoss, enemy690Pistol, ...pistolEscort],
      spatialBuckets: new Map([
        [packChunkKey(0, 0), [pistolBoss, enemy690Pistol, ...pistolEscort]],
      ]),
    },
    () => {
      updateNpcAi(pistolBoss, 0.016);
      assertEqual(pistolBoss.ammo, 10, '690 px is inside 700 pistol aggro but outside 600 range');
      assertEqual(pistolBoss.goalX, 690, 'pistol boss should close to weapon range');
    }
  );
});

test('ai: melee aggro is 500 px', () => {
  const soldier = npc({ id: 1, x: 0, y: 0, aiTimer: 0, goalX: 0, goalY: 0 });
  const enemy = npc({ id: 2, x: 490, y: 0, faction: Faction.RIVAL_2, hp: 100 });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [soldier, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [soldier, enemy]]]),
    },
    () => {
      updateNpcAi(soldier, 0.016);
      assertEqual(soldier.goalX, 490, '490 px is inside melee aggro');

      soldier.goalX = 0;
      soldier.goalY = 0;
      soldier.aiTimer = 0;
      soldier.path = null;
      soldier.pathTimer = 0;
      enemy.x = 510;
      updateNpcAi(soldier, 0.016);
      assertEqual(soldier.goalX, 0, '510 px is outside melee aggro');
    }
  );
});

test('ai: immediate self-defense overrides a distant shared focus', () => {
  const boss = guardBoss();
  const soldier = npc({ id: 2, x: 500, y: 600, aiTimer: 0, inBossAura: true, attackCooldown: 0 });
  const focus = npc({ id: 3, x: 800, y: 500, faction: Faction.RIVAL_2, hp: 100 });
  const attacker = npc({ id: 4, x: 500, y: 660, faction: Faction.RIVAL_2, hp: 100 });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier, focus, attacker],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier, focus, attacker]]]),
    },
    () => {
      guardState({ focus });
      updateNpcAi(soldier, 0.016);
      assertEqual(soldier.goalX, attacker.x, 'the adjacent attacker must be answered first');
      assertEqual(soldier.goalY, attacker.y);
    }
  );
});

test('ai: a blocked Guard underboss fires at a clear secondary target', () => {
  const boss = guardBoss();
  const ally = npc({ id: 5, x: 750, y: 500, hp: 180 });
  const underboss = npc({
    id: 3,
    rank: UnitRank.UNDERBOSS,
    x: 700,
    y: 500,
    aiTimer: 0,
    inBossAura: true,
    attackCooldown: 0,
    weapon: 'pistol',
    ammo: 10,
  });
  const primary = npc({ id: 4, x: 800, y: 500, faction: Faction.RIVAL_2, hp: 200 });
  const secondary = npc({ id: 6, x: 700, y: 900, faction: Faction.RIVAL_2, hp: 200 });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, ally, underboss, primary, secondary],
      spatialBuckets: new Map([
        [packChunkKey(0, 0), [boss, ally, underboss, primary, secondary]],
      ]),
    },
    () => {
      guardState();
      updateNpcAi(underboss, 0.016);
      assert(underboss.ammo < 10, 'underboss should fire at the clear secondary target');
      assertEqual(ally.hp, 180, 'the blocking ally must not be shot');
      assertEqual(primary.hp, 200, 'the blocked primary must not be hit through the ally');
    }
  );
});

test('ai: Guard assigns scattered slots by rank', () => {
  const boss = guardBoss();
  const soldierA = npc({ id: 2, x: 500, y: 650, aiTimer: 0, inBossAura: true });
  const soldierB = npc({ id: 3, x: 650, y: 500, aiTimer: 0, inBossAura: true });
  const underboss = npc({
    id: 4,
    rank: UnitRank.UNDERBOSS,
    x: 500,
    y: 350,
    aiTimer: 0,
    inBossAura: true,
    weapon: 'pistol',
    ammo: 10,
  });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldierA, soldierB, underboss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldierA, soldierB, underboss]]]),
    },
    () => {
      guardState();
      updateNpcAi(soldierA, 0.016);
      updateNpcAi(soldierB, 0.016);
      updateNpcAi(underboss, 0.016);

      for (const unit of [soldierA, soldierB]) {
        assert(
          unit.guardSlotDistance >= TACTICS.guardMeleeMinDistance &&
            unit.guardSlotDistance <= TACTICS.guardMeleeMaxDistance,
          `melee slot distance out of range: ${unit.guardSlotDistance}`
        );
      }
      assert(
        underboss.guardSlotDistance >= TACTICS.guardUnderbossMinDistance &&
          underboss.guardSlotDistance <= TACTICS.guardUnderbossMaxDistance,
        `underboss slot distance out of range: ${underboss.guardSlotDistance}`
      );
      assert(
        Math.abs(soldierA.guardSlotAngle - soldierB.guardSlotAngle) > 0.2,
        'consecutive guards should occupy different directions'
      );
    }
  );
});

test('ai: guard posts rebuild only when the tactics revision changes', () => {
  const boss = guardBoss();
  const soldier = npc({ id: 2, x: 500, y: 650, aiTimer: 0, inBossAura: true });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier]]]),
    },
    () => {
      const record = guardState();
      updateNpcAi(soldier, 0.016);
      const firstX = soldier.guardPostX;

      // The boss moves, but the cached 250 ms post must not change yet.
      record.bossX = 600;
      soldier.aiTimer = 0;
      updateNpcAi(soldier, 0.016);
      assertEqual(soldier.guardPostX, firstX, 'post should stay cached between revisions');

      // The next command-layer refresh rebuilds it.
      record.revision = (record.revision || 0) + 1;
      soldier.aiTimer = 0;
      updateNpcAi(soldier, 0.016);
      assert(
        Math.abs(soldier.guardPostX - (firstX + 100)) < 0.001,
        `post should follow the boss when the revision changes, got ${soldier.guardPostX}`
      );
    }
  );
});

test('ai: guard posts ignore tiny boss nudges', () => {
  const boss = guardBoss();
  const soldier = npc({ id: 2, x: 500, y: 650, aiTimer: 0, inBossAura: true });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier]]]),
    },
    () => {
      const record = guardState();
      updateNpcAi(soldier, 0.016);
      const firstX = soldier.guardPostX;
      const firstY = soldier.guardPostY;
      record.bossX += TACTICS.guardPostMoveThreshold - 1;
      record.revision = (record.revision || 0) + 1;
      soldier.aiTimer = 0;
      updateNpcAi(soldier, 0.016);
      assertEqual(soldier.guardPostX, firstX, 'tiny nudge must keep the cached post');
      assertEqual(soldier.guardPostY, firstY);
    }
  );
});

test('ai: settled guards hold inside the arrival deadband', () => {
  const boss = guardBoss();
  const soldier = npc({ id: 2, x: 500, y: 650, aiTimer: 0, inBossAura: true });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier]]]),
    },
    () => {
      guardState();
      updateNpcAi(soldier, 0.016);
      const postX = soldier.guardPostX;
      const postY = soldier.guardPostY;

      soldier.x = postX;
      soldier.y = postY;
      updateNpcAi(soldier, 0.016);
      assertEqual(soldier.guardSettled, true);

      soldier.x = postX + TACTICS.guardIdleRadius + 2;
      updateNpcAi(soldier, 0.016);
      assertEqual(soldier.goalX, soldier.x, 'deadband holds after a small displacement');

      soldier.x = postX + TACTICS.guardResumeRadius + 10;
      updateNpcAi(soldier, 0.016);
      assertEqual(soldier.goalX, postX, 'beyond the deadband the guard returns to its post');
    }
  );
});

test('ai: Guard stands still once it reaches its post', () => {
  const boss = guardBoss();
  const soldier = npc({ id: 2, x: 500, y: 650, aiTimer: 0, inBossAura: true });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier]]]),
    },
    () => {
      guardState();
      updateNpcAi(soldier, 0.016);
      const postX = soldier.goalX;
      const postY = soldier.goalY;

      soldier.x = postX;
      soldier.y = postY;
      soldier.aiTimer = 0;
      updateNpcAi(soldier, 0.016);

      assertEqual(soldier.goalX, soldier.x, 'an on-station guard should hold in place');
      assertEqual(soldier.goalY, soldier.y, 'an on-station guard should hold in place');
      assertEqual(soldier.path, null);
      assertEqual(soldier.pathTimer, 0);
    }
  );
});

test('ai: Attack collapses to the boss when he is in danger', () => {
  const boss = guardBoss();
  const soldier = npc({ id: 2, x: 500, y: 650, aiTimer: 0, inBossAura: true });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: 5000, y: 5000, hp: 400, maxHp: 400 },
      npcs: [boss, soldier],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, soldier]]]),
    },
    () => {
      guardState({ order: LOCAL_ORDER.ATTACK, danger: true });
      updateNpcAi(soldier, 0.016);
      const dist = Math.hypot(soldier.goalX - 500, soldier.goalY - 500);
      assert(
        dist >= TACTICS.guardMeleeMinDistance - 1 &&
          dist <= TACTICS.guardMeleeMaxDistance + 1,
        `Attack danger collapse should use the melee guard ring, got ${dist}`
      );
    }
  );
});

function rangedStealthCase({ gameHour, raining }) {
  const shooter = remoteUnit(UnitRank.UNDERBOSS, 900);
  shooter.x = 0;
  shooter.y = 0;
  shooter.weapon = 'pistol';
  shooter.ammo = 10;
  const enemy = npc({ id: 901, x: 575, y: 0, faction: Faction.RIVAL_2, hp: 400 });
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: -1000, y: -1000 }),
      npcs: [shooter, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [shooter, enemy]]]),
      gameHour,
      weather: { raining },
    },
    () => {
      updateNpcAi(shooter, 0.016);
      return shooter.ammo;
    }
  );
  return shooter.ammo;
}

test('ai: ranged aggro shrinks at night and in rain', () => {
  assertEqual(rangedStealthCase({ gameHour: 12, raining: false }), 9, 'day clear fires at 575 px');
  assertEqual(rangedStealthCase({ gameHour: 2, raining: false }), 10, 'night clear holds fire at 575 px');
  assertEqual(rangedStealthCase({ gameHour: 12, raining: true }), 9, 'day rain still fires at 575 px');
  assertEqual(rangedStealthCase({ gameHour: 2, raining: true }), 10, 'night rain holds fire at 575 px');
});

test('ai: melee aggro is unchanged by night and rain', () => {
  const soldier = npc({ id: 902, x: 0, y: 0, aiTimer: 1, goalX: 0, goalY: 0 });
  const enemy = npc({ id: 903, x: 490, y: 0, faction: Faction.RIVAL_2, hp: 400 });
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: true, x: -5000, y: -5000, hp: 400, maxHp: 400 },
      npcs: [soldier, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [soldier, enemy]]]),
      gameHour: 2,
      weather: { raining: true },
    },
    () => {
      updateNpcAi(soldier, 0.016);
      assertEqual(soldier.goalX, 490, 'melee soldiers still engage at 490 px at night in rain');
    }
  );
});

test('ai: police patrol targets the nearest living syndicate turf', () => {
  const chunks = [
    { cx: 0, cy: 0, faction: Faction.POLICE },
    { cx: 1, cy: 0, faction: Faction.NEUTRAL },
    { cx: 2, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 3, cy: 0, faction: Faction.RIVAL_2 },
  ];
  const map = new Map(chunks.map((c) => [`${c.cx},${c.cy}`, c]));
  const cop = npc({ x: 100, y: 100, faction: Faction.POLICE, rank: UnitRank.COP });
  withAiState(
    {
      world: {
        chunks: map,
        getChunk: (cx, cy) => map.get(`${cx},${cy}`) || null,
      },
    },
    () => {
      const target = choosePolicePatrolChunk(cop);
      assertEqual(target.cx, 2);
      assertEqual(target.cy, 0);

      state.factionAlive[Faction.RIVAL_1] = false;
      const next = choosePolicePatrolChunk(cop);
      assertEqual(next.cx, 3, 'dead syndicates are skipped');
    }
  );
});

test('ai: police prefer the faction whose heat spawned them', () => {
  const chunks = [
    { cx: 0, cy: 0, faction: Faction.POLICE },
    { cx: 1, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 3, cy: 0, faction: Faction.RIVAL_2 },
  ];
  const map = new Map(chunks.map((c) => [`${c.cx},${c.cy}`, c]));
  const cop = npc({
    x: 100,
    y: 100,
    faction: Faction.POLICE,
    rank: UnitRank.COP,
    policeTarget: Faction.RIVAL_2,
  });
  withAiState(
    {
      world: {
        chunks: map,
        getChunk: (cx, cy) => map.get(`${cx},${cy}`) || null,
      },
    },
    () => {
      const target = choosePolicePatrolChunk(cop);
      assertEqual(target.cx, 3, 'assigned target wins over the closer rival');
      assertEqual(target.cy, 0);

      map.get('3,0').faction = Faction.NEUTRAL;
      const fallback = choosePolicePatrolChunk(cop);
      assertEqual(fallback.cx, 1, 'falls back to the nearest rival turf');
    }
  );
});

test('ai: police hunt surviving enemies after all turf turns neutral', () => {
  const chunks = [
    { cx: 0, cy: 0, faction: Faction.NEUTRAL },
    { cx: 1, cy: 0, faction: Faction.NEUTRAL },
    { cx: 2, cy: 0, faction: Faction.NEUTRAL },
  ];
  const map = new Map(chunks.map((c) => [`${c.cx},${c.cy}`, c]));
  const copChunk = chunks[0];
  const cop = npc({
    x: (copChunk.cx + 0.5) * CHUNK_PX,
    y: (copChunk.cy + 0.5) * CHUNK_PX,
    faction: Faction.POLICE,
    rank: UnitRank.COP,
  });
  const enemy = npc({
    id: 2,
    x: (chunks[2].cx + 0.5) * CHUNK_PX,
    y: (chunks[2].cy + 0.5) * CHUNK_PX,
    faction: Faction.RIVAL_1,
    rank: UnitRank.SOLDIER,
    hp: 100,
  });
  withAiState(
    {
      world: {
        chunks: map,
        getChunk: (cx, cy) => map.get(`${cx},${cy}`) || null,
      },
      player: { faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [cop, enemy],
    },
    () => {
      const target = choosePolicePatrolChunk(cop);
      assertEqual(target.cx, 2, 'police fall back to the nearest enemy-occupied block');
    }
  );
});

test('ai: police keep shooting at point blank instead of using the knife', () => {
  for (const [rank, weapon, ammo] of [
    [UnitRank.COP, 'pistol', 10],
    [UnitRank.SPECIAL_FORCE, 'mp9', 20],
  ]) {
    const shooter = remoteUnit(rank, 950);
    shooter.faction = Faction.POLICE;
    shooter.weapon = weapon;
    shooter.ammo = ammo;
    const slashes = [];
    const unsubscribe = on('slash:performed', (payload) => slashes.push(payload));
    try {
      withAiState(
        {
          world: pistolTestWorld(),
          player: pistolTestPlayer({ x: 20, y: 0 }),
          npcs: [shooter],
          spatialBuckets: new Map([[packChunkKey(0, 0), [shooter]]]),
        },
        () => {
          updateNpcAi(shooter, 0.016);
          assertEqual(slashes.length, 0, `${rank} must not use the knife`);
          assertEqual(shooter.ammo, ammo - 1, `${rank} should fire its gun at point blank`);
          assertEqual(shooter.attackCooldown, weapon === 'mp9' ? 0.1 : 0.2);
        }
      );
    } finally {
      unsubscribe();
    }
  }
});

test('ai: police advance only to the edge of their firing band', () => {
  const cop = remoteUnit(UnitRank.COP, 1201);
  cop.faction = Faction.POLICE;
  cop.weapon = 'pistol';
  cop.pistolOwned = true;
  cop.ammo = 10;
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 500, y: 0 }),
      npcs: [cop],
      spatialBuckets: new Map([[packChunkKey(0, 0), [cop]]]),
    },
    () => {
      updateNpcAi(cop, 0.016);
      assert(cop.goalX < 200, `cop should stop at the band edge, goalX=${cop.goalX}`);
      assert(
        500 - cop.goalX >= 340,
        `cop should not charge inside the band, gap=${500 - cop.goalX}`
      );
    }
  );
});

test('ai: police sidestep out of a cop firing lane', () => {
  const front = remoteUnit(UnitRank.COP, 1301);
  front.faction = Faction.POLICE;
  front.weapon = 'pistol';
  front.pistolOwned = true;
  front.ammo = 10;
  front.x = 80;
  front.y = 0;
  const back = remoteUnit(UnitRank.COP, 1302);
  back.faction = Faction.POLICE;
  back.weapon = 'pistol';
  back.pistolOwned = true;
  back.ammo = 10;
  back.x = 0;
  back.y = 0;
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 680, y: 0 }),
      npcs: [front, back],
      spatialBuckets: new Map([[packChunkKey(0, 0), [front, back]]]),
    },
    () => {
      updateNpcAi(back, 0.016);
      assert(
        Math.abs(back.goalY) > 30,
        `back cop should leave the shared firing line, goalY=${back.goalY}`
      );
    }
  );
});

test('ai: police do not sidestep for an ally behind them', () => {
  const front = remoteUnit(UnitRank.COP, 1401);
  front.faction = Faction.POLICE;
  front.weapon = 'pistol';
  front.pistolOwned = true;
  front.ammo = 10;
  const behind = remoteUnit(UnitRank.COP, 1402);
  behind.faction = Faction.POLICE;
  behind.weapon = 'pistol';
  behind.pistolOwned = true;
  behind.ammo = 10;
  behind.x = -80;
  behind.y = 0;
  withAiState(
    {
      world: pistolTestWorld(),
      player: pistolTestPlayer({ x: 300, y: 0 }),
      npcs: [front, behind],
      spatialBuckets: new Map([[packChunkKey(0, 0), [front, behind]]]),
    },
    () => {
      updateNpcAi(front, 0.016);
      assertEqual(front.goalX, front.x, 'front cop should hold its band');
      assertEqual(front.goalY, front.y, 'ally behind must not push the front cop sideways');
    }
  );
});

test('ai: bosses keep firing at point blank instead of knifing a ranged boss', () => {
  const boss = madeBoss({
    x: 0,
    y: 0,
    hp: 800,
    armor: 300,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    shopTimer: 10,
  });
  const enemyBoss = pistolTestPlayer({
    x: 40,
    y: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
  });
  const slashes = [];
  const unsubscribe = on('slash:performed', (payload) => slashes.push(payload));
  try {
    withAiState(
      {
        world: pistolTestWorld(Faction.RIVAL_1),
        player: enemyBoss,
        npcs: [boss],
        spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
        treasuries: { [Faction.RIVAL_1]: 0 },
      },
      () => {
        updateNpcAi(boss, 0.016);
        assertEqual(slashes.length, 0, 'boss must not knife a ranged boss');
        assertEqual(boss.ammo, 9, 'boss should fire its pistol at point blank');
        assertEqual(boss.attackCooldown, 0.2);
      }
    );
  } finally {
    unsubscribe();
  }
});

test('ai: bosses back off from a ranged enemy instead of closing to melee', () => {
  const boss = madeBoss({
    x: 0,
    y: 0,
    hp: 800,
    armor: 300,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    shopTimer: 10,
  });
  const enemyBoss = pistolTestPlayer({
    x: 80,
    y: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
  });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player: enemyBoss,
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assert(boss.backoffTimer > 0, 'boss should keep its ranged spacing');
      assert(boss.goalX < boss.x, `boss should back away, goalX=${boss.goalX}`);
      assertEqual(boss.ammo, 9);
    }
  );
});

test('ai: unsupported bosses stay ranged against melee units', () => {
  const boss = madeBoss({
    x: 0,
    y: 0,
    hp: 800,
    armor: 300,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    shopTimer: 10,
  });
  const enemy = npc({ id: 2, x: 80, y: 0, faction: Faction.RIVAL_2, rank: UnitRank.SOLDIER, hp: 100 });
  withAiState(
    {
      world: pistolTestWorld(),
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [boss, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, enemy]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assert(boss.backoffTimer > 0, 'unsupported boss should kite a melee unit');
      assert(boss.goalX < boss.x, `boss should back away, goalX=${boss.goalX}`);
      assertEqual(boss.ammo, 9);
    }
  );
});

test('ai: an unsupported boss holds and returns fire at a distant enemy boss', () => {
  const boss = madeBoss({
    x: 0,
    y: 0,
    hp: 800,
    armor: 300,
    armorCooldown: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    shopTimer: 10,
    aiTimer: 10,
  });
  const enemyBoss = npc({
    id: 2,
    x: 600,
    y: 0,
    faction: Faction.RIVAL_2,
    rank: UnitRank.BOSS,
    hp: 800,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
  });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [boss, enemyBoss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, enemyBoss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.ammo, 9, 'unsupported boss should return fire');
      assertEqual(boss.goalX, boss.x, 'unsupported boss must not chase');
      assertEqual(boss.goalY, boss.y);
    }
  );
});

test('ai: an unsupported boss prefers a nearby weak target over an enemy boss', () => {
  const boss = madeBoss({
    x: 0,
    y: 0,
    hp: 800,
    armor: 300,
    armorCooldown: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
    shopTimer: 10,
    aiTimer: 10,
  });
  const enemyBoss = npc({
    id: 2,
    x: 250,
    y: 0,
    faction: Faction.RIVAL_2,
    rank: UnitRank.BOSS,
    hp: 800,
    weapon: 'pistol',
    pistolOwned: true,
    ammo: 10,
  });
  const weak = npc({
    id: 3,
    x: 0,
    y: 300,
    faction: Faction.RIVAL_2,
    rank: UnitRank.SOLDIER,
    hp: 100,
  });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [boss, enemyBoss, weak],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, enemyBoss, weak]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.ammo, 9, 'boss should fire at the weak target');
      assert(
        Math.abs(boss.facing - Math.PI / 2) < 0.05,
        `boss should face the weak target, facing=${boss.facing}`
      );
    }
  );
});

test('ai: lone bosses patrol toward friendly troops', () => {
  const boss = madeBoss({
    x: 500,
    y: 500,
    hp: 800,
    armor: 0,
    armorCooldown: 0,
    aiTimer: 0,
    shopTimer: 10,
  });
  const allies = [
    npc({ id: 2, x: 400, y: 1400, hp: 100 }),
    npc({ id: 3, x: 500, y: 1500, hp: 100 }),
    npc({ id: 4, x: 600, y: 1600, hp: 100 }),
  ];
  withAiState(
    {
      world: defendWorld([
        { cx: 0, cy: 0, faction: Faction.RIVAL_1 },
        { cx: 0, cy: 1, faction: Faction.RIVAL_1 },
      ]),
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [boss, ...allies],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(Math.floor(boss.goalX / CHUNK_PX), 0);
      assertEqual(
        Math.floor(boss.goalY / CHUNK_PX),
        1,
        'boss should move toward the friendly chunk'
      );
    }
  );
});

test('ai: an under-escorted boss holds instead of expanding solo', () => {
  const boss = madeBoss({
    x: 500,
    y: 500,
    hp: 800,
    armor: 300,
    armorCooldown: 0,
    aiTimer: 0,
    shopTimer: 10,
  });
  const chunks = [
    { cx: 0, cy: 0, faction: Faction.NEUTRAL },
    { cx: 0, cy: 1, faction: Faction.RIVAL_2 },
  ];
  withAiState(
    {
      world: defendWorld(chunks),
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.goalX, boss.x, 'boss should not path toward enemy or neutral turf');
      assertEqual(boss.goalY, boss.y);
    }
  );
});

test('ai: an escorted boss waits for close guards before expanding', () => {
  const boss = madeBoss({
    x: 500,
    y: 500,
    hp: 800,
    armor: 300,
    armorCooldown: 0,
    aiTimer: 10,
    shopTimer: 10,
    goalX: 1000,
    goalY: 500,
  });
  const allies = [
    npc({ id: 2, x: 840, y: 500, hp: 100 }),
    npc({ id: 3, x: 500, y: 840, hp: 100 }),
    npc({ id: 4, x: 160, y: 500, hp: 100 }),
  ];
  withAiState(
    {
      world: defendWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]),
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [boss, ...allies],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss, ...allies]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.bossCohesionHold, true, 'boss should wait for its escort');
      assertEqual(boss.goalX, 1000, 'the expansion goal is preserved');
      assertEqual(boss.isMoving, false, 'the boss must not outrun its guards');

      allies[0].x = 600;
      allies[0].y = 550;
      allies[1].x = 450;
      allies[1].y = 550;
      allies[2].x = 550;
      allies[2].y = 420;
      boss.scanTimer = 0;
      updateNpcAi(boss, 0.016);
      assertEqual(boss.bossCohesionHold, false, 'three close guards release the boss');
      assertEqual(boss.isMoving, true, 'the boss resumes expansion with its escort');
    }
  );
});

test('ai: lone bosses without allies patrol toward owned turf', () => {
  const boss = madeBoss({
    x: 500,
    y: 500,
    hp: 800,
    armor: 0,
    armorCooldown: 0,
    aiTimer: 0,
    shopTimer: 10,
  });
  withAiState(
    {
      world: defendWorld([
        { cx: 0, cy: 0, faction: Faction.NEUTRAL },
        { cx: 0, cy: 1, faction: Faction.RIVAL_1 },
      ]),
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(Math.floor(boss.goalX / CHUNK_PX), 0);
      assertEqual(
        Math.floor(boss.goalY / CHUNK_PX),
        1,
        'boss should prefer its own turf when alone'
      );
    }
  );
});

test('ai: a solo boss at 40% health retreats instead of fighting', () => {
  const boss = madeBoss({ hp: 320, armor: 0, armorCooldown: 0, x: 500, y: 500, shopTimer: 10 });
  const player = pistolTestPlayer({ x: 600, y: 500 });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player,
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.bossRecovering, true);
      assert(boss.retreatTimer > 0, 'low-health boss should retreat even with one enemy');
      assert(boss.goalX < boss.x, `retreat should head away, goalX=${boss.goalX}`);
    }
  );
});

test('ai: a low-health boss keeps heading to safe turf after threats clear', () => {
  const boss = madeBoss({ hp: 320, armor: 0, armorCooldown: 0, x: 500, y: 500, shopTimer: 10 });
  withAiState(
    {
      world: defendWorld([
        { cx: 0, cy: 0, faction: Faction.NEUTRAL },
        { cx: 0, cy: 1, faction: Faction.RIVAL_1 },
      ]),
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.bossRecovering, true);
      assert(boss.retreatTimer > 0, 'low-health boss should seek recovery turf without an enemy');
      assert(boss.goalY > boss.y, 'first recovery leg should head toward the owned turf');
    }
  );
});

test('ai: a recovered boss leaves recovery mode', () => {
  const boss = madeBoss({ hp: 600, armor: 0, armorCooldown: 0, x: 500, y: 500, shopTimer: 10 });
  boss.bossRecovering = true;
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player: { id: 0, faction: Faction.PLAYER, alive: false, x: -5000, y: -5000 },
      npcs: [boss],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assertEqual(boss.bossRecovering, false);
    }
  );
});

test('ai: retreating bosses seek the turf with the most friendly troops', () => {
  const boss = madeBoss({ hp: 100, armor: 0, armorCooldown: 0, x: 500, y: 500, shopTimer: 10 });
  const allies = [
    npc({ id: 2, x: 400, y: 1400, hp: 100 }),
    npc({ id: 3, x: 500, y: 1500, hp: 100 }),
    npc({ id: 4, x: 600, y: 1600, hp: 100 }),
  ];
  const player = pistolTestPlayer({ x: 600, y: 500 });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player,
      npcs: [boss, ...allies],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assert(boss.retreatTimer > 0, 'wounded boss should retreat');
      assertEqual(boss.goalX, 500, 'retreat should aim at the friendly turf');
      assert(
        boss.goalY > 700 && boss.goalY < 900,
        `retreat leg should head toward the friendly chunk, goalY=${boss.goalY}`
      );
    }
  );
});

test('ai: retreating bosses without allies pick the nearby turf with fewest enemies', () => {
  const boss = madeBoss({ hp: 100, armor: 0, armorCooldown: 0, x: 500, y: 500, shopTimer: 10 });
  const player = pistolTestPlayer({ x: 600, y: 500 });
  const enemy = npc({ id: 2, x: 500, y: 1500, faction: Faction.RIVAL_2, hp: 100 });
  withAiState(
    {
      world: pistolTestWorld(Faction.RIVAL_1),
      player,
      npcs: [boss, enemy],
      spatialBuckets: new Map([[packChunkKey(0, 0), [boss]]]),
      treasuries: { [Faction.RIVAL_1]: 0 },
    },
    () => {
      updateNpcAi(boss, 0.016);
      assert(boss.retreatTimer > 0, 'wounded boss should retreat');
      assert(
        boss.goalX < 400,
        `retreat should head toward the enemy-free turf, goalX=${boss.goalX}`
      );
      assert(
        Math.abs(boss.goalY - boss.y) < 10,
        `retreat should stay on the away vector, goalY=${boss.goalY}`
      );
    }
  );
});
