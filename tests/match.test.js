// Match setup tests: initWorld configuration, resets, factions and boss spawning.
import { test, assert, assertEqual, assertDeepEqual } from './harness.js';
import { Faction, UnitRank } from '../src/config/enums.js';
import { INCOME_TIERS, LANDMARK_TUNING } from '../src/config/balance.js';
import { TILE_SIZE } from '../src/config/constants.js';
import { FACTION_META, FACTION_PALETTES, ORGANIZATIONS } from '../src/config/organizations.js';
import { state, getLocalBoss, isLocalBossAlive } from '../src/core/state.js';
import { on } from '../src/core/events.js';
import { resetEffects } from '../src/render/effects.js';
import { CityMap } from '../src/world/city.js';
import { initWorld } from '../src/sim/match.js';
import { eliminateFaction } from '../src/sim/territory.js';

const STATE_KEYS = [
  'world',
  'npcs',
  'spatialBuckets',
  'gameStarted',
  'isSpectating',
  'spectatorMode',
  'gameOver',
  'victoryShown',
  'tickTimer',
  'hudUpdateTimer',
  'minimapCacheTimer',
  'gameHour',
  'nextNpcId',
  'currentWorldSeed',
  'currentGridSize',
  'tickDuration',
  'currentIncomeTier',
  'activeFactionCount',
  'selectedFactionOrgs',
  'selectedFactionPalettes',
  'activeFactions',
  'treasuries',
  'factionAlive',
  'factionKills',
  'factionDeaths',
  'playerSpawnCaps',
  'factionRecruitmentPrefs',
  'matchUnitCaps',
  'player',
  'camera',
  'net',
  'floatingTexts',
  'bucketPool',
  'keys',
  'mouse',
  'sprintButtonHeld',
];

function withMatchState(fn) {
  const saved = {};
  for (const key of STATE_KEYS) saved[key] = state[key];
  const savedMeta = {};
  for (const faction of [Faction.PLAYER, Faction.RIVAL_1, Faction.RIVAL_2, Faction.RIVAL_3]) {
    savedMeta[faction] = state.factionAlive ? { ...FACTION_META[faction] } : null;
  }

  state.world = new CityMap();
  state.npcs = [];
  state.spatialBuckets = new Map();
  state.floatingTexts = [];
  state.net = null;
  state.player = { ...saved.player };
  state.treasuries = { ...saved.treasuries };
  state.factionAlive = { ...saved.factionAlive };
  state.playerSpawnCaps = { ...saved.playerSpawnCaps };
  state.factionRecruitmentPrefs = JSON.parse(JSON.stringify(saved.factionRecruitmentPrefs));

  const events = [];
  const unsubscribers = [
    on('match:initialized', (payload) => events.push({ type: 'match:initialized', payload })),
    // Mirror production wiring so the effects-reset assertion stays meaningful.
    on('match:initialized', resetEffects),
  ];

  try {
    return fn({ events });
  } finally {
    for (const unsubscribe of unsubscribers) unsubscribe();
    for (const key of STATE_KEYS) state[key] = saved[key];
    for (const faction of Object.keys(savedMeta)) {
      if (savedMeta[faction]) FACTION_META[faction] = savedMeta[faction];
    }
  }
}

test('match: initWorld configures a 2-faction 5x5 match deterministically', () => {
  withMatchState(({ events }) => {
    initWorld(5, false, 12, 'LOW', 2, ['COSA_NOSTRA', 'BRATVA'], 12345);

    assertEqual(state.currentGridSize, 5);
    assertEqual(state.tickDuration, 12);
    assertEqual(state.currentIncomeTier, 'LOW');
    assertEqual(state.activeFactionCount, 2);
    assertDeepEqual(state.activeFactions, [Faction.PLAYER, Faction.RIVAL_3]);
    assertEqual(state.currentWorldSeed, 12345);
    assertEqual(state.world.chunks.size, 25);
    assertEqual(state.world.generation.seed, 12345);
    assertEqual(state.world.generation.gridSize, 5);
    assertEqual(state.world.generation.incomeTier, 'LOW');

    assertEqual(FACTION_META[Faction.PLAYER].id, 'COSA_NOSTRA');
    assertEqual(FACTION_META[Faction.RIVAL_3].id, 'BRATVA');
    assertEqual(FACTION_META[Faction.PLAYER].name, ORGANIZATIONS.COSA_NOSTRA.name);
    assertEqual(FACTION_META[Faction.RIVAL_3].name, ORGANIZATIONS.BRATVA.name);
    assertEqual(FACTION_META[Faction.PLAYER].paletteId, 'LIME');
    assertEqual(FACTION_META[Faction.RIVAL_3].paletteId, 'SKY');

    const started = events.filter((entry) => entry.type === 'match:initialized');
    assertEqual(started.length, 1);
    assertEqual(started[0].payload.tickDuration, 12);
    assertEqual(started[0].payload.worldSeed, 12345);
  });
});

test('match: the palette roster overrides organization colors per slot', () => {
  withMatchState(() => {
    initWorld(
      5,
      false,
      10,
      'HIGH',
      2,
      ['COSA_NOSTRA', 'BRATVA'],
      12345,
      undefined,
      false,
      ['ROSE', 'TEAL', 'LIME', 'SKY']
    );
    assertEqual(FACTION_META[Faction.PLAYER].paletteId, 'ROSE');
    assertEqual(FACTION_META[Faction.RIVAL_3].paletteId, 'TEAL');
    assertEqual(FACTION_META[Faction.PLAYER].badge, FACTION_PALETTES.ROSE.badge);
    assertEqual(FACTION_META[Faction.RIVAL_3].coat, FACTION_PALETTES.TEAL.coat);
    assertEqual(FACTION_META[Faction.PLAYER].id, 'COSA_NOSTRA');
  });
});

test('match: active factions get starting cash, inactive slots are dead', () => {
  withMatchState(() => {
    initWorld(5, false, 10, 'HIGH', 2, ['YAKUZA', 'TRIADS'], 7);
    assertEqual(state.treasuries[Faction.PLAYER], 5000);
    assertEqual(state.treasuries[Faction.RIVAL_3], 5000);
    assertEqual(state.treasuries[Faction.RIVAL_1], 0);
    assertEqual(state.treasuries[Faction.RIVAL_2], 0);
    assertEqual(state.factionAlive[Faction.PLAYER], true);
    assertEqual(state.factionAlive[Faction.RIVAL_3], true);
    assertEqual(state.factionAlive[Faction.RIVAL_1], false);
    assertEqual(state.factionAlive[Faction.RIVAL_2], false);
  });
});

test('match: the player boss is reset and spawns at the top-left corner', () => {
  withMatchState(() => {
    initWorld(5, true, 10, 'HIGH', 4, ['COSA_NOSTRA', 'BRATVA', 'TRIADS', 'CARTEL'], 99);
    assertEqual(state.player.hp, 800);
    assertEqual(state.player.maxHp, 800);
    assertEqual(state.player.armor, 0);
    assertEqual(state.player.alive, true);
    assertEqual(state.player.attackCooldown, 0);
    assertEqual(state.player.x, 1.5 * TILE_SIZE);
    assertEqual(state.player.y, 1.5 * TILE_SIZE);
    assertEqual(state.gameStarted, true);
    assertEqual(state.gameOver, false);
    assertEqual(state.victoryShown, false);
    assertEqual(state.isSpectating, false);
    assertEqual(state.gameHour, 19);
    assertEqual(state.tickTimer, 0);
    assertEqual(state.nextNpcId, 20, 'three rival bosses plus four 4-unit opening squads');
    assertEqual(state.camera.x, state.player.x);
    assertEqual(state.camera.y, state.player.y);
  });
});

test('match: every active rival gets exactly one boss', () => {
  withMatchState(() => {
    initWorld(5, false, 10, 'HIGH', 4, ['COSA_NOSTRA', 'BRATVA', 'TRIADS', 'CARTEL'], 31415);
    const bosses = state.npcs.filter((u) => u.rank === UnitRank.BOSS);
    assertEqual(bosses.length, 3);
    for (const faction of [Faction.RIVAL_1, Faction.RIVAL_2, Faction.RIVAL_3]) {
      const boss = bosses.find((u) => u.faction === faction);
      assert(boss, `missing boss for ${faction}`);
      assertEqual(boss.humanPeerId, null);
    }
  });
});

test('match: faction count maps each rival boss to its exact starting corner', () => {
  withMatchState(() => {
    const roster = ['COSA_NOSTRA', 'BRATVA', 'TRIADS', 'CARTEL'];
    const cases = [
      [2, [[Faction.RIVAL_3, 4, 4]]],
      [3, [[Faction.RIVAL_1, 4, 0], [Faction.RIVAL_2, 0, 4]]],
      [4, [[Faction.RIVAL_1, 4, 0], [Faction.RIVAL_2, 0, 4], [Faction.RIVAL_3, 4, 4]]],
    ];
    for (const [count, expected] of cases) {
      initWorld(5, false, 10, 'HIGH', count, roster, 1701 + count);
      for (const [faction, cx, cy] of expected) {
        const boss = state.npcs.find((u) => u.faction === faction && u.rank === UnitRank.BOSS);
        assert(boss, `missing ${faction} boss for ${count} factions`);
        const tile = state.world.worldToTile(boss.x, boss.y);
        assertEqual(tile.cx, cx, `${faction} boss chunk x (${count} factions)`);
        assertEqual(tile.cy, cy, `${faction} boss chunk y (${count} factions)`);
      }
    }
  });
});

test('match: the player boss start is walkable for any seed', () => {
  withMatchState(() => {
    for (const seed of [1, 2, 3, 17, 99]) {
      initWorld(15, false, 10, 'HIGH', 4, ['COSA_NOSTRA', 'BRATVA', 'TRIADS', 'CARTEL'], seed);
      assert(
        state.world.canMoveTo(state.player.x, state.player.y, state.player.bodyRadius),
        `player start must be walkable for seed ${seed}`
      );
    }
  });
});

test('match: each faction starts with four Soldiers', () => {
  withMatchState(() => {
    initWorld(15, false, 10, 'HIGH', 2, ['COSA_NOSTRA', 'BRATVA'], 2468);
    for (const faction of [Faction.PLAYER, Faction.RIVAL_3]) {
      const crew = state.npcs.filter((unit) => unit.faction === faction && unit.rank !== UnitRank.BOSS);
      assertEqual(crew.filter((unit) => unit.rank === UnitRank.UNDERBOSS).length, 0);
      assertEqual(crew.filter((unit) => unit.rank === UnitRank.CAPTAIN).length, 0);
      assertEqual(crew.filter((unit) => unit.rank === UnitRank.SOLDIER).length, 4);
    }
    assertEqual(state.treasuries[Faction.PLAYER], 5000, 'opening squad is free');
    assertEqual(state.world.getChunk(0, 0).safehouse?.status, 'active');
    assertEqual(state.world.getChunk(14, 14).safehouse?.status, 'active');
  });
});

test('match: the opening squad respects lowered user caps inside turf support', () => {
  withMatchState(() => {
    initWorld(
      15,
      false,
      10,
      'HIGH',
      2,
      ['COSA_NOSTRA', 'BRATVA'],
      1357,
      { maxSoldiers: 4, maxCaptains: 1, maxUnderbosses: 1 }
    );
    const crew = state.npcs.filter(
      (unit) => unit.faction === Faction.PLAYER && unit.rank !== UnitRank.BOSS
    );
    assertEqual(crew.filter((unit) => unit.rank === UnitRank.UNDERBOSS).length, 0);
    assertEqual(crew.filter((unit) => unit.rank === UnitRank.CAPTAIN).length, 0);
    assertEqual(crew.filter((unit) => unit.rank === UnitRank.SOLDIER).length, 4);
  });
});

test('match: neighborhood base income uses the selected tier', () => {
  withMatchState(() => {
    initWorld(5, false, 10, 'MID', 2, ['COSA_NOSTRA', 'BRATVA'], 2024);
    const tier = INCOME_TIERS.MID;
    for (const chunk of state.world.chunks.values()) {
      assert(
        chunk.baseIncome >= tier.min && chunk.baseIncome <= tier.max,
        `base income ${chunk.baseIncome} outside ${tier.min}-${tier.max}`
      );
      const multiplier = chunk.landmark
        ? LANDMARK_TUNING[chunk.landmark].incomeMultiplier
        : 1;
      assertEqual(chunk.income, Math.round(chunk.baseIncome * multiplier));
    }
  });
});

test('match: initWorld clears stale entities and effects', () => {
  withMatchState(() => {
    state.npcs.push({ id: 1 });
    state.floatingTexts.push({ text: 'old' });
    initWorld(5, false, 10, 'HIGH', 2, ['COSA_NOSTRA', 'BRATVA'], 5);
    assertEqual(state.npcs.length, 9); // one rival boss + two 4-unit opening squads
    assertEqual(state.floatingTexts.length, 0);
  });
});

test('match: initWorld preserves the imported state, world and net identities', () => {
  withMatchState(() => {
    const importedState = state;
    const world = state.world;
    const net = {
      isActive: () => true,
      isHost: () => true,
      isHumanFaction: () => false,
      getPeerForFaction: () => null,
    };
    state.net = net;

    initWorld(5, false, 10, 'HIGH', 2, ['COSA_NOSTRA', 'BRATVA'], 77);

    assert(state === importedState, 'exported state identity must be preserved');
    assert(state.world === world, 'CityMap instance must be preserved');
    assert(state.net === net, 'net bridge must be preserved');
    assert(!state.npcs.includes(state.player), 'player stays outside the NPC collection');
  });
});

test('match: initWorld resets stale flags, timers, economy, caps and player state', () => {
  withMatchState(() => {
    state.gameStarted = true;
    state.isSpectating = true;
    state.gameOver = true;
    state.victoryShown = true;
    state.tickTimer = 9;
    state.gameHour = 3;
    state.hudUpdateTimer = 4;
    state.minimapCacheTimer = 0.2;
    state.nextNpcId = 500;
    state.astarBudgetThisFrame = 12;
    state.treasuries[Faction.PLAYER] = 1;
    state.treasuries[Faction.RIVAL_3] = 2;
    state.factionAlive[Faction.PLAYER] = false;
    state.factionKills[Faction.PLAYER] = 7;
    state.playerSpawnCaps[UnitRank.SOLDIER] = 1;
    Object.assign(state.player, {
      x: -100,
      y: -100,
      targetX: 5,
      targetY: 6,
      path: [{ x: 1, y: 1 }],
      pathTimer: 3,
      hp: 1,
      maxHp: 1,
      armor: 2,
      armorCooldown: 4,
      sprintTimer: 5,
      sprintCooldown: 6,
      isSprinting: true,
      alive: false,
      attackCooldown: 7,
      slashAnimTimer: 8,
      muzzleFlashTimer: 9,
      hitFlashTimer: 10,
    });
    state.camera.x = -50;
    state.camera.y = -60;
    state.bucketPool = [...state.bucketPool, []];
    state.floatingTexts.push({ text: 'stale' });
    state.spatialBuckets.set('stale', []);
    state.keys = new Set(['w']);
    state.mouse = { screenX: 1, screenY: 2, inside: true };

    initWorld(5, false, 10, 'HIGH', 2, ['COSA_NOSTRA', 'BRATVA'], 123);

    assertEqual(state.gameStarted, false);
    assertEqual(state.isSpectating, false);
    assertEqual(state.gameOver, false);
    assertEqual(state.victoryShown, false);
    assertEqual(state.tickTimer, 0);
    assertEqual(state.gameHour, 19);
    assertEqual(state.hudUpdateTimer, 0);
    assertEqual(state.minimapCacheTimer, 1.0);
    assertEqual(state.nextNpcId, 10, 'one rival boss plus two 4-unit opening squads');
    assertEqual(state.astarBudgetThisFrame, 0);

    assertEqual(state.treasuries[Faction.PLAYER], 5000);
    assertEqual(state.treasuries[Faction.RIVAL_3], 5000);
    assertEqual(state.treasuries[Faction.RIVAL_1], 0);
    assertEqual(state.factionAlive[Faction.PLAYER], true);
    assertEqual(state.factionAlive[Faction.RIVAL_3], true);
    assertEqual(state.factionAlive[Faction.RIVAL_1], false);
    assertEqual(state.factionKills[Faction.PLAYER], 0);

    // 5x5 full map: 22 soldiers, 6 captains, 3 underbosses. The opening is four Soldiers.
    assertEqual(state.playerSpawnCaps[UnitRank.SOLDIER], 22);
    assertEqual(state.playerSpawnCaps[UnitRank.CAPTAIN], 6);
    assertEqual(state.playerSpawnCaps[UnitRank.UNDERBOSS], 3);

    assertEqual(state.player.x, 1.5 * TILE_SIZE);
    assertEqual(state.player.y, 1.5 * TILE_SIZE);
    assertEqual(state.player.targetX, null);
    assertEqual(state.player.targetY, null);
    assertEqual(state.player.path, null);
    assertEqual(state.player.pathTimer, 0);
    assertEqual(state.player.hp, 800);
    assertEqual(state.player.maxHp, 800);
    assertEqual(state.player.armor, 0);
    assertEqual(state.player.armorCooldown, 0);
    assertEqual(state.player.sprintTimer, 0);
    assertEqual(state.player.sprintCooldown, 0);
    assertEqual(state.player.isSprinting, false);
    assertEqual(state.player.alive, true);
    assertEqual(state.player.attackCooldown, 0);
    assertEqual(state.player.slashAnimTimer, 0);
    assertEqual(state.player.muzzleFlashTimer, 0);
    assertEqual(state.player.hitFlashTimer, 0);

    assertEqual(state.floatingTexts.length, 0);
    assertEqual(state.bucketPool.length, 0);
    assert(!state.spatialBuckets.has('stale'), 'stale bucket should be cleared');
    assert(state.spatialBuckets.size > 0, 'newly spawned bosses are indexed immediately');
    assertEqual(state.keys.size, 0);
    assertEqual(state.mouse.inside, false);
  });
});

test('match: spectator mode makes every active faction AI-controlled', () => {
  withMatchState(() => {
    initWorld(
      5,
      true,
      12,
      'LOW',
      2,
      ['COSA_NOSTRA', 'BRATVA'],
      12345,
      state.matchUnitCaps,
      true
    );

    assertEqual(state.spectatorMode, true);
    assertEqual(state.isSpectating, true);
    assertEqual(state.player.alive, false, 'no human player boss is spawned');

    const bosses = state.npcs.filter((unit) => unit.rank === UnitRank.BOSS);
    assertEqual(bosses.length, 2, 'every active faction gets an AI boss');
    assertDeepEqual(
      bosses.map((boss) => boss.faction).sort(),
      [Faction.PLAYER, Faction.RIVAL_3].sort()
    );
    assert(bosses.every((boss) => !boss.humanPeerId), 'no boss is human-controlled');

    const playerBoss = bosses.find((boss) => boss.faction === Faction.PLAYER);
    assert(playerBoss, 'the former player slot is still spawned as an AI boss');
    assertEqual(getLocalBoss(), playerBoss);
    assert(isLocalBossAlive());
    assertEqual(state.camera.x, playerBoss.x);
    assertEqual(state.camera.y, playerBoss.y);
  });
});

test('match: spectator elimination of the player-slot faction reports a loss, not defeat', () => {
  withMatchState(() => {
    initWorld(
      5,
      true,
      12,
      'LOW',
      2,
      ['COSA_NOSTRA', 'BRATVA'],
      12345,
      state.matchUnitCaps,
      true
    );

    const seen = [];
    const unsubscribers = [
      on('match:defeat', () => seen.push('defeat')),
      on('faction:eliminated', ({ faction }) => seen.push(`faction:${faction}`)),
      on('match:victory', ({ faction }) => seen.push(`victory:${faction}`)),
    ];
    try {
      eliminateFaction(Faction.PLAYER);
    } finally {
      for (const unsubscribe of unsubscribers) unsubscribe();
    }

    assert(!seen.includes('defeat'), 'spectators are not the defeated player');
    assert(seen.includes(`faction:${Faction.PLAYER}`));
    assert(seen.includes(`victory:${Faction.RIVAL_3}`));
    assertEqual(state.gameOver, false);
    assertEqual(state.player.alive, false);
  });
});
