// Police heat and raid tests: heat math, safe target selection and squad cadence.
import { test, assert, assertEqual } from './harness.js';
import { Faction, UnitRank } from '../src/config/enums.js';
import { POLICE_TUNING, policeCopCount } from '../src/config/balance.js';
import { ALL_FACTION_SLOTS } from '../src/config/organizations.js';
import { CHUNK_PX } from '../src/config/constants.js';
import { state } from '../src/core/state.js';
import { CityMap, packChunkKey } from '../src/world/city.js';
import {
  choosePoliceRaidChunk,
  choosePoliceRaidChunks,
  factionHeat,
  policeSquadAliveFor,
  processPoliceTick,
} from '../src/sim/police.js';

const STATE_KEYS = [
  'world',
  'npcs',
  'player',
  'nextNpcId',
  'treasuries',
  'factionAlive',
  'factionKills',
  'factionDeaths',
  'factionKillHeat',
  'policeRaids',
  'activeFactions',
  'spatialBuckets',
  'collisionBuckets',
  'collisionBucketPool',
  'currentGridSize',
];

function withFixedRandom(value, fn) {
  const original = Math.random;
  Math.random = () => value;
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

function withPoliceState(opts, fn) {
  const saved = {};
  for (const key of STATE_KEYS) saved[key] = state[key];

  const map =
    opts.map ||
    new CityMap({
      seed: 77123,
      gridSize: 15,
      incomeTier: 'HIGH',
      activeFactions: ALL_FACTION_SLOTS,
    });
  state.world = map;
  state.npcs = (opts.npcs || []).map((unit) => ({ ...unit }));
  state.player = { ...saved.player, alive: false, x: 0, y: 0, ...(opts.player || {}) };
  state.nextNpcId = 100;
  state.treasuries = { ...saved.treasuries, ...(opts.treasuries || {}) };
  state.factionAlive = {
    [Faction.PLAYER]: true,
    [Faction.RIVAL_1]: true,
    [Faction.RIVAL_2]: true,
    [Faction.RIVAL_3]: true,
    [Faction.POLICE]: true,
    ...(opts.factionAlive || {}),
  };
  state.factionKills = { ...saved.factionKills, ...(opts.factionKills || {}) };
  state.factionDeaths = { ...saved.factionDeaths, ...(opts.factionDeaths || {}) };
  state.factionKillHeat = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
    ...(opts.factionKillHeat || {}),
  };
  state.policeRaids = {
    [Faction.PLAYER]: { cooldown: 0, wasActive: false },
    [Faction.RIVAL_1]: { cooldown: 0, wasActive: false },
    [Faction.RIVAL_2]: { cooldown: 0, wasActive: false },
    [Faction.RIVAL_3]: { cooldown: 0, wasActive: false },
    ...(opts.policeRaids || {}),
  };
  state.activeFactions = opts.activeFactions || [Faction.PLAYER];
  state.currentGridSize = opts.currentGridSize ?? 5;
  state.spatialBuckets = new Map();
  state.collisionBuckets = new Map();
  state.collisionBucketPool = [];

  try {
    return fn({ map });
  } finally {
    for (const key of STATE_KEYS) state[key] = saved[key];
  }
}

function ownChunk(map, faction, cx, cy) {
  const chunk = map.generateChunk(cx, cy);
  chunk.faction = faction;
  return chunk;
}

function rebuildBuckets() {
  state.spatialBuckets = new Map();
  for (const unit of state.npcs) {
    if (!unit || unit.hp <= 0) continue;
    const key = packChunkKey(
      Math.floor(unit.x / CHUNK_PX),
      Math.floor(unit.y / CHUNK_PX)
    );
    let bucket = state.spatialBuckets.get(key);
    if (!bucket) {
      bucket = [];
      state.spatialBuckets.set(key, bucket);
    }
    bucket.push(unit);
  }
}

function unitAt(faction, rank, x, y, id) {
  return { id, faction, rank, hp: 100, maxHp: 100, x, y };
}

test('police: heat combines owned map share and kill heat', () => {
  withPoliceState({ map: new CityMap({ seed: 1, gridSize: 15, incomeTier: 'HIGH' }) }, ({ map }) => {
    for (let i = 0; i < 10; i++) {
      ownChunk(map, i < 4 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
    }
    state.factionKillHeat[Faction.PLAYER] = 2.5;
    assertEqual(factionHeat(Faction.PLAYER), 42.5);
    state.factionKillHeat[Faction.PLAYER] = 100;
    assertEqual(factionHeat(Faction.PLAYER), 100, 'heat caps at 100');
  });
});

test('police: raid target is the least-defended, lowest-enemy owned block', () => {
  withPoliceState({ map: new CityMap({ seed: 2, gridSize: 15, incomeTier: 'HIGH' }) }, ({ map }) => {
    const guarded = ownChunk(map, Faction.PLAYER, 0, 0);
    const light = ownChunk(map, Faction.PLAYER, 1, 0);
    const contested = ownChunk(map, Faction.PLAYER, 2, 0);
    const safe = ownChunk(map, Faction.PLAYER, 3, 0);
    state.npcs = [
      unitAt(Faction.PLAYER, UnitRank.SOLDIER, 10, 10, 1),
      unitAt(Faction.PLAYER, UnitRank.SOLDIER, 20, 20, 2),
      unitAt(Faction.PLAYER, UnitRank.SOLDIER, CHUNK_PX + 10, 10, 3),
      unitAt(Faction.RIVAL_1, UnitRank.SOLDIER, 2 * CHUNK_PX + 10, 10, 4),
    ];
    rebuildBuckets();

    // Both `contested` and `safe` have zero defenders; `safe` has no enemies.
    withFixedRandom(0.99, () => {
      assertEqual(choosePoliceRaidChunk(Faction.PLAYER), safe);
    });
    assert(guarded !== light && light !== contested);
  });
});

test('police: a 30% heat syndicate gets three cops and no duplicate squad', () => {
  withPoliceState({ map: new CityMap({ seed: 3, gridSize: 15, incomeTier: 'HIGH' }) }, ({ map }) => {
    for (let i = 0; i < 10; i++) {
      ownChunk(map, i < 3 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
    }
    state.npcs = [];
    state.factionKillHeat[Faction.PLAYER] = 0;

    processPoliceTick();
    const cops = state.npcs.filter((unit) => unit.faction === Faction.POLICE);
    assertEqual(cops.length, policeCopCount(30));
    assertEqual(cops.every((cop) => cop.rank === UnitRank.COP), true);
    assertEqual(cops.every((cop) => cop.policeTarget === Faction.PLAYER), true);
    assertEqual(cops.every((cop) => cop.weapon === 'pistol'), true);
    assertEqual(policeSquadAliveFor(Faction.PLAYER), true);
    assertEqual(state.policeRaids[Faction.PLAYER].wasActive, true);

    processPoliceTick();
    assertEqual(
      state.npcs.filter((unit) => unit.faction === Faction.POLICE).length,
      policeCopCount(30),
      'a living squad prevents a second raid'
    );
  });
});

test('police: 40% heat sends six cops', () => {
  withPoliceState({ map: new CityMap({ seed: 4, gridSize: 15, incomeTier: 'HIGH' }) }, ({ map }) => {
    for (let i = 0; i < 10; i++) {
      ownChunk(map, i < 4 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
    }
    state.npcs = [];
    state.factionKillHeat[Faction.PLAYER] = 0;

    processPoliceTick();
    const cops = state.npcs.filter((unit) => unit.faction === Faction.POLICE);
    assertEqual(cops.length, policeCopCount(40));
  });
});

test('police: raid size keeps scaling at 50, 60 and 70% heat', () => {
  for (const [owned, expected] of [
    [5, 6],
    [6, 8],
    [7, 10],
  ]) {
    withPoliceState(
      { map: new CityMap({ seed: 400 + owned, gridSize: 15, incomeTier: 'HIGH' }) },
      ({ map }) => {
        for (let i = 0; i < 10; i++) {
          ownChunk(map, i < owned ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
        }
        state.npcs = [];
        state.factionKillHeat[Faction.PLAYER] = 0;

        processPoliceTick();
        const cops = state.npcs.filter(
          (unit) => unit.faction === Faction.POLICE && unit.rank === UnitRank.COP
        );
        assertEqual(cops.length, expected);
      }
    );
  }
});

test('police: raids hit one owned turf per 5 grid-side steps', () => {
  for (const [side, turfs] of [
    [5, 1],
    [6, 2],
    [10, 2],
    [15, 3],
    [20, 4],
    [25, 5],
  ]) {
    withPoliceState(
      {
        map: new CityMap({ seed: 900 + side, gridSize: 15, incomeTier: 'HIGH' }),
        currentGridSize: side,
      },
      ({ map }) => {
        for (let i = 0; i < 10; i++) {
          ownChunk(map, i < 7 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
        }
        state.npcs = [];
        state.factionKillHeat[Faction.PLAYER] = 0;

        processPoliceTick();
        const units = state.npcs.filter((unit) => unit.faction === Faction.POLICE);
        const cops = units.filter((unit) => unit.rank === UnitRank.COP);
        const special = units.filter((unit) => unit.rank === UnitRank.SPECIAL_FORCE);
        assertEqual(cops.length, 10 * turfs, `${side}x${side} should send 10 cops per turf`);
        assertEqual(
          special.length,
          2 * turfs,
          `${side}x${side} should send 2 special forces per turf at 70% heat`
        );
        const hitChunks = new Set(
          units.map(
            (unit) => `${Math.floor(unit.x / CHUNK_PX)},${Math.floor(unit.y / CHUNK_PX)}`
          )
        );
        assertEqual(hitChunks.size, turfs, `${side}x${side} should hit ${turfs} distinct turfs`);
      }
    );
  }
});

test('police: 60% heat sends one special force total', () => {
  withPoliceState(
    {
      map: new CityMap({ seed: 60, gridSize: 15, incomeTier: 'HIGH' }),
      currentGridSize: 10,
    },
    ({ map }) => {
      for (let i = 0; i < 10; i++) {
        ownChunk(map, i < 6 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
      }
      state.npcs = [];
      state.factionKillHeat[Faction.PLAYER] = 0;

      processPoliceTick();
      const units = state.npcs.filter((unit) => unit.faction === Faction.POLICE);
      const cops = units.filter((unit) => unit.rank === UnitRank.COP);
      const special = units.filter((unit) => unit.rank === UnitRank.SPECIAL_FORCE);
      assertEqual(cops.length, 8 * 2, '60% sends 8 cops on each of two turfs');
      assertEqual(special.length, 1, '60% sends exactly one special force total');
    }
  );
});

test('police: multi-turf target selection never repeats a block', () => {
  withPoliceState({ map: new CityMap({ seed: 777, gridSize: 15, incomeTier: 'HIGH' }) }, ({ map }) => {
    for (let i = 0; i < 10; i++) {
      ownChunk(map, Faction.PLAYER, i, 0);
    }
    const chunks = choosePoliceRaidChunks(Faction.PLAYER, 5);
    assertEqual(chunks.length, 5);
    assertEqual(new Set(chunks).size, 5);
    const single = choosePoliceRaidChunk(Faction.PLAYER);
    assert(chunks.includes(single));
  });
});

test('police: heat below 30% does not trigger a raid', () => {
  withPoliceState({ map: new CityMap({ seed: 5, gridSize: 15, incomeTier: 'HIGH' }) }, ({ map }) => {
    for (let i = 0; i < 10; i++) {
      ownChunk(map, i < 2 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
    }
    state.npcs = [];
    processPoliceTick();
    assertEqual(state.npcs.length, 0);
  });
});

test('police: a wiped squad starts a 6-tick cooldown before the next raid', () => {
  withPoliceState({ map: new CityMap({ seed: 6, gridSize: 15, incomeTier: 'HIGH' }) }, ({ map }) => {
    for (let i = 0; i < 10; i++) {
      ownChunk(map, i < 3 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
    }
    state.npcs = [];

    processPoliceTick();
    const firstSquad = state.npcs.filter((unit) => unit.faction === Faction.POLICE);
    assertEqual(firstSquad.length, policeCopCount(30));

    for (const cop of firstSquad) cop.hp = 0;
    rebuildBuckets();
    processPoliceTick();
    assertEqual(
      state.npcs.filter((unit) => unit.faction === Faction.POLICE).length,
      policeCopCount(30),
      'no new cops on the wipe tick'
    );
    assertEqual(
      state.policeRaids[Faction.PLAYER].cooldown,
      POLICE_TUNING.cooldownTicks
    );

    for (let i = 0; i < POLICE_TUNING.cooldownTicks - 1; i++) processPoliceTick();
    assertEqual(
      state.npcs.filter((unit) => unit.faction === Faction.POLICE).length,
      policeCopCount(30),
      'the raid is still on cooldown'
    );

    processPoliceTick();
    assertEqual(
      state.npcs.filter((unit) => unit.faction === Faction.POLICE).length,
      policeCopCount(30) * 2,
      'the squad returns after the cooldown'
    );
  });
});
