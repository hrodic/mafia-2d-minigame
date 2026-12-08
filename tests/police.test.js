// Police heat and raid tests: heat math, safe target selection and squad cadence.
import { test, assert, assertEqual } from './harness.js';
import { Faction, LandmarkType, UnitRank } from '../src/config/enums.js';
import { policeCopCount, policeRaidIntervalTicks } from '../src/config/balance.js';
import { ALL_FACTION_SLOTS } from '../src/config/organizations.js';
import { CHUNK_PX } from '../src/config/constants.js';
import { state } from '../src/core/state.js';
import { CityMap, packChunkKey } from '../src/world/city.js';
import {
  choosePoliceRaidChunk,
  choosePoliceRaidChunks,
  factionHeat,
  landmarkHeatForFaction,
  policeSquadAliveFor,
  precinctHeatMultiplier,
  processPoliceTick,
  triggerPrecinctLossRaid,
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
  'matchStats',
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
  const zero = {
    [Faction.PLAYER]: 0,
    [Faction.RIVAL_1]: 0,
    [Faction.RIVAL_2]: 0,
    [Faction.RIVAL_3]: 0,
  };
  state.matchStats = opts.matchStats || {
    ticksElapsed: 0,
    peakTurf: { ...zero },
    totalCashEarned: { ...zero },
    raidsSurvived: { ...zero },
    landmarksCaptured: { ...zero },
  };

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
    assertEqual(
      factionHeat(Faction.PLAYER),
      60,
      'kill heat contributes at most the +20 cap'
    );
  });
});

test('police: precinct heat shield scales with the owned share of all precincts', () => {
  withPoliceState({ map: new CityMap({ seed: 11, gridSize: 15, incomeTier: 'HIGH' }) }, ({ map }) => {
    for (let i = 0; i < 10; i++) {
      ownChunk(map, i < 5 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
    }
    assertEqual(factionHeat(Faction.PLAYER), 50);
    map.getChunk(0, 0).landmark = LandmarkType.PRECINCT;
    map.getChunk(1, 0).landmark = LandmarkType.PRECINCT;
    map.getChunk(1, 0).faction = Faction.NEUTRAL;
    map.getChunk(5, 0).faction = Faction.PLAYER;
    assertEqual(precinctHeatMultiplier(Faction.PLAYER), 0.75, 'half the precincts');
    assertEqual(factionHeat(Faction.PLAYER), 37.875);
    map.getChunk(1, 0).faction = Faction.PLAYER;
    map.getChunk(4, 0).faction = Faction.NEUTRAL;
    assertEqual(precinctHeatMultiplier(Faction.PLAYER), 0.5625, 'all precincts');
    assertEqual(factionHeat(Faction.PLAYER), 28.6875);
    map.getChunk(0, 0).landmark = null;
    map.getChunk(1, 0).landmark = null;
    assertEqual(factionHeat(Faction.PLAYER), 50);
  });
});

test('police: owned landmarks add attention heat in casino > bank > armory > precinct order', () => {
  withPoliceState(
    { map: new CityMap({ seed: 13, gridSize: 15, incomeTier: 'HIGH' }) },
    ({ map }) => {
      for (let i = 0; i < 10; i++) {
        ownChunk(map, i === 0 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
      }
      const chunk = map.getChunk(0, 0);
      const base = factionHeat(Faction.PLAYER);
      chunk.landmark = LandmarkType.CASINO;
      assertEqual(landmarkHeatForFaction(Faction.PLAYER), 2);
      assertEqual(factionHeat(Faction.PLAYER), base + 2);
      chunk.landmark = LandmarkType.BANK;
      assertEqual(landmarkHeatForFaction(Faction.PLAYER), 1.5);
      chunk.landmark = LandmarkType.ARMORY;
      assertEqual(landmarkHeatForFaction(Faction.PLAYER), 1);
      chunk.landmark = LandmarkType.PRECINCT;
      assertEqual(landmarkHeatForFaction(Faction.PLAYER), 0.5);
      assert(2 > 1.5 && 1.5 > 1 && 1 > 0.5, 'casino > bank > armory > precinct');
    }
  );
});

test('police: losing a precinct triggers an immediate reprisal raid only when hot', () => {
  withPoliceState(
    {
      map: new CityMap({ seed: 12, gridSize: 15, incomeTier: 'HIGH' }),
      currentGridSize: 5,
      activeFactions: [Faction.PLAYER],
    },
    ({ map }) => {
      for (let i = 0; i < 10; i++) {
        ownChunk(map, i < 6 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
      }
      map.getChunk(0, 0).landmark = LandmarkType.PRECINCT;
      state.npcs = [];
      assert(factionHeat(Faction.PLAYER) >= 30, 'test setup must be hot');
      const spawned = triggerPrecinctLossRaid(Faction.PLAYER);
      assert(spawned > 0, 'precinct loss should send police while hot');
      assert(
        state.npcs.some(
          (unit) =>
            unit.faction === Faction.POLICE && unit.policeTarget === Faction.PLAYER
        ),
        'raid must target the losing faction'
      );
      assertEqual(state.policeRaids[Faction.PLAYER].wasActive, true);
      assertEqual(
        state.policeRaids[Faction.PLAYER].cooldown,
        policeRaidIntervalTicks(5),
        'reprisal consumes the normal raid cooldown'
      );
      assertEqual(
        state.policeRaids[Faction.PLAYER].reprisalCooldown,
        policeRaidIntervalTicks(5),
        'reprisal starts its own cooldown'
      );
      const afterReprisal = state.npcs.length;
      processPoliceTick();
      assertEqual(
        state.npcs.length,
        afterReprisal,
        'a reprisal cannot double-spawn a normal horde in the same tick'
      );
      assertEqual(triggerPrecinctLossRaid(Faction.PLAYER), 0, 'no chain reprisal');
    }
  );
});

test('police: losing a precinct while cold does not summon a free horde', () => {
  withPoliceState(
    {
      map: new CityMap({ seed: 13, gridSize: 15, incomeTier: 'HIGH' }),
      currentGridSize: 5,
      activeFactions: [Faction.PLAYER],
    },
    ({ map }) => {
      for (let i = 0; i < 10; i++) {
        ownChunk(map, i < 2 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
      }
      map.getChunk(0, 0).landmark = LandmarkType.PRECINCT;
      state.npcs = [];
      assert(factionHeat(Faction.PLAYER) < 30, 'test setup must be cold');
      assertEqual(triggerPrecinctLossRaid(Faction.PLAYER), 0);
      assertEqual(state.npcs.length, 0);
    }
  );
});

test('police: an active squad blocks a second precinct reprisal', () => {
  withPoliceState(
    {
      map: new CityMap({ seed: 17, gridSize: 15, incomeTier: 'HIGH' }),
      currentGridSize: 5,
      activeFactions: [Faction.PLAYER],
    },
    ({ map }) => {
      for (let i = 0; i < 10; i++) {
        ownChunk(map, i < 6 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
      }
      map.getChunk(0, 0).landmark = LandmarkType.PRECINCT;
      const cop = unitAt(Faction.POLICE, UnitRank.COP, 10, 10, 1);
      cop.policeTarget = Faction.PLAYER;
      state.npcs = [cop];
      assert(factionHeat(Faction.PLAYER) >= 30, 'test setup must be hot');
      assertEqual(triggerPrecinctLossRaid(Faction.PLAYER), 0);
      assertEqual(state.npcs.length, 1, 'no extra horde stacks on a live squad');
    }
  );
});

test('police: precinct heat shield is grid-size invariant', () => {
  for (const totalPrecincts of [1, 2, 6]) {
    withPoliceState(
      { map: new CityMap({ seed: 14, gridSize: 15, incomeTier: 'HIGH' }) },
      ({ map }) => {
        for (let i = 0; i < totalPrecincts; i++) {
          const chunk = ownChunk(map, Faction.PLAYER, i, 0);
          chunk.landmark = LandmarkType.PRECINCT;
        }
        assertEqual(
          precinctHeatMultiplier(Faction.PLAYER),
          0.5625,
          `${totalPrecincts} owned precincts should still cap at 0.5625`
        );
      }
    );
  }

  withPoliceState(
    { map: new CityMap({ seed: 15, gridSize: 15, incomeTier: 'HIGH' }) },
    ({ map }) => {
      for (let i = 0; i < 6; i++) {
        const chunk = ownChunk(map, i < 3 ? Faction.PLAYER : Faction.RIVAL_1, i, 0);
        chunk.landmark = LandmarkType.PRECINCT;
      }
      assertEqual(precinctHeatMultiplier(Faction.PLAYER), 0.75, 'half the precincts');
    }
  );
});

test('police: owning the whole map forces 100% heat even with precincts', () => {
  withPoliceState(
    { map: new CityMap({ seed: 16, gridSize: 15, incomeTier: 'HIGH' }) },
    ({ map }) => {
      for (let i = 0; i < 4; i++) {
        const chunk = ownChunk(map, Faction.PLAYER, i, 0);
        if (i === 0) chunk.landmark = LandmarkType.PRECINCT;
      }
      assertEqual(factionHeat(Faction.PLAYER, 4), 100);
    }
  );
});

test('police: raid targets are not limited to the first R empty blocks', () => {
  withPoliceState({ map: new CityMap({ seed: 21, gridSize: 15, incomeTier: 'HIGH' }) }, ({ map }) => {
    for (let i = 0; i < 6; i++) {
      ownChunk(map, Faction.PLAYER, i, 0);
    }
    state.npcs = [];
    for (let i = 3; i < 6; i++) {
      state.npcs.push(unitAt(Faction.PLAYER, UnitRank.SOLDIER, i * CHUNK_PX + 10, 10, i + 1));
    }
    rebuildBuckets();

    const selected = withFixedRandom(0.99, () => choosePoliceRaidChunks(Faction.PLAYER, 3));
    assertEqual(selected.length, 3);
    assert(
      selected.some((chunk) => chunk.cx >= 3),
      'a wider candidate pool must sometimes pick a defended block'
    );
  });
});
test('police: raid targets favor safe blocks but are not deterministic', () => {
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

    withFixedRandom(0, () => {
      assertEqual(choosePoliceRaidChunk(Faction.PLAYER), safe);
    });
    withFixedRandom(0.99, () => {
      assert(
        choosePoliceRaidChunk(Faction.PLAYER) !== safe,
        'a high roll can still hit a defended block'
      );
    });
    assert(guarded !== light && light !== contested);
  });
});

test('police: a 30% heat syndicate starts the grid-scaled spawn interval', () => {
  withPoliceState({ map: new CityMap({ seed: 3, gridSize: 15, incomeTier: 'HIGH' }) }, ({ map }) => {
    for (let i = 0; i < 10; i++) {
      ownChunk(map, i < 3 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
    }
    state.npcs = [];
    state.factionKillHeat[Faction.PLAYER] = 0;
    const interval = policeRaidIntervalTicks(state.currentGridSize);

    processPoliceTick();
    const cops = state.npcs.filter((unit) => unit.faction === Faction.POLICE);
    assertEqual(cops.length, policeCopCount(30));
    assertEqual(cops.every((cop) => cop.rank === UnitRank.COP), true);
    assertEqual(cops.every((cop) => cop.policeTarget === Faction.PLAYER), true);
    assertEqual(cops.every((cop) => cop.weapon === 'pistol'), true);
    assertEqual(policeSquadAliveFor(Faction.PLAYER), true);
    assertEqual(state.policeRaids[Faction.PLAYER].wasActive, true);
    assertEqual(state.policeRaids[Faction.PLAYER].cooldown, interval);

    processPoliceTick();
    assertEqual(
      state.npcs.filter((unit) => unit.faction === Faction.POLICE).length,
      policeCopCount(30),
      'the next horde waits for the interval even if the first squad is alive'
    );
    assertEqual(state.policeRaids[Faction.PLAYER].cooldown, interval - 1);
  });
});

test('police: raid size scales from 40% to 70% heat', () => {
  for (const [owned, expected] of [
    [4, 4],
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

test('police: cleared squads count toward raids survived', () => {
  withPoliceState(
    {
      activeFactions: [Faction.PLAYER],
      policeRaids: {
        [Faction.PLAYER]: { cooldown: 0, wasActive: true },
      },
    },
    () => {
      processPoliceTick();
      assertEqual(state.matchStats.raidsSurvived[Faction.PLAYER], 1);
      assertEqual(state.policeRaids[Faction.PLAYER].wasActive, false);
    }
  );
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

test('police: hordes accumulate on the grid-scaled interval even with a living squad', () => {
  withPoliceState({ map: new CityMap({ seed: 6, gridSize: 15, incomeTier: 'HIGH' }) }, ({ map }) => {
    for (let i = 0; i < 10; i++) {
      ownChunk(map, i < 3 ? Faction.PLAYER : Faction.NEUTRAL, i, 0);
    }
    state.npcs = [];
    const interval = policeRaidIntervalTicks(state.currentGridSize);

    processPoliceTick();
    assertEqual(
      state.npcs.filter((unit) => unit.faction === Faction.POLICE).length,
      policeCopCount(30)
    );

    for (let i = 0; i < interval; i++) processPoliceTick();
    assertEqual(
      state.npcs.filter((unit) => unit.faction === Faction.POLICE).length,
      policeCopCount(30) * 2,
      'a second horde spawns after the interval without killing the first'
    );
    assertEqual(state.policeRaids[Faction.PLAYER].cooldown, interval);
  });
});

test('police: no new horde spawns while heat is below 30%', () => {
  withPoliceState({ map: new CityMap({ seed: 60, gridSize: 15, incomeTier: 'HIGH' }) }, ({ map }) => {
    const owned = [];
    for (let i = 0; i < 10; i++) {
      owned.push(ownChunk(map, i < 3 ? Faction.PLAYER : Faction.NEUTRAL, i, 0));
    }
    state.npcs = [];
    const interval = policeRaidIntervalTicks(state.currentGridSize);

    processPoliceTick();
    assertEqual(
      state.npcs.filter((unit) => unit.faction === Faction.POLICE).length,
      policeCopCount(30)
    );

    owned[1].faction = Faction.NEUTRAL;
    owned[2].faction = Faction.NEUTRAL;
    for (let i = 0; i < interval; i++) processPoliceTick();
    assertEqual(
      state.npcs.filter((unit) => unit.faction === Faction.POLICE).length,
      policeCopCount(30),
      'cooled-down syndicates stop receiving hordes'
    );
    assertEqual(state.policeRaids[Faction.PLAYER].cooldown, 0);

    owned[1].faction = Faction.PLAYER;
    owned[2].faction = Faction.PLAYER;
    processPoliceTick();
    assertEqual(
      state.npcs.filter((unit) => unit.faction === Faction.POLICE).length,
      policeCopCount(30) * 2,
      'the next horde can spawn as soon as heat returns'
    );
  });
});
