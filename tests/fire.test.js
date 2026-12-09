// Molotov tests: throw arc/collision, fire damage, burn, armor bypass, stacking,
// rain, the live-puddle cap and bottle purchasing.
import { test, assert, assertEqual, assertClose } from './harness.js';
import { Faction, LandmarkType, UnitRank } from '../src/config/enums.js';
import { MOLOTOV, MAX_BOSS_ARMOR } from '../src/config/balance.js';
import { state } from '../src/core/state.js';
import { on } from '../src/core/events.js';
import {
  executeBuyMolotovForFaction,
  getOwnedBossWeapons,
  switchBossWeapon,
  tryBuyNpcBossEquipment,
} from '../src/sim/combat.js';
import {
  findFireEscapePoint,
  isUnitInFire,
  throwMolotov,
  tickFires,
  traceMolotovImpact,
} from '../src/sim/fire.js';

const STATE_KEYS = [
  'gameStarted',
  'player',
  'npcs',
  'fires',
  'nextFireId',
  'fireTickTimer',
  'weather',
  'world',
  'factionKills',
  'factionDeaths',
  'factionKillHeat',
  'factionAlive',
  'treasuries',
  'currentGridSize',
  'tickDuration',
  'policeRaids',
];

function makeWorld(options = {}) {
  const blockedFrom = options.blockedFrom ?? Infinity;
  const waterFrom = options.waterFrom ?? Infinity;
  const shopLandmark = options.shopLandmark ?? null;
  const chunkFaction = options.chunkFaction ?? Faction.PLAYER;
  const walkable = options.walkable || ((x) => x < blockedFrom && x < waterFrom);
  return {
    isWalkable: walkable,
    worldToTile(x, y) {
      return { cx: Math.floor(x / 66), cy: Math.floor(y / 66), lx: 0, ly: 0 };
    },
    getChunk(cx, cy) {
      const x = cx * 66;
      if (x + 66 > waterFrom) return null;
      return {
        faction: chunkFaction,
        landmark: shopLandmark,
        safehouse: { status: 'active', readyTick: 0 },
      };
    },
    findNearestWalkablePoint(x, y) {
      return { x, y };
    },
    chunks: new Map(),
  };
}

function makeBoss(overrides = {}) {
  return {
    id: 1,
    faction: Faction.PLAYER,
    rank: UnitRank.BOSS,
    x: 100,
    y: 100,
    bodyRadius: 13.5,
    facing: 0,
    hp: 800,
    maxHp: 800,
    armor: MAX_BOSS_ARMOR,
    maxArmor: MAX_BOSS_ARMOR,
    alive: true,
    weapon: 'molotov',
    pistolOwned: false,
    ammo: 0,
    spareMags: 0,
    mp9Owned: false,
    molotovOwned: true,
    bottles: MOLOTOV.maxBottles,
    molotovCooldown: 0,
    attackCooldown: 0,
    burnTimer: 0,
    burnFaction: null,
    minDmg: 30,
    maxDmg: 40,
    ...overrides,
  };
}

function withFireState(options, fn) {
  const saved = {};
  for (const key of STATE_KEYS) saved[key] = state[key];
  state.gameStarted = true;
  state.player = options.player || makeBoss();
  state.npcs = options.npcs || [];
  state.fires = [];
  state.nextFireId = 1;
  state.fireTickTimer = MOLOTOV.tickInterval;
  state.weather = { raining: Boolean(options.raining) };
  state.world = makeWorld(options.world || {});
  state.factionKills = { [Faction.PLAYER]: 0, [Faction.RIVAL_1]: 0, [Faction.POLICE]: 0 };
  state.factionDeaths = { [Faction.PLAYER]: 0, [Faction.RIVAL_1]: 0, [Faction.POLICE]: 0 };
  state.factionKillHeat = { [Faction.PLAYER]: 0, [Faction.RIVAL_1]: 0 };
  state.factionAlive = { [Faction.PLAYER]: true, [Faction.RIVAL_1]: true, [Faction.POLICE]: true };
  state.treasuries = { [Faction.PLAYER]: 1000, [Faction.RIVAL_1]: 1000 };
  state.currentGridSize = 15;
  state.tickDuration = 15;
  state.policeRaids = {};
  try {
    return fn();
  } finally {
    for (const key of STATE_KEYS) state[key] = saved[key];
  }
}

function activateFire() {
  // Land the bottle without spending a damage pulse, so each test controls ticks.
  for (const fire of state.fires) fire.delay = 0;
  state.fireTickTimer = MOLOTOV.tickInterval;
}

test('fire: throw consumes a bottle, starts cooldown and seeds a delayed puddle', () => {
  withFireState({}, () => {
    const boss = state.player;
    const events = [];
    const unsubscribe = on('molotov:thrown', (event) => events.push(event));
    try {
      assert(throwMolotov(boss, 300, 100), 'throw accepted');
      assertEqual(boss.bottles, MOLOTOV.maxBottles - 1);
      assertEqual(boss.molotovCooldown, MOLOTOV.throwCooldown);
      assertEqual(boss.attackCooldown, 0, 'throwing does not lock the gun');
      assertEqual(state.fires.length, 1);
      assertEqual(state.fires[0].delay, MOLOTOV.flightTime);
      assertEqual(events.length, 1);
      assertEqual(events[0].isPlayer, true);
      assertEqual(events[0].water, false);
    } finally {
      unsubscribe();
    }
  });
});

test('fire: a bottle cannot be thrown with no bottles, wrong weapon or during cooldown', () => {
  withFireState({}, () => {
    const boss = state.player;
    boss.bottles = 0;
    assertEqual(throwMolotov(boss, 300, 100), false, 'empty');
    boss.bottles = 4;
    boss.weapon = 'pistol';
    assertEqual(throwMolotov(boss, 300, 100), false, 'gun out');
    boss.weapon = 'molotov';
    boss.molotovCooldown = 1;
    assertEqual(throwMolotov(boss, 300, 100), false, 'cooldown');
    assertEqual(state.fires.length, 0);
  });
});

test('fire: damage starts after the flight delay, ignores armor and refreshes burn', () => {
  withFireState({}, () => {
    const boss = state.player;
    const target = makeBoss({
      id: 2,
      faction: Faction.RIVAL_1,
      weapon: 'knife',
      molotovOwned: false,
      bottles: 0,
      x: 200,
      y: 100,
    });
    state.npcs = [target];
    throwMolotov(boss, 200, 100);

    tickFires(0.5);
    assertEqual(target.hp, target.maxHp, 'no damage mid-flight');
    tickFires(0.6);
    assertEqual(state.fires[0].delay, 0);
    assertEqual(target.hp, target.maxHp - MOLOTOV.damagePerTick, 'first landed tick hurts');
    assertEqual(target.armor, MAX_BOSS_ARMOR, 'fire ignores armor');
    assertClose(target.burnTimer, MOLOTOV.burnDuration);
  });
});

test('fire: leaving a puddle applies the lingering burn, then it expires', () => {
  withFireState({}, () => {
    const boss = state.player;
    const target = makeBoss({
      id: 2,
      faction: Faction.RIVAL_1,
      weapon: 'knife',
      molotovOwned: false,
      bottles: 0,
      x: 200,
      y: 100,
    });
    state.npcs = [target];
    throwMolotov(boss, 200, 100);
    activateFire();
    tickFires(0.5);
    assertEqual(target.burnTimer, MOLOTOV.burnDuration);

    target.x = 600;
    const before = target.hp;
    tickFires(0.5);
    assertEqual(target.hp, before - MOLOTOV.burnDamagePerTick, 'burn tick outside');

    tickFires(MOLOTOV.burnDuration + 0.5);
    assertEqual(target.burnTimer, 0);
    const afterBurn = target.hp;
    tickFires(1);
    assertEqual(target.hp, afterBurn, 'burn stopped');
  });
});

test('fire: friendly fire burns the thrower and same-faction crew', () => {
  withFireState({}, () => {
    const boss = state.player;
    const ally = makeBoss({
      id: 3,
      faction: Faction.PLAYER,
      weapon: 'knife',
      molotovOwned: false,
      bottles: 0,
      x: 200,
      y: 100,
    });
    state.npcs = [ally];
    boss.x = 200;
    boss.y = 100;
    throwMolotov(boss, 200, 100);
    activateFire();
    tickFires(0.5);
    assertEqual(ally.hp, ally.maxHp - MOLOTOV.damagePerTick);
    assertEqual(boss.hp, boss.maxHp - MOLOTOV.damagePerTick);
  });
});

test('fire: overlapping puddles never stack damage', () => {
  withFireState({}, () => {
    const boss = state.player;
    const target = makeBoss({
      id: 2,
      faction: Faction.RIVAL_1,
      weapon: 'knife',
      molotovOwned: false,
      bottles: 0,
      x: 200,
      y: 100,
    });
    state.npcs = [target];
    throwMolotov(boss, 200, 100);
    boss.molotovCooldown = 0;
    throwMolotov(boss, 210, 100);
    assertEqual(state.fires.length, 2);
    activateFire();
    tickFires(0.5);
    assertEqual(target.hp, target.maxHp - MOLOTOV.damagePerTick, 'one tick only');
  });
});

test('fire: rain halves the puddle and burn duration', () => {
  withFireState({ raining: true }, () => {
    const boss = state.player;
    const target = makeBoss({
      id: 2,
      faction: Faction.RIVAL_1,
      weapon: 'knife',
      molotovOwned: false,
      bottles: 0,
      x: 200,
      y: 100,
    });
    state.npcs = [target];
    throwMolotov(boss, 200, 100);
    assertClose(state.fires[0].duration, MOLOTOV.duration * MOLOTOV.rainDurationMultiplier);
    activateFire();
    tickFires(0.5);
    assertClose(target.burnTimer, MOLOTOV.burnDuration * MOLOTOV.rainBurnMultiplier);
  });
});

test('fire: buildings stop the bottle, water douses it, and never more than 16 live fires', () => {
  withFireState({ world: { blockedFrom: 200 } }, () => {
    const boss = state.player;
    const impact = traceMolotovImpact(boss, 300, 100);
    assert(impact.blocked, 'wall blocks');
    assert(impact.x < 200, `impact before wall, got ${impact.x}`);
    throwMolotov(boss, 300, 100);
    assert(state.fires[0].x < 200);
  });

  withFireState({ world: { waterFrom: 250 } }, () => {
    const boss = state.player;
    throwMolotov(boss, 400, 100);
    assertEqual(state.fires.length, 0, 'water extinguishes the bottle');
  });

  withFireState({}, () => {
    const boss = state.player;
    for (let i = 0; i < 18; i++) {
      boss.molotovCooldown = 0;
      boss.bottles = MOLOTOV.maxBottles;
      throwMolotov(boss, 150 + (i % 5) * 10, 100);
    }
    assertEqual(state.fires.length, MOLOTOV.maxActiveFires);
  });
});

test('fire: AI escape point leaves the puddle and is walkable', () => {
  withFireState({}, () => {
    const boss = state.player;
    const npc = makeBoss({
      id: 4,
      faction: Faction.RIVAL_1,
      weapon: 'knife',
      molotovOwned: false,
      bottles: 0,
      x: 200,
      y: 100,
    });
    state.npcs = [npc];
    throwMolotov(boss, 200, 100);
    activateFire();
    assert(isUnitInFire(npc), 'npc is standing in fire');
    const escape = findFireEscapePoint(npc);
    assert(escape, 'escape point found');
    const dx = escape.x - state.fires[0].x;
    const dy = escape.y - state.fires[0].y;
    assert(Math.hypot(dx, dy) > state.fires[0].radius, 'escape point is outside the radius');
  });
});

test('fire: bottles cost $100 each, cap at 4, and the first one adds the weapon slot', () => {
  withFireState({}, () => {
    const boss = state.player;
    boss.bottles = 0;
    boss.molotovOwned = false;
    boss.weapon = 'knife';
    assertEqual(executeBuyMolotovForFaction(Faction.PLAYER), true);
    assertEqual(boss.bottles, 1);
    assertEqual(boss.molotovOwned, true);
    assertEqual(state.treasuries[Faction.PLAYER], 900);
    assert(getOwnedBossWeapons(boss).includes('molotov'), 'slot appears');

    for (let i = 0; i < 5; i++) executeBuyMolotovForFaction(Faction.PLAYER);
    assertEqual(boss.bottles, MOLOTOV.maxBottles);
  });
});

test('fire: the Armory makes bottles free and the E cycle reaches the molotov', () => {
  withFireState({ world: { shopLandmark: LandmarkType.ARMORY } }, () => {
    const boss = state.player;
    boss.bottles = 0;
    boss.molotovOwned = false;
    boss.weapon = 'knife';
    boss.pistolOwned = true;
    boss.mp9Owned = true;
    boss.pistolMags = 2;
    boss.mp9Mags = 1;
    state.treasuries[Faction.PLAYER] = 0;
    assertEqual(executeBuyMolotovForFaction(Faction.PLAYER), true, 'free at an Armory');
    assertEqual(state.treasuries[Faction.PLAYER], 0);

    assertEqual(switchBossWeapon(boss, 'molotov'), true);
    assertEqual(boss.weapon, 'molotov');
    assertEqual(boss.ammo, 0);
    assertEqual(switchBossWeapon(boss, 'pistol'), true);
    assertEqual(boss.weapon, 'pistol');
    assertEqual(boss.ammo, 10, 'gun magazine restored');
  });
});

test('fire: an AI boss buys bottles after the MP9, up to its two-bottle target', () => {
  withFireState({ world: { chunkFaction: Faction.RIVAL_1 } }, () => {
    const npcBoss = makeBoss({
      id: 9,
      faction: Faction.RIVAL_1,
      x: 100,
      y: 100,
      weapon: 'mp9',
      pistolOwned: true,
      mp9Owned: true,
      molotovOwned: false,
      bottles: 0,
      ammo: 20,
      spareMags: 0,
    });
    state.npcs = [npcBoss];
    state.treasuries[Faction.RIVAL_1] = 3000;

    assertEqual(tryBuyNpcBossEquipment(npcBoss), true);
    assertEqual(npcBoss.molotovOwned, true);
    assertEqual(npcBoss.bottles, 1);
    assertEqual(state.treasuries[Faction.RIVAL_1], 2900);

    assertEqual(tryBuyNpcBossEquipment(npcBoss), true);
    assertEqual(npcBoss.bottles, 2);
    assertEqual(tryBuyNpcBossEquipment(npcBoss), false, 'target reached');
  });
});
