// Combat tests: damage/armor, slash/pistol, accuracy, raycast and armor purchases.
import { test, assert, assertEqual, assertDeepEqual, assertClose } from './harness.js';
import { Faction, LandmarkType, UnitRank, PropType } from '../src/config/enums.js';
import { CHUNK_SIZE, TILE_SIZE, MAX_PISTOL_RANGE, MAX_MP9_RANGE, HIT_FLASH_DURATION } from '../src/config/constants.js';
import {
  BOSS_MAX_HP,
  MAX_BOSS_ARMOR,
  COST_BOSS_ARMOR,
  ARMOR_COOLDOWN_TICKS,
  PISTOL,
  MP9,
  CRITICAL,
  SLASH,
  POLICE_TUNING,
  killHeatGainForGrid,
} from '../src/config/balance.js';
import { FACTION_META } from '../src/config/organizations.js';
import { state } from '../src/core/state.js';
import { on } from '../src/core/events.js';
import {
  bloodParticles,
  bulletTracers,
  shellCasings,
  resetEffects,
  updateVisualParticles,
} from '../src/render/effects.js';
import {
  onUnitDamaged,
  onUnitDied,
  onArmorBroken,
  onArmorEquipped,
  onSlashPerformed,
  onShotStarted,
  onShotFired,
} from '../src/render/combatFx.js';
import {
  applyDamageToNpc,
  executeBossSlashForFaction,
  performKnifeSlash,
  performBossKnifeSlash,
  performSlash,
  traceBulletRay,
  getPistolAccuracyInfo,
  getWeaponAccuracyInfo,
  getEnvironmentAccuracyPenalty,
  getEffectiveFailChance,
  getPistolAim,
  performBossPistolShot,
  tickWeapon,
  startReload,
  hasFriendlyInShotPath,
  isBackHit,
  rollCriticalHit,
  damagePlayerBoss,
  executeBuyArmorForFaction,
  executeBuyAmmoForFaction,
  executeBuyGlockForFaction,
  executeBuyMp9ForFaction,
  getOwnedBossWeapons,
  switchBossWeapon,
  getRearmWeaponKey,
  isActiveWeaponReloading,
  isOnShopTurf,
  isShopChunkForFaction,
  bossNeedsShop,
  buyBossArmor,
  tryBuyNpcBossArmor,
  tryBuyNpcBossEquipment,
  rollDamage,
} from '../src/sim/combat.js';

let nextId = 1;

function withFixedRandom(value, fn) {
  const original = Math.random;
  Math.random = () => value;
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

function withCritConfig(patch, fn) {
  const saved = { ...CRITICAL };
  Object.assign(CRITICAL, patch);
  try {
    return fn();
  } finally {
    Object.assign(CRITICAL, saved);
  }
}

function makeWorld(options = {}) {
  const walkable = options.walkable || (() => true);
  const props = Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill(PropType.NONE));
  const chunk = {
    cx: 0,
    cy: 0,
    faction: options.chunkFaction || Faction.NEUTRAL,
    income: 0,
    captureProgress: 0,
    capturingFaction: null,
    safehouse:
      options.safehouse === null
        ? null
        : options.safehouse || { status: 'active', readyTick: 0 },
    props,
    propVertical: Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill(false)),
    propCurbSide: Array.from({ length: CHUNK_SIZE }, () => Array(CHUNK_SIZE).fill('N')),
  };
  return {
    canMoveTo: () => true,
    isWalkable: walkable,
    worldToTile(x, y) {
      const gx = Math.floor(x / TILE_SIZE);
      const gy = Math.floor(y / TILE_SIZE);
      return {
        cx: Math.floor(gx / CHUNK_SIZE),
        cy: Math.floor(gy / CHUNK_SIZE),
        lx: ((gx % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE,
        ly: ((gy % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE,
      };
    },
    getChunk() {
      return chunk;
    },
    chunks: new Map([[`0,0`, chunk]]),
  };
}

function makePlayer(overrides = {}) {
  return {
    id: 0,
    faction: Faction.PLAYER,
    rank: UnitRank.BOSS,
    control: 'local',
    bodyRadius: 13.5,
    x: 0,
    y: 0,
    hp: BOSS_MAX_HP,
    maxHp: BOSS_MAX_HP,
    armor: 0,
    maxArmor: MAX_BOSS_ARMOR,
    alive: true,
    facing: 0,
    speed: 225,
    minDmg: 20,
    maxDmg: 40,
    attackCooldown: 0,
    slashAnimTimer: 0,
    muzzleFlashTimer: 0,
    hitFlashTimer: 0,
    ammo: PISTOL.magazine,
    reloadTimer: 0,
    weapon: 'pistol',
    pistolOwned: true,
    armorCooldown: 0,
    sprintTimer: 0,
    sprintCooldown: 0,
    isSprinting: false,
    targetX: null,
    targetY: null,
    ...overrides,
  };
}

function makeNpc(overrides = {}) {
  return {
    id: nextId++,
    faction: Faction.RIVAL_1,
    rank: UnitRank.SOLDIER,
    x: 100,
    y: 0,
    bodyRadius: 11,
    speed: 128,
    hp: 180,
    maxHp: 180,
    armor: 0,
    maxArmor: 0,
    armorCooldown: 0,
    sprintTimer: 0,
    sprintCooldown: 0,
    isSprinting: false,
    minDmg: 10,
    maxDmg: 18,
    facing: 0,
    attackCooldown: 0,
    slashAnimTimer: 0,
    muzzleFlashTimer: 0,
    hitFlashTimer: 0,
    ammo: PISTOL.magazine,
    reloadTimer: 0,
    weapon: 'pistol',
    pistolOwned: true,
    ...overrides,
  };
}

const STATE_KEYS = [
  'world',
  'player',
  'npcs',
  'treasuries',
  'factionAlive',
  'factionKills',
  'factionDeaths',
  'factionKillHeat',
  'gameOver',
  'victoryShown',
  'spectatorMode',
  'activeFactions',
  'net',
  'gameStarted',
  'tickDuration',
  'floatingTexts',
  'spatialBuckets',
  'camera',
  'keys',
  'gameHour',
  'weather',
  'currentGridSize',
];

const CAPTURED_EVENTS = [
  'unit:damaged',
  'unit:died',
  'armor:broken',
  'armor:equipped',
  'slash:performed',
  'shot:started',
  'shot:fired',
  'ui:toast',
  'faction:eliminated',
  'match:victory',
  'match:defeat',
];

function eventsOf(events, type) {
  return events.filter((entry) => entry.type === type);
}

function withCombatState(opts, fn) {
  const saved = {};
  for (const key of STATE_KEYS) saved[key] = state[key];

  state.world = opts.world || makeWorld({ chunkFaction: Faction.PLAYER });
  state.player = opts.player || makePlayer();
  state.npcs = opts.npcs || [];
  state.treasuries = { ...saved.treasuries, ...(opts.treasuries || {}) };
  state.factionAlive = { ...saved.factionAlive, ...(opts.factionAlive || {}) };
  state.factionKills = { ...saved.factionKills, ...(opts.factionKills || {}) };
  state.factionDeaths = { ...saved.factionDeaths, ...(opts.factionDeaths || {}) };
  state.factionKillHeat = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
    ...(opts.factionKillHeat || {}),
  };
  state.gameOver = false;
  state.victoryShown = false;
  state.spectatorMode = opts.spectatorMode ?? false;
  state.activeFactions = [Faction.PLAYER, Faction.RIVAL_1, Faction.RIVAL_2, Faction.RIVAL_3];
  state.net = opts.net || null;
  state.gameStarted = true;
  state.tickDuration = 10;
  state.floatingTexts = [];
  state.spatialBuckets = new Map();
  state.camera = { x: 0, y: 0 };
  state.keys = new Set();
  state.gameHour = opts.gameHour ?? 12;
  state.weather = opts.weather || { raining: false };
  state.currentGridSize = opts.currentGridSize ?? 15;
  resetEffects();

  const events = [];
  const unsubscribers = [
    ...CAPTURED_EVENTS.map((type) => on(type, (payload) => events.push({ type, payload }))),
    // Mirror production wiring so visual/RNG behavior stays identical under test.
    on('unit:damaged', onUnitDamaged),
    on('unit:died', onUnitDied),
    on('armor:broken', onArmorBroken),
    on('armor:equipped', onArmorEquipped),
    on('slash:performed', onSlashPerformed),
    on('shot:started', onShotStarted),
    on('shot:fired', onShotFired),
  ];

  try {
    return fn({ events });
  } finally {
    for (const unsubscribe of unsubscribers) unsubscribe();
    for (const key of STATE_KEYS) state[key] = saved[key];
    resetEffects();
  }
}

test('combat: accuracy bands follow distance falloff', () => {
  assertEqual(getPistolAccuracyInfo(MAX_PISTOL_RANGE + 1).failChance, 1);
  assertEqual(getPistolAccuracyInfo(MAX_PISTOL_RANGE + 1).dmgMult, 0);
  assertEqual(getPistolAccuracyInfo(50).dmgMult, 0.9);
  assertEqual(getPistolAccuracyInfo(100).dmgMult, 0.9);
  assertEqual(getPistolAccuracyInfo(101).dmgMult, 0.95);
  const mid = getPistolAccuracyInfo(200);
  assertEqual(mid.failChance, 0.2);
  assertEqual(mid.dmgMult, 0.95);
  assertEqual(getPistolAccuracyInfo(201).dmgMult, 1);
  assertEqual(getPistolAccuracyInfo(300).failChance, 0.3);
  assertEqual(getPistolAccuracyInfo(400).failChance, 0.4);
  assertEqual(getPistolAccuracyInfo(500).failChance, 0.5);
  assertEqual(getPistolAccuracyInfo(600).failChance, 0.6);
});

test('combat: day/night and rain add flat accuracy penalties and clamp at zero', () => {
  assertEqual(getEnvironmentAccuracyPenalty(12, false), 0, 'clear day');
  assertEqual(getEnvironmentAccuracyPenalty(23, false), 0.1, 'night');
  assertEqual(getEnvironmentAccuracyPenalty(12, true), 0.1, 'rain');
  assertEqual(getEnvironmentAccuracyPenalty(23, true), 0.2, 'night rain');
  assertClose(getEffectiveFailChance(0.4, 0.2), 0.6, 1e-9);
  assertEqual(getEffectiveFailChance(0.9, 0.2), 1, 'never below 0% hit chance');
});

test('combat: environment penalties are applied to real pistol shots', () => {
  const makeTarget = () => makeNpc({ x: 200, y: 0, hp: 500, maxHp: 500, facing: Math.PI });

  withCombatState(
    { gameHour: 12, weather: { raining: false }, player: makePlayer(), npcs: [makeTarget()] },
    ({ events }) => {
      withFixedRandom(0.25, () => performBossPistolShot(state.player, true, 200, 0));
      assert(state.npcs[0].hp < 500, 'clear day should use the base band');
      assertEqual(eventsOf(events, 'shot:fired')[0].payload.missed, false);
    }
  );

  withCombatState(
    { gameHour: 23, weather: { raining: false }, player: makePlayer(), npcs: [makeTarget()] },
    ({ events }) => {
      withFixedRandom(0.25, () => performBossPistolShot(state.player, true, 200, 0));
      assertEqual(state.npcs[0].hp, 500, 'night should add 10% miss chance');
      assertEqual(eventsOf(events, 'shot:fired')[0].payload.missed, true);
    }
  );

  withCombatState(
    { gameHour: 23, weather: { raining: true }, player: makePlayer(), npcs: [makeTarget()] },
    ({ events }) => {
      withFixedRandom(0.35, () => performBossPistolShot(state.player, true, 200, 0));
      assertEqual(state.npcs[0].hp, 500, 'night rain should add 20% miss chance');
      assertEqual(eventsOf(events, 'shot:fired')[0].payload.missed, true);
    }
  );
});

test('combat: damage rolls stay inside the requested range', () => {
  for (let i = 0; i < 100; i++) {
    const dmg = rollDamage(10, 20);
    assert(dmg >= 10 && dmg <= 20, `roll out of range: ${dmg}`);
  }
});

test('combat: critical chance is 5% base and 20% from behind', () => {
  const target = { facing: 0 };
  assertEqual(isBackHit(target, 0), true, 'attacking from behind');
  assertEqual(isBackHit(target, Math.PI), false, 'attacking from the front');
  assertEqual(isBackHit(target, Math.PI / 2), false, 'flank is not a back hit');

  withFixedRandom(0.19, () => {
    assertEqual(rollCriticalHit(target, 0), true, '19% is a back crit');
    assertEqual(rollCriticalHit(target, Math.PI), false, '19% is above the base roll');
  });
  withFixedRandom(0.049, () => {
    assertEqual(rollCriticalHit(target, Math.PI), true, 'below 5% is a base crit');
  });
  withFixedRandom(0.05, () => {
    assertEqual(rollCriticalHit(target, Math.PI), false, '5% boundary is not a crit');
  });
  withFixedRandom(0.2, () => {
    assertEqual(rollCriticalHit(target, 0), false, '20% boundary is not a crit');
  });
});

test('combat: melee critical hits double damage and flag the event', () => {
  withCombatState(
    {
      player: makePlayer({ facing: 0, minDmg: 10, maxDmg: 10 }),
      npcs: [makeNpc({ x: 20, y: 0, hp: 100, maxHp: 100, facing: Math.PI })],
    },
    ({ events }) => {
      withCritConfig({ chance: 1 }, () => {
        withFixedRandom(0.99, () => performKnifeSlash());
      });
      const target = state.npcs[0];
      assertEqual(target.hp, 80, '10 damage doubled to 20');
      const hit = eventsOf(events, 'unit:damaged')[0];
      assertEqual(hit.payload.amount, 20);
      assertEqual(hit.payload.isCrit, true);
    }
  );
});

test('combat: pistol critical hits double the post-falloff damage', () => {
  withCombatState(
    {
      player: makePlayer(),
      npcs: [makeNpc({ x: 200, y: 0, hp: 500, maxHp: 500, facing: Math.PI })],
    },
    ({ events }) => {
      withCritConfig({ chance: 1 }, () => {
        withFixedRandom(0.99, () => performBossPistolShot(state.player, true, 200, 0));
      });
      // max roll 80 * .95 falloff = 76, doubled to 152
      assertEqual(state.npcs[0].hp, 348);
      const hit = eventsOf(events, 'unit:damaged')[0];
      assertEqual(hit.payload.amount, 152);
      assertEqual(hit.payload.isCrit, true);
    }
  );
});

test('combat: back hits apply the extra critical chance with both weapons', () => {
  withCombatState(
    {
      player: makePlayer({ facing: 0, minDmg: 10, maxDmg: 10 }),
      npcs: [makeNpc({ x: 20, y: 0, hp: 100, maxHp: 100, facing: 0 })],
    },
    () => {
      withCritConfig({ chance: 0, backBonus: 1 }, () => {
        withFixedRandom(0.99, () => performKnifeSlash());
      });
      assertEqual(state.npcs[0].hp, 80, 'melee back hit should crit');
    }
  );

  withCombatState(
    {
      player: makePlayer(),
      npcs: [makeNpc({ x: 200, y: 0, hp: 500, maxHp: 500, facing: 0 })],
    },
    () => {
      withCritConfig({ chance: 0, backBonus: 1 }, () => {
        withFixedRandom(0.99, () => performBossPistolShot(state.player, true, 200, 0));
      });
      assertEqual(state.npcs[0].hp, 348, 'pistol back hit should crit');
    }
  );
});

test('combat: pistol friendly fire hits allied units', () => {
  withCombatState(
    {
      player: makePlayer(),
      npcs: [makeNpc({ faction: Faction.PLAYER, x: 200, y: 0, hp: 100, maxHp: 100, facing: Math.PI })],
    },
    ({ events }) => {
      withFixedRandom(0.99, () => {
        assertEqual(performBossPistolShot(state.player, true, 200, 0), true);
      });
      assertEqual(state.npcs[0].hp, 24, '80 max damage * .95 falloff = 76');
      const hit = eventsOf(events, 'unit:damaged')[0];
      assertEqual(hit.payload.amount, 76);
      assertEqual(hit.payload.isPlayer, false);
    }
  );
});

test('combat: knives never damage friendly units', () => {
  withCombatState(
    {
      player: makePlayer({ facing: 0 }),
      npcs: [makeNpc({ faction: Faction.PLAYER, x: 20, y: 0, hp: 100, maxHp: 100 })],
    },
    ({ events }) => {
      performKnifeSlash();
      assertEqual(state.npcs[0].hp, 100);
      assertEqual(eventsOf(events, 'unit:damaged').length, 0);
    }
  );
});

test('combat: manual reload discards the magazine, then refills after 3s', () => {
  withCombatState({ player: makePlayer() }, () => {
    const p = state.player;
    p.ammo = 7;
    p.reloadTimer = 0;
    p.attackCooldown = 0;
    assertEqual(startReload(p), true);
    assertEqual(p.ammo, 0);
    assertEqual(p.reloadTimer, PISTOL.reloadTime);
    assertEqual(startReload(p), false, 'cannot restart an active reload');

    tickWeapon(p, PISTOL.reloadTime);
    assertEqual(p.reloadTimer, 0);
    assertEqual(p.ammo, PISTOL.magazine);
    assertEqual(startReload(p), false, 'full magazine does not reload');
  });
});

test('combat: friendly argument detects allies in the line of fire', () => {
  withCombatState(
    {
      player: makePlayer({ x: 1000, y: 0 }),
      npcs: [
        makeNpc({ id: 70, faction: Faction.RIVAL_1, x: 0, y: 0, hp: 200, maxHp: 200 }),
        makeNpc({ id: 71, faction: Faction.RIVAL_1, x: 100, y: 0, hp: 200, maxHp: 200 }),
        makeNpc({ id: 72, faction: Faction.RIVAL_2, x: 200, y: 0, hp: 200, maxHp: 200 }),
      ],
    },
    () => {
      const shooter = state.npcs.find((n) => n.id === 70);
      const ally = state.npcs.find((n) => n.id === 71);
      assertEqual(hasFriendlyInShotPath(shooter, 200, 0), true);
      ally.x = 260;
      assertEqual(hasFriendlyInShotPath(shooter, 200, 0), false, 'ally behind the target is safe');
    }
  );
});

test('combat: critical config is locked to 5% base, +15% back, 2x damage', () => {
  assertEqual(CRITICAL.chance, 0.05);
  assertEqual(CRITICAL.backBonus, 0.15);
  assertEqual(CRITICAL.multiplier, 2);
  assertEqual(CRITICAL.backArcCos, 0.5);
});


test('combat: raycast reports clear paths and building impacts', () => {
  withCombatState({ world: makeWorld() }, () => {
    const hit = traceBulletRay(0, 0, 0, MAX_PISTOL_RANGE);
    assertEqual(hit.blocked, false);
    assertEqual(hit.dist, MAX_PISTOL_RANGE);
  });
  withCombatState({ world: makeWorld({ walkable: (x) => x < 100 }) }, () => {
    const hit = traceBulletRay(0, 0, 0, MAX_PISTOL_RANGE);
    assertEqual(hit.blocked, true);
    assert(hit.dist >= 100 && hit.dist < 120, `unexpected impact dist ${hit.dist}`);
  });
});

test('combat: car footprints block bullet rays', () => {
  const world = makeWorld();
  const chunk = world.getChunk();
  chunk.props[0][0] = PropType.CAR;
  chunk.propVertical[0][0] = true;
  chunk.propCurbSide[0][0] = 'W';
  withCombatState({ world }, () => {
    const hit = traceBulletRay(0, 10, 0, MAX_PISTOL_RANGE);
    assertEqual(hit.blocked, true);
    assert(hit.x >= 17 && hit.x <= 25, `car ray hit x=${hit.x}`);
  });
});

test('combat: armor absorbs damage before HP', () => {
  withCombatState({}, ({ events }) => {
    const target = makeNpc({ hp: 100, maxHp: 100, armor: 50, maxArmor: 50 });
    state.npcs = [target];
    assertEqual(applyDamageToNpc(target, 30), false);
    assertEqual(target.armor, 20);
    assertEqual(target.hp, 100);
    assertEqual(target.hitFlashTimer, HIT_FLASH_DURATION);
    assertEqual(applyDamageToNpc(target, 30), false);
    assertEqual(target.armor, 0);
    assertEqual(target.hp, 90);
    assert(state.floatingTexts.length > 0);

    const hits = eventsOf(events, 'unit:damaged');
    assertEqual(hits.length, 2);
    assertEqual(hits[0].payload.absorbed, 30);
    assertEqual(hits[0].payload.remaining, 0);
    assertEqual(hits[0].payload.isPlayer, false);
    assertEqual(hits[1].payload.absorbed, 20);
    assertEqual(hits[1].payload.remaining, 10);
    assertEqual(hits[1].payload.isKill, false);

    const broken = eventsOf(events, 'armor:broken');
    assertEqual(broken.length, 1);
    assertEqual(broken[0].payload.isPlayer, false);
  });
});

test('combat: lethal damage removes the unit and spawns gore', () => {
  withCombatState({}, ({ events }) => {
    const target = makeNpc({ hp: 10, x: 0, y: 0 });
    state.npcs = [target];
    assertEqual(applyDamageToNpc(target, 50), true);
    assertEqual(state.npcs.length, 0);
    assert(bloodParticles.length > 0);

    const hits = eventsOf(events, 'unit:damaged');
    assertEqual(hits.length, 1);
    assertEqual(hits[0].payload.isKill, true);
    const deaths = eventsOf(events, 'unit:died');
    assertEqual(deaths.length, 1);
    assertEqual(deaths[0].payload.faction, Faction.RIVAL_1);
    assertEqual(deaths[0].payload.rank, UnitRank.SOLDIER);
    assertEqual(deaths[0].payload.isBoss, false);
    assertEqual(deaths[0].payload.isPlayer, false);
  });
});

test('combat: kills credit the attacking faction', () => {
  withCombatState({}, () => {
    const enemy = makeNpc({ hp: 10, faction: Faction.RIVAL_1 });
    state.npcs = [enemy];
    applyDamageToNpc(enemy, 50, '#fbbf24', '', null, Faction.PLAYER);
    assertEqual(state.factionKills[Faction.PLAYER], 1);
    assertEqual(state.factionKills[Faction.RIVAL_1], 0);
    assertEqual(state.factionDeaths[Faction.RIVAL_1], 1);
    assertEqual(state.factionDeaths[Faction.PLAYER], 0);
  });
});

test('combat: kills add police heat but police kills do not, and kill heat is capped', () => {
  withCombatState({}, () => {
    const enemy = makeNpc({ hp: 10, faction: Faction.RIVAL_1 });
    state.npcs = [enemy];
    applyDamageToNpc(enemy, 50, '#fbbf24', '', null, Faction.PLAYER);
    assertEqual(state.factionKillHeat[Faction.PLAYER], POLICE_TUNING.killHeatGain);

    const cop = makeNpc({ id: 999, hp: 10, faction: Faction.POLICE, rank: UnitRank.COP });
    state.npcs = [cop];
    applyDamageToNpc(cop, 50, '#fbbf24', '', null, Faction.RIVAL_1);
    assertEqual(state.factionKillHeat[Faction.RIVAL_1], POLICE_TUNING.killHeatGain);
    assertEqual(state.factionKillHeat[Faction.POLICE], undefined, 'police do not build heat');

    state.factionKillHeat[Faction.PLAYER] = POLICE_TUNING.killHeatMax;
    const enemy2 = makeNpc({ id: 1000, hp: 10, faction: Faction.RIVAL_2 });
    state.npcs = [enemy2];
    applyDamageToNpc(enemy2, 50, '#fbbf24', '', null, Faction.PLAYER);
    assertEqual(
      state.factionKillHeat[Faction.PLAYER],
      POLICE_TUNING.killHeatMax,
      'kill heat never exceeds the cap'
    );
  });
});

test('combat: kill heat per kill scales with the map side', () => {
  for (const gridSize of [5, 10, 15, 20, 25]) {
    withCombatState({ currentGridSize: gridSize }, () => {
      const enemy = makeNpc({ hp: 10, faction: Faction.RIVAL_1 });
      state.npcs = [enemy];
      applyDamageToNpc(enemy, 50, '#fbbf24', '', null, Faction.PLAYER);
      assertEqual(
        state.factionKillHeat[Faction.PLAYER],
        killHeatGainForGrid(gridSize),
        `${gridSize}x${gridSize} kill heat`
      );
    });
  }
});

test('combat: killing a boss eliminates the syndicate', () => {
  withCombatState({}, ({ events }) => {
    const boss = makeNpc({ rank: UnitRank.BOSS, hp: 10, x: 0, y: 0 });
    state.npcs = [boss];
    assertEqual(applyDamageToNpc(boss, 20), true);
    assertEqual(state.factionAlive[Faction.RIVAL_1], false);

    const eliminations = eventsOf(events, 'faction:eliminated');
    assertEqual(eliminations.length, 1);
    assertEqual(eliminations[0].payload.faction, Faction.RIVAL_1);
    assertEqual(eventsOf(events, 'match:victory').length, 0);

    const deaths = eventsOf(events, 'unit:died');
    assertEqual(deaths.length, 1);
    assertEqual(deaths[0].payload.isBoss, true);
    assertEqual(deaths[0].payload.faction, Faction.RIVAL_1);
  });
});

test('combat: killing the last police unit triggers the syndicate victory', () => {
  withCombatState(
    {
      spectatorMode: true,
      activeFactions: [Faction.PLAYER, Faction.RIVAL_1],
      factionAlive: {
        [Faction.PLAYER]: false,
        [Faction.RIVAL_1]: true,
        [Faction.RIVAL_2]: false,
        [Faction.RIVAL_3]: false,
      },
      npcs: [
        { id: 900, faction: Faction.POLICE, rank: UnitRank.COP, hp: 10, maxHp: 100, x: 0, y: 0 },
      ],
    },
    ({ events }) => {
      const cop = state.npcs[0];
      assertEqual(applyDamageToNpc(cop, 20, '#fbbf24', '', null, Faction.RIVAL_1), true);
      const victories = eventsOf(events, 'match:victory');
      assertEqual(victories.length, 1);
      assertEqual(victories[0].payload.faction, Faction.RIVAL_1);
    }
  );
});

test('combat: boss damage is absorbed by armor and death is a defeat', () => {
  withCombatState({ player: makePlayer({ armor: 100 }) }, ({ events }) => {
    damagePlayerBoss(40);
    assertEqual(state.player.armor, 60);
    assertEqual(state.player.hp, BOSS_MAX_HP);

    const hits = eventsOf(events, 'unit:damaged');
    assertEqual(hits.length, 1);
    assertEqual(hits[0].payload.isPlayer, true);
    assertEqual(hits[0].payload.absorbed, 40);
    assertEqual(hits[0].payload.remaining, 0);

    damagePlayerBoss(BOSS_MAX_HP + 100);
    assertEqual(state.player.alive, false);
    assertEqual(state.gameOver, true);

    const defeats = eventsOf(events, 'match:defeat');
    assertEqual(defeats.length, 1);
    assertEqual(defeats[0].payload.faction, Faction.PLAYER);

    const deaths = eventsOf(events, 'unit:died');
    assertEqual(deaths.length, 1);
    assertEqual(deaths[0].payload.isPlayer, true);
    assertEqual(deaths[0].payload.isBoss, true);
    assertEqual(deaths[0].payload.faction, Faction.PLAYER);
  });
});

test('combat: the player goes through the shared damage pipeline', () => {
  withCombatState({}, ({ events }) => {
    state.player.hp = 30;
    state.player.armor = 50;
    state.npcs = [];

    const absorbedHit = applyDamageToNpc(state.player, 40, '#f43f5e', '', 0, Faction.RIVAL_1);
    assertEqual(absorbedHit, false);
    assertEqual(state.player.armor, 10);
    assertEqual(state.player.hp, 30);
    assertEqual(state.player.hitFlashTimer, HIT_FLASH_DURATION);
    assertEqual(state.npcs.length, 0);

    const hits = eventsOf(events, 'unit:damaged');
    assertEqual(hits.length, 1);
    assertEqual(hits[0].payload.isPlayer, true);
    assertEqual(hits[0].payload.absorbed, 40);
    assertEqual(hits[0].payload.remaining, 0);

    const lethalHit = applyDamageToNpc(state.player, 100, '#f43f5e', '', 0, Faction.RIVAL_1);
    assertEqual(lethalHit, true);
    assertEqual(state.player.alive, false);
    assertEqual(state.gameOver, true);
    assertEqual(state.npcs.length, 0);
    assertEqual(state.factionKills[Faction.RIVAL_1], 1);

    const deaths = eventsOf(events, 'unit:died');
    assertEqual(deaths.length, 1);
    assertEqual(deaths[0].payload.isPlayer, true);
    assertEqual(deaths[0].payload.isBoss, true);
    assertEqual(deaths[0].payload.faction, Faction.PLAYER);
    assertEqual(eventsOf(events, 'match:defeat').length, 1);

    // A dead player ignores further damage and never re-emits death/defeat.
    assertEqual(applyDamageToNpc(state.player, 100, '#f43f5e', '', 0, Faction.RIVAL_1), false);
    assertEqual(eventsOf(events, 'unit:damaged').length, 2);
    assertEqual(eventsOf(events, 'unit:died').length, 1);
    assertEqual(eventsOf(events, 'match:defeat').length, 1);
  });
});

test('combat: damagePlayerBoss credits the killer exactly once', () => {
  withCombatState({}, ({ events }) => {
    state.player.hp = 5;
    damagePlayerBoss(50, '#f43f5e', '', 0, Faction.RIVAL_2);
    assertEqual(state.player.alive, false);
    assertEqual(state.factionKills[Faction.RIVAL_2], 1);
    assertEqual(eventsOf(events, 'unit:died').length, 1);
    assertEqual(eventsOf(events, 'match:defeat').length, 1);

    damagePlayerBoss(50, '#f43f5e', '', 0, Faction.RIVAL_2);
    assertEqual(state.factionKills[Faction.RIVAL_2], 1);
    assertEqual(eventsOf(events, 'unit:died').length, 1);
    assertEqual(eventsOf(events, 'match:defeat').length, 1);
  });
});

test('combat: buying armor charges once and starts a cooldown', () => {
  withCombatState({ treasuries: { [Faction.PLAYER]: COST_BOSS_ARMOR } }, ({ events }) => {
    assertEqual(executeBuyArmorForFaction(Faction.PLAYER), true);
    assertEqual(state.treasuries[Faction.PLAYER], 0);
    assertEqual(state.player.armor, MAX_BOSS_ARMOR);
    assertEqual(state.player.armorCooldown, state.tickDuration * ARMOR_COOLDOWN_TICKS);
    assertEqual(executeBuyArmorForFaction(Faction.PLAYER), false);

    const equipped = eventsOf(events, 'armor:equipped');
    assertEqual(equipped.length, 1);
    assertEqual(equipped[0].payload.isPlayer, true);
    assertEqual(equipped[0].payload.faction, Faction.PLAYER);
    assertEqual(equipped[0].payload.amount, MAX_BOSS_ARMOR);
  });
});

test('combat: rival bosses can buy armor from their treasury', () => {
  withCombatState(
    {
      world: makeWorld({ chunkFaction: Faction.RIVAL_1 }),
      npcs: [makeNpc({ rank: UnitRank.BOSS, faction: Faction.RIVAL_1, x: 0, y: 0 })],
      treasuries: { [Faction.RIVAL_1]: COST_BOSS_ARMOR },
    },
    ({ events }) => {
      const boss = state.npcs[0];
      assertEqual(executeBuyArmorForFaction(Faction.RIVAL_1), true);
      assertEqual(boss.armor, MAX_BOSS_ARMOR);
      assertEqual(boss.armorCooldown, state.tickDuration * ARMOR_COOLDOWN_TICKS);
      assertEqual(state.treasuries[Faction.RIVAL_1], 0);

      const equipped = eventsOf(events, 'armor:equipped');
      assertEqual(equipped.length, 1);
      assertEqual(equipped[0].payload.isPlayer, false);
      assertEqual(equipped[0].payload.faction, Faction.RIVAL_1);
      assertEqual(equipped[0].payload.textOffset, 34);
    }
  );
});

test('combat: armor purchase failures explain themselves', () => {
  withCombatState({ treasuries: { [Faction.PLAYER]: 100 } }, ({ events }) => {
    buyBossArmor();
    const toasts = eventsOf(events, 'ui:toast').map((entry) => entry.payload.message);
    assert(toasts.some((msg) => msg.includes('Need $2,000')), toasts.join(' | '));
  });
  withCombatState({ treasuries: { [Faction.PLAYER]: COST_BOSS_ARMOR }, player: makePlayer({ armor: MAX_BOSS_ARMOR, maxArmor: MAX_BOSS_ARMOR }) }, ({ events }) => {
    buyBossArmor();
    const toasts = eventsOf(events, 'ui:toast').map((entry) => entry.payload.message);
    assert(toasts.some((msg) => msg.includes('already at full capacity')), toasts.join(' | '));
  });
  withCombatState({ treasuries: { [Faction.PLAYER]: COST_BOSS_ARMOR } }, ({ events }) => {
    buyBossArmor();
    const toasts = eventsOf(events, 'ui:toast').map((entry) => entry.payload.message);
    assert(toasts.some((msg) => msg.includes('Equipped Kevlar Armor')), toasts.join(' | '));
    assertEqual(eventsOf(events, 'armor:equipped').length, 1);
  });
});

test('combat: NPC boss armor logic reacts to wounds, threats and cooldowns', () => {
  withCombatState({ world: makeWorld({ chunkFaction: Faction.RIVAL_1 }), treasuries: { [Faction.RIVAL_1]: COST_BOSS_ARMOR } }, ({ events }) => {
    const boss = makeNpc({ rank: UnitRank.BOSS, armor: 0, hp: 480, maxHp: 480 });
    state.npcs = [boss];
    assertEqual(tryBuyNpcBossArmor(boss, 0, 0), true);
    assertEqual(boss.armor, MAX_BOSS_ARMOR);
    const equipped = eventsOf(events, 'armor:equipped');
    assertEqual(equipped.length, 1);
    assertEqual(equipped[0].payload.textOffset, 36);
    assertEqual(equipped[0].payload.isPlayer, false);
  });
  withCombatState({ world: makeWorld({ chunkFaction: Faction.RIVAL_1 }), treasuries: { [Faction.RIVAL_1]: COST_BOSS_ARMOR } }, () => {
    const boss = makeNpc({ rank: UnitRank.BOSS, armor: 50, hp: 480, maxHp: 480 });
    state.npcs = [boss];
    assertEqual(tryBuyNpcBossArmor(boss, 0, 0), false);
    assertEqual(tryBuyNpcBossArmor(boss, 1, 0), true);
  });
  withCombatState({ world: makeWorld({ chunkFaction: Faction.RIVAL_1 }), treasuries: { [Faction.RIVAL_1]: COST_BOSS_ARMOR } }, () => {
    const boss = makeNpc({ rank: UnitRank.BOSS, armor: 0, humanPeerId: 'peer' });
    state.npcs = [boss];
    assertEqual(tryBuyNpcBossArmor(boss, 1, 0), false);
  });
});

test('combat: player slash damages targets in front and respects cooldown', () => {
  withCombatState(
    { player: makePlayer({ facing: 0 }), npcs: [makeNpc({ x: 30, y: 0, hp: 100, maxHp: 100 })] },
    ({ events }) => {
      const npc = state.npcs[0];
      performKnifeSlash();
      assert(npc.hp < 100, `npc should be hit, hp=${npc.hp}`);
      assertEqual(state.player.attackCooldown, 0.8);
      const hp = npc.hp;
      performKnifeSlash();
      assertEqual(npc.hp, hp, 'second slash during cooldown must not hit');

      const slashes = eventsOf(events, 'slash:performed');
      assertEqual(slashes.length, 1);
      assertEqual(slashes[0].payload.hitCount, 1);
      assertEqual(slashes[0].payload.isPlayer, true);
      assertEqual(eventsOf(events, 'unit:damaged').length, 1);
    }
  );
});

test('combat: player slash ignores targets out of reach', () => {
  withCombatState(
    { player: makePlayer({ facing: 0 }), npcs: [makeNpc({ x: 200, y: 0, hp: 100, maxHp: 100 })] },
    ({ events }) => {
      performKnifeSlash();
      assertEqual(state.npcs[0].hp, 100);
      const slashes = eventsOf(events, 'slash:performed');
      assertEqual(slashes.length, 1);
      assertEqual(slashes[0].payload.hitCount, 0);
      assertEqual(eventsOf(events, 'unit:damaged').length, 0);
    }
  );
});

test('combat: knife never hits a target behind the attacker, even point blank', () => {
  withCombatState(
    { player: makePlayer({ facing: 0 }), npcs: [makeNpc({ x: -20, y: 0, hp: 100, maxHp: 100 })] },
    ({ events }) => {
      performKnifeSlash();
      assertEqual(state.npcs[0].hp, 100);
      assertEqual(eventsOf(events, 'unit:damaged').length, 0);
      assertEqual(eventsOf(events, 'slash:performed')[0].payload.hitCount, 0);
    }
  );

  withCombatState(
    {
      player: makePlayer({ x: 1000, y: 0 }),
      npcs: [
        makeNpc({ id: 40, rank: UnitRank.SOLDIER, faction: Faction.RIVAL_1, x: 0, y: 0, facing: 0 }),
        makeNpc({ id: 41, faction: Faction.RIVAL_2, x: -20, y: 0, hp: 100, maxHp: 100 }),
      ],
    },
    () => {
      const attacker = state.npcs.find((n) => n.id === 40);
      const behind = state.npcs.find((n) => n.id === 41);
      performSlash(attacker, { profile: SLASH.aiMeleeByRank[UnitRank.SOLDIER], targets: [behind] });
      assertEqual(behind.hp, 100, 'AI melee must not hit behind itself');
    }
  );
});

test('combat: rival boss slash uses the shared cooldown and hits the player', () => {
  withCombatState(
    {
      player: makePlayer({ x: 30, y: 0 }),
      npcs: [makeNpc({ rank: UnitRank.BOSS, x: 0, y: 0, facing: 0, minDmg: 20, maxDmg: 40 })],
    },
    () => {
      const boss = state.npcs[0];
      assertEqual(performBossKnifeSlash(boss), true);
      assert(state.player.hp < BOSS_MAX_HP);
      assertEqual(boss.attackCooldown, 0.8);
    }
  );
});

test('combat: rival pistol hits the player at mid range', () => {
  withCombatState(
    {
      player: makePlayer({ x: 200, y: 0 }),
      npcs: [makeNpc({ rank: UnitRank.BOSS, x: 0, y: 0, attackCooldown: 0 })],
    },
    ({ events }) => {
      const shooter = state.npcs[0];
      withFixedRandom(0.99, () => {
        assertEqual(performBossPistolShot(shooter, false, 200, 0), true);
      });
      assert(state.player.hp < BOSS_MAX_HP);
      assertEqual(shooter.attackCooldown, 0.2);
      assertEqual(bulletTracers.length, 1);
      assertEqual(shellCasings.length, 1);

      assertEqual(eventsOf(events, 'shot:started').length, 1);
      const shots = eventsOf(events, 'shot:fired');
      assertEqual(shots.length, 1);
      assertEqual(shots[0].payload.missed, false);
      assertEqual(shots[0].payload.impact.blocked, false);
      assertEqual(shots[0].payload.isPlayerShooter, false);
    }
  );
});

test('combat: shell casings land close to the shooter', () => {
  resetEffects();
  onShotStarted({ shooterX: 0, shooterY: 0, muzzleX: 0, muzzleY: 0, angle: 0 });
  assertEqual(shellCasings.length, 1);
  const casing = shellCasings[0];
  let landed = false;
  for (let i = 0; i < 120; i++) {
    updateVisualParticles(0.01);
    if (casing.z === 0) {
      landed = true;
      break;
    }
  }
  assert(landed, 'casing should land');
  const dist = Math.hypot(casing.x, casing.y);
  assert(dist < 30, `casing landed too far from the shooter: ${dist.toFixed(1)}px`);
  resetEffects();
});

test('combat: pistol tracer starts at the muzzle and points at the aim target', () => {
  withCombatState(
    { npcs: [makeNpc({ faction: Faction.RIVAL_2, x: 200, y: 0, hp: 1000, maxHp: 1000 })] },
    ({ events }) => {
      const aim = getPistolAim(state.player.x, state.player.y, 200, 0);
      withFixedRandom(0.99, () => {
        performBossPistolShot(state.player, true, 200, 0);
      });
      const shot = eventsOf(events, 'shot:fired')[0].payload;
      assertClose(shot.x1, aim.muzzleX);
      assertClose(shot.y1, aim.muzzleY);
      assertClose(shot.x2, 200, 1);
      assertClose(shot.y2, 0, 1);
    }
  );
});

test('combat: walls stop bullets', () => {
  withCombatState(
    {
      world: makeWorld({ walkable: (x) => x < 100 }),
      player: makePlayer({ x: 200, y: 0 }),
      npcs: [makeNpc({ rank: UnitRank.BOSS, x: 0, y: 0 })],
    },
    ({ events }) => {
      performBossPistolShot(state.npcs[0], false, 200, 0);
      assertEqual(state.player.hp, BOSS_MAX_HP);
      const shots = eventsOf(events, 'shot:fired');
      assertEqual(shots.length, 1);
      assertEqual(shots[0].payload.impact.blocked, true);
    }
  );
});

test('combat: player pistol fires faster and damages rival units', () => {
  withCombatState(
    {
      player: makePlayer({ x: 0, y: 0 }),
      npcs: [makeNpc({ x: 200, y: 0, hp: 100, maxHp: 100 })],
    },
    ({ events }) => {
      const target = state.npcs[0];
      withFixedRandom(0.99, () => {
        assertEqual(performBossPistolShot(state.player, true, 200, 0), true);
      });
      assert(target.hp < 100);
      assertEqual(state.player.attackCooldown, 0.2);

      assertEqual(eventsOf(events, 'shot:started').length, 1);
      assertEqual(eventsOf(events, 'shot:fired')[0].payload.isPlayerShooter, true);
      assertEqual(eventsOf(events, 'unit:damaged').length, 1);
    }
  );
});

test('combat: bullets hit the drawn torso and head, not only the feet', () => {
  withCombatState({ player: makePlayer({ x: 0, y: 0 }) }, () => {
    const p = state.player;
    p.weapon = 'pistol';
    p.ammo = 10;
    p.attackCooldown = 0;
    const target = makeNpc({ x: 300, y: 0, hp: 100, maxHp: 100 });
    state.npcs = [target];

    withFixedRandom(0.99, () => performBossPistolShot(p, true, 300, -30));
    assert(target.hp < target.maxHp, `upper-body shot should damage the target, hp=${target.hp}`);
  });

  withCombatState({ player: makePlayer({ x: 0, y: 0 }) }, () => {
    const p = state.player;
    p.weapon = 'pistol';
    p.ammo = 10;
    p.attackCooldown = 0;
    const target = makeNpc({ x: 300, y: 0, hp: 100, maxHp: 100 });
    state.npcs = [target];

    withFixedRandom(0.99, () => performBossPistolShot(p, true, 300, -70));
    assertEqual(target.hp, 100, 'a shot well above the hat should miss');
  });
});

test('combat: pistol fires 10 rounds on a 0.2s cadence then reloads for 3s', () => {
  withCombatState({ player: makePlayer() }, () => {
    const p = state.player;
    const fire = () => performBossPistolShot(p, true, p.x + 300, p.y);
    assertEqual(p.ammo, PISTOL.magazine);

    p.attackCooldown = 0;
    assertEqual(fire(), true);
    assertEqual(p.attackCooldown, PISTOL.fireCooldown);
    assertEqual(p.ammo, PISTOL.magazine - 1);
    assertEqual(fire(), false, 'cadence must block an immediate refire');

    for (let i = 0; i < PISTOL.magazine - 1; i++) {
      p.attackCooldown = 0;
      assertEqual(fire(), true, `shot ${i + 2} should fire`);
    }
    assertEqual(p.ammo, 0);
    assertEqual(p.reloadTimer, PISTOL.reloadTime);
    assertEqual(fire(), false, 'an empty magazine must not fire');

    tickWeapon(p, PISTOL.reloadTime - 0.1);
    assertClose(p.reloadTimer, 0.1, 1e-9);
    assertEqual(p.ammo, 0, 'magazine refills only when the reload completes');

    tickWeapon(p, 0.1);
    assertEqual(p.reloadTimer, 0);
    assertEqual(p.ammo, PISTOL.magazine);

    p.attackCooldown = 0;
    assertEqual(fire(), true, 'can fire again after reloading');
  });
});

test('combat: MP9 keeps pistol accuracy to 600px then drops to 30% out to 700px', () => {
  assertEqual(MAX_MP9_RANGE, 700);
  assertEqual(getWeaponAccuracyInfo(600, MP9).failChance, 0.6);
  assertEqual(getWeaponAccuracyInfo(601, MP9).failChance, 0.7);
  assertEqual(getWeaponAccuracyInfo(650, MP9).label, '30% chance');
  assertEqual(getWeaponAccuracyInfo(700, MP9).failChance, 0.7);
  assertEqual(getWeaponAccuracyInfo(701, MP9).failChance, 1);
  assertEqual(getWeaponAccuracyInfo(650, PISTOL).failChance, 1, 'pistol must stay at 600px');
});

test('combat: MP9 fires 20 rounds on a 0.1s cadence and reloads for 4s', () => {
  withCombatState({ player: makePlayer({ weapon: 'mp9', ammo: MP9.magazine }) }, () => {
    const p = state.player;
    const fire = () => performBossPistolShot(p, true, p.x + 300, p.y);
    assertEqual(p.ammo, MP9.magazine);

    p.attackCooldown = 0;
    assertEqual(fire(), true);
    assertEqual(p.attackCooldown, MP9.fireCooldown);
    assertEqual(p.ammo, MP9.magazine - 1);

    for (let i = 0; i < MP9.magazine - 1; i++) {
      p.attackCooldown = 0;
      assertEqual(fire(), true, `MP9 shot ${i + 2} should fire`);
    }
    assertEqual(p.ammo, 0);
    assertEqual(p.reloadTimer, MP9.reloadTime);

    tickWeapon(p, MP9.reloadTime);
    assertEqual(p.ammo, MP9.magazine);
  });
});

test('combat: reloading consumes one spare magazine and blocks when empty', () => {
  withCombatState({ player: makePlayer({ ammo: 4, spareMags: 2 }) }, () => {
    const p = state.player;
    assertEqual(startReload(p), true);
    assertEqual(p.spareMags, 1);
    assertEqual(p.ammo, 0);
    tickWeapon(p, PISTOL.reloadTime);
    assertEqual(p.ammo, PISTOL.magazine);

    p.spareMags = 0;
    p.pistolMags = 0;
    p.ammo = 1;
    assertEqual(startReload(p), false, 'no spare magazines left');
    assertEqual(p.ammo, 1);
  });
});

test('combat: E cycles knife, Glock and MP9 while preserving gun state', () => {
  const boss = {
    weapon: 'knife',
    pistolOwned: false,
    mp9Owned: false,
    ammo: 0,
    spareMags: 0,
    pistolAmmo: 0,
    pistolMags: 0,
    mp9Ammo: 0,
    mp9Mags: 0,
    reloadTimer: 0,
  };
  assertDeepEqual(getOwnedBossWeapons(boss), ['knife']);
  assertEqual(switchBossWeapon(boss), true);
  assertEqual(boss.weapon, 'knife', 'knife-only cycles back to knife');

  boss.pistolOwned = true;
  assertDeepEqual(getOwnedBossWeapons(boss), ['knife', 'pistol']);
  assertEqual(switchBossWeapon(boss), true);
  assertEqual(boss.weapon, 'pistol');
  boss.ammo = 7;
  boss.spareMags = 2;
  assertEqual(switchBossWeapon(boss), true);
  assertEqual(boss.weapon, 'knife');
  assertEqual(switchBossWeapon(boss), true);
  assertEqual(boss.weapon, 'pistol');
  assertEqual(boss.ammo, 7, 'Glock ammo restored');
  assertEqual(boss.spareMags, 2, 'Glock reserve restored');

  boss.mp9Owned = true;
  assertEqual(switchBossWeapon(boss), true);
  assertEqual(boss.weapon, 'mp9');
  assertEqual(switchBossWeapon(boss), true);
  assertEqual(boss.weapon, 'knife');
  assertEqual(switchBossWeapon(boss), true);
  assertEqual(boss.weapon, 'pistol');
  assertEqual(switchBossWeapon(boss), true);
  assertEqual(boss.weapon, 'mp9');
  assertEqual(switchBossWeapon(boss, 'knife'), true);
  assertEqual(switchBossWeapon(boss, 'mp9'), true);
  assertEqual(switchBossWeapon(boss, 'pistol'), true);
  assertEqual(switchBossWeapon(boss, 'rocket'), false, 'unknown weapons are rejected');
});

test('combat: switching to the knife mid-reload still finishes the gun reload', () => {
  withCombatState({ player: makePlayer() }, () => {
    const p = state.player;
    p.weapon = 'pistol';
    p.ammo = 2;
    p.spareMags = 2;
    p.pistolAmmo = 2;
    p.pistolMags = 2;
    assertEqual(startReload(p), true);
    assertEqual(p.spareMags, 1, 'the reload spends one spare magazine');
    assertEqual(p.reloadTimer, PISTOL.reloadTime);

    assertEqual(switchBossWeapon(p, 'knife'), true);
    assertEqual(p.weapon, 'knife');
    assertEqual(p.reloadTimer, PISTOL.reloadTime, 'the reload keeps running in the background');
    assertEqual(isActiveWeaponReloading(p), false, 'the knife itself is not reloading');

    tickWeapon(p, PISTOL.reloadTime / 2);
    assert(p.reloadTimer > 0, 'reload still in progress');
    tickWeapon(p, PISTOL.reloadTime);
    assertEqual(p.reloadTimer, 0);
    assertEqual(p.reloadWeapon, null);
    assertEqual(p.pistolAmmo, PISTOL.magazine, 'the holstered Glock magazine is refilled');

    assertEqual(switchBossWeapon(p, 'pistol'), true);
    assertEqual(p.ammo, PISTOL.magazine);
    assertEqual(p.spareMags, 1, 'exactly one spare magazine was consumed');
  });
});

test('combat: switching guns mid-reload does not block the new gun', () => {
  withCombatState({ player: makePlayer() }, () => {
    const p = state.player;
    p.weapon = 'pistol';
    p.ammo = 3;
    p.spareMags = 2;
    p.pistolAmmo = 3;
    p.pistolMags = 2;
    p.mp9Owned = true;
    p.mp9Ammo = MP9.magazine;
    p.mp9Mags = 1;
    assertEqual(startReload(p), true);

    assertEqual(switchBossWeapon(p, 'mp9'), true);
    assertEqual(isActiveWeaponReloading(p), false, 'the MP9 is ready while the Glock reloads');
    assertEqual(performBossPistolShot(p, true, p.x + 300, p.y), true, 'the MP9 fires normally');
    assertEqual(p.ammo, MP9.magazine - 1);
    assert(p.reloadTimer > 0, 'the Glock reload continues in the background');

    tickWeapon(p, PISTOL.reloadTime);
    assertEqual(p.pistolAmmo, PISTOL.magazine);
    assertEqual(p.ammo, MP9.magazine - 1, 'the MP9 magazine was not clobbered');
  });
});

test('combat: the ammo shop rearms the best owned gun with the knife out', () => {
  withCombatState({ player: makePlayer({ weapon: 'knife', pistolOwned: false, mp9Owned: false }) }, () => {
    state.treasuries[Faction.PLAYER] = 1000;
    assertEqual(getRearmWeaponKey(state.player), null);
    assertEqual(executeBuyAmmoForFaction(Faction.PLAYER), false, 'no gun, no ammo');
    assertEqual(state.treasuries[Faction.PLAYER], 1000, 'no cash spent');
  });

  withCombatState({ player: makePlayer({ weapon: 'knife', pistolOwned: true, mp9Owned: false }) }, () => {
    const p = state.player;
    p.spareMags = 0;
    p.pistolMags = 2;
    p.pistolAmmo = 4;
    state.treasuries[Faction.PLAYER] = 1000;

    assertEqual(getRearmWeaponKey(p), 'pistol');
    assertEqual(executeBuyAmmoForFaction(Faction.PLAYER), true);
    assertEqual(p.pistolMags, 4, 'the Glock reserve grows while the knife is active');
    assertEqual(p.reloadTimer, 0, 'no reload starts for a holstered gun');
  });
});

test('combat: Glock then MP9 are one-time boss-only purchases', () => {
  withCombatState(
    {
      player: makePlayer({ weapon: 'none', pistolOwned: false, ammo: 0 }),
      treasuries: { [Faction.PLAYER]: 6000 },
    },
    () => {
      assertEqual(executeBuyMp9ForFaction(Faction.PLAYER), false, 'MP9 requires the Glock first');
      assertEqual(executeBuyGlockForFaction(Faction.PLAYER), true);
      assertEqual(state.player.pistolOwned, true);
      assertEqual(state.player.weapon, 'pistol');
      assertEqual(state.player.ammo, PISTOL.magazine, 'Glock is sold with one loaded magazine');
      assertEqual(state.player.spareMags, 0);
      assertEqual(state.treasuries[Faction.PLAYER], 5000);
      assertEqual(executeBuyGlockForFaction(Faction.PLAYER), false, 'cannot buy twice');

      assertEqual(executeBuyMp9ForFaction(Faction.PLAYER), true);
      assertEqual(state.player.weapon, 'mp9');
      assertEqual(state.player.ammo, MP9.magazine, 'MP9 is sold with one loaded magazine');
      assertEqual(state.player.spareMags, 0);
      assertEqual(state.treasuries[Faction.PLAYER], 1000);
      assertEqual(executeBuyMp9ForFaction(Faction.PLAYER), false, 'cannot buy twice');
    }
  );

  withCombatState(
    {
      player: makePlayer({ weapon: 'none', pistolOwned: false, ammo: 0 }),
      npcs: [
        makeNpc({ rank: UnitRank.UNDERBOSS, faction: Faction.RIVAL_1 }),
        makeNpc({ rank: UnitRank.BOSS, faction: Faction.RIVAL_2, weapon: 'none', pistolOwned: false }),
      ],
      treasuries: { [Faction.RIVAL_1]: 5000, [Faction.RIVAL_2]: 100 },
      factionAlive: { [Faction.RIVAL_1]: true, [Faction.RIVAL_2]: true },
    },
    () => {
      assertEqual(executeBuyGlockForFaction(Faction.RIVAL_1), false, 'underbosses cannot buy');
      assertEqual(executeBuyMp9ForFaction(Faction.RIVAL_1), false, 'underbosses cannot buy');
      assertEqual(state.npcs[0].weapon, 'pistol');
      assertEqual(executeBuyGlockForFaction(Faction.RIVAL_2), false, 'needs $1,000');
    }
  );
});

test('combat: shops require an owned Safehouse, Armory or Precinct', () => {
  withCombatState(
    {
      world: makeWorld({ chunkFaction: Faction.RIVAL_1 }),
      player: makePlayer({ x: 0, y: 0, weapon: 'none', pistolOwned: false, ammo: 0 }),
      treasuries: { [Faction.PLAYER]: 10000 },
    },
    () => {
      assertEqual(executeBuyArmorForFaction(Faction.PLAYER), false);
      assertEqual(executeBuyGlockForFaction(Faction.PLAYER), false);
      assertEqual(executeBuyAmmoForFaction(Faction.PLAYER), false);
      assertEqual(executeBuyMp9ForFaction(Faction.PLAYER), false);
    }
  );
  withCombatState(
    {
      world: makeWorld({ chunkFaction: Faction.PLAYER, safehouse: null }),
      player: makePlayer({ x: 0, y: 0, weapon: 'none', pistolOwned: false, ammo: 0 }),
      treasuries: { [Faction.PLAYER]: 10000 },
    },
    () => {
      assertEqual(executeBuyGlockForFaction(Faction.PLAYER), false, 'plain owned turf is not a shop');
      assertEqual(executeBuyArmorForFaction(Faction.PLAYER), false);
    }
  );
  for (const landmark of [LandmarkType.CASINO, LandmarkType.BANK]) {
    const world = makeWorld({ chunkFaction: Faction.PLAYER, safehouse: null });
    world.getChunk().landmark = landmark;
    withCombatState(
      {
        world,
        player: makePlayer({ x: 0, y: 0, weapon: 'none', pistolOwned: false, ammo: 0 }),
        treasuries: { [Faction.PLAYER]: 10000 },
      },
      () => {
        assertEqual(executeBuyGlockForFaction(Faction.PLAYER), false, `${landmark} is not a shop`);
        assertEqual(executeBuyArmorForFaction(Faction.PLAYER), false);
      }
    );
  }
  withCombatState(
    {
      player: makePlayer({ x: 0, y: 0, weapon: 'none', pistolOwned: false, ammo: 0 }),
      treasuries: { [Faction.PLAYER]: 10000 },
    },
    () => {
      assertEqual(executeBuyGlockForFaction(Faction.PLAYER), true, 'active Safehouse allows shopping');
      assertEqual(executeBuyArmorForFaction(Faction.PLAYER), true);
    }
  );
  const precinctWorld = makeWorld({ chunkFaction: Faction.PLAYER, safehouse: null });
  precinctWorld.getChunk().landmark = LandmarkType.PRECINCT;
  withCombatState(
    {
      world: precinctWorld,
      player: makePlayer({ x: 0, y: 0, weapon: 'none', pistolOwned: false, ammo: 0 }),
      treasuries: { [Faction.PLAYER]: 10000 },
    },
    () => {
      assertEqual(executeBuyGlockForFaction(Faction.PLAYER), true, 'Precinct allows shopping');
    }
  );
});

test('combat: shop eligibility helpers accept only Safehouse, Armory and Precinct', () => {
  const chunk = (overrides) => ({
    faction: Faction.PLAYER,
    safehouse: null,
    landmark: null,
    ...overrides,
  });
  assertEqual(isShopChunkForFaction(chunk({ safehouse: { status: 'active' } }), Faction.PLAYER), true);
  assertEqual(isShopChunkForFaction(chunk({ safehouse: { status: 'building' } }), Faction.PLAYER), false);
  assertEqual(isShopChunkForFaction(chunk({ landmark: LandmarkType.ARMORY }), Faction.PLAYER), true);
  assertEqual(isShopChunkForFaction(chunk({ landmark: LandmarkType.PRECINCT }), Faction.PLAYER), true);
  assertEqual(isShopChunkForFaction(chunk({ landmark: LandmarkType.CASINO }), Faction.PLAYER), false);
  assertEqual(isShopChunkForFaction(chunk({ landmark: LandmarkType.BANK }), Faction.PLAYER), false);
  assertEqual(isShopChunkForFaction(chunk({}), Faction.RIVAL_1), false, 'wrong owner');
  withCombatState({}, () => {
    assertEqual(isOnShopTurf(state.player), true, 'default test chunk is an active Safehouse');
  });
  withCombatState({ world: makeWorld({ chunkFaction: Faction.PLAYER, safehouse: null }) }, () => {
    assertEqual(isOnShopTurf(state.player), false, 'plain owned turf is not a shop');
  });
});

test('combat: an owned Armory makes boss equipment free but keeps cooldowns', () => {
  const world = makeWorld({ chunkFaction: Faction.PLAYER });
  world.getChunk().landmark = LandmarkType.ARMORY;
  withCombatState(
    {
      world,
      player: makePlayer({
        x: 0,
        y: 0,
        weapon: 'none',
        pistolOwned: false,
        ammo: 0,
        spareMags: 0,
        pistolMags: 0,
        armor: 0,
        armorCooldown: 0,
      }),
      treasuries: { [Faction.PLAYER]: 0 },
    },
    () => {
      assertEqual(executeBuyGlockForFaction(Faction.PLAYER), true, 'free Glock');
      assertEqual(state.treasuries[Faction.PLAYER], 0);
      assertEqual(executeBuyMp9ForFaction(Faction.PLAYER), true, 'free MP9 after Glock');
      assertEqual(state.treasuries[Faction.PLAYER], 0);
      assertEqual(executeBuyAmmoForFaction(Faction.PLAYER), true, 'free ammo');
      assertEqual(state.treasuries[Faction.PLAYER], 0);
      assertEqual(executeBuyArmorForFaction(Faction.PLAYER), true, 'free armor');
      assertEqual(state.treasuries[Faction.PLAYER], 0);
      assertEqual(state.player.armor, MAX_BOSS_ARMOR);
      assert(state.player.armorCooldown > 0, 'armor cooldown still applies');
      assertEqual(executeBuyArmorForFaction(Faction.PLAYER), false, 'cooldown blocks refill');
    }
  );
});

test('combat: AI boss buys Glock/ammo on home turf and MP9 after crew/turf growth', () => {
  const world = makeWorld({ chunkFaction: Faction.RIVAL_1 });
  world.chunks.set('1,0', { faction: Faction.RIVAL_1 });
  world.chunks.set('2,0', { faction: Faction.RIVAL_1 });
  const boss = makeNpc({
    rank: UnitRank.BOSS,
    faction: Faction.RIVAL_1,
    weapon: 'none',
    pistolOwned: false,
    ammo: 0,
    spareMags: 0,
    pistolMags: 0,
  });
  withCombatState(
    {
      world,
      npcs: [
        boss,
        makeNpc({ faction: Faction.RIVAL_1 }),
        makeNpc({ faction: Faction.RIVAL_1 }),
        makeNpc({ faction: Faction.RIVAL_1 }),
        makeNpc({ faction: Faction.RIVAL_1 }),
      ],
      treasuries: { [Faction.RIVAL_1]: 10000 },
      factionAlive: { [Faction.RIVAL_1]: true },
    },
    () => {
      assertEqual(tryBuyNpcBossEquipment(boss), true);
      assertEqual(boss.pistolOwned, true);
      assertEqual(boss.pistolMags, 0, 'the loaded Glock magazine means no reserve purchase yet');
      assertEqual(boss.mp9Owned, true, '5 crew and 3 blocks unlock the MP9 purchase');
      assertEqual(boss.weapon, 'mp9');
      assertEqual(boss.ammo, MP9.magazine, 'MP9 is bought with one loaded magazine');
    }
  );
});

test('combat: faction slash delegates to boss melee and triggers the player path', () => {
  withCombatState(
    {
      player: makePlayer({ x: 30, y: 0 }),
      npcs: [makeNpc({ rank: UnitRank.BOSS, faction: Faction.RIVAL_1, x: 0, y: 0, facing: 0 })],
    },
    ({ events }) => {
      executeBossSlashForFaction(Faction.RIVAL_1);
      assert(state.player.hp < BOSS_MAX_HP);
      assertEqual(state.npcs[0].attackCooldown, 0.8);
      const rivalSlashes = eventsOf(events, 'slash:performed');
      assertEqual(rivalSlashes.length, 1);
      assertEqual(rivalSlashes[0].payload.isPlayer, false);
      assertEqual(rivalSlashes[0].payload.hitCount, 1);
    }
  );
  withCombatState({ player: makePlayer({ facing: 0 }), npcs: [makeNpc({ x: 30, y: 0, hp: 100, maxHp: 100 })] }, ({ events }) => {
    executeBossSlashForFaction(Faction.PLAYER);
    assert(state.npcs[0].hp < 100);
    const playerSlashes = eventsOf(events, 'slash:performed');
    assertEqual(playerSlashes.length, 1);
    assertEqual(playerSlashes[0].payload.isPlayer, true);
  });
});

test('combat: player slash keeps its arc, knockback, cooldown and presentation', () => {
  withCombatState(
    {
      player: makePlayer({ facing: 0 }),
      npcs: [
        makeNpc({ id: 1, x: 30, y: 0, hp: 100, maxHp: 100 }),
        makeNpc({ id: 2, x: -30, y: 0, hp: 100, maxHp: 100 }),
      ],
    },
    ({ events }) => {
      performKnifeSlash();
      const front = state.npcs.find((n) => n.id === 1);
      const behind = state.npcs.find((n) => n.id === 2);
      assert(front.hp < 100, `front target should be hit, hp=${front.hp}`);
      assertEqual(behind.hp, 100);
      assertEqual(front.x, 40, 'knockback must stay at 10');
      assertEqual(state.player.attackCooldown, 0.8);
      assertEqual(state.player.slashAnimTimer, 0.18);

      const hit = eventsOf(events, 'unit:damaged')[0];
      assertEqual(hit.payload.textColor, '#fbbf24');
      assertEqual(hit.payload.suffix, '');
      const slash = eventsOf(events, 'slash:performed')[0];
      assertEqual(slash.payload.color, '#f43f5e');
      assertEqual(slash.payload.arc, SLASH.humanBoss.arc);
      assertEqual(slash.payload.hitCount, 1);
      assertEqual(slash.payload.isPlayer, true);
    }
  );
});

test('combat: remote faction slash uses the shared human arc, never the back', () => {
  withCombatState(
    {
      player: makePlayer({ x: 1000, y: 0 }),
      npcs: [
        makeNpc({ id: 10, rank: UnitRank.BOSS, faction: Faction.RIVAL_1, x: 0, y: 0, facing: 0 }),
        makeNpc({ id: 11, faction: Faction.RIVAL_2, x: 0, y: 35, hp: 100, maxHp: 100 }),
        makeNpc({ id: 12, faction: Faction.RIVAL_2, x: 0, y: 25, hp: 100, maxHp: 100 }),
        makeNpc({ id: 13, faction: Faction.RIVAL_2, x: 30, y: 0, hp: 100, maxHp: 100 }),
      ],
    },
    ({ events }) => {
      executeBossSlashForFaction(Faction.RIVAL_1);
      const boss = state.npcs.find((n) => n.id === 10);
      assertEqual(state.npcs.find((n) => n.id === 11).hp, 100, '90deg at range 35 is outside the human arc');
      assertEqual(state.npcs.find((n) => n.id === 12).hp, 100, 'range 25 is still behind the arc');
      assert(state.npcs.find((n) => n.id === 13).hp < 100, 'in-front target at range 30 is hit');
      assertEqual(boss.attackCooldown, 0.8);
      assertEqual(eventsOf(events, 'unit:damaged').length, 1);
      const hit = eventsOf(events, 'unit:damaged')[0];
      assertEqual(hit.payload.textColor, FACTION_META[Faction.RIVAL_1].accent);
      assertEqual(hit.payload.suffix, '');
      const slash = eventsOf(events, 'slash:performed')[0];
      assertEqual(slash.payload.color, FACTION_META[Faction.RIVAL_1].accent);
      assertEqual(slash.payload.hitCount, 1);
      assertEqual(slash.payload.isPlayer, false);
    }
  );
});

test('combat: local and remote humans use identical slash rules', () => {
  const angle = (78 * Math.PI) / 180;
  const targetX = Math.cos(angle) * 40;
  const targetY = Math.sin(angle) * 40;

  withCombatState(
    {
      player: makePlayer({ facing: 0 }),
      npcs: [makeNpc({ x: targetX, y: targetY, hp: 100, maxHp: 100 })],
    },
    ({ events }) => {
      performKnifeSlash();
      assertEqual(state.npcs[0].hp, 100, 'local human must miss at 78deg and range 40');
      assertEqual(state.player.attackCooldown, 0.8);
      assertEqual(eventsOf(events, 'slash:performed')[0].payload.hitCount, 0);
    }
  );

  withCombatState(
    {
      player: makePlayer({ x: 1000, y: 0 }),
      npcs: [
        makeNpc({ id: 1, rank: UnitRank.BOSS, faction: Faction.RIVAL_1, x: 0, y: 0, facing: 0 }),
        makeNpc({ id: 2, faction: Faction.RIVAL_2, x: targetX, y: targetY, hp: 100, maxHp: 100 }),
      ],
    },
    ({ events }) => {
      executeBossSlashForFaction(Faction.RIVAL_1);
      assertEqual(state.npcs.find((n) => n.id === 2).hp, 100, 'remote human must miss at the same angle');
      assertEqual(state.npcs.find((n) => n.id === 1).attackCooldown, 0.8);
      assertEqual(eventsOf(events, 'slash:performed')[0].payload.hitCount, 0);
    }
  );
});

test('combat: underboss cleaves 3, captain 2 and soldier 1 in one swing', () => {
  const cases = [
    [UnitRank.UNDERBOSS, 3],
    [UnitRank.CAPTAIN, 2],
    [UnitRank.SOLDIER, 1],
  ];
  for (const [rank, expectedHits] of cases) {
    withCombatState(
      {
        player: makePlayer({ x: 1000, y: 1000 }),
        npcs: [
          makeNpc({ id: 100, rank, faction: Faction.RIVAL_1, x: 0, y: 0, facing: 0 }),
          makeNpc({ id: 101, faction: Faction.RIVAL_2, x: 20, y: 0, hp: 100, maxHp: 100 }),
          makeNpc({ id: 102, faction: Faction.RIVAL_2, x: 22, y: 0, hp: 100, maxHp: 100 }),
          makeNpc({ id: 103, faction: Faction.RIVAL_2, x: 24, y: 0, hp: 100, maxHp: 100 }),
        ],
      },
      () => {
        const attacker = state.npcs.find((n) => n.id === 100);
        performSlash(attacker, { profile: SLASH.aiMeleeByRank[rank] });
        const hits = state.npcs.filter((n) => n.id > 100 && n.hp < 100).length;
        assertEqual(hits, expectedHits, `${rank} should hit ${expectedHits} target(s)`);
      }
    );
  }
});

test('combat: crew slash arcs narrow by tier', () => {
  function targetHits(rank, degrees) {
    const angle = (degrees * Math.PI) / 180;
    let hit = null;
    withCombatState(
      {
        player: makePlayer({ x: 1000, y: 1000 }),
        npcs: [
          makeNpc({ id: 100, rank, faction: Faction.RIVAL_1, x: 0, y: 0, facing: 0 }),
          makeNpc({
            id: 101,
            faction: Faction.RIVAL_2,
            x: Math.cos(angle) * 20,
            y: Math.sin(angle) * 20,
            hp: 100,
            maxHp: 100,
          }),
        ],
      },
      () => {
        const attacker = state.npcs.find((n) => n.id === 100);
        const target = state.npcs.find((n) => n.id === 101);
        performSlash(attacker, {
          profile: SLASH.aiMeleeByRank[rank],
          targets: [target],
        });
        hit = target.hp < 100;
      }
    );
    return hit;
  }

  assertEqual(targetHits(UnitRank.UNDERBOSS, 55), true, '120° cone hits at 55°');
  assertEqual(targetHits(UnitRank.CAPTAIN, 55), false, '100° cone misses at 55°');
  assertEqual(targetHits(UnitRank.SOLDIER, 55), false, '90° cone misses at 55°');
  assertEqual(targetHits(UnitRank.SOLDIER, 40), true, '90° cone hits at 40°');
});

test('combat: AI boss slash faces a target inside the arc and uses the knife suffix', () => {
  withCombatState(
    {
      player: makePlayer({ x: 1000, y: 0 }),
      npcs: [
        makeNpc({ id: 20, rank: UnitRank.BOSS, faction: Faction.RIVAL_1, x: 0, y: 0, facing: 0 }),
        makeNpc({ id: 21, faction: Faction.RIVAL_2, x: 25, y: 25, hp: 100, maxHp: 100 }),
      ],
    },
    ({ events }) => {
      const boss = state.npcs.find((n) => n.id === 20);
      assertEqual(performBossKnifeSlash(boss), true);
      const target = state.npcs.find((n) => n.id === 21);
      assert(target.hp < 100, `AI boss should hit its target, hp=${target.hp}`);
      assertEqual(boss.facing, Math.PI / 4);
      assertEqual(boss.attackCooldown, 0.8);

      const hit = eventsOf(events, 'unit:damaged')[0];
      assertEqual(hit.payload.textColor, FACTION_META[Faction.RIVAL_1].accent);
      assertEqual(hit.payload.suffix, '🔪');
      const slash = eventsOf(events, 'slash:performed')[0];
      assertEqual(slash.payload.hitCount, 1);
      assertEqual(slash.payload.isPlayer, false);
    }
  );
});

test('combat: AI boss slash with no target still starts cooldown and stays silent', () => {
  withCombatState(
    {
      player: makePlayer({ alive: false }),
      npcs: [makeNpc({ id: 30, rank: UnitRank.BOSS, faction: Faction.RIVAL_1, x: 0, y: 0 })],
    },
    ({ events }) => {
      const boss = state.npcs[0];
      assertEqual(performBossKnifeSlash(boss), false);
      assertEqual(boss.attackCooldown, 0.8);
      assertEqual(eventsOf(events, 'slash:performed').length, 0);
    }
  );
});
