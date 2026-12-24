// Audio layer tests: distance attenuation, sound/music toggle API, noise generation.
// (Actual sound output can only be checked manually.)
import { test, assert, assertEqual, assertClose } from './harness.js';
import { prepareCombatSamples, playCombatSample } from '../src/audio/combatSamples.js';
import { createRainPlayer } from '../src/audio/rain.js';
import { state } from '../src/core/state.js';
import { sfx, getSfxDistanceGain, SFX_FULL_VOLUME_RADIUS, SFX_MAX_HEAR_RADIUS } from '../src/audio/sfx.js';
import {
  onDryFire,
  onReloadStarted,
  onShotStarted,
  onShopPurchase,
  onUnitDied,
} from '../src/audio/combatSfx.js';
import {
  isSoundEnabled,
  setSoundEnabled,
  getMusicState,
  cycleMusicTrack,
  getMasterGainValue,
  getNoiseBuffer,
  sanitizeMusicPlaylist,
  MASTER_VOLUME,
  MUSIC_VOLUME,
} from '../src/audio/engine.js';

test('audio: attenuation is full volume inside the inner radius', () => {
  const listener = { x: 0, y: 0 };
  assertEqual(SFX_FULL_VOLUME_RADIUS, 100);
  assertEqual(SFX_MAX_HEAR_RADIUS, 1000);
  assertClose(getSfxDistanceGain(0, 0, listener), 1);
  assertClose(getSfxDistanceGain(99, 0, listener), 1);
  assertClose(getSfxDistanceGain(0, 100, listener), 1);
});

test('audio: attenuation fades with an inverse-style curve to the max radius', () => {
  const listener = { x: 0, y: 0 };
  assertClose(getSfxDistanceGain(550, 0, listener), 0.366021, 1e-6);
  assertClose(getSfxDistanceGain(800, 0, listener), 0.112938, 1e-6);
  assertClose(getSfxDistanceGain(1000, 0, listener), 0, 1e-9);
  assertClose(getSfxDistanceGain(1500, 0, listener), 0, 1e-9);
});

test('audio: attenuation without a position is unaffected', () => {
  assertClose(getSfxDistanceGain(undefined, 5, { x: 0, y: 0 }), 1);
  assertClose(getSfxDistanceGain(5, null, { x: 0, y: 0 }), 1);
});

test('audio: sfx exposes the expected sound effects', () => {
  for (const name of [
    'playSlash',
    'playArmorEquip',
    'playGunshot',
    'playGlock',
    'playMp9',
    'playMolotovThrow',
    'playMolotovIgnite',
    'playDryFire',
    'playReload',
    'playBuyAmmo',
    'playBuyArmor',
    'playPurchase',
    'playRicochet',
    'playDeath',
    'playBurnScream',
    'playFactionEliminated',
    'playVictory',
  ]) {
    assertEqual(typeof sfx[name], 'function', `missing sfx.${name}`);
  }
});

test('audio: MP9 shots use the tighter SMG sound and other guns use the Glock', () => {
  const originalGlock = sfx.playGunshot;
  const originalMp9 = sfx.playMp9;
  const calls = [];
  sfx.playGunshot = () => calls.push('glock');
  sfx.playMp9 = () => calls.push('mp9');
  try {
    onShotStarted({ shooter: { weapon: 'mp9' }, shooterX: 10, shooterY: 20 });
    onShotStarted({ shooter: { weapon: 'pistol' }, shooterX: 10, shooterY: 20 });
    onShotStarted({ shooter: null, shooterX: 10, shooterY: 20 });
  } finally {
    sfx.playGunshot = originalGlock;
    sfx.playMp9 = originalMp9;
  }
  assertEqual(calls.join('|'), 'mp9|glock|glock');
});

test('audio: burning deaths use the guaranteed agony scream', () => {
  const originalDeath = sfx.playDeath;
  const originalScream = sfx.playBurnScream;
  const calls = [];
  sfx.playDeath = () => calls.push('death');
  sfx.playBurnScream = () => calls.push('scream');
  try {
    onUnitDied({ unit: { burnTimer: 2 }, isBoss: false, x: 10, y: 20 });
    onUnitDied({ unit: { burnTimer: 0 }, isBoss: true, x: 10, y: 20 });
  } finally {
    sfx.playDeath = originalDeath;
    sfx.playBurnScream = originalScream;
  }
  assertEqual(calls.join('|'), 'scream|death');
});

test('audio: only the local boss broadcasts reload and purchase foley', () => {
  const original = {
    reload: sfx.playReload,
    dry: sfx.playDryFire,
    ammo: sfx.playBuyAmmo,
    armor: sfx.playBuyArmor,
    purchase: sfx.playPurchase,
  };
  const savedPlayer = state.player;
  const savedNet = state.net;
  const savedSpectator = state.spectatorMode;
  const localUnit = { id: 0, faction: 'PLAYER' };
  const remoteUnit = { id: 2, faction: 'RIVAL_1', humanPeerId: 'p2' };
  state.player = localUnit;
  state.net = null;
  state.spectatorMode = false;

  const calls = [];
  sfx.playReload = (weapon) => calls.push(`reload:${weapon}`);
  sfx.playDryFire = () => calls.push('dry');
  sfx.playBuyAmmo = () => calls.push('ammo');
  sfx.playBuyArmor = () => calls.push('armor');
  sfx.playPurchase = () => calls.push('purchase');
  try {
    onReloadStarted({ unit: localUnit, weapon: 'mp9', x: 1, y: 2 });
    onReloadStarted({ unit: remoteUnit, weapon: 'pistol', x: 1, y: 2 });
    onDryFire({ x: 1, y: 2 });
    onShopPurchase({ unit: localUnit, item: 'ammo', x: 1, y: 2 });
    onShopPurchase({ unit: localUnit, item: 'armor', x: 1, y: 2 });
    onShopPurchase({ unit: localUnit, item: 'mp9', x: 1, y: 2 });
    onShopPurchase({ unit: remoteUnit, item: 'ammo', x: 1, y: 2 });
    onShopPurchase({ unit: {}, item: 'ammo', x: 1, y: 2 });
  } finally {
    sfx.playReload = original.reload;
    sfx.playDryFire = original.dry;
    sfx.playBuyAmmo = original.ammo;
    sfx.playBuyArmor = original.armor;
    sfx.playPurchase = original.purchase;
    state.player = savedPlayer;
    state.net = savedNet;
    state.spectatorMode = savedSpectator;
  }
  assertEqual(calls.join('|'), 'reload:mp9|dry|ammo|armor|purchase');
});

test('audio: sound toggle returns and stores the new state', () => {
  const before = isSoundEnabled();
  try {
    assertEqual(setSoundEnabled(!before), !before);
    assertEqual(isSoundEnabled(), !before);
    assertEqual(setSoundEnabled(before), before);
  } finally {
    setSoundEnabled(before);
  }
});

test('audio: SFX is on and music off by default with a 100/50 mix', () => {
  assertEqual(isSoundEnabled(), true);
  assertEqual(getMusicState().enabled, false);
  assertEqual(MASTER_VOLUME, 1.0);
  assertEqual(MUSIC_VOLUME, 0.5);
  assertEqual(getMasterGainValue(), 1.0);
});

test('audio: music toggles on and off without choosing a track', () => {
  if (getMusicState().enabled) cycleMusicTrack();
  assertEqual(getMusicState().enabled, false);

  let state = cycleMusicTrack();
  assertEqual(state.enabled, true);
  assertEqual(state.track, 0);

  state = cycleMusicTrack();
  assertEqual(state.enabled, false);
  assertEqual(state.track, 0);

  state = cycleMusicTrack();
  assertEqual(state.enabled, true);
  cycleMusicTrack();
  assertEqual(getMusicState().enabled, false);
});

test('audio: playlist sanitizing keeps only local audio filenames', () => {
  const list = sanitizeMusicPlaylist([
    'track01.mp3',
    'subfolder/track02.ogg',
    'C:\\music\\track03.wav',
    'notes.txt',
    'track01.mp3',
    null,
    42,
    '.hidden.mp3',
    'track04.MP3',
  ]);
  assertEqual(
    list.join('|'),
    'track01.mp3|track02.ogg|track03.wav|.hidden.mp3|track04.MP3'
  );
  assertEqual(sanitizeMusicPlaylist(null).length, 0);
  assertEqual(sanitizeMusicPlaylist('track.mp3').length, 0);
});

test('audio: noise buffer generation follows the context sample rate', () => {
  // Use a real (offline) AudioContext so the cached buffer is a genuine AudioBuffer;
  // a plain mock would later break the music engine when it reuses the cache.
  const ctx = new OfflineAudioContext(1, 1, 8000);
  const buffer = getNoiseBuffer(ctx);
  assertEqual(buffer.length, 4000);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < 50; i++) {
    assert(data[i] >= -1 && data[i] <= 1, `noise sample out of range: ${data[i]}`);
  }
});

test('audio: offline combat pack decodes kept samples, alternates variants and layers Molotov fire', async () => {
  const ctx = new OfflineAudioContext(2, 48000, 48000);
  const started = [];
  const create = ctx.createBufferSource.bind(ctx);
  ctx.createBufferSource = () => {
    const source = create();
    const start = source.start.bind(source);
    source.start = time => {
      started.push({ buffer: source.buffer, time });
      start(time);
    };
    return source;
  };
  const play = kind => playCombatSample(ctx, ctx.destination, kind);
  assertEqual(play('glock'), false, 'use synthesis during loading');
  await prepareCombatSamples(ctx);
  for (const kind of ['glock', 'ricochet']) {
    assert(play(kind) && play(kind), kind);
    assert(started.at(-1).buffer !== started.at(-2).buffer);
  }
  for (const kind of ['hit', 'miss', 'eliminated']) assert(play(kind), kind);
  assertEqual(started.length, 7);
  assertClose(started[0].buffer.duration, 0.951, 0.001);
  assertClose(started[1].buffer.duration, 1.205, 0.001);
  assertClose(started[2].buffer.duration, 0.929, 0.001);
  assertClose(started[3].buffer.duration, 1.2, 0.001);
  assertClose(started[4].buffer.duration, 0.709, 0.001);
  assertClose(started[5].buffer.duration, 0.575, 0.001);
  assertClose(started[6].buffer.duration, 3, 0.001);
  assert(play('ignite'));
  assertEqual(started.length, 9);
  assertClose(started.at(-1).time - started.at(-2).time, 0.17, 0.001);
  assertClose(started.at(-2).buffer.duration, 2.962, 0.001);
  assertClose(started.at(-1).buffer.duration, 3.337, 0.001);
  for (const kind of ['mp9', 'throw', 'death', 'unknown']) {
    assertEqual(play(kind), false, kind);
  }
});

test('audio: rain loads once, ignores late decoding and follows SFX mute', async () => {
  const update = createRainPlayer();
  const enabled = isSoundEnabled();
  const start = AudioBufferSourceNode.prototype.start;
  const loops = [];
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.loop) loops.push(this.buffer);
    start.apply(this, args);
  };
  try {
    setSoundEnabled(true);
    const loading = update(true);
    update(false);
    await loading;
    assertEqual(loops.length, 0);
    update(true);
    update(true);
    assertEqual(loops.length, 1);
    assertEqual(loops[0].numberOfChannels, 2);
    setSoundEnabled(false);
    update(true);
    setSoundEnabled(true);
    update(true);
    assertEqual(loops.length, 2);
    assertEqual(loops[0], loops[1]);
  } finally {
    update(false);
    AudioBufferSourceNode.prototype.start = start;
    setSoundEnabled(enabled);
  }
});
