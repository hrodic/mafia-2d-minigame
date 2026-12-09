// Guest controller tests: lobby handshake, rejection, init and hello routing.
import { test, assert, assertEqual, assertDeepEqual } from './harness.js';
import { state } from '../src/core/state.js';
import { on } from '../src/core/events.js';
import { createGuestController } from '../src/net/guest.js';
import { MSG, EVENT_KIND } from '../src/net/protocol.js';
import { createFactionTactics } from '../src/config/tactics.js';
import { sfx } from '../src/audio/sfx.js';
import {
  bloodParticles,
  bulletTracers,
  deadBodies,
  muzzleFlashes,
  resetEffects,
  shellCasings,
  slashArcs,
} from '../src/render/effects.js';

function makeController() {
  const calls = {
    rejected: [],
    lobby: 0,
    worlds: [],
    initialized: 0,
    disconnected: 0,
    hello: [],
  };
  let mode = 'JOIN';
  let selfPeerId = 'g1';
  let matchStarted = false;
  let localFaction = 'PLAYER';

  const controller = createGuestController({
    getMode: () => mode,
    isRoomActive: () => true,
    getSelfPeerId: () => selfPeerId,
    setSelfPeerId: (id) => { selfPeerId = id; },
    getMatchStarted: () => matchStarted,
    setMatchStarted: (started) => { matchStarted = started; },
    setLocalFaction: (faction) => { localFaction = faction; },
    getLocalFaction: () => localFaction,
    getSendLobby: () => (data, target) => calls.hello.push([data, target]),
    getSendInput: () => () => {},
    getSendCmd: () => () => {},
    onRejected: (reason) => calls.rejected.push(reason),
    onLobbyState: () => { calls.lobby++; },
    initializeWorld: (payload) => calls.worlds.push(payload),
    onMatchInitialized: () => { calls.initialized++; },
    onHostDisconnected: () => { calls.disconnected++; },
  });

  return {
    controller,
    calls,
    getState: () => ({ mode, selfPeerId, matchStarted, localFaction }),
    setMatchStarted: (started) => { matchStarted = started; },
    setLocalFaction: (faction) => { localFaction = faction; },
  };
}

const SNAPSHOT_STATE_KEYS = [
  'npcs',
  'player',
  'world',
  'activeFactions',
  'treasuries',
  'factionKills',
  'factionDeaths',
  'factionKillHeat',
  'factionAlive',
  'gameHour',
  'tickTimer',
  'minimapCacheTimer',
  'factionTactics',
  'gameStarted',
  'gameOver',
  'victoryShown',
  'cityFreeShown',
  'policeVictoryShown',
];

function withSnapshotState(fn) {
  const saved = {};
  for (const key of SNAPSHOT_STATE_KEYS) saved[key] = state[key];
  state.npcs = [
    {
      id: 'u1',
      faction: 'RIVAL_1',
      rank: 'SOLDIER',
      x: 1,
      y: 2,
      facing: 0,
      hp: 50,
      maxHp: 100,
      armor: 0,
      maxArmor: 0,
      slashAnimTimer: 0,
      muzzleFlashTimer: 0,
      humanPeerId: null,
    },
  ];
  state.player = { id: 0 };
  state.world = { chunks: new Map() };
  state.activeFactions = ['PLAYER', 'RIVAL_1'];
  state.treasuries = {};
  state.factionKills = {};
  state.factionDeaths = {};
  state.factionKillHeat = {};
  state.factionAlive = { PLAYER: true, RIVAL_1: true };
  state.gameHour = 1;
  state.tickTimer = 0;
  state.minimapCacheTimer = 0;
  state.factionTactics = {
    PLAYER: createFactionTactics(),
    RIVAL_1: createFactionTactics(),
  };
  try {
    return fn();
  } finally {
    for (const key of SNAPSHOT_STATE_KEYS) state[key] = saved[key];
  }
}

function npcRow(id, rank, x, y) {
  return [id, 'RIVAL_1', rank, x, y, 0, 50, 100, 0, 0, 0, 0, ''];
}

function combatRow(id, rank, x, y, hp, maxHp, armor, maxArmor, slash = 0, shoot = 0) {
  return [id, 'RIVAL_1', rank, x, y, 0, hp, maxHp, armor, maxArmor, slash, shoot, ''];
}

test('guest: lobby state updates roster, settings, self id and host peer', () => {
  const { controller, calls, getState } = makeController();
  const roster = [{ peerId: 'host', isHost: true }, { peerId: 'g2', isHost: false }];
  const settings = { gridSize: 15, tickSeconds: 10, incomeTier: 'HIGH' };

  controller.handleLobby({ type: MSG.LOBBY_STATE, payload: { yourPeerId: 'g2', roster, settings } }, 'host');

  assertEqual(getState().selfPeerId, 'g2');
  assertDeepEqual(controller.getRoster(), roster);
  assertDeepEqual(controller.getSettings(), settings);
  assertEqual(controller.getHostPeerId(), 'host');
  assertEqual(calls.lobby, 1);
});

test('guest: rejection routes the host reason to the UI callback', () => {
  const { controller, calls } = makeController();
  controller.handleLobby({ type: MSG.REJECT, payload: { reason: 'Lobby is full' } }, 'host');
  assertDeepEqual(calls.rejected, ['Lobby is full']);

  controller.handleLobby({ type: MSG.REJECT, payload: {} }, 'host');
  assertDeepEqual(calls.rejected, ['Lobby is full', 'Connection rejected by host.']);
});

test('guest: initial match applies the seat, starts the world and marks the match started', () => {
  const { controller, calls, getState } = makeController();
  const payload = {
    yourPeerId: 'g2',
    assignments: { g2: { faction: 'RIVAL_1', isHost: false } },
    gridSize: 15,
    tickSeconds: 10,
    incomeTier: 'HIGH',
    factionCount: 2,
    orgRoster: ['COSA_NOSTRA', 'BRATVA'],
    paletteRoster: ['ROSE', 'SKY'],
    worldSeed: 12345,
    unitCaps: { maxSoldiers: 80, maxCaptains: 16, maxUnderbosses: 8 },
  };

  controller.handleInit({ type: MSG.INIT_MATCH, payload }, 'host');

  assertEqual(getState().matchStarted, true);
  assertEqual(getState().localFaction, 'RIVAL_1');
  assertEqual(controller.getHostPeerId(), 'host');
  assertDeepEqual(calls.worlds, [payload]);
  assertEqual(calls.initialized, 1);
});

test('guest: peer join sends HELLO and host leave triggers disconnect only for the host', () => {
  const { controller, calls } = makeController();
  controller.setGuestName('Luca');
  controller.handlePeerJoin('host');

  assertEqual(calls.hello.length, 1);
  assertEqual(calls.hello[0][0].type, MSG.HELLO);
  assertEqual(calls.hello[0][0].payload.name, 'Luca');
  assertEqual(calls.hello[0][1], 'host');

  controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
  controller.handlePeerLeave('other');
  assertEqual(calls.disconnected, 0);
  controller.handlePeerLeave('host');
  assertEqual(calls.disconnected, 1);
});

test('guest: snapshot apply reuses existing units, creates new ones and removes dead ids', () => {
  withSnapshotState(() => {
    const { controller, setMatchStarted } = makeController();
    controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
    setMatchStarted(true);

    controller.handleSnapshot(
      {
        type: MSG.SNAPSHOT,
        seq: 1,
        payload: { npcs: [npcRow('u1', 'SOLDIER', 10, 20), npcRow('u2', 'CAPTAIN', 30, 40)] },
      },
      'host'
    );

    const u1 = state.npcs.find((u) => u.id === 'u1');
    const u2 = state.npcs.find((u) => u.id === 'u2');
    assert(u1, 'existing unit should be reused');
    assert(u2, 'new unit should be created');
    assertEqual(u1.netX, 10);
    assertEqual(u1.netY, 20);
    assertEqual(u2.netX, 30);
    assertEqual(u2.netY, 40);
    assertEqual(u2.x, 30);
    assertEqual(u2.y, 40);

    controller.handleSnapshot(
      { type: MSG.SNAPSHOT, seq: 2, payload: { npcs: [npcRow('u2', 'CAPTAIN', 35, 45)] } },
      'host'
    );

    assertEqual(state.npcs.some((u) => u.id === 'u1'), false);
    assertEqual(state.npcs.length, 1);
    assertEqual(state.npcs[0].netX, 35);
  });
});

test('guest: snapshot HP/armor drops show damage text and blood', () => {
  withSnapshotState(() => {
    resetEffects();
    const { controller, setMatchStarted } = makeController();
    controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
    setMatchStarted(true);

    controller.handleSnapshot(
      {
        type: MSG.SNAPSHOT,
        seq: 1,
        payload: { npcs: [combatRow('u1', 'SOLDIER', 10, 20, 100, 100, 50, 50)] },
      },
      'host'
    );
    resetEffects();

    controller.handleSnapshot(
      {
        type: MSG.SNAPSHOT,
        seq: 2,
        payload: { npcs: [combatRow('u1', 'SOLDIER', 10, 20, 60, 100, 20, 50)] },
      },
      'host'
    );

    assert(bloodParticles.length > 0, 'guest should spawn blood from HP loss');
    assert(
      state.floatingTexts.some((entry) => entry.text.includes('-30') && entry.text.includes('-40')),
      state.floatingTexts.map((entry) => entry.text).join(' | ')
    );

    resetEffects();
    controller.handleSnapshot(
      {
        type: MSG.SNAPSHOT,
        seq: 3,
        payload: { npcs: [combatRow('u1', 'SOLDIER', 10, 20, 60, 100, 0, 50)] },
      },
      'host'
    );
    assert(
      state.floatingTexts.some((entry) => entry.text.includes('ARMOR BROKEN')),
      state.floatingTexts.map((entry) => entry.text).join(' | ')
    );
  });
});

test('guest: snapshot removal shows a corpse and death text', () => {
  withSnapshotState(() => {
    resetEffects();
    const { controller, setMatchStarted } = makeController();
    controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
    setMatchStarted(true);

    controller.handleSnapshot(
      {
        type: MSG.SNAPSHOT,
        seq: 1,
        payload: { npcs: [combatRow('u1', 'CAPTAIN', 10, 20, 100, 100, 0, 0)] },
      },
      'host'
    );
    resetEffects();
    controller.handleSnapshot({ type: MSG.SNAPSHOT, seq: 2, payload: { npcs: [] } }, 'host');

    assertEqual(deadBodies.length, 1);
    assert(bloodParticles.length > 0);
    assert(
      state.floatingTexts.some((entry) => entry.text.includes('ELIMINATED')),
      state.floatingTexts.map((entry) => entry.text).join(' | ')
    );
  });
});

test('guest: snapshot slash flags spawn arcs once per swing', () => {
  withSnapshotState(() => {
    resetEffects();
    const { controller, setMatchStarted } = makeController();
    controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
    setMatchStarted(true);

    controller.handleSnapshot(
      {
        type: MSG.SNAPSHOT,
        seq: 1,
        payload: { npcs: [combatRow('u1', 'SOLDIER', 10, 20, 100, 100, 0, 0, 0, 0)] },
      },
      'host'
    );
    controller.handleSnapshot(
      {
        type: MSG.SNAPSHOT,
        seq: 2,
        payload: { npcs: [combatRow('u1', 'SOLDIER', 10, 20, 100, 100, 0, 0, 1, 0)] },
      },
      'host'
    );
    assertEqual(slashArcs.length, 1);

    // The same swing can appear in the next snapshot; it must not double-spawn.
    controller.handleSnapshot(
      {
        type: MSG.SNAPSHOT,
        seq: 3,
        payload: { npcs: [combatRow('u1', 'SOLDIER', 10, 20, 100, 100, 0, 0, 1, 0)] },
      },
      'host'
    );
    assertEqual(slashArcs.length, 1);
  });
});

test('guest: SHOT events spawn tracer, casing, muzzle flash and MISS text', () => {
  withSnapshotState(() => {
    resetEffects();
    const { controller, setMatchStarted } = makeController();
    controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
    setMatchStarted(true);

    controller.handleEvent(
      {
        type: MSG.EVENT,
        seq: 1,
        payload: {
          kind: EVENT_KIND.SHOT,
          x1: 10,
          y1: 20,
          x2: 110,
          y2: 20,
          color: '#fde047',
          missed: true,
          targetX: 100,
          targetY: 20,
          impact: null,
        },
      },
      'host'
    );

    assertEqual(bulletTracers.length, 1);
    assertEqual(shellCasings.length, 1);
    assertEqual(muzzleFlashes.length, 1);
    assert(
      state.floatingTexts.some((entry) => entry.text === 'MISS!'),
      state.floatingTexts.map((entry) => entry.text).join(' | ')
    );
  });
});

test('guest: reload and purchase foley only play for the local faction', () => {
  const { controller, setMatchStarted, setLocalFaction } = makeController();
  controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
  setMatchStarted(true);
  setLocalFaction('RIVAL_1');

  const originalReload = sfx.playReload;
  const originalAmmo = sfx.playBuyAmmo;
  const calls = [];
  sfx.playReload = (weapon) => calls.push(`reload:${weapon}`);
  sfx.playBuyAmmo = () => calls.push('ammo');
  try {
    controller.handleEvent(
      {
        type: MSG.EVENT,
        seq: 1,
        payload: { kind: EVENT_KIND.RELOAD, faction: 'PLAYER', weapon: 'pistol', x: 1, y: 2 },
      },
      'host'
    );
    controller.handleEvent(
      {
        type: MSG.EVENT,
        seq: 2,
        payload: { kind: EVENT_KIND.RELOAD, faction: 'RIVAL_1', weapon: 'mp9', x: 1, y: 2 },
      },
      'host'
    );
    controller.handleEvent(
      {
        type: MSG.EVENT,
        seq: 3,
        payload: { kind: EVENT_KIND.PURCHASE, faction: 'PLAYER', item: 'ammo', x: 1, y: 2 },
      },
      'host'
    );
    controller.handleEvent(
      {
        type: MSG.EVENT,
        seq: 4,
        payload: { kind: EVENT_KIND.PURCHASE, faction: 'RIVAL_1', item: 'ammo', x: 1, y: 2 },
      },
      'host'
    );
  } finally {
    sfx.playReload = originalReload;
    sfx.playBuyAmmo = originalAmmo;
  }
  assertEqual(calls.join('|'), 'reload:mp9|ammo');
});

test('guest: non-host, stale and malformed snapshots are ignored', () => {
  withSnapshotState(() => {
    const { controller, setMatchStarted } = makeController();
    controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
    setMatchStarted(true);

    controller.handleSnapshot(
      { type: MSG.SNAPSHOT, seq: 2, payload: { npcs: [npcRow('u1', 'SOLDIER', 10, 20)] } },
      'host'
    );
    assertEqual(state.npcs.find((u) => u.id === 'u1').netX, 10);

    // Older sequence.
    controller.handleSnapshot(
      { type: MSG.SNAPSHOT, seq: 1, payload: { npcs: [npcRow('u1', 'SOLDIER', 99, 99)] } },
      'host'
    );
    assertEqual(state.npcs.find((u) => u.id === 'u1').netX, 10);

    // Wrong sender.
    controller.handleSnapshot(
      { type: MSG.SNAPSHOT, seq: 3, payload: { npcs: [npcRow('u1', 'SOLDIER', 77, 77)] } },
      'other'
    );
    assertEqual(state.npcs.find((u) => u.id === 'u1').netX, 10);

    // Malformed payload.
    controller.handleSnapshot({ type: MSG.SNAPSHOT, seq: 4, payload: null }, 'host');
    assertEqual(state.npcs.find((u) => u.id === 'u1').netX, 10);
  });
});

test('guest: snapshot chunks generate unknown chunks and refresh the radar', () => {
  withSnapshotState(() => {
    const chunks = new Map();
    state.world = {
      chunks,
      getChunk: (cx, cy) => chunks.get(`${cx},${cy}`) || null,
      generateChunk: (cx, cy, faction) => {
        const chunk = { cx, cy, faction, captureProgress: 0, capturingFaction: null };
        chunks.set(`${cx},${cy}`, chunk);
        return chunk;
      },
    };
    state.minimapCacheTimer = 0;

    const { controller, setMatchStarted } = makeController();
    controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
    setMatchStarted(true);
    controller.handleSnapshot(
      {
        type: MSG.SNAPSHOT,
        seq: 1,
        payload: { chunks: [[4, 5, 'RIVAL_1', 0.42, 'PLAYER', 1, 0]] },
      },
      'host'
    );

    const chunk = chunks.get('4,5');
    assert(chunk, 'unknown chunk should be generated');
    assertEqual(chunk.faction, 'RIVAL_1');
    assertEqual(chunk.captureProgress, 0.42);
    assertEqual(chunk.capturingFaction, 'PLAYER');
    assertEqual(chunk.safehouse.status, 'active');
    assertEqual(state.minimapCacheTimer, 1.0);
  });
});

test('guest: snapshot applies kill heat and cop weapon loadout', () => {
  withSnapshotState(() => {
    const { controller, setMatchStarted } = makeController();
    controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
    setMatchStarted(true);

    const copRow = ['c1', 'POLICE', 'COP', 10, 20, 0, 450, 450, 100, 100, 0, 0, '', 9, 0, 1, 0, 0, -1, -1, -1, 0, 0, 0, 0];
    const sfRow = ['sf1', 'POLICE', 'SPECIAL_FORCE', 30, 40, 0, 450, 450, 300, 300, 0, 0, '', 20, 0, 3, 0, 1, -1, -1, -1, 0, 0, 0, 0];
    controller.handleSnapshot(
      {
        type: MSG.SNAPSHOT,
        seq: 1,
        payload: { npcs: [copRow, sfRow], killHeat: { PLAYER: 3.5, RIVAL_1: 0.2 } },
      },
      'host'
    );

    const cop = state.npcs.find((unit) => unit.id === 'c1');
    assert(cop, 'cop should be created from the snapshot');
    assertEqual(cop.faction, 'POLICE');
    assertEqual(cop.rank, 'COP');
    assertEqual(cop.weapon, 'pistol');
    assertEqual(cop.ammo, 9);
    assertEqual(cop.spareMags, null, 'the -1 wire flag means free AI reloads');
    const sf = state.npcs.find((unit) => unit.id === 'sf1');
    assert(sf, 'special force should be created from the snapshot');
    assertEqual(sf.rank, 'SPECIAL_FORCE');
    assertEqual(sf.weapon, 'mp9');
    assertEqual(sf.ammo, 20);
    assertEqual(sf.armor, 300);
    assertEqual(state.factionKillHeat.PLAYER, 3.5);
    assertEqual(state.factionKillHeat.RIVAL_1, 0.2);
  });
});

test('guest: POLICE_RAID alerts only the targeted local human faction', () => {
  const { controller, setMatchStarted, setLocalFaction } = makeController();
  controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
  setMatchStarted(true);

  const alerts = [];
  const unsubscribe = on('police:raid:alert', (payload) => alerts.push(payload));
  try {
    setLocalFaction('PLAYER');
    controller.handleEvent(
      {
        type: MSG.EVENT,
        seq: 1,
        payload: { kind: EVENT_KIND.POLICE_RAID, faction: 'RIVAL_1', cops: 6, turfs: 2 },
      },
      'host'
    );
    assertEqual(alerts.length, 0, 'other factions must not alert the local player');

    setLocalFaction('RIVAL_1');
    controller.handleEvent(
      {
        type: MSG.EVENT,
        seq: 2,
        payload: { kind: EVENT_KIND.POLICE_RAID, faction: 'RIVAL_1', cops: 6, turfs: 2 },
      },
      'host'
    );
    assertEqual(alerts.length, 1);
    assertEqual(alerts[0].faction, 'RIVAL_1');
    assertEqual(alerts[0].cops, 6);
    assertEqual(alerts[0].turfs, 2);
  } finally {
    unsubscribe();
  }
});

test('guest: POLICE_VICTORY stops the match and emits the local notice', () => {
  withSnapshotState(() => {
    const { controller, setMatchStarted } = makeController();
    controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
    setMatchStarted(true);
    state.gameStarted = true;
    state.gameOver = false;
    state.policeVictoryShown = false;

    const notices = [];
    const unsubscribe = on('match:police-victory', (payload) => notices.push(payload));
    try {
      controller.handleEvent(
        { type: MSG.EVENT, seq: 1, payload: { kind: EVENT_KIND.POLICE_VICTORY } },
        'host'
      );
      assertEqual(state.gameStarted, false);
      assertEqual(state.gameOver, true);
      assertEqual(state.policeVictoryShown, true);
      assertEqual(notices.length, 1);
      assertEqual(notices[0].faction, 'POLICE');
    } finally {
      unsubscribe();
    }
  });
});

test('guest: MATCH_VICTORY emits the winner summary locally', () => {
  withSnapshotState(() => {
    const { controller, setMatchStarted } = makeController();
    controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
    setMatchStarted(true);
    state.victoryShown = false;

    const results = [];
    const unsubscribe = on('match:victory', (payload) => results.push(payload));
    try {
      controller.handleEvent(
        {
          type: MSG.EVENT,
          seq: 1,
          payload: {
            kind: EVENT_KIND.MATCH_VICTORY,
            faction: 'RIVAL_1',
            blocks: 40,
            totalBlocks: 100,
            cash: 5000,
            crew: 12,
          },
        },
        'host'
      );
      assertEqual(state.victoryShown, true);
      assertEqual(results.length, 1);
      assertEqual(results[0].faction, 'RIVAL_1');
      assertEqual(results[0].blocks, 40);
      assertEqual(results[0].totalBlocks, 100);
      assertEqual(results[0].cash, 5000);
      assertEqual(results[0].crew, 12);
    } finally {
      unsubscribe();
    }
  });
});

test('guest: CITY_FREE stops the match and emits the city-free notice', () => {
  withSnapshotState(() => {
    const { controller, setMatchStarted } = makeController();
    controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
    setMatchStarted(true);
    state.gameStarted = true;
    state.gameOver = false;
    state.cityFreeShown = false;

    const notices = [];
    const unsubscribe = on('match:city-free', () => notices.push(true));
    try {
      controller.handleEvent(
        { type: MSG.EVENT, seq: 1, payload: { kind: EVENT_KIND.CITY_FREE } },
        'host'
      );
      assertEqual(state.gameStarted, false);
      assertEqual(state.gameOver, true);
      assertEqual(state.cityFreeShown, true);
      assertEqual(notices.length, 1);
    } finally {
      unsubscribe();
    }
  });
});

test('guest: snapshot applies faction global stance and local order codes', () => {
  withSnapshotState(() => {
    const { controller, setMatchStarted } = makeController();
    controller.handleLobby({ type: MSG.LOBBY_STATE, payload: {} }, 'host');
    setMatchStarted(true);

    controller.handleSnapshot(
      {
        type: MSG.SNAPSHOT,
        seq: 1,
        payload: { tactics: { PLAYER: [1, 1], RIVAL_1: [2, 2] } },
      },
      'host'
    );

    assertEqual(state.factionTactics.PLAYER.globalStance, 1);
    assertEqual(state.factionTactics.PLAYER.localOrder, 1);
    assertEqual(state.factionTactics.RIVAL_1.globalStance, 2);
    assertEqual(state.factionTactics.RIVAL_1.localOrder, 2);
  });
});

test('guest: reset clears the host, roster, settings and sequence state', () => {
  const { controller } = makeController();
  controller.handleLobby(
    { type: MSG.LOBBY_STATE, payload: { roster: [{ peerId: 'host' }], settings: { gridSize: 15 } } },
    'host'
  );
  controller.reset();

  assertEqual(controller.getHostPeerId(), '');
  assertDeepEqual(controller.getRoster(), []);
  assertEqual(controller.getSettings(), null);
});
