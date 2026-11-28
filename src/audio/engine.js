// Audio engine: SFX Web Audio context plus the file-based music playlist.

let soundEnabled = true;
let musicEnabled = false;
let currentMusicTrack = 0;
let audioCtx = null;
let masterGain = null;

export const MASTER_VOLUME = 1.0;
export const MUSIC_VOLUME = 0.5;

const DEFAULT_MUSIC_DIR = new URL('../../docs/assets/music/', import.meta.url);
const MUSIC_EXTENSION = /\.(mp3|ogg|wav|m4a|flac)$/i;

function resolveMusicDir() {
  if (typeof document === 'undefined') return DEFAULT_MUSIC_DIR;
  const meta = document.querySelector('meta[name="music-base"]');
  if (!meta || !meta.content) return DEFAULT_MUSIC_DIR;
  return new URL(meta.content, document.baseURI);
}

const MUSIC_DIR = resolveMusicDir();
let musicAudio = null;
let playlist = [];
let playlistPromise = null;
const failedTracks = new Set();

export function ensureAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();

    masterGain = audioCtx.createGain();
    masterGain.gain.value = MASTER_VOLUME;
    masterGain.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function getAudioCtx() {
  const ctx = ensureAudioContext();
  if (!soundEnabled) return null;
  return ctx;
}

export function getAudioDest() {
  return masterGain || audioCtx.destination;
}

const noiseBufferCache = new WeakMap();

export function getNoiseBuffer(ctx) {
  let buf = noiseBufferCache.get(ctx);
  if (!buf) {
    const len = ctx.sampleRate * 0.5;
    buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    noiseBufferCache.set(ctx, buf);
  }
  return buf;
}

/** Keep only safe audio filenames from the playlist manifest. */
export function sanitizeMusicPlaylist(data) {
  if (!Array.isArray(data)) return [];
  const out = [];
  for (const raw of data) {
    if (typeof raw !== 'string') continue;
    const name = raw.replace(/^.*[\\/]/, '').trim();
    if (!name || !MUSIC_EXTENSION.test(name) || out.includes(name)) continue;
    out.push(name);
  }
  return out;
}

function loadPlaylist() {
  if (playlistPromise) return playlistPromise;
  playlistPromise = fetch(new URL('playlist.json', MUSIC_DIR))
    .then((res) => (res.ok ? res.json() : []))
    .then((data) => {
      playlist = sanitizeMusicPlaylist(data);
      return playlist;
    })
    .catch(() => {
      playlist = [];
      return playlist;
    });
  return playlistPromise;
}

function ensureMusicAudio() {
  if (musicAudio) return musicAudio;
  musicAudio = new Audio();
  musicAudio.preload = 'auto';
  musicAudio.volume = MUSIC_VOLUME;
  musicAudio.addEventListener('ended', () => {
    if (!musicEnabled || playlist.length === 0) return;
    advanceTrack();
  });
  musicAudio.addEventListener('error', () => {
    if (!musicEnabled || playlist.length === 0) return;
    failedTracks.add(currentMusicTrack);
    if (failedTracks.size >= playlist.length) {
      musicAudio.pause();
      return;
    }
    advanceTrack();
  });
  return musicAudio;
}

function playCurrentTrack() {
  if (!musicEnabled) return;
  loadPlaylist().then(() => {
    if (!musicEnabled || playlist.length === 0) return;
    if (failedTracks.has(currentMusicTrack)) {
      advanceTrack();
      return;
    }
    const audio = ensureMusicAudio();
    const url = new URL(playlist[currentMusicTrack], MUSIC_DIR).href;
    if (audio.src !== url) {
      audio.src = url;
      audio.currentTime = 0;
    }
    audio.play().catch(() => {});
  });
}

function advanceTrack() {
  if (playlist.length === 0) return;
  for (let step = 1; step <= playlist.length; step++) {
    const next = (currentMusicTrack + step) % playlist.length;
    if (failedTracks.has(next)) continue;
    currentMusicTrack = next;
    if (musicAudio) musicAudio.currentTime = 0;
    playCurrentTrack();
    return;
  }
  musicAudio?.pause();
}

function startMusic() {
  if (!musicEnabled) return;
  loadPlaylist().then(() => {
    if (musicEnabled) playCurrentTrack();
  });
}

export function isSoundEnabled() {
  return soundEnabled;
}

export function setSoundEnabled(enabled) {
  soundEnabled = Boolean(enabled);
  return soundEnabled;
}

export function getMusicState() {
  return {
    enabled: musicEnabled,
    track: currentMusicTrack,
    total: playlist.length,
    trackName: playlist[currentMusicTrack] || null,
  };
}

/** Toggle the soundtrack on/off. Tracks auto-advance and loop while enabled. */
export function cycleMusicTrack() {
  musicEnabled = !musicEnabled;
  if (musicEnabled) {
    startMusic();
  } else {
    musicAudio?.pause();
  }
  return getMusicState();
}

export function getMasterGainValue() {
  return masterGain ? masterGain.gain.value : MASTER_VOLUME;
}
