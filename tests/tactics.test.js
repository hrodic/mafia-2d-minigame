// Tactical command layer tests: faction defaults, order codes, danger, threats,
// local focus and boss-aura hysteresis (headless).
import { test, assert, assertEqual, assertDeepEqual } from './harness.js';
import { Faction, UnitRank } from '../src/config/enums.js';
import { CHUNK_PX } from '../src/config/constants.js';
import {
  GLOBAL_STANCE,
  LOCAL_ORDER,
  TACTICS,
  createFactionTactics,
  isGlobalStance,
  isLocalOrder,
} from '../src/config/tactics.js';
import { state } from '../src/core/state.js';
import { packChunkKey } from '../src/world/city.js';
import { computeBossDanger } from '../src/sim/ai.js';
import {
  evaluateAiFactionOrders,
  findLocalFocus,
  isAiControlledFaction,
  setGlobalStance,
  setLocalOrder,
  updateFactionTactics,
} from '../src/sim/tactics.js';

const STATE_KEYS = [
  'world',
  'player',
  'npcs',
  'spatialBuckets',
  'factionTactics',
  'activeFactions',
  'gameStarted',
  'tacticsTimer',
  'net',
  'spectatorMode',
];

const ALL = [Faction.PLAYER, Faction.RIVAL_1, Faction.RIVAL_2, Faction.RIVAL_3];

function makeWorld(chunks = []) {
  const map = new Map();
  for (const chunk of chunks) map.set(packChunkKey(chunk.cx, chunk.cy), chunk);
  return { chunks: map };
}

function withTacticsState(opts, fn) {
  const saved = {};
  for (const key of STATE_KEYS) saved[key] = state[key];
  state.world = opts.world || makeWorld();
  state.player = opts.player || {
    id: 0,
    x: 5000,
    y: 5000,
    faction: Faction.PLAYER,
    alive: true,
    hp: 400,
    maxHp: 400,
  };
  state.npcs = opts.npcs || [];
  state.spatialBuckets = opts.buckets || new Map();
  state.activeFactions = opts.activeFactions || [Faction.RIVAL_1];
  state.factionTactics = {};
  for (const faction of ALL) state.factionTactics[faction] = createFactionTactics();
  state.gameStarted = true;
  state.tacticsTimer = opts.tacticsTimer || 0;
  // Existing command-layer tests assume RIVAL_1 is a human-controlled faction.
  // AI-order tests pass `net: null` to let the evaluator own the orders.
  state.net = opts.net !== undefined
    ? opts.net
    : { isActive: () => true, isHumanFaction: () => true };
  state.spectatorMode = opts.spectatorMode ?? false;
  try {
    return fn();
  } finally {
    for (const key of STATE_KEYS) state[key] = saved[key];
  }
}

function unit(overrides = {}) {
  return {
    id: 1,
    x: 100,
    y: 100,
    faction: Faction.RIVAL_1,
    rank: UnitRank.SOLDIER,
    hp: 10,
    maxHp: 10,
    ...overrides,
  };
}

test('tactics: defaults are Expand and Attack, and every faction starts there', () => {
  const fresh = createFactionTactics();
  assertEqual(fresh.globalStance, GLOBAL_STANCE.EXPAND);
  assertEqual(fresh.localOrder, LOCAL_ORDER.ATTACK);
  assertDeepEqual(fresh.threatenedChunks, []);
  assertEqual(fresh.bossInDanger, false);

  withTacticsState({}, () => {
    for (const faction of ALL) {
      assertEqual(state.factionTactics[faction].globalStance, GLOBAL_STANCE.EXPAND);
      assertEqual(state.factionTactics[faction].localOrder, LOCAL_ORDER.ATTACK);
    }
  });
});

test('tactics: order setters accept stable codes and reject anything else', () => {
  withTacticsState({}, () => {
    assert(setGlobalStance(Faction.PLAYER, GLOBAL_STANCE.DEFEND), 'defend accepted');
    assertEqual(state.factionTactics[Faction.PLAYER].globalStance, GLOBAL_STANCE.DEFEND);
    assert(setGlobalStance(Faction.PLAYER, GLOBAL_STANCE.EXPAND), 'expand accepted');
    assertEqual(state.factionTactics[Faction.PLAYER].globalStance, GLOBAL_STANCE.EXPAND);
    assert(!setGlobalStance(Faction.PLAYER, 9), 'unknown stance rejected');
    assert(!setGlobalStance('NOPE', GLOBAL_STANCE.DEFEND), 'unknown faction rejected');

    assert(setLocalOrder(Faction.PLAYER, LOCAL_ORDER.GUARD), 'guard accepted');
    assertEqual(state.factionTactics[Faction.PLAYER].localOrder, LOCAL_ORDER.GUARD);
    assert(setLocalOrder(Faction.PLAYER, LOCAL_ORDER.ATTACK), 'attack accepted');
    assert(!setLocalOrder(Faction.PLAYER, 0), 'unknown order rejected');
    assert(!setLocalOrder(Faction.PLAYER, 'guard'), 'string order rejected');

    assert(isGlobalStance(GLOBAL_STANCE.DEFEND));
    assert(isGlobalStance(GLOBAL_STANCE.EXPAND));
    assert(!isGlobalStance(0));
    assert(!isGlobalStance(3));
    assert(isLocalOrder(LOCAL_ORDER.GUARD));
    assert(isLocalOrder(LOCAL_ORDER.ATTACK));
    assert(!isLocalOrder(0));
    assert(!isLocalOrder(3));
  });
});

test('tactics: the refresh cadence is 250 ms', () => {
  const boss = unit({ id: 1, rank: UnitRank.BOSS, hp: 400, maxHp: 400 });
  const soldier = unit({ id: 2, x: boss.x + 320 });
  withTacticsState(
    {
      npcs: [boss, soldier],
      buckets: new Map([[packChunkKey(0, 0), [boss, soldier]]]),
    },
    () => {
      updateFactionTactics(0.1);
      assertEqual(soldier.inBossAura, undefined, 'no refresh before 250 ms');
      updateFactionTactics(0.15);
      assertEqual(soldier.inBossAura, true, 'exactly 250 ms refreshes the aura');
    }
  );
});

test('tactics: the local aura uses 325 px enter and 360 px exit hysteresis', () => {
  const boss = unit({ id: 1, rank: UnitRank.BOSS, hp: 400, maxHp: 400 });
  const soldier = unit({ id: 2, x: boss.x + 320 });
  withTacticsState(
    {
      npcs: [boss, soldier],
      buckets: new Map([[packChunkKey(0, 0), [boss, soldier]]]),
    },
    () => {
      updateFactionTactics(0.25);
      assertEqual(soldier.inBossAura, true, 'enters below 325 px');

      soldier.x = boss.x + 350;
      updateFactionTactics(0.25);
      assertEqual(soldier.inBossAura, true, 'stays inside up to 360 px');

      soldier.x = boss.x + 370;
      updateFactionTactics(0.25);
      assertEqual(soldier.inBossAura, false, 'leaves beyond 360 px');

      soldier.x = boss.x + 340;
      updateFactionTactics(0.25);
      assertEqual(soldier.inBossAura, false, 'does not re-enter between 325 and 360');
    }
  );
});

test('tactics: boss danger covers critical HP and outnumbering', () => {
  const criticalBoss = unit({ id: 1, rank: UnitRank.BOSS, hp: 100, maxHp: 400 });
  withTacticsState(
    {
      npcs: [criticalBoss],
      buckets: new Map([[packChunkKey(0, 0), [criticalBoss]]]),
    },
    () => {
      updateFactionTactics(0.25);
      assertEqual(state.factionTactics[Faction.RIVAL_1].bossInDanger, true);
    }
  );

  const healthyBoss = unit({ id: 1, rank: UnitRank.BOSS, hp: 400, maxHp: 400 });
  const enemies = [
    unit({ id: 2, x: 120, faction: Faction.RIVAL_2 }),
    unit({ id: 3, x: 130, faction: Faction.RIVAL_2 }),
    unit({ id: 4, x: 140, faction: Faction.RIVAL_2 }),
  ];
  const ally = unit({ id: 5, x: 90 });
  withTacticsState(
    {
      npcs: [healthyBoss, ...enemies, ally],
      buckets: new Map([[packChunkKey(0, 0), [healthyBoss, ...enemies, ally]]]),
    },
    () => {
      updateFactionTactics(0.25);
      assertEqual(state.factionTactics[Faction.RIVAL_1].bossInDanger, true);
    }
  );

  const allies = [unit({ id: 5, x: 90 }), unit({ id: 6, x: 80 }), unit({ id: 7, x: 70 })];
  withTacticsState(
    {
      npcs: [healthyBoss, ...enemies, ...allies],
      buckets: new Map([[packChunkKey(0, 0), [healthyBoss, ...enemies, ...allies]]]),
    },
    () => {
      updateFactionTactics(0.25);
      assertEqual(state.factionTactics[Faction.RIVAL_1].bossInDanger, false);
    }
  );
});

test('tactics: an unarmored boss retreats from two threats unless supported', () => {
  const boss = unit({
    id: 1,
    rank: UnitRank.BOSS,
    x: 100,
    y: 100,
    hp: 800,
    maxHp: 800,
    armor: 0,
  });
  const enemies = [
    unit({ id: 2, x: 220, y: 100, faction: Faction.RIVAL_2 }),
    unit({ id: 3, x: 100, y: 230, faction: Faction.RIVAL_2 }),
  ];
  withTacticsState(
    {
      npcs: [boss, ...enemies],
      buckets: new Map([[packChunkKey(0, 0), [boss, ...enemies]]]),
    },
    () => {
      const danger = computeBossDanger(boss);
      assertEqual(danger.lowArmor, true);
      assertEqual(danger.danger, true);
    }
  );

  boss.armor = 300;
  withTacticsState(
    {
      npcs: [boss, ...enemies],
      buckets: new Map([[packChunkKey(0, 0), [boss, ...enemies]]]),
    },
    () => {
      const danger = computeBossDanger(boss);
      assertEqual(danger.lowArmor, false);
      assertEqual(danger.danger, false, 'armored boss is not outnumbered by two threats');
    }
  );

  boss.armor = 0;
  const allies = [
    unit({ id: 4, x: 150, y: 100 }),
    unit({ id: 5, x: 50, y: 100 }),
  ];
  withTacticsState(
    {
      npcs: [boss, ...enemies, ...allies],
      buckets: new Map([[packChunkKey(0, 0), [boss, ...enemies, ...allies]]]),
    },
    () => {
      const danger = computeBossDanger(boss);
      assertEqual(danger.lowArmor, false, 'equal support cancels the low-armor retreat');
      assertEqual(danger.danger, false);
    }
  );
});

test('tactics: threatened chunks are owned chunks holding living enemies', () => {
  const boss = unit({ id: 1, rank: UnitRank.BOSS, hp: 400, maxHp: 400, x: 100, y: 100 });
  const enemy = unit({ id: 2, x: 200, y: 100, faction: Faction.RIVAL_2 });
  const threatenedOwned = { cx: 0, cy: 0, faction: Faction.RIVAL_1 };
  const calmOwned = { cx: 1, cy: 0, faction: Faction.RIVAL_1 };
  const foreignOwned = { cx: 2, cy: 0, faction: Faction.RIVAL_2 };
  withTacticsState(
    {
      world: makeWorld([threatenedOwned, calmOwned, foreignOwned]),
      npcs: [boss, enemy],
      buckets: new Map([[packChunkKey(0, 0), [boss, enemy]]]),
    },
    () => {
      updateFactionTactics(0.25);
      const record = state.factionTactics[Faction.RIVAL_1];
      assertEqual(record.threatenedChunks.length, 1);
      assertEqual(record.threatenedChunks[0], threatenedOwned);
    }
  );
});

test('tactics: local focus prefers the boss chunk, then the 360 px radius', () => {
  const boss = unit({ id: 1, rank: UnitRank.BOSS, hp: 400, maxHp: 400, x: 950, y: 100 });
  const sameChunk = unit({ id: 2, x: 100, y: 100, faction: Faction.RIVAL_2 });
  const nextChunk = unit({ id: 3, x: 1000, y: 100, faction: Faction.RIVAL_2 });
  withTacticsState(
    {
      npcs: [boss, sameChunk, nextChunk],
      buckets: new Map([
        [packChunkKey(0, 0), [boss, sameChunk]],
        [packChunkKey(1, 0), [nextChunk]],
      ]),
    },
    () => {
      assertEqual(findLocalFocus(boss), sameChunk.id, 'same-chunk enemy wins');
    }
  );

  withTacticsState(
    {
      npcs: [boss, nextChunk],
      buckets: new Map([
        [packChunkKey(0, 0), [boss]],
        [packChunkKey(1, 0), [nextChunk]],
      ]),
    },
    () => {
      assertEqual(findLocalFocus(boss), nextChunk.id, 'nearest enemy within 360 px');
    }
  );

  const far = unit({ id: 4, x: 4000, y: 4000, faction: Faction.RIVAL_2 });
  withTacticsState(
    {
      npcs: [boss, far],
      buckets: new Map([[packChunkKey(0, 0), [boss]]]),
    },
    () => {
      assertEqual(findLocalFocus(boss), null, 'no focus without a nearby enemy');
    }
  );
});

test('tactics: Guard and Attack share the same 325/360 local aura', () => {
  const boss = unit({ id: 1, rank: UnitRank.BOSS, hp: 400, maxHp: 400, x: 100, y: 100 });
  const gunner = unit({
    id: 2,
    rank: UnitRank.UNDERBOSS,
    hp: 10,
    maxHp: 10,
    x: 400,
    y: 100,
  });
  withTacticsState(
    {
      npcs: [boss, gunner],
      buckets: new Map([[packChunkKey(0, 0), [boss, gunner]]]),
    },
    () => {
      const record = state.factionTactics[Faction.RIVAL_1];
      record.localOrder = LOCAL_ORDER.GUARD;
      updateFactionTactics(0.25);
      assertEqual(gunner.inBossAura, true, '300 px gunner is inside the Guard aura');
      gunner.x = 500;
      updateFactionTactics(0.25);
      assertEqual(gunner.inBossAura, false, '400 px is outside the Guard exit radius');

      record.localOrder = LOCAL_ORDER.ATTACK;
      gunner.x = 400;
      updateFactionTactics(0.25);
      assertEqual(gunner.inBossAura, true, 'Attack uses the same 325 px enter radius');
      gunner.x = 500;
      updateFactionTactics(0.25);
      assertEqual(gunner.inBossAura, false, 'Attack uses the same 360 px exit radius');
    }
  );
});

test('tactics: a Guard assignment persists outside the aura within the recall radius', () => {
  const boss = unit({ id: 1, rank: UnitRank.BOSS, hp: 400, maxHp: 400, x: 100, y: 100 });
  const soldier = unit({ id: 2, x: 300, y: 100 });
  withTacticsState(
    {
      npcs: [boss, soldier],
      buckets: new Map([[packChunkKey(0, 0), [boss, soldier]]]),
    },
    () => {
      const record = state.factionTactics[Faction.RIVAL_1];
      record.localOrder = LOCAL_ORDER.GUARD;
      updateFactionTactics(0.25);
      assertEqual(soldier.guardAssigned, true, 'inside the aura the guard is assigned');

      soldier.x = 500;
      updateFactionTactics(0.25);
      assertEqual(soldier.inBossAura, false, '400 px is outside the aura');
      assertEqual(soldier.guardAssigned, true, 'the guard keeps its assignment');

      soldier.x = 1200;
      updateFactionTactics(0.25);
      assertEqual(soldier.guardAssigned, false, 'beyond the recall radius it goes global');

      soldier.x = 300;
      record.localOrder = LOCAL_ORDER.ATTACK;
      updateFactionTactics(0.25);
      assertEqual(soldier.guardAssigned, false, 'Attack does not keep the guard assignment');
    }
  );
});

test('tactics: focus acquisition and loss are immediate, switches debounce', () => {
  const boss = unit({ id: 1, rank: UnitRank.BOSS, hp: 400, maxHp: 400, x: 100, y: 100 });
  const enemyA = unit({ id: 2, hp: 10, maxHp: 10, x: 200, y: 100, faction: Faction.RIVAL_2 });
  const enemyB = unit({ id: 3, hp: 10, maxHp: 10, x: 300, y: 100, faction: Faction.RIVAL_2 });
  withTacticsState(
    {
      npcs: [boss, enemyA, enemyB],
      buckets: new Map([[packChunkKey(0, 0), [boss, enemyA, enemyB]]]),
    },
    () => {
      const record = state.factionTactics[Faction.RIVAL_1];
      updateFactionTactics(0.25);
      assertEqual(record.localFocusId, enemyA.id, 'first focus is acquired immediately');

      // A is gone, B remains: the switch must take two 250 ms refreshes.
      enemyA.x = 5000;
      state.spatialBuckets = new Map([[packChunkKey(0, 0), [boss, enemyB]]]);
      updateFactionTactics(0.25);
      assertEqual(record.localFocusId, enemyA.id, 'switch is debounced for 0.5 s');
      updateFactionTactics(0.25);
      assertEqual(record.localFocusId, enemyB.id, 'switch commits after 0.5 s');

      // Loss is immediate.
      state.spatialBuckets = new Map([[packChunkKey(0, 0), [boss]]]);
      updateFactionTactics(0.25);
      assertEqual(record.localFocusId, null, 'lost focus is dropped immediately');
      assertEqual(record.localFocus, null);
    }
  );
});

test('tactics: a missing boss clears danger and focus but keeps threatened turf', () => {
  const enemy = unit({ id: 2, x: 200, y: 100, faction: Faction.RIVAL_2 });
  const owned = { cx: 0, cy: 0, faction: Faction.RIVAL_1 };
  withTacticsState(
    {
      world: makeWorld([owned]),
      npcs: [enemy],
      buckets: new Map([[packChunkKey(0, 0), [enemy]]]),
    },
    () => {
      state.factionTactics[Faction.RIVAL_1].bossInDanger = true;
      state.factionTactics[Faction.RIVAL_1].localFocusId = 99;
      updateFactionTactics(0.25);
      const record = state.factionTactics[Faction.RIVAL_1];
      assertEqual(record.bossId, null);
      assertEqual(record.bossInDanger, false);
      assertEqual(record.localFocusId, null);
      assertEqual(record.threatenedChunks.length, 1);
    }
  );
});

test('tactics: chunk math keeps finding the boss chunk across a border', () => {
  const boss = unit({ id: 1, rank: UnitRank.BOSS, x: CHUNK_PX - 10, y: 100 });
  const nextChunk = unit({ id: 2, x: CHUNK_PX + 10, y: 100, faction: Faction.RIVAL_2 });
  withTacticsState(
    {
      npcs: [boss, nextChunk],
      buckets: new Map([
        [packChunkKey(0, 0), [boss]],
        [packChunkKey(1, 0), [nextChunk]],
      ]),
    },
    () => {
      assertEqual(findLocalFocus(boss), nextChunk.id);
    }
  );
});

test('tactics: AI control follows spectator mode and online human seats', () => {
  withTacticsState({ net: null }, () => {
    assertEqual(isAiControlledFaction(Faction.PLAYER), false);
    assertEqual(isAiControlledFaction(Faction.RIVAL_1), true);
  });
  withTacticsState({ net: null, spectatorMode: true }, () => {
    assertEqual(isAiControlledFaction(Faction.PLAYER), true);
  });
  withTacticsState(
    {
      net: {
        isActive: () => true,
        isHumanFaction: (faction) => faction === Faction.RIVAL_1,
      },
    },
    () => {
      assertEqual(isAiControlledFaction(Faction.RIVAL_1), false);
      assertEqual(isAiControlledFaction(Faction.RIVAL_2), true);
    }
  );
});

test('tactics: AI orders react to danger and clear back to Attack/Expand', () => {
  const boss = unit({
    id: 1,
    rank: UnitRank.BOSS,
    x: 100,
    y: 100,
    hp: 300,
    maxHp: 1000,
  });
  const world = makeWorld([
    { cx: 0, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 1, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 2, cy: 0, faction: Faction.NEUTRAL },
  ]);
  withTacticsState({ npcs: [boss], world, net: null }, () => {
    updateFactionTactics(0.25);
    const record = state.factionTactics[Faction.RIVAL_1];
    assertEqual(record.bossInDanger, true);
    assertEqual(record.localOrder, LOCAL_ORDER.GUARD);
    assertEqual(record.globalStance, GLOBAL_STANCE.DEFEND);

    boss.hp = boss.maxHp;
    record.aiOrderCooldown = 0;
    updateFactionTactics(0.25);
    assertEqual(record.localOrder, LOCAL_ORDER.ATTACK);
    assertEqual(record.globalStance, GLOBAL_STANCE.EXPAND);
  });
});

test('tactics: boss escort count drives the isolation flag', () => {
  const boss = unit({
    id: 1,
    rank: UnitRank.BOSS,
    x: 100,
    y: 100,
    hp: 400,
    maxHp: 400,
  });
  const nearA = unit({ id: 2, x: 160, y: 100 });
  const nearB = unit({ id: 3, x: 100, y: 260 });
  const nearC = unit({ id: 4, x: 220, y: 100 });
  const far = unit({ id: 5, x: 100, y: 700 });
  const enemy = unit({ id: 6, faction: Faction.RIVAL_2, x: 140, y: 100 });
  const world = makeWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]);
  withTacticsState(
    {
      npcs: [boss, nearA, nearB, far, enemy],
      world,
      net: null,
      buckets: new Map([[packChunkKey(0, 0), [boss, nearA, nearB, far, enemy]]]),
    },
    () => {
      updateFactionTactics(0.25);
      const record = state.factionTactics[Faction.RIVAL_1];
      assertEqual(record.bossEscortCount, 2, 'only nearby non-boss allies count');
      assertEqual(record.bossIsolated, true);

      state.npcs.push(nearC);
      record.aiOrderCooldown = 0;
      updateFactionTactics(0.25);
      assertEqual(record.bossEscortCount, 3);
      assertEqual(record.bossIsolated, false);
    }
  );
});

test('tactics: an outer-edge escort stages the guard ring', () => {
  const boss = unit({
    id: 1,
    rank: UnitRank.BOSS,
    x: 100,
    y: 100,
    hp: 1000,
    maxHp: 1000,
  });
  const escort = [
    unit({ id: 2, x: 440, y: 100 }),
    unit({ id: 3, x: 100, y: 440 }),
    unit({ id: 4, x: 100, y: -240 }),
  ];
  const world = makeWorld([{ cx: 0, cy: 0, faction: Faction.RIVAL_1 }]);
  withTacticsState(
    {
      npcs: [boss, ...escort],
      world,
      net: null,
      buckets: new Map([[packChunkKey(0, 0), [boss, ...escort]]]),
    },
    () => {
      updateFactionTactics(0.25);
      const record = state.factionTactics[Faction.RIVAL_1];
      assertEqual(record.bossEscortCount, 3);
      assertEqual(record.bossCloseEscortCount, 0);
      assertEqual(record.bossIsolated, false);
      assertEqual(record.bossStaging, true);
      assert(
        escort.every((soldier) => soldier.guardAssigned),
        'Attack crew should collapse into the guard ring while the boss stages'
      );

      escort[0].x = 350;
      escort[1].y = 350;
      escort[2].y = -150;
      updateFactionTactics(0.25);
      assertEqual(record.bossCloseEscortCount, 3);
      assertEqual(record.bossStaging, false);
      assert(
        escort.every((soldier) => !soldier.guardAssigned),
        'the ring releases once the boss has a close escort'
      );
    }
  );
});

test('tactics: an isolated boss with a nearby enemy goes Guard and Defend', () => {
  const boss = unit({
    id: 1,
    rank: UnitRank.BOSS,
    x: 100,
    y: 100,
    hp: 1000,
    maxHp: 1000,
  });
  const escort = [unit({ id: 2, x: 160, y: 100 }), unit({ id: 3, x: 100, y: 260 })];
  const enemy = unit({ id: 4, faction: Faction.RIVAL_2, x: 140, y: 100, hp: 100 });
  const world = makeWorld([
    { cx: 0, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 1, cy: 0, faction: Faction.NEUTRAL },
    { cx: 2, cy: 0, faction: Faction.NEUTRAL },
  ]);
  withTacticsState(
    {
      npcs: [boss, ...escort, enemy],
      world,
      net: null,
      buckets: new Map([[packChunkKey(0, 0), [boss, ...escort, enemy]]]),
    },
    () => {
      updateFactionTactics(0.25);
      const record = state.factionTactics[Faction.RIVAL_1];
      assertEqual(record.bossEscortCount, 2);
      assertEqual(record.localOrder, LOCAL_ORDER.GUARD);
      assertEqual(record.globalStance, GLOBAL_STANCE.DEFEND);

      state.npcs.push(unit({ id: 5, x: 220, y: 100 }));
      record.aiOrderCooldown = 0;
      updateFactionTactics(0.25);
      assertEqual(record.bossEscortCount, 3);
      assertEqual(record.bossIsolated, false);
      assertEqual(record.localOrder, LOCAL_ORDER.ATTACK, 'escorted boss can attack');
    }
  );
});

test('tactics: AI guards and defends under police raid pressure', () => {
  const boss = unit({
    id: 1,
    rank: UnitRank.BOSS,
    x: 100,
    y: 100,
    hp: 1000,
    maxHp: 1000,
  });
  const enemyA = unit({ id: 2, faction: Faction.RIVAL_2, x: 120, y: 100, hp: 100 });
  const enemyB = unit({
    id: 3,
    faction: Faction.RIVAL_2,
    x: CHUNK_PX + 10,
    y: 100,
    hp: 100,
  });
  const police = unit({
    id: 4,
    faction: Faction.POLICE,
    rank: UnitRank.COP,
    x: 150,
    y: 100,
    hp: 100,
    policeTarget: Faction.RIVAL_1,
  });
  const world = makeWorld([
    { cx: 0, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 1, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 2, cy: 0, faction: Faction.NEUTRAL },
  ]);
  withTacticsState(
    {
      npcs: [boss, police],
      world,
      net: null,
      buckets: new Map([
        [packChunkKey(0, 0), [boss, enemyA]],
        [packChunkKey(1, 0), [enemyB]],
      ]),
    },
    () => {
      updateFactionTactics(0.25);
      const record = state.factionTactics[Faction.RIVAL_1];
      assertEqual(record.localOrder, LOCAL_ORDER.GUARD);
      assertEqual(record.globalStance, GLOBAL_STANCE.DEFEND);
      assertEqual(record.threatenedChunks.length, 2);
    }
  );
});

test('tactics: human-controlled factions keep their manual orders', () => {
  const boss = unit({
    id: 1,
    rank: UnitRank.BOSS,
    x: 100,
    y: 100,
    hp: 300,
    maxHp: 1000,
  });
  const world = makeWorld([
    { cx: 0, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 1, cy: 0, faction: Faction.RIVAL_1 },
  ]);
  withTacticsState({ npcs: [boss], world }, () => {
    const record = state.factionTactics[Faction.RIVAL_1];
    record.localOrder = LOCAL_ORDER.ATTACK;
    record.globalStance = GLOBAL_STANCE.EXPAND;
    assertEqual(isAiControlledFaction(Faction.RIVAL_1), false);
    updateFactionTactics(0.25);
    assertEqual(record.localOrder, LOCAL_ORDER.ATTACK);
    assertEqual(record.globalStance, GLOBAL_STANCE.EXPAND);
  });
});

test('tactics: AI order cooldown prevents rapid oscillation', () => {
  const boss = unit({
    id: 1,
    rank: UnitRank.BOSS,
    x: 100,
    y: 100,
    hp: 1000,
    maxHp: 1000,
  });
  const world = makeWorld([
    { cx: 0, cy: 0, faction: Faction.RIVAL_1 },
    { cx: 1, cy: 0, faction: Faction.RIVAL_1 },
  ]);
  withTacticsState({ npcs: [boss], world, net: null }, () => {
    const record = state.factionTactics[Faction.RIVAL_1];
    updateFactionTactics(0.25);
    assertEqual(record.localOrder, LOCAL_ORDER.ATTACK);
    assertEqual(record.globalStance, GLOBAL_STANCE.EXPAND);

    boss.hp = 300;
    for (let i = 0; i < 16; i++) updateFactionTactics(0.25);
    assertEqual(record.localOrder, LOCAL_ORDER.ATTACK, 'cooldown still active');
    assertEqual(record.globalStance, GLOBAL_STANCE.EXPAND, 'cooldown still active');

    updateFactionTactics(0.25);
    assertEqual(record.localOrder, LOCAL_ORDER.GUARD);
    assertEqual(record.globalStance, GLOBAL_STANCE.DEFEND);
  });
});

test('tactics: evaluateAiFactionOrders ignores human factions directly', () => {
  const boss = unit({ rank: UnitRank.BOSS, hp: 100, maxHp: 1000 });
  withTacticsState({ npcs: [boss] }, () => {
    const record = state.factionTactics[Faction.RIVAL_1];
    record.localOrder = LOCAL_ORDER.ATTACK;
    record.globalStance = GLOBAL_STANCE.EXPAND;
    const changed = evaluateAiFactionOrders(Faction.RIVAL_1, boss, record);
    assertEqual(changed, false);
    assertEqual(record.localOrder, LOCAL_ORDER.ATTACK);
    assertEqual(record.globalStance, GLOBAL_STANCE.EXPAND);
  });
});

function guardBossFixture() {
  return unit({ id: 1, rank: UnitRank.BOSS, x: 100, y: 100, hp: 400, maxHp: 400 });
}

function auraUnit(id, rank, angle, radius) {
  return unit({
    id,
    rank,
    x: 100 + Math.cos(angle) * radius,
    y: 100 + Math.sin(angle) * radius,
    hp: 100,
    maxHp: 100,
  });
}

function soldiersAround(count) {
  const list = [];
  for (let i = 0; i < count; i++) {
    list.push(auraUnit(10 + i, UnitRank.SOLDIER, (i / count) * Math.PI * 2, 90));
  }
  return list;
}

test('tactics: the Guard ring is capped at 20 units', () => {
  const boss = guardBossFixture();
  const soldiers = soldiersAround(30);
  withTacticsState({ npcs: [boss, ...soldiers] }, () => {
    state.factionTactics[Faction.RIVAL_1].localOrder = LOCAL_ORDER.GUARD;
    updateFactionTactics(0.25);
    const assigned = soldiers.filter((entry) => entry.guardAssigned);
    assertEqual(assigned.length, TACTICS.guardRingTotal);
    assertEqual(assigned.length, 20);
  });
});

test('tactics: the Guard ring keeps a 2/4/14 rank split', () => {
  const boss = guardBossFixture();
  const underbosses = Array.from({ length: 5 }, (_, i) =>
    auraUnit(20 + i, UnitRank.UNDERBOSS, (i / 5) * Math.PI * 2, 230)
  );
  const captains = Array.from({ length: 10 }, (_, i) =>
    auraUnit(40 + i, UnitRank.CAPTAIN, (i / 10) * Math.PI * 2, 140)
  );
  const soldiers = soldiersAround(30);
  withTacticsState(
    { npcs: [boss, ...underbosses, ...captains, ...soldiers] },
    () => {
      state.factionTactics[Faction.RIVAL_1].localOrder = LOCAL_ORDER.GUARD;
      updateFactionTactics(0.25);
      assertEqual(
        underbosses.filter((entry) => entry.guardAssigned).length,
        TACTICS.guardRingUnderbosses
      );
      assertEqual(
        captains.filter((entry) => entry.guardAssigned).length,
        TACTICS.guardRingCaptains
      );
      assertEqual(
        soldiers.filter((entry) => entry.guardAssigned).length,
        TACTICS.guardRingSoldiers
      );
    }
  );
});

test('tactics: Guard seats are stable and vacancies backfill', () => {
  const boss = guardBossFixture();
  const soldiers = soldiersAround(30);
  withTacticsState({ npcs: [boss, ...soldiers] }, () => {
    state.factionTactics[Faction.RIVAL_1].localOrder = LOCAL_ORDER.GUARD;
    updateFactionTactics(0.25);
    const firstSeats = soldiers.filter((entry) => entry.guardAssigned).map((entry) => entry.id);
    assertEqual(firstSeats.length, 20);

    const leaving = soldiers.find((entry) => entry.id === firstSeats[0]);
    leaving.x = 3000;
    leaving.y = 3000;
    updateFactionTactics(0.25);

    const secondSeats = soldiers.filter((entry) => entry.guardAssigned).map((entry) => entry.id);
    assertEqual(secondSeats.length, 20);
    assertEqual(secondSeats.includes(leaving.id), false);
    const retained = firstSeats.filter((id) => id !== leaving.id && secondSeats.includes(id));
    assertEqual(retained.length, 19, 'only the vacated seat should change');
  });
});

test('tactics: leaving Guard releases every guard seat', () => {
  const boss = guardBossFixture();
  const soldiers = soldiersAround(30);
  withTacticsState({ npcs: [boss, ...soldiers] }, () => {
    const record = state.factionTactics[Faction.RIVAL_1];
    record.localOrder = LOCAL_ORDER.GUARD;
    updateFactionTactics(0.25);
    assert(soldiers.some((entry) => entry.guardAssigned));

    record.localOrder = LOCAL_ORDER.ATTACK;
    record.bossInDanger = false;
    updateFactionTactics(0.25);
    assertEqual(soldiers.filter((entry) => entry.guardAssigned).length, 0);
  });
});
