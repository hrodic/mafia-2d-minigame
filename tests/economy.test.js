// Economy tests: faction upkeep, neighborhood income and the hourly tick.
import { test, assert, assertEqual, assertClose } from './harness.js';
import { Faction, LandmarkType, UnitRank } from '../src/config/enums.js';
import { UPKEEP_SOLDIER, UPKEEP_CAPTAIN, UPKEEP_UNDERBOSS, COST_SOLDIER, POLICE_TUNING, killHeatDecayForGrid } from '../src/config/balance.js';
import { ALL_FACTION_SLOTS } from '../src/config/organizations.js';
import { state } from '../src/core/state.js';
import { on } from '../src/core/events.js';
import { CityMap } from '../src/world/city.js';
import { onUnitRecruited } from '../src/render/recruitFx.js';
import {
  calculateFactionUpkeep,
  recalculateHourlyIncome,
  calculateEconomySummary,
  calculateFactionHeat,
  crewCorruptionPercent,
  turfAdminPercent,
  invalidateEconomySummary,
  processHourlyTick,
} from '../src/sim/economy.js';
import { recruitUnit } from '../src/sim/units.js';

const STATE_KEYS = [
  'activeFactions',
  'factionAlive',
  'treasuries',
  'npcs',
  'world',
  'playerSpawnCaps',
  'factionRecruitmentPrefs',
  'autoRecruitSoldier',
  'autoRecruitCaptain',
  'autoRecruitUnderboss',
  'gameHour',
  'minimapCacheTimer',
  'net',
  'currentGridSize',
  'floatingTexts',
  'spatialBuckets',
  'player',
  'matchUnitCaps',
  'factionKillHeat',
  'policeRaids',
  'weather',
  'matchStats',
];

function withEconomyState(opts, fn) {
  const saved = {};
  for (const key of STATE_KEYS) saved[key] = state[key];

  const map =
    opts.map ||
    new CityMap({ seed: 918273, gridSize: 15, incomeTier: 'HIGH', activeFactions: ALL_FACTION_SLOTS });
  if (opts.prepareMap) opts.prepareMap(map);

  state.world = map;
  state.activeFactions = [...ALL_FACTION_SLOTS];
  state.factionAlive = { ...saved.factionAlive, ...(opts.factionAlive || {}) };
  state.treasuries = { ...saved.treasuries, ...(opts.treasuries || {}) };
  state.npcs = opts.npcs ? opts.npcs.map((unit) => ({ ...unit })) : [];
  state.player = { ...saved.player, x: 0, y: 0, alive: false, ...(opts.player || {}) };
  state.playerSpawnCaps = { ...saved.playerSpawnCaps, ...(opts.playerSpawnCaps || {}) };
  state.matchUnitCaps = opts.matchUnitCaps ? { ...opts.matchUnitCaps } : saved.matchUnitCaps;
  state.factionRecruitmentPrefs = JSON.parse(JSON.stringify(saved.factionRecruitmentPrefs));
  state.autoRecruitSoldier = opts.autoSoldier ?? false;
  state.autoRecruitCaptain = opts.autoCaptain ?? false;
  state.autoRecruitUnderboss = opts.autoUnderboss ?? false;
  state.gameHour = opts.gameHour ?? 12;
  state.minimapCacheTimer = 0;
  state.net = opts.net || null;
  state.currentGridSize = opts.currentGridSize ?? 15;
  state.floatingTexts = [];
  state.spatialBuckets = new Map();
  state.factionKillHeat = { ...saved.factionKillHeat, ...(opts.factionKillHeat || {}) };
  state.policeRaids = { ...saved.policeRaids, ...(opts.policeRaids || {}) };
  // Economy tests are not police tests: park every raid on a long cooldown
  // unless the case explicitly overrides it.
  if (!opts.policeRaids) {
    for (const faction of ALL_FACTION_SLOTS) {
      state.policeRaids[faction] = { cooldown: 999, wasActive: false };
    }
  }
  state.weather = opts.weather || saved.weather;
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

  const events = [];
  const unsubscribers = [
    on('hour:tick', (payload) => events.push({ type: 'hour:tick', payload })),
    on('unit:recruited', onUnitRecruited),
  ];
  try {
    return fn({ map, events });
  } finally {
    for (const unsubscribe of unsubscribers) unsubscribe();
    for (const key of STATE_KEYS) state[key] = saved[key];
  }
}

function withChunk(map, cx, cy, faction, income) {
  const chunk = map.generateChunk(cx, cy);
  chunk.faction = faction;
  if (income !== undefined) chunk.income = income;
  return chunk;
}

function withSafehouseChunk(map, cx, cy, faction, income) {
  const chunk = withChunk(map, cx, cy, faction, income);
  chunk.safehouse = { status: 'active', readyTick: 0 };
  return chunk;
}

function eventsOf(events, type) {
  return events.filter((entry) => entry.type === type);
}

test('economy: crew corruption scales linearly from 0% to 50% of the crew cap', () => {
  assertEqual(crewCorruptionPercent(0, 13), 0);
  assertEqual(crewCorruptionPercent(6.5, 13), 25);
  assertEqual(crewCorruptionPercent(13, 13), 50);
  assertEqual(crewCorruptionPercent(20, 13), 50, 'never above the 50% ceiling');
  assertEqual(crewCorruptionPercent(5, 0), 0, 'no cap means no crew corruption');
});

test('economy: turf administration follows the 55 × ratio^1.6 power curve', () => {
  assertEqual(turfAdminPercent(0, 225), 0);
  assertClose(turfAdminPercent(22.5, 225), 1.38, 0.01, '10% map');
  assertClose(turfAdminPercent(112.5, 225), 18.14, 0.01, '50% map');
  assertClose(turfAdminPercent(168.75, 225), 34.73, 0.02, '75% map');
  assertEqual(turfAdminPercent(225, 225), 55);
  assertEqual(turfAdminPercent(300, 225), 55, 'never above the 55% ceiling');
  assertEqual(turfAdminPercent(10, 0), 0, 'no map means no administration');
});

test('economy: police heat combines turf share and kill heat, clamped to 100', () => {
  assertEqual(calculateFactionHeat(0, 100, 0), 0);
  assertEqual(calculateFactionHeat(10, 100, 5), 15);
  assertEqual(calculateFactionHeat(50, 100, 0), 50);
  assertEqual(calculateFactionHeat(100, 100, 20), 100, 'heat caps at 100');
  assertEqual(calculateFactionHeat(10, 100, 100), 30, 'kill heat caps at +20');
  assertEqual(calculateFactionHeat(10, 0, 5), 5, 'no map leaves only kill heat');
  assertEqual(calculateFactionHeat(10, 100, -20), 0, 'heat never goes negative');
});

test('economy: summary exposes base, kill and total police heat per faction', () => {
  withEconomyState(
    {
      prepareMap: (map) => {
        for (let i = 0; i < 10; i++) {
          withChunk(map, i, 0, i < 3 ? Faction.PLAYER : Faction.NEUTRAL, 0);
        }
      },
      factionKillHeat: { [Faction.PLAYER]: 7 },
    },
    () => {
      const row = calculateEconomySummary().factions[Faction.PLAYER];
      assertEqual(row.baseHeat, 30);
      assertEqual(row.killHeat, 7);
      assertEqual(row.totalHeat, 37);
    }
  );
});

test('economy: landmark attention heat is exposed separately from turf share', () => {
  withEconomyState(
    {
      prepareMap: (map) => {
        for (let i = 0; i < 10; i++) {
          withChunk(map, i, 0, i < 3 ? Faction.PLAYER : Faction.NEUTRAL, 0);
        }
        map.getChunk(0, 0).landmark = LandmarkType.CASINO;
        map.getChunk(1, 0).landmark = LandmarkType.BANK;
      },
    },
    () => {
      const row = calculateEconomySummary().factions[Faction.PLAYER];
      assertEqual(row.baseHeat, 30);
      assertEqual(row.landmarkHeat, 3.5);
      assertEqual(row.totalHeat, 33.5);
    }
  );
});

test('economy: summary cache reuses until invalidated', () => {
  withEconomyState(
    {
      prepareMap: (map) => {
        withChunk(map, 0, 0, Faction.PLAYER, 1000);
      },
      autoSoldier: false,
      autoCaptain: false,
      autoUnderboss: false,
    },
    () => {
      const first = calculateEconomySummary();
      const second = calculateEconomySummary();
      assertEqual(second, first, 'unchanged state returns the cached snapshot');

      state.world.getChunk(0, 0).income = 2000;
      assertEqual(
        calculateEconomySummary(),
        first,
        'the cache is not recomputed without invalidation'
      );
      invalidateEconomySummary();
      const fresh = calculateEconomySummary();
      assert(fresh !== first, 'invalidation forces a new snapshot');
      assertEqual(fresh.factions[Faction.PLAYER].grossIncome, 2000);
    }
  );
});

test('economy: summary reports crew support from current turf', () => {
  withEconomyState(
    {
      prepareMap: (map) => {
        for (let i = 0; i < 10; i++) withChunk(map, i, 0, Faction.PLAYER, 0);
      },
    },
    () => {
      const summary = calculateEconomySummary();
      const row = summary.factions[Faction.PLAYER];
      assertEqual(summary.crewCap, 21);
      assertEqual(row.supportedCrew, 12);
      assertEqual(row.supportedCaps.maxSoldiers, 9);
      assertEqual(row.supportedCaps.maxCaptains, 2);
      assertEqual(row.supportedCaps.maxUnderbosses, 1);
      assertEqual(row.crewCorruptionPercent, 0, 'corruption denominator is the configured cap');
    }
  );
});

test('economy: full map control forces 100 heat despite precincts', () => {
  withEconomyState(
    {
      prepareMap: (map) => {
        for (let i = 0; i < 4; i++) {
          withChunk(map, i, 0, Faction.PLAYER, 0);
        }
        map.getChunk(0, 0).landmark = LandmarkType.PRECINCT;
      },
    },
    () => {
      const row = calculateEconomySummary().factions[Faction.PLAYER];
      assertEqual(row.baseHeat, 100);
      assertEqual(row.totalHeat, 100, 'the whole city is never tolerated');
    }
  );
});

test('economy: the hourly tick cools kill heat and reports it', () => {
  withEconomyState(
    {
      prepareMap: (map) => {
        for (let i = 0; i < 10; i++) {
          withChunk(map, i, 0, i < 3 ? Faction.PLAYER : Faction.NEUTRAL, 0);
        }
      },
      factionKillHeat: { [Faction.PLAYER]: 7 },
    },
    ({ events }) => {
      processHourlyTick();
      assertEqual(state.factionKillHeat[Faction.PLAYER], 7 - POLICE_TUNING.killHeatDecay);
      const ticks = eventsOf(events, 'hour:tick');
      assertEqual(ticks.length, 1);
      assertEqual(ticks[0].payload.heat[Faction.PLAYER], 36.5);
    }
  );
});

test('economy: hourly tick records elapsed time, earned cash and peak turf', () => {
  withEconomyState(
    {
      prepareMap: (map) => {
        for (let i = 0; i < 10; i++) {
          withChunk(map, i, 0, i < 3 ? Faction.PLAYER : Faction.NEUTRAL, 100);
        }
      },
    },
    () => {
      processHourlyTick();
      assertEqual(state.matchStats.ticksElapsed, 1);
      assertEqual(state.matchStats.totalCashEarned[Faction.PLAYER], 300);
      assertEqual(state.matchStats.peakTurf[Faction.PLAYER], 3);
    }
  );
});

test('economy: kill heat decay scales with the map side', () => {
  for (const gridSize of [5, 10, 15, 20, 25]) {
    withEconomyState(
      {
        currentGridSize: gridSize,
        prepareMap: (map) => {
          for (let i = 0; i < 10; i++) {
            withChunk(map, i, 0, i < 3 ? Faction.PLAYER : Faction.NEUTRAL, 0);
          }
        },
        factionKillHeat: { [Faction.PLAYER]: 7 },
      },
      () => {
        processHourlyTick();
        assertClose(
          state.factionKillHeat[Faction.PLAYER],
          7 - killHeatDecayForGrid(gridSize),
          1e-9,
          `${gridSize}x${gridSize} heat decay`
        );
      }
    );
  }
});

test('economy: summary charges upkeep, crew corruption and turf administration', () => {
  withEconomyState(
    {
      matchUnitCaps: { maxSoldiers: 10, maxCaptains: 2, maxUnderbosses: 1 },
      prepareMap: (map) => {
        for (let i = 0; i < 10; i++) withChunk(map, i, 0, Faction.PLAYER, 100);
      },
      npcs: [
        { faction: Faction.PLAYER, rank: UnitRank.BOSS },
        ...Array.from({ length: 13 }, () => ({ faction: Faction.PLAYER, rank: UnitRank.SOLDIER })),
      ],
    },
    () => {
      const summary = calculateEconomySummary();
      const player = summary.factions[Faction.PLAYER];
      assertEqual(summary.crewCap, 13);
      assertEqual(summary.totalTurf, 10);
      assertEqual(player.crewCount, 13, 'the boss is not part of hired crew');
      assertEqual(player.adminTaxPercent, 30);
      assertEqual(player.adminTaxCost, 300);
      assertEqual(player.crewCorruptionPercent, 50);
      assertEqual(player.turfAdminPercent, 55);
      assertEqual(player.grossIncome, 1000);
      assertEqual(player.upkeep, UPKEEP_SOLDIER * 13);
      assertEqual(player.crewCorruptionCost, 350);
      assertEqual(player.turfAdminCost, 193);
      assertEqual(player.effectiveOverheadPercent, 84.25);
      assertEqual(player.overheadCost, 843);
      assertEqual(player.totalExpenses, 1363);
      assertEqual(player.net, -363);

      processHourlyTick();
      assertEqual(state.treasuries[Faction.PLAYER], 5000 - 363);
    }
  );
});

test('economy: upkeep totals sum per rank and ignore bosses/unknown factions', () => {
  withEconomyState(
    {
      npcs: [
        { faction: Faction.PLAYER, rank: UnitRank.SOLDIER },
        { faction: Faction.PLAYER, rank: UnitRank.SOLDIER },
        { faction: Faction.PLAYER, rank: UnitRank.CAPTAIN },
        { faction: Faction.PLAYER, rank: UnitRank.UNDERBOSS },
        { faction: Faction.PLAYER, rank: UnitRank.BOSS },
        { faction: Faction.RIVAL_1, rank: UnitRank.CAPTAIN },
        { faction: 'UNKNOWN', rank: UnitRank.SOLDIER },
      ],
    },
    () => {
      const totals = calculateFactionUpkeep();
      assertEqual(
        totals[Faction.PLAYER],
        UPKEEP_SOLDIER * 2 + UPKEEP_CAPTAIN + UPKEEP_UNDERBOSS
      );
      assertEqual(totals[Faction.RIVAL_1], UPKEEP_CAPTAIN);
      assertEqual(totals[Faction.RIVAL_2], 0);
      assertEqual(totals[Faction.RIVAL_3], 0);
    }
  );
});

test('economy: hourly income sums owned neighborhoods only', () => {
  withEconomyState(
    {
      prepareMap: (map) => {
        withChunk(map, 0, 0, Faction.PLAYER, 1000);
        withChunk(map, 1, 0, Faction.PLAYER, 250);
        withChunk(map, 2, 0, Faction.RIVAL_1, 500);
        withChunk(map, 3, 0, Faction.NEUTRAL, 999);
      },
    },
    () => {
      const totals = recalculateHourlyIncome();
      assertEqual(totals[Faction.PLAYER], 1250);
      assertEqual(totals[Faction.RIVAL_1], 500);
      assertEqual(totals[Faction.RIVAL_2], 0);
      assertEqual(totals[Faction.RIVAL_3], 0);
    }
  );
});

test('economy: landmark multipliers feed hourly income', () => {
  withEconomyState(
    {
      prepareMap: (map) => {
        const casino = withChunk(map, 0, 0, Faction.PLAYER);
        casino.baseIncome = 1000;
        casino.setLandmark(LandmarkType.CASINO);
        const bank = withChunk(map, 1, 0, Faction.PLAYER);
        bank.baseIncome = 1000;
        bank.setLandmark(LandmarkType.BANK);
        withChunk(map, 2, 0, Faction.PLAYER, 500);
      },
    },
    () => {
      const totals = recalculateHourlyIncome();
      assertEqual(totals[Faction.PLAYER], 4000 + 2000 + 500);
    }
  );
});

test('economy: the hourly tick advances the clock and pays net income', () => {
  withEconomyState(
    {
      matchUnitCaps: { maxSoldiers: 10, maxCaptains: 2, maxUnderbosses: 1 },
      prepareMap: (map) => {
        withChunk(map, 0, 0, Faction.PLAYER, 1000);
        withSafehouseChunk(map, 14, 0, Faction.RIVAL_1, 500);
      },
      treasuries: {
        [Faction.PLAYER]: 400,
        [Faction.RIVAL_1]: 400,
        [Faction.RIVAL_2]: 0,
        [Faction.RIVAL_3]: 0,
      },
      npcs: [
        { faction: Faction.PLAYER, rank: UnitRank.SOLDIER },
        { faction: Faction.RIVAL_1, rank: UnitRank.CAPTAIN },
      ],
    },
    ({ events }) => {
      const before = calculateEconomySummary().factions;
      processHourlyTick();
      assertEqual(state.gameHour, 13);
      assertEqual(state.treasuries[Faction.PLAYER], 400 + before[Faction.PLAYER].net);
      // Rival AI also auto-recruits a $400 soldier after the payout.
      assertEqual(
        state.treasuries[Faction.RIVAL_1],
        400 + before[Faction.RIVAL_1].net - COST_SOLDIER
      );
      assertEqual(state.treasuries[Faction.RIVAL_2], 0);
      assertEqual(state.minimapCacheTimer, 1.0);

      const ticks = eventsOf(events, 'hour:tick');
      assertEqual(ticks.length, 1);
      assertEqual(ticks[0].payload.hour, 13);
      assertEqual(ticks[0].payload.grossIncome[Faction.PLAYER], 1000);
      assertEqual(ticks[0].payload.adminTax[Faction.PLAYER].percent, 30);
      assertEqual(ticks[0].payload.adminTax[Faction.PLAYER].cost, 300);
      assertEqual(ticks[0].payload.upkeep[Faction.PLAYER], UPKEEP_SOLDIER);
      assertEqual(ticks[0].payload.upkeep[Faction.RIVAL_1], UPKEEP_CAPTAIN);
      assertEqual(ticks[0].payload.crewCorruption[Faction.PLAYER].percent, 50 / 13);
      assertClose(ticks[0].payload.turfAdmin[Faction.PLAYER].percent, 18.14, 0.01);
      assertEqual(
        ticks[0].payload.effectiveOverhead[Faction.PLAYER].percent,
        before[Faction.PLAYER].effectiveOverheadPercent
      );
      assertEqual(
        ticks[0].payload.effectiveOverhead[Faction.PLAYER].cost,
        before[Faction.PLAYER].overheadCost
      );
      assertEqual(ticks[0].payload.totalExpenses[Faction.PLAYER], before[Faction.PLAYER].totalExpenses);
      assertEqual(ticks[0].payload.net[Faction.PLAYER], before[Faction.PLAYER].net);
      assertEqual(ticks[0].payload.treasuries[Faction.PLAYER], 400 + before[Faction.PLAYER].net);
    }
  );
});

test('economy: the clock wraps from 23:00 to 00:00', () => {
  withEconomyState({ gameHour: 23 }, () => {
    processHourlyTick();
    assertEqual(state.gameHour, 0);
  });
});

test('economy: dead factions are skipped by payment and recruitment', () => {
  withEconomyState(
    {
      prepareMap: (map) => {
        withChunk(map, 0, 0, Faction.PLAYER, 1000);
        withChunk(map, 1, 0, Faction.RIVAL_2, 300);
      },
      factionAlive: { [Faction.RIVAL_2]: false },
      treasuries: { [Faction.RIVAL_2]: 100 },
      autoSoldier: false,
    },
    () => {
      const before = calculateEconomySummary().factions[Faction.PLAYER];
      processHourlyTick();
      assertEqual(state.treasuries[Faction.PLAYER], 5000 + before.net);
      assertEqual(state.treasuries[Faction.RIVAL_2], 100);
      assertEqual(state.npcs.filter((u) => u.faction === Faction.RIVAL_2).length, 0);
    }
  );
});

test('economy: auto-recruit hires with tick income until funds run out', () => {
  withEconomyState(
    {
      prepareMap: (map) => {
        withSafehouseChunk(map, 0, 0, Faction.PLAYER, 1000);
      },
      treasuries: { [Faction.PLAYER]: 1000 },
      autoSoldier: true,
    },
    ({ events }) => {
      const before = calculateEconomySummary().factions[Faction.PLAYER];
      processHourlyTick();
      assertEqual(state.npcs.length, 3);
      assertEqual(state.npcs[0].rank, UnitRank.SOLDIER);
      assertEqual(state.treasuries[Faction.PLAYER], 1000 + before.net - COST_SOLDIER * 3);
      assertEqual(state.floatingTexts.length, 3);
      assertEqual(eventsOf(events, 'hour:tick').length, 1);
    }
  );
});

test('economy: recruitment budget is sub-linear in owned turf, with a floor of four', () => {
  withEconomyState(
    {
      matchUnitCaps: { maxSoldiers: 20, maxCaptains: 4, maxUnderbosses: 2 },
      prepareMap: (map) => {
        for (let i = 0; i < 6; i++) {
          if (i === 0) withSafehouseChunk(map, i, 0, Faction.PLAYER, 0);
          else withChunk(map, i, 0, Faction.PLAYER, 0);
        }
      },
      treasuries: { [Faction.PLAYER]: 100000 },
      autoSoldier: true,
      autoCaptain: true,
      autoUnderboss: true,
    },
    () => {
      processHourlyTick();
      assertEqual(state.npcs.length, 4, 'six blocks round down to the four-unit floor');
      const ranks = state.npcs.map((unit) => unit.rank);
      assertEqual(ranks.filter((rank) => rank === UnitRank.UNDERBOSS).length, 1);
      assertEqual(ranks.filter((rank) => rank === UnitRank.CAPTAIN).length, 1);
      assertEqual(ranks.filter((rank) => rank === UnitRank.SOLDIER).length, 2);
    }
  );

  withEconomyState(
    {
      matchUnitCaps: { maxSoldiers: 20, maxCaptains: 4, maxUnderbosses: 2 },
      prepareMap: (map) => withSafehouseChunk(map, 0, 0, Faction.PLAYER, 0),
      treasuries: { [Faction.PLAYER]: 100000 },
      autoSoldier: true,
      autoCaptain: true,
      autoUnderboss: true,
    },
    () => {
      processHourlyTick();
      assertEqual(state.npcs.length, 4, 'the four-unit floor applies on a single block');
    }
  );
});

test('economy: recruitment budget uses sqrt(owned) × 1.65, capped at 36', () => {
  withEconomyState(
    {
      matchUnitCaps: { maxSoldiers: 40, maxCaptains: 8, maxUnderbosses: 4 },
      prepareMap: (map) => {
        for (let i = 0; i < 40; i++) withSafehouseChunk(map, i, 0, Faction.PLAYER, 0);
      },
      treasuries: { [Faction.PLAYER]: 100000 },
      autoSoldier: true,
      autoCaptain: true,
      autoUnderboss: true,
    },
    () => {
      processHourlyTick();
      assertEqual(state.npcs.length, 10, 'forty owned blocks allow ten recruits');
      const spawnChunks = new Set(
        state.npcs.map((unit) => {
          const tile = state.world.worldToTile(unit.x, unit.y);
          return `${tile.cx},${tile.cy}`;
        })
      );
      assertEqual(spawnChunks.size, 10, 'round-robin should spread ten recruits across ten candidates');
    }
  );
});

test('economy: disabled auto-recruit leaves the crew untouched', () => {
  withEconomyState(
    {
      prepareMap: (map) => {
        withChunk(map, 0, 0, Faction.PLAYER, 1000);
      },
      treasuries: { [Faction.PLAYER]: 5000 },
      autoSoldier: false,
      autoCaptain: false,
      autoUnderboss: false,
    },
    () => {
      const before = calculateEconomySummary().factions[Faction.PLAYER];
      processHourlyTick();
      assertEqual(state.npcs.length, 0);
      assertEqual(state.treasuries[Faction.PLAYER], 5000 + before.net);
    }
  );
});

test('economy: a faction with no turf earns nothing but still pays upkeep', () => {
  withEconomyState(
    {
      treasuries: { [Faction.PLAYER]: 500 },
      npcs: [{ faction: Faction.PLAYER, rank: UnitRank.UNDERBOSS }],
    },
    () => {
      processHourlyTick();
      assertEqual(state.treasuries[Faction.PLAYER], 500 - UPKEEP_UNDERBOSS);
    }
  );
});

test('economy: upkeep can exceed shrinking income and push cash negative', () => {
  withEconomyState(
    {
      prepareMap: (map) => withChunk(map, 0, 0, Faction.PLAYER, 100),
      treasuries: { [Faction.PLAYER]: 0 },
      npcs: [{ faction: Faction.PLAYER, rank: UnitRank.UNDERBOSS }],
    },
    () => {
      const before = calculateEconomySummary().factions[Faction.PLAYER];
      processHourlyTick();
      assertEqual(state.treasuries[Faction.PLAYER], 0 + before.net);
      assert(state.treasuries[Faction.PLAYER] < 0, 'income below upkeep should push cash negative');
    }
  );
});

test('economy: negative cash is allowed and blocks purchases until positive', () => {
  withEconomyState(
    {
      treasuries: { [Faction.PLAYER]: 100 },
      npcs: [{ faction: Faction.PLAYER, rank: UnitRank.UNDERBOSS }],
    },
    () => {
      processHourlyTick();
      assertEqual(state.treasuries[Faction.PLAYER], 100 - UPKEEP_UNDERBOSS);
      assert(state.treasuries[Faction.PLAYER] < 0, 'upkeep should be able to push cash negative');
      assertEqual(recruitUnit(Faction.PLAYER, UnitRank.SOLDIER), false);
      assertEqual(state.treasuries[Faction.PLAYER], 100 - UPKEEP_UNDERBOSS, 'failed purchase must not change cash');
    }
  );
});
