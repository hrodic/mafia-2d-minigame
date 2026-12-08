// Territory tests: capture progress, faction elimination and victory handling.
import { test, assert, assertEqual } from './harness.js';
import { Faction, UnitRank } from '../src/config/enums.js';
import { FACTION_META } from '../src/config/organizations.js';
import { state } from '../src/core/state.js';
import { on } from '../src/core/events.js';
import { onChunkCaptured } from '../src/render/territoryFx.js';
import {
  CAPTURE_PER_TICK,
  getCapturePerTick,
  progressCapture,
  cleanupStaleCaptures,
  checkVictoryCondition,
  checkPoliceVictoryCondition,
  anyPoliceUnitAlive,
  countLivingSyndicateUnits,
  eliminateFaction,
} from '../src/sim/territory.js';

const STATE_KEYS = [
  'world',
  'factionAlive',
  'treasuries',
  'npcs',
  'player',
  'gameOver',
  'victoryShown',
  'cityFreeShown',
  'policeVictoryShown',
  'gameStarted',
  'activeFactions',
  'net',
  'tickDuration',
  'spatialBuckets',
  'captureCleanupTimer',
  'minimapCacheTimer',
  'floatingTexts',
  'matchStats',
  'spectatorMode',
];

function makeMatchStats() {
  const zero = { [Faction.PLAYER]: 0, [Faction.RIVAL_1]: 0, [Faction.RIVAL_2]: 0, [Faction.RIVAL_3]: 0 };
  return {
    ticksElapsed: 0,
    peakTurf: { ...zero },
    totalCashEarned: { ...zero },
    raidsSurvived: { ...zero },
    landmarksCaptured: { ...zero },
  };
}

function makeWorld(chunks = []) {
  const map = new Map();
  for (const chunk of chunks) map.set(`${chunk.cx},${chunk.cy}`, chunk);
  return { chunks: map };
}

function makeChunk(cx, cy, faction = Faction.NEUTRAL) {
  return { cx, cy, faction, captureProgress: 0, capturingFaction: null, income: 1000 };
}

const CAPTURED_EVENTS = ['chunk:captured', 'faction:eliminated', 'match:victory', 'match:defeat', 'match:city-free', 'match:police-victory'];

function eventsOf(events, type) {
  return events.filter((entry) => entry.type === type);
}

function withTerritoryState(opts, fn) {
  const saved = {};
  for (const key of STATE_KEYS) saved[key] = state[key];

  state.world = opts.world || makeWorld([makeChunk(0, 0, Faction.PLAYER)]);
  state.factionAlive = { ...saved.factionAlive, ...(opts.factionAlive || {}) };
  state.treasuries = { ...saved.treasuries, ...(opts.treasuries || {}) };
  state.npcs = opts.npcs || [];
  state.player = { ...saved.player, alive: true, ...(opts.player || {}) };
  state.gameOver = opts.gameOver ?? false;
  state.victoryShown = opts.victoryShown ?? false;
  state.cityFreeShown = opts.cityFreeShown ?? false;
  state.policeVictoryShown = opts.policeVictoryShown ?? false;
  state.gameStarted = opts.gameStarted ?? true;
  state.activeFactions = [...(opts.activeFactions || [Faction.PLAYER, Faction.RIVAL_1, Faction.RIVAL_2, Faction.RIVAL_3])];
  state.net = opts.net || null;
  state.tickDuration = opts.tickDuration ?? 10;
  state.spatialBuckets = opts.spatialBuckets || null;
  state.captureCleanupTimer = 0;
  state.minimapCacheTimer = 0;
  state.floatingTexts = [];
  state.matchStats = opts.matchStats || makeMatchStats();
  state.spectatorMode = opts.spectatorMode ?? false;

  const events = [];
  const unsubscribers = [
    ...CAPTURED_EVENTS.map((type) => on(type, (payload) => events.push({ type, payload }))),
    // Mirror production wiring so the capture floating-text assertion stays meaningful.
    on('chunk:captured', onChunkCaptured),
  ];

  try {
    return fn({ events });
  } finally {
    for (const unsubscribe of unsubscribers) unsubscribe();
    for (const key of STATE_KEYS) state[key] = saved[key];
  }
}

test('territory: capture points are per tick and match the unit hierarchy', () => {
  assertEqual(CAPTURE_PER_TICK[UnitRank.BOSS], 1);
  assertEqual(getCapturePerTick(UnitRank.BOSS), 1);
  assertEqual(getCapturePerTick(UnitRank.UNDERBOSS), 1);
  assertEqual(getCapturePerTick(UnitRank.CAPTAIN), 0.5);
  assertEqual(getCapturePerTick(UnitRank.SOLDIER), 0.4);
  assertEqual(getCapturePerTick(UnitRank.COP), 0.5);
  assertEqual(getCapturePerTick(UnitRank.SPECIAL_FORCE), 0.8);
  assertEqual(getCapturePerTick('UNKNOWN'), 0.4);
});

test('territory: police neutralize syndicate turf to neutral', () => {
  withTerritoryState(
    {
      tickDuration: 10,
      factionAlive: { [Faction.POLICE]: true },
      player: { alive: false },
    },
    ({ events }) => {
      const chunk = makeChunk(0, 0, Faction.RIVAL_1);
      assertEqual(progressCapture(chunk, Faction.POLICE, 10, 1), true);
      assertEqual(chunk.faction, Faction.NEUTRAL);
      assertEqual(chunk.captureProgress, 0);
      assertEqual(chunk.capturingFaction, null);

      const captures = eventsOf(events, 'chunk:captured');
      assertEqual(captures.length, 1);
      assertEqual(captures[0].payload.faction, Faction.NEUTRAL);
      assertEqual(captures[0].payload.neutralized, true);

      const neutral = makeChunk(1, 0, Faction.NEUTRAL);
      assertEqual(progressCapture(neutral, Faction.POLICE, 10, 1), false);
      assertEqual(neutral.faction, Faction.NEUTRAL, 'police never claim neutral turf');
    }
  );
});

test('territory: a full capture point takes one tick and flips the chunk', () => {
  withTerritoryState({ tickDuration: 10 }, ({ events }) => {
    const chunk = makeChunk(0, 0, Faction.NEUTRAL);
    assertEqual(progressCapture(chunk, Faction.PLAYER, 5, 1), false);
    assertEqual(chunk.captureProgress, 0.5);
    assertEqual(chunk.capturingFaction, Faction.PLAYER);
    assertEqual(progressCapture(chunk, Faction.PLAYER, 5, 1), true);
    assertEqual(chunk.faction, Faction.PLAYER);
    assertEqual(chunk.captureProgress, 0);
    assertEqual(chunk.capturingFaction, null);

    const captures = eventsOf(events, 'chunk:captured');
    assertEqual(captures.length, 1);
    assertEqual(captures[0].payload.chunk, chunk);
    assertEqual(captures[0].payload.faction, Faction.PLAYER);
  });
});

test('territory: capture points stack across units', () => {
  withTerritoryState({ tickDuration: 10 }, () => {
    const chunk = makeChunk(0, 0, Faction.NEUTRAL);
    // Boss (1/tick) + soldier (0.4/tick) over half a tick = 0.7.
    progressCapture(chunk, Faction.PLAYER, 5, 1);
    progressCapture(chunk, Faction.PLAYER, 5, 0.4);
    assertEqual(chunk.captureProgress, 0.7);
    // A boss for the remaining 0.3 of the tick finishes the capture.
    assertEqual(progressCapture(chunk, Faction.PLAYER, 4, 1), true);
    assertEqual(chunk.faction, Faction.PLAYER);
  });
});

test('territory: a different capturer resets progress', () => {
  withTerritoryState({ tickDuration: 10 }, () => {
    const chunk = makeChunk(0, 0, Faction.NEUTRAL);
    progressCapture(chunk, Faction.PLAYER, 5, 1);
    assertEqual(chunk.captureProgress, 0.5);
    progressCapture(chunk, Faction.RIVAL_1, 5, 1);
    assertEqual(chunk.capturingFaction, Faction.RIVAL_1);
    assertEqual(chunk.captureProgress, 0.5);
  });
});

test('territory: enemy units block capture of enemy turf', () => {
  withTerritoryState(
    {
      npcs: [{ faction: Faction.RIVAL_1, hp: 100, x: 10, y: 10 }],
    },
    () => {
      const chunk = makeChunk(0, 0, Faction.RIVAL_1);
      for (let i = 0; i < 10; i++) {
        assertEqual(progressCapture(chunk, Faction.PLAYER, 5, 1), false);
      }
      assertEqual(chunk.captureProgress, 0);
      assertEqual(chunk.capturingFaction, null);
      assertEqual(chunk.faction, Faction.RIVAL_1);
    }
  );
});

test('territory: neutral turf does not resist, even with enemy units on it', () => {
  withTerritoryState(
    {
      tickDuration: 10,
      npcs: [{ faction: Faction.RIVAL_1, hp: 100, x: 10, y: 10 }],
    },
    () => {
      const chunk = makeChunk(0, 0, Faction.NEUTRAL);
      assertEqual(progressCapture(chunk, Faction.PLAYER, 10, 1), true);
      assertEqual(chunk.faction, Faction.PLAYER);
    }
  );
});

test('territory: the player blocks capture of player turf while alive', () => {
  withTerritoryState(
    {
      player: { faction: Faction.PLAYER, alive: true, x: 10, y: 10 },
    },
    () => {
      const chunk = makeChunk(0, 0, Faction.PLAYER);
      assertEqual(progressCapture(chunk, Faction.RIVAL_1, 5, 1), false);
      assertEqual(chunk.captureProgress, 0);
      assertEqual(chunk.capturingFaction, null);
    }
  );
});

test('territory: own chunks and dead factions cannot capture', () => {
  withTerritoryState({ factionAlive: { [Faction.RIVAL_1]: false } }, () => {
    const own = makeChunk(0, 0, Faction.PLAYER);
    assertEqual(progressCapture(own, Faction.PLAYER, 5, 1), false);
    assertEqual(own.captureProgress, 0);

    const neutral = makeChunk(1, 0, Faction.NEUTRAL);
    assertEqual(progressCapture(neutral, Faction.RIVAL_1, 5, 1), false);
    assertEqual(neutral.captureProgress, 0);
  });
});

test('territory: stale capture progress clears when the capturer dies or leaves', () => {
  const chunk = makeChunk(0, 0, Faction.PLAYER);
  chunk.capturingFaction = Faction.RIVAL_1;
  chunk.captureProgress = 0.6;
  withTerritoryState({ world: makeWorld([chunk]), npcs: [] }, () => {
    cleanupStaleCaptures(0.25);
    assertEqual(chunk.captureProgress, 0);
    assertEqual(chunk.capturingFaction, null);
  });
});

test('territory: capture progress persists while the capturer is still on the chunk', () => {
  const chunk = makeChunk(0, 0, Faction.PLAYER);
  chunk.capturingFaction = Faction.RIVAL_1;
  chunk.captureProgress = 0.6;
  const unit = { id: 1, faction: Faction.RIVAL_1, rank: UnitRank.SOLDIER, hp: 100, x: 20, y: 20 };
  withTerritoryState({ world: makeWorld([chunk]), npcs: [unit] }, () => {
    cleanupStaleCaptures(0.25);
    assertEqual(chunk.captureProgress, 0.6);
    assertEqual(chunk.capturingFaction, Faction.RIVAL_1);
    unit.hp = 0;
    cleanupStaleCaptures(0.25);
    assertEqual(chunk.captureProgress, 0);
    assertEqual(chunk.capturingFaction, null);
  });
});

test('territory: captured chunks float a turf label and refresh presentation', () => {
  withTerritoryState({ tickDuration: 10 }, ({ events }) => {
    const chunk = makeChunk(2, 3, Faction.NEUTRAL);
    assertEqual(progressCapture(chunk, Faction.PLAYER, 10, 1), true);
    assertEqual(state.floatingTexts.length, 1);
    assert(state.floatingTexts[0].text.includes('TURF'));
    assertEqual(state.floatingTexts[0].color, FACTION_META[Faction.PLAYER].accent);
    assertEqual(state.minimapCacheTimer, 1.0);
    assertEqual(eventsOf(events, 'chunk:captured').length, 1);
  });
});

test('territory: eliminating a rival neutralizes their turf and captures', () => {
  const owned = makeChunk(1, 0, Faction.RIVAL_1);
  const capturing = makeChunk(2, 0, Faction.PLAYER);
  capturing.capturingFaction = Faction.RIVAL_1;
  capturing.captureProgress = 0.5;
  withTerritoryState(
    {
      world: makeWorld([makeChunk(0, 0, Faction.PLAYER), owned, capturing]),
      treasuries: { [Faction.RIVAL_1]: 500 },
    },
    ({ events }) => {
      eliminateFaction(Faction.RIVAL_1);
      assertEqual(state.factionAlive[Faction.RIVAL_1], false);
      assertEqual(state.treasuries[Faction.RIVAL_1], 0);
      assertEqual(owned.faction, Faction.NEUTRAL);
      assertEqual(owned.captureProgress, 0);
      assertEqual(owned.capturingFaction, null);
      assertEqual(capturing.capturingFaction, null);
      assertEqual(capturing.captureProgress, 0);
      assertEqual(state.gameOver, false);

      const eliminations = eventsOf(events, 'faction:eliminated');
      assertEqual(eliminations.length, 1);
      assertEqual(eliminations[0].payload.faction, Faction.RIVAL_1);
      assertEqual(eventsOf(events, 'match:victory').length, 0);
      assertEqual(eventsOf(events, 'match:defeat').length, 0);
    }
  );
});

test('territory: eliminating the local boss ends the match in defeat', () => {
  withTerritoryState({ player: { alive: true } }, ({ events }) => {
    eliminateFaction(Faction.PLAYER);
    assertEqual(state.player.alive, false);
    assertEqual(state.gameOver, true);

    const defeats = eventsOf(events, 'match:defeat');
    assertEqual(defeats.length, 1);
    assertEqual(defeats[0].payload.faction, Faction.PLAYER);
    assertEqual(eventsOf(events, 'faction:eliminated').length, 0);
    assertEqual(eventsOf(events, 'match:victory').length, 0);
  });
});

test('territory: victory fires once when the last rival falls', () => {
  withTerritoryState(
    {
      treasuries: { [Faction.PLAYER]: 4321 },
      npcs: [
        { faction: Faction.PLAYER, rank: UnitRank.SOLDIER },
        { faction: Faction.PLAYER, rank: UnitRank.CAPTAIN },
      ],
    },
    ({ events }) => {
      eliminateFaction(Faction.RIVAL_1);
      assertEqual(eventsOf(events, 'match:victory').length, 0);
      eliminateFaction(Faction.RIVAL_2);
      assertEqual(eventsOf(events, 'match:victory').length, 0);
      eliminateFaction(Faction.RIVAL_3);

      const victories = eventsOf(events, 'match:victory');
      assertEqual(victories.length, 1, 'victory should fire when the last rival is eliminated');
      assertEqual(state.victoryShown, true);
      assertEqual(victories[0].payload.faction, Faction.PLAYER);
      assertEqual(victories[0].payload.blocks, 1);
      assertEqual(victories[0].payload.totalBlocks, 1);
      assertEqual(victories[0].payload.cash, 4321);
      assertEqual(victories[0].payload.crew, 2);

      eliminateFaction(Faction.PLAYER);
      assertEqual(eventsOf(events, 'match:victory').length, 1, 'victory must not repeat');
    }
  );
});

test('territory: no victory while a rival is alive or the local boss is dead', () => {
  withTerritoryState({}, ({ events }) => {
    checkVictoryCondition();
    assertEqual(eventsOf(events, 'match:victory').length, 0);
  });
  withTerritoryState(
    {
      factionAlive: {
        [Faction.RIVAL_1]: false,
        [Faction.RIVAL_2]: false,
        [Faction.RIVAL_3]: false,
      },
      gameOver: true,
    },
    ({ events }) => {
      checkVictoryCondition();
      assertEqual(eventsOf(events, 'match:victory').length, 0);
    }
  );
});

test('territory: living police block a lone syndicate from winning', () => {
  withTerritoryState(
    {
      spectatorMode: true,
      activeFactions: [Faction.PLAYER, Faction.RIVAL_1],
      factionAlive: {
        [Faction.PLAYER]: false,
        [Faction.RIVAL_1]: true,
        [Faction.POLICE]: true,
      },
      npcs: [{ id: 1, faction: Faction.POLICE, rank: UnitRank.COP, hp: 100 }],
    },
    ({ events }) => {
      assertEqual(anyPoliceUnitAlive(), true);
      checkVictoryCondition();
      assertEqual(
        eventsOf(events, 'match:victory').length,
        0,
        'syndicate must not win while police remain'
      );

      state.npcs.length = 0;
      assertEqual(anyPoliceUnitAlive(), false);
      checkVictoryCondition();
      const victories = eventsOf(events, 'match:victory');
      assertEqual(victories.length, 1, 'the last syndicate wins once police are gone');
      assertEqual(victories[0].payload.faction, Faction.RIVAL_1);
    }
  );
});

test('territory: capture completion tracks peak turf and landmarks', () => {
  const chunk = makeChunk(0, 0, Faction.NEUTRAL);
  chunk.landmark = { type: 'BANK' };
  withTerritoryState({ world: makeWorld([chunk]) }, () => {
    assertEqual(progressCapture(chunk, Faction.PLAYER, 10, 1), true);
    assertEqual(state.matchStats.peakTurf[Faction.PLAYER], 1);
    assertEqual(state.matchStats.landmarksCaptured[Faction.PLAYER], 1);
  });
});

test('territory: all bosses dead ends the match and clears orphan units', () => {
  withTerritoryState(
    {
      spectatorMode: true,
      activeFactions: [Faction.PLAYER, Faction.RIVAL_1],
      factionAlive: {
        [Faction.PLAYER]: false,
        [Faction.RIVAL_1]: false,
      },
      npcs: [
        { id: 11, faction: Faction.RIVAL_1, rank: UnitRank.SOLDIER, hp: 100 },
        { id: 12, faction: Faction.PLAYER, rank: UnitRank.SOLDIER, hp: 100 },
      ],
    },
    ({ events }) => {
      checkVictoryCondition();
      assertEqual(state.cityFreeShown, true);
      assertEqual(state.gameOver, true);
      assertEqual(state.gameStarted, false);
      assertEqual(state.npcs.length, 0, 'orphan crews leave with their bosses');
      assertEqual(eventsOf(events, 'match:city-free').length, 1);

      checkVictoryCondition();
      assertEqual(eventsOf(events, 'match:city-free').length, 1, 'must not repeat');
    }
  );
});

test('territory: police victory fires when no syndicate units remain', () => {
  withTerritoryState(
    {
      player: { alive: false },
      npcs: [
        { id: 1, faction: Faction.POLICE, rank: UnitRank.COP, hp: 450 },
      ],
    },
    ({ events }) => {
      assertEqual(countLivingSyndicateUnits(), 0);
      checkPoliceVictoryCondition();
      assertEqual(state.policeVictoryShown, true);
      assertEqual(state.gameOver, true);
      assertEqual(state.gameStarted, false);
      const notices = eventsOf(events, 'match:police-victory');
      assertEqual(notices.length, 1);
      assertEqual(notices[0].payload.faction, Faction.POLICE);

      checkPoliceVictoryCondition();
      assertEqual(
        eventsOf(events, 'match:police-victory').length,
        1,
        'police victory must not repeat'
      );
    }
  );
});

test('territory: police victory waits for syndicate units and surviving police', () => {
  withTerritoryState(
    {
      player: { alive: false },
      npcs: [
        { id: 1, faction: Faction.POLICE, rank: UnitRank.COP, hp: 450 },
        { id: 2, faction: Faction.RIVAL_1, rank: UnitRank.SOLDIER, hp: 100 },
      ],
    },
    ({ events }) => {
      assertEqual(countLivingSyndicateUnits(), 1);
      checkPoliceVictoryCondition();
      assertEqual(state.policeVictoryShown, false);
      assertEqual(eventsOf(events, 'match:police-victory').length, 0);
    }
  );

  withTerritoryState(
    {
      player: { alive: false },
      npcs: [{ id: 1, faction: Faction.RIVAL_1, rank: UnitRank.SOLDIER, hp: 100 }],
    },
    ({ events }) => {
      checkPoliceVictoryCondition();
      assertEqual(state.policeVictoryShown, false, 'no police left to claim the city');
      assertEqual(eventsOf(events, 'match:police-victory').length, 0);
    }
  );
});

test('territory: multiplayer guest wins for its own rival syndicate', () => {
  withTerritoryState(
    {
      net: { isActive: () => true, localFaction: Faction.RIVAL_1 },
      factionAlive: {
        [Faction.PLAYER]: false,
        [Faction.RIVAL_1]: true,
        [Faction.RIVAL_2]: false,
        [Faction.RIVAL_3]: false,
      },
    },
    ({ events }) => {
      checkVictoryCondition();
      const victories = eventsOf(events, 'match:victory');
      assertEqual(victories.length, 1);
      assertEqual(victories[0].payload.faction, Faction.RIVAL_1);
    }
  );
});
