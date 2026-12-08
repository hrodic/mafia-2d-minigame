// HUD tests: top-bar values, armor/sprint states, standings and recruit labels.
import { test, assert, assertEqual } from './harness.js';
import { Faction, UnitRank } from '../src/config/enums.js';
import { BOSS_MAX_HP } from '../src/config/balance.js';
import { state } from '../src/core/state.js';
import {
  updateHUD,
  syncRecruitButtonLabels,
  toggleCrewPanel,
  toggleFactionBoard,
  togglePoliceAlertDetails,
  toggleSpectateFollow,
  toggleEventFeed,
  pushEventFeed,
  EVENT_FEED_CAP,
  setRecruitCapMin,
  setRecruitCapMax,
} from '../src/ui/hud.js';

const KEYS = [
  'world',
  'player',
  'npcs',
  'eventFeed',
  'treasuries',
  'factionAlive',
  'factionKills',
  'factionDeaths',
  'factionKillHeat',
  'activeFactions',
  'gameHour',
  'tickTimer',
  'tickDuration',
  'autoRecruitSoldier',
  'autoRecruitCaptain',
  'autoRecruitUnderboss',
  'playerSpawnCaps',
  'matchUnitCaps',
  'net',
  'weather',
  'isSpectating',
  'spectatorMode',
  'spectateFollowFaction',
  'simSpeedMultiplier',
];

function makeWorld() {
  const chunks = new Map();
  chunks.set('0,0', { cx: 0, cy: 0, faction: Faction.PLAYER, income: 1000 });
  chunks.set('1,0', { cx: 1, cy: 0, faction: Faction.RIVAL_1, income: 500 });
  return { chunks };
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
    hp: 200,
    maxHp: BOSS_MAX_HP,
    armor: 0,
    maxArmor: 600,
    alive: true,
    sprintCooldown: 0,
    sprintTimer: 0,
    isSprinting: false,
    ...overrides,
  };
}

function withHudState(opts, fn) {
  const saved = {};
  for (const key of KEYS) saved[key] = state[key];

  state.world = opts.world || makeWorld();
  state.player = opts.player || makePlayer();
  state.npcs = opts.npcs || [];
  state.eventFeed = opts.eventFeed ? [...opts.eventFeed] : [];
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
  state.activeFactions = [Faction.PLAYER, Faction.RIVAL_1, Faction.RIVAL_2, Faction.RIVAL_3];
  state.gameHour = opts.gameHour ?? 5;
  state.tickTimer = opts.tickTimer ?? 5;
  state.tickDuration = opts.tickDuration ?? 10;
  state.autoRecruitSoldier = true;
  state.autoRecruitCaptain = true;
  state.autoRecruitUnderboss = true;
  state.playerSpawnCaps = { ...saved.playerSpawnCaps, ...(opts.playerSpawnCaps || {}) };
  state.matchUnitCaps = opts.matchUnitCaps ? { ...opts.matchUnitCaps } : null;
  state.net = null;
  state.weather = opts.weather || { raining: false };
  state.isSpectating = Boolean(opts.isSpectating);
  state.spectatorMode = Boolean(opts.spectatorMode);
  state.spectateFollowFaction = opts.spectateFollowFaction ?? null;
  state.simSpeedMultiplier = opts.simSpeedMultiplier ?? 1;

  try {
    return fn();
  } finally {
    for (const key of KEYS) state[key] = saved[key];
  }
}

test('hud: updateHUD writes HP, armor, cash, clock and territory stats', () => {
  withHudState(
    {
      player: makePlayer({ hp: 200, armor: 100 }),
      treasuries: { [Faction.PLAYER]: 1234 },
      npcs: [
        { faction: Faction.PLAYER, rank: UnitRank.SOLDIER },
        { faction: Faction.RIVAL_1, rank: UnitRank.CAPTAIN },
      ],
    },
    () => {
      updateHUD();
      assertEqual(document.getElementById('hp-text').textContent, '200/800');
      assertEqual(document.getElementById('hp-bar-fill').style.transform, 'scaleX(0.25)');
      assertEqual(document.getElementById('hp-bar-fill').style.width, '');
      assertEqual(document.getElementById('armor-text').textContent, '100');
      assert(!document.getElementById('armor-hud-box').classList.contains('hidden'));
      assertEqual(document.getElementById('armor-bar-fill').style.transform, 'scaleX(0.166667)');
      assertEqual(document.getElementById('cash-text').textContent, '$1,234');
      assertEqual(document.getElementById('hour-text').textContent, '05:00');
      assertEqual(document.getElementById('tick-bar-fill').style.transform, 'scaleX(0.5)');
      assertEqual(document.getElementById('tick-bar-fill').style.width, '');
      const stats = document.getElementById('stats-badge').textContent;
      assert(stats.includes('Turf: 1/2'), stats);
      assert(stats.includes('Crew: 1/6 (cap 21)'), stats);
      assert(stats.includes('Heat: 50%'), stats);
      assertEqual(document.getElementById('mgmt-total-cash').textContent, '$1,234');
      assertEqual(document.getElementById('mgmt-income-turf').textContent, '1 turf');
      assertEqual(document.getElementById('mgmt-crew-support').textContent, '6 crew');
      assertEqual(document.getElementById('mgmt-total-gross').textContent, '+$1,000/hr');
      assertEqual(document.getElementById('mgmt-total-net').textContent, '+$519/hr');
      assertEqual(document.getElementById('mgmt-expenses-crew').textContent, '1/6 crew');
      assertEqual(document.getElementById('mgmt-total-upkeep').textContent, '-$40/hr');
      assertEqual(document.getElementById('mgmt-admin-tax').textContent, '-$300 (30%)');
      assertEqual(document.getElementById('mgmt-crew-corruption').textContent, '-$17 (2.4%)');
      assertEqual(document.getElementById('mgmt-turf-admin').textContent, '-$124 (18.1%)');
      assertEqual(document.getElementById('mgmt-effective-overhead').textContent, '-$441 (44.1%)');
      assertEqual(document.getElementById('mgmt-total-expenses').textContent, '-$481/hr');
      const board = document.getElementById('faction-board').textContent;
      assert(board.includes('American Mafia'), board);
      assert(board.includes('(You)'), board);
      assert(board.includes('Russian Bratva'), board);
    }
  );
});

test('hud: heat display floors so it matches raid thresholds', () => {
  withHudState({ factionKillHeat: { [Faction.PLAYER]: 0.9 } }, () => {
    updateHUD();
    const stats = document.getElementById('stats-badge').textContent;
    assert(stats.includes('Heat: 50%'), stats);
    assert(!stats.includes('Heat: 51%'), stats);
  });
});

test('hud: hour telemetry shows sun/moon and rain icons', () => {
  withHudState({ gameHour: 12, weather: { raining: false } }, () => {
    updateHUD();
    assertEqual(document.getElementById('hour-icon').textContent, '☀️');
    assert(document.getElementById('rain-icon').classList.contains('hidden'));
  });
  withHudState({ gameHour: 23, weather: { raining: true } }, () => {
    updateHUD();
    assertEqual(document.getElementById('hour-icon').textContent, '🌙');
    assert(!document.getElementById('rain-icon').classList.contains('hidden'));
  });
});

test('hud: leaderboard exposes turf, kills and deaths with clear labels', () => {
  withHudState(
    {
      factionKills: { [Faction.PLAYER]: 4, [Faction.RIVAL_1]: 2 },
      factionDeaths: { [Faction.PLAYER]: 1, [Faction.RIVAL_1]: 3 },
      factionKillHeat: { [Faction.PLAYER]: 12 },
      npcs: [{ faction: Faction.PLAYER, rank: UnitRank.SOLDIER }],
    },
    () => {
      updateHUD();
      const board = document.getElementById('faction-board').textContent;
      assert(board.includes('Faction Leaderboard'), board);
      assert(board.includes('Turf'), board);
      assert(board.includes('Kills'), board);
      assert(board.includes('Deaths'), board);
      assert(board.includes('Heat'), board);
      assert(board.includes('62%'), board);
      assert(!board.includes('Crew'), 'leaderboard should not expose crew counts');
      assert(board.includes('4'), board);
      assert(board.includes('3'), board);
    }
  );
});

test('hud: leaderboard escapes peer aliases instead of parsing HTML', () => {
  withHudState({}, () => {
    state.net = {
      isActive: () => true,
      getAliasForFaction: (f) => (f === Faction.PLAYER ? '<img src=x>' : null),
    };
    updateHUD();
    const board = document.getElementById('faction-board');
    assertEqual(board.querySelector('img'), null);
    assert(board.textContent.includes('<img src=x>'), board.textContent);
  });
});

test('hud: faction leaderboard collapses to its header and restores', () => {
  withHudState({}, () => {
    updateHUD();
    const body = document.getElementById('faction-board-body');
    const button = document.getElementById('btn-faction-collapse');
    toggleFactionBoard(true);
    assert(body.classList.contains('hidden'));
    assertEqual(button.getAttribute('aria-expanded'), 'false');
    assertEqual(button.textContent, '▾');
    toggleFactionBoard(false);
    assert(!body.classList.contains('hidden'));
    assertEqual(button.getAttribute('aria-expanded'), 'true');
    assertEqual(button.textContent, '▴');
  });
});

test('hud: leaderboard rows expose faction follow targets and highlight the lock', () => {
  withHudState(
    { isSpectating: true, spectateFollowFaction: Faction.RIVAL_2 },
    () => {
      updateHUD();
      const body = document.getElementById('faction-board-body');
      const rows = body.querySelectorAll('[data-faction]');
      assertEqual(rows.length, 4);
      const followed = body.querySelector('[data-faction="RIVAL_2"]');
      assert(followed, 'followed row must exist');
      assert(followed.classList.contains('is-followed'));
      assertEqual(followed.getAttribute('data-followed'), 'true');
      assertEqual(followed.getAttribute('aria-pressed'), 'true');
      assert(followed.textContent.includes('🎥'), followed.textContent);
      const other = body.querySelector('[data-faction="RIVAL_1"]');
      assert(!other.classList.contains('is-followed'));
      assertEqual(other.getAttribute('data-followed'), 'false');
    }
  );
});

test('hud: leaderboard follow toggles only while spectating', () => {
  withHudState({ isSpectating: false }, () => {
    assertEqual(toggleSpectateFollow(Faction.RIVAL_1), undefined);
    assertEqual(state.spectateFollowFaction, null);
  });
  withHudState({ isSpectating: true }, () => {
    assertEqual(toggleSpectateFollow(Faction.RIVAL_1), Faction.RIVAL_1);
    assertEqual(state.spectateFollowFaction, Faction.RIVAL_1);
    assertEqual(toggleSpectateFollow(Faction.RIVAL_2), Faction.RIVAL_2);
    assertEqual(state.spectateFollowFaction, Faction.RIVAL_2);
    assertEqual(toggleSpectateFollow(Faction.RIVAL_2), null);
    assertEqual(state.spectateFollowFaction, null);
  });
});

test('hud: police tracker stays visible with living police and hides when none remain', () => {
  withHudState(
    {
      npcs: [
        { faction: Faction.POLICE, rank: UnitRank.COP, hp: 60, policeTarget: Faction.RIVAL_1 },
        { faction: Faction.POLICE, rank: UnitRank.SPECIAL_FORCE, hp: 120, policeTarget: Faction.RIVAL_1 },
        { faction: Faction.RIVAL_1, rank: UnitRank.SOLDIER, hp: 50 },
      ],
      factionKills: { [Faction.POLICE]: 3 },
    },
    () => {
      const alert = document.getElementById('police-alert');
      alert.classList.remove('is-pulsing');
      updateHUD();
      assert(!alert.classList.contains('hidden'));
      assertEqual(document.getElementById('police-alert-cops').textContent, '1');
      assertEqual(document.getElementById('police-alert-special').textContent, '1');
      assertEqual(document.getElementById('police-alert-kills').textContent, '3');
      assert(
        document.getElementById('police-alert-targets').textContent.includes('Russian Bratva'),
        document.getElementById('police-alert-targets').textContent
      );

      state.npcs = [];
      updateHUD();
      assert(alert.classList.contains('hidden'));
      assert(!alert.classList.contains('is-pulsing'));
    }
  );
});

test('hud: police tracker collapse state survives HUD refreshes', () => {
  withHudState(
    { npcs: [{ faction: Faction.POLICE, rank: UnitRank.COP, hp: 60 }] },
    () => {
      updateHUD();
      togglePoliceAlertDetails(true);
      updateHUD();
      const details = document.getElementById('police-alert-details');
      const button = document.getElementById('btn-police-alert-toggle');
      assert(!details.classList.contains('hidden'));
      assertEqual(button.getAttribute('aria-expanded'), 'true');

      togglePoliceAlertDetails(false);
      updateHUD();
      assert(details.classList.contains('hidden'));
      assertEqual(button.getAttribute('aria-expanded'), 'false');
    }
  );
});

test('hud: live feed caps at 100 entries and renders newest first', () => {
  withHudState({ eventFeed: [] }, () => {
    for (let i = 0; i < 105; i++) {
      pushEventFeed({ kind: 'info', text: `event ${i}`, x: i, y: i });
    }
    assertEqual(state.eventFeed.length, EVENT_FEED_CAP);
    assertEqual(EVENT_FEED_CAP, 100);
    assertEqual(state.eventFeed[0].text, 'event 104');
    updateHUD();
    const rows = document.querySelectorAll('#event-feed-list .event-feed-row');
    assertEqual(rows.length, EVENT_FEED_CAP);
    assertEqual(document.getElementById('event-feed-count').textContent, '100');
    assert(rows[0].textContent.includes('event 104'), rows[0].textContent);
    assert(rows[0].classList.contains('is-pan'));
    assertEqual(rows[0].getAttribute('data-feed-x'), '104');
  });
});

test('hud: live feed collapses and expands from its header', () => {
  withHudState({ eventFeed: [] }, () => {
    pushEventFeed({ kind: 'landmark', text: 'Casino captured', icon: '♠', color: '#ff00ff' });
    updateHUD();
    assertEqual(toggleEventFeed(true), true);
    assert(document.getElementById('event-feed').classList.contains('is-collapsed'));
    assert(document.getElementById('event-feed-list').classList.contains('hidden'));
    assertEqual(
      document.getElementById('btn-event-feed-toggle').getAttribute('aria-expanded'),
      'false'
    );
    updateHUD();
    assert(document.getElementById('event-feed-list').classList.contains('hidden'));

    assertEqual(toggleEventFeed(false), false);
    assert(!document.getElementById('event-feed-list').classList.contains('hidden'));
    assertEqual(
      document.getElementById('btn-event-feed-toggle').getAttribute('aria-expanded'),
      'true'
    );
  });
});

test('hud: live feed icons use the entry symbol and faction colour', () => {
  withHudState({ eventFeed: [] }, () => {
    pushEventFeed({
      kind: 'landmark',
      text: 'Casino captured',
      icon: '♠',
      color: '#ff66ff',
    });
    updateHUD();
    const icon = document.querySelector('#event-feed-list .event-feed-icon');
    assertEqual(icon.textContent, '♠');
    assert(icon.getAttribute('style').includes('color'), icon.getAttribute('style'));
  });
});

test('hud: top bar follows the spectated faction boss and treasury', () => {
  const rivalBoss = {
    id: 71,
    faction: Faction.RIVAL_2,
    rank: UnitRank.BOSS,
    control: 'ai',
    x: 0,
    y: 0,
    hp: 500,
    maxHp: BOSS_MAX_HP,
    armor: 75,
    maxArmor: 600,
    alive: true,
    sprintCooldown: 0,
    sprintTimer: 0,
    isSprinting: false,
  };
  withHudState(
    {
      isSpectating: true,
      spectateFollowFaction: Faction.RIVAL_2,
      npcs: [rivalBoss],
      treasuries: { [Faction.RIVAL_2]: 4321 },
    },
    () => {
      updateHUD();
      assertEqual(document.getElementById('hp-text').textContent, '500/800');
      assertEqual(document.getElementById('armor-text').textContent, '75');
      assertEqual(document.getElementById('cash-text').textContent, '$4,321');
    }
  );
});

test('hud: expenses split upkeep, crew corruption and turf administration', () => {
  const chunks = new Map();
  for (let i = 0; i < 10; i++) {
    chunks.set(`p${i}`, { faction: Faction.PLAYER, income: 100 });
  }
  withHudState(
    {
      world: { chunks },
      npcs: Array.from({ length: 24 }, () => ({
        faction: Faction.PLAYER,
        rank: UnitRank.SOLDIER,
      })),
      treasuries: { [Faction.PLAYER]: 5000 },
    },
    () => {
      updateHUD();
      assertEqual(document.getElementById('mgmt-total-cash').textContent, '$5,000');
      assertEqual(document.getElementById('mgmt-income-turf').textContent, '10 turf');
      assertEqual(document.getElementById('mgmt-expenses-crew').textContent, '24/12 crew');
      assertEqual(document.getElementById('mgmt-total-gross').textContent, '+$1,000/hr');
      assertEqual(document.getElementById('mgmt-total-upkeep').textContent, '-$960/hr');
      assertEqual(document.getElementById('mgmt-admin-tax').textContent, '-$300 (30%)');
      assertEqual(document.getElementById('mgmt-crew-corruption').textContent, '-$350 (50%)');
      assertEqual(document.getElementById('mgmt-turf-admin').textContent, '-$193 (55%)');
      assertEqual(document.getElementById('mgmt-effective-overhead').textContent, '-$843 (84.3%)');
      assertEqual(document.getElementById('mgmt-total-expenses').textContent, '-$1,803/hr');
      assertEqual(document.getElementById('mgmt-total-net').textContent, '-$803/hr');
    }
  );
});

test('hud: safehouse panel shows cap, upkeep and build availability', () => {
  withHudState({ treasuries: { [Faction.PLAYER]: 5000 } }, () => {
    state.world.getChunk = (cx, cy) => state.world.chunks.get(`${cx},${cy}`) || null;
    state.world.worldToTile = () => ({ cx: 0, cy: 0 });
    const chunk = state.world.getChunk(0, 0);
    chunk.safehouse = { status: 'active', readyTick: 0 };
    updateHUD();
    assertEqual(document.getElementById('mgmt-safehouse-count').textContent, '1/1');
    assertEqual(document.getElementById('mgmt-safehouse-upkeep').textContent, '-$150/hr (1)');
    assertEqual(
      document.getElementById('btn-build-safehouse').textContent,
      'Build Safehouse · $2,000'
    );
    assertEqual(document.getElementById('btn-build-safehouse').disabled, true);
    assert(
      document.getElementById('mgmt-safehouse-status').textContent.includes('already has a Safehouse'),
      document.getElementById('mgmt-safehouse-status').textContent
    );

    chunk.safehouse = null;
    state.economySummaryDirty = true;
    updateHUD();
    assertEqual(document.getElementById('mgmt-safehouse-count').textContent, '0/1');
    assertEqual(document.getElementById('mgmt-safehouse-upkeep').textContent, '$0/hr');
    assertEqual(document.getElementById('btn-build-safehouse').disabled, false);
    assertEqual(
      document.getElementById('mgmt-safehouse-status').textContent,
      'Recruitment halted — no active Safehouse. Boss is ready to build here.'
    );
    assert(
      document.getElementById('mgmt-safehouse-status').classList.contains('is-warning'),
      'missing no-safehouse warning class'
    );
  });
});

test('hud: negative cash is formatted and marked', () => {
  withHudState({ treasuries: { [Faction.PLAYER]: -450 } }, () => {
    updateHUD();
    assertEqual(document.getElementById('cash-text').textContent, '-$450');
    assert(document.getElementById('cash-text').classList.contains('is-negative'));
  });
});

test('hud: armor hides when depleted and sprint states are labelled', () => {
  withHudState({ player: makePlayer({ armor: 0, sprintCooldown: 2 }) }, () => {
    updateHUD();
    assert(document.getElementById('armor-hud-box').classList.contains('hidden'));
    assertEqual(document.getElementById('sprint-text').textContent, '2.0s');
    assertEqual(document.getElementById('sprint-bar-fill').style.transform, 'scaleX(0.666667)');
    assertEqual(document.getElementById('sprint-bar-fill').style.width, '');
  });
  withHudState({ player: makePlayer({ isSprinting: true, sprintTimer: 1 }) }, () => {
    updateHUD();
    assertEqual(document.getElementById('sprint-text').textContent, 'RUN');
  });
  withHudState({}, () => {
    updateHUD();
    assertEqual(document.getElementById('sprint-text').textContent, 'RDY');
    assertEqual(document.getElementById('sprint-bar-fill').style.transform, 'scaleX(1)');
  });
});

test('hud: a dead local boss shows zero HP and no armor', () => {
  withHudState({ player: makePlayer({ alive: false, hp: 0, armor: 100 }) }, () => {
    updateHUD();
    assertEqual(document.getElementById('hp-text').textContent, '0/800');
    assert(document.getElementById('armor-hud-box').classList.contains('hidden'));
  });
});

test('hud: rank headers show living crew counts', () => {
  withHudState(
    {
      npcs: [
        { faction: Faction.PLAYER, rank: UnitRank.SOLDIER },
        { faction: Faction.PLAYER, rank: UnitRank.SOLDIER },
        { faction: Faction.PLAYER, rank: UnitRank.SOLDIER },
        { faction: Faction.PLAYER, rank: UnitRank.CAPTAIN },
        { faction: Faction.RIVAL_1, rank: UnitRank.SOLDIER },
      ],
    },
    () => {
      updateHUD();
      assertEqual(document.getElementById('mgmt-alive-soldier').textContent, '(3 alive)');
      assertEqual(document.getElementById('mgmt-alive-captain').textContent, '(1 alive)');
      assertEqual(document.getElementById('mgmt-alive-underboss').textContent, '(0 alive)');
    }
  );
});

test('hud: recruit labels reflect toggles and caps', () => {
  withHudState(
    {
      world: { chunks: { size: 225 } },
      playerSpawnCaps: {
        [UnitRank.SOLDIER]: 11,
        [UnitRank.CAPTAIN]: 2,
        [UnitRank.UNDERBOSS]: 1,
      },
    },
    () => {
      syncRecruitButtonLabels();
      const soldier = document.getElementById('btn-toggle-soldier');
      assertEqual(soldier.getAttribute('aria-checked'), 'true');
      assert(soldier.classList.contains('is-on'));
      assertEqual(document.getElementById('mgmt-rank-soldier').textContent, 'Soldato');
      assertEqual(document.getElementById('mgmt-auto-soldier').textContent, 'ON');
      assertEqual(document.getElementById('cap-soldier-label').textContent, '11/112');
      assertEqual(document.getElementById('cap-captain-label').textContent, '2/19');
      assertEqual(document.getElementById('cap-underboss-label').textContent, '1/10');

      state.autoRecruitSoldier = false;
      syncRecruitButtonLabels();
      assertEqual(soldier.getAttribute('aria-checked'), 'false');
      assert(!soldier.classList.contains('is-on'));
      assertEqual(document.getElementById('mgmt-auto-soldier').textContent, 'OFF');
    }
  );
});

test('hud: recruit cap controls disable at limits and when unaffordable', () => {
  withHudState(
    {
      world: { chunks: { size: 225 } },
      playerSpawnCaps: {
        [UnitRank.SOLDIER]: 192,
        [UnitRank.CAPTAIN]: 2,
        [UnitRank.UNDERBOSS]: 1,
      },
      treasuries: { [Faction.PLAYER]: 1000 },
    },
    () => {
      syncRecruitButtonLabels();
      assertEqual(document.getElementById('btn-cap-soldier-inc').disabled, true);
      assertEqual(document.getElementById('btn-cap-soldier-max').disabled, true);
      assertEqual(document.getElementById('btn-cap-soldier-dec').disabled, false);
      assertEqual(document.getElementById('btn-cap-soldier-min').disabled, false);
      assertEqual(document.getElementById('btn-cap-captain-inc').disabled, false);
      assertEqual(document.getElementById('btn-cap-captain-max').disabled, false);
      assertEqual(document.getElementById('btn-cap-underboss-inc').disabled, false);
      assertEqual(document.getElementById('btn-cap-underboss-max').disabled, false);
      assertEqual(document.getElementById('btn-cap-underboss-dec').disabled, true);
      assertEqual(document.getElementById('btn-cap-underboss-min').disabled, true);
    }
  );

  withHudState(
    {
      world: { chunks: { size: 225 } },
      playerSpawnCaps: {
        [UnitRank.SOLDIER]: 11,
        [UnitRank.CAPTAIN]: 2,
        [UnitRank.UNDERBOSS]: 1,
      },
      treasuries: { [Faction.PLAYER]: 10000 },
    },
    () => {
      syncRecruitButtonLabels();
      assertEqual(document.getElementById('btn-cap-soldier-inc').disabled, false);
      assertEqual(document.getElementById('btn-cap-captain-inc').disabled, false);
      assertEqual(document.getElementById('btn-cap-underboss-inc').disabled, false);
      assertEqual(document.getElementById('btn-cap-captain-dec').disabled, false);
      assertEqual(document.getElementById('btn-cap-captain-min').disabled, false);
      assertEqual(document.getElementById('btn-cap-underboss-dec').disabled, true);
    }
  );
});

test('hud: cap controls ignore cash because they set target states', () => {
  withHudState(
    {
      world: { chunks: { size: 225 } },
      playerSpawnCaps: {
        [UnitRank.SOLDIER]: 11,
        [UnitRank.CAPTAIN]: 2,
        [UnitRank.UNDERBOSS]: 1,
      },
      treasuries: { [Faction.PLAYER]: 0 },
    },
    () => {
      syncRecruitButtonLabels();
      assertEqual(document.getElementById('btn-cap-soldier-inc').disabled, false);
      assertEqual(document.getElementById('btn-cap-captain-inc').disabled, false);
      assertEqual(document.getElementById('btn-cap-underboss-inc').disabled, false);
    }
  );
});

test('hud: crew cap shortcuts jump to min and max in one action', () => {
  withHudState(
    {
      world: { chunks: { size: 225 } },
      playerSpawnCaps: {
        [UnitRank.SOLDIER]: 11,
        [UnitRank.CAPTAIN]: 2,
        [UnitRank.UNDERBOSS]: 1,
      },
      treasuries: { [Faction.PLAYER]: 10000 },
    },
    () => {
      setRecruitCapMin(UnitRank.SOLDIER);
      assertEqual(state.playerSpawnCaps[UnitRank.SOLDIER], 4);
      assertEqual(document.getElementById('btn-cap-soldier-dec').disabled, true);
      assertEqual(document.getElementById('btn-cap-soldier-min').disabled, true);

      setRecruitCapMax(UnitRank.SOLDIER);
      assertEqual(state.playerSpawnCaps[UnitRank.SOLDIER], 112);
      assertEqual(document.getElementById('btn-cap-soldier-inc').disabled, true);
      assertEqual(document.getElementById('btn-cap-soldier-max').disabled, true);
    }
  );
});

test('hud: crew panel collapses to the summary line and restores', () => {
  const panel = document.getElementById('management-panel');
  const body = document.getElementById('management-body');
  const button = document.getElementById('btn-management-collapse');

  body.classList.remove('hidden');
  panel.classList.remove('is-collapsed');
  button.setAttribute('aria-expanded', 'true');
  toggleCrewPanel(true);
  assert(body.classList.contains('hidden'));
  assert(panel.classList.contains('is-collapsed'));
  assertEqual(button.getAttribute('aria-expanded'), 'false');
  assertEqual(button.textContent, '▾');

  toggleCrewPanel(false);
  assert(!body.classList.contains('hidden'));
  assert(!panel.classList.contains('is-collapsed'));
  assertEqual(button.getAttribute('aria-expanded'), 'true');
  assertEqual(button.textContent, '▴');
});
