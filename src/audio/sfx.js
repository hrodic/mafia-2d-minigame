import { playCombatSample } from './combatSamples.js';

// Synthesized sound effects with stereo panning, procedural urban slapback
// reverb, formant vocal synthesis and per-play micro-variation.

import { getAudioCtx, getAudioDest, getNoiseBuffer } from './engine.js';
import { state } from '../core/state.js';

export const SFX_FULL_VOLUME_RADIUS = 100;
export const SFX_MAX_HEAR_RADIUS = 1000;

const crackleByCtx = new WeakMap();
const reverbByCtx = new WeakMap();

function rand(min, max) {
  return min + Math.random() * (max - min);
}

/** Subtle parameter variation so rapid shots/slashes never sound identical. */
function jitter(val, amount = 0.06) {
  return val * (1 + (Math.random() * 2 - 1) * amount);
}

/** Sparse impulse buffer for fire pops, debris and wet textures. */
function getCrackleBuffer(ctx) {
  let buffer = crackleByCtx.get(ctx);
  if (buffer) return buffer;
  const len = ctx.sampleRate * 2;
  buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const r = Math.random();
    if (r > 0.9965) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(Math.random(), 0.5);
    } else if (r > 0.985) {
      data[i] = (Math.random() * 2 - 1) * 0.18;
    }
  }
  crackleByCtx.set(ctx, buffer);
  return buffer;
}

/** Start a crackle source at a random offset so repeated pops never match. */
function startCrackle(ctx, source, when, duration) {
  const buffer = getCrackleBuffer(ctx);
  source.buffer = buffer;
  const maxOffset = Math.max(0, buffer.duration - duration - 0.05);
  source.start(when, Math.random() * maxOffset);
  source.stop(when + duration);
}

/** Procedural outdoor street reverb: concrete slapback plus a damped tail. */
function getUrbanReverb(ctx) {
  let reverb = reverbByCtx.get(ctx);
  if (reverb) return reverb;
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * 1.15);
  const impulse = ctx.createBuffer(2, length, rate);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const decay = Math.exp(-t * 5.8);
      data[i] = (Math.random() * 2 - 1) * decay * 0.55;
    }
    // Distinct building-wall slapback echoes between 45 ms and 185 ms.
    const taps = [0.048, 0.089, 0.135, 0.185];
    for (const tapTime of taps) {
      const idx = Math.floor((tapTime + ch * 0.007) * rate);
      if (idx >= length) continue;
      for (let k = 0; k < 24 && idx + k < length; k++) {
        data[idx + k] += (Math.random() * 2 - 1) * 0.42 * (1 - k / 24);
      }
    }
  }

  reverb = ctx.createConvolver();
  reverb.buffer = impulse;
  reverb.connect(getAudioDest());
  reverbByCtx.set(ctx, reverb);
  return reverb;
}

export function getSfxDistanceGain(wx, wy, listener = state.camera) {
  if (wx === undefined || wx === null || wy === undefined || wy === null) return 1;
  const dist = Math.hypot(wx - listener.x, wy - listener.y);
  if (dist <= SFX_FULL_VOLUME_RADIUS) return 1;
  if (dist >= SFX_MAX_HEAR_RADIUS) return 0;
  const norm =
    (dist - SFX_FULL_VOLUME_RADIUS) / (SFX_MAX_HEAR_RADIUS - SFX_FULL_VOLUME_RADIUS);
  return Math.pow(1 - norm, 1.45);
}

function createSpatialChain(ctx, wx, wy, reverbAmount = 0) {
  const atten = getSfxDistanceGain(wx, wy);
  if (atten <= 0.005) return null;

  const dest = getAudioDest();
  const dryGain = ctx.createGain();
  dryGain.gain.value = atten;

  // Stereo pan from the horizontal offset against the camera.
  let pan = 0;
  if (wx !== null && wx !== undefined && state.camera) {
    pan = Math.max(-0.85, Math.min(0.85, (wx - state.camera.x) / 480));
  }

  if (ctx.createStereoPanner) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    dryGain.connect(panner);
    panner.connect(dest);
  } else {
    dryGain.connect(dest);
  }

  // Optional send to the shared street reverb; distant sounds get slightly wetter.
  if (reverbAmount > 0) {
    const wetGain = ctx.createGain();
    const distanceBoost = 1 + (1 - atten) * 0.7;
    wetGain.gain.value = atten * reverbAmount * distanceBoost;
    wetGain.connect(getUrbanReverb(ctx));
    dryGain.connect(wetGain);
  }

  return dryGain;
}

/** Reusable soft-clipping stage for punchy transients. */
function createSaturation(ctx, drive = 3) {
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const x = (i * 2) / 256 - 1;
    curve[i] = Math.tanh(x * drive);
  }
  shaper.curve = curve;
  return shaper;
}

export const sfx = {
  // Steel blade ring + air whip + fleshy impact thud/tear.
  playSlash(hit = false, wx = null, wy = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = createSpatialChain(ctx, wx, wy, 0.08);
    if (!dest) return;
    if (playCombatSample(ctx, dest, hit ? 'hit' : 'miss')) return;
    const now = ctx.currentTime;

    const air = ctx.createBufferSource();
    air.buffer = getNoiseBuffer(ctx);
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'bandpass';
    airFilter.Q.value = 3.2;
    airFilter.frequency.setValueAtTime(jitter(3600, 0.1), now);
    airFilter.frequency.exponentialRampToValueAtTime(jitter(850, 0.1), now + 0.075);

    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.001, now);
    airGain.gain.linearRampToValueAtTime(hit ? 0.24 : 0.2, now + 0.012);
    airGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    air.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(dest);
    air.start(now);
    air.stop(now + 0.09);

    const blade = ctx.createOscillator();
    blade.type = 'sine';
    const fStart = jitter(4400, 0.08);
    blade.frequency.setValueAtTime(fStart, now);
    blade.frequency.exponentialRampToValueAtTime(fStart * 0.72, now + 0.06);

    const bladeGain = ctx.createGain();
    bladeGain.gain.setValueAtTime(0.001, now);
    bladeGain.gain.linearRampToValueAtTime(0.032, now + 0.005);
    bladeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

    blade.connect(bladeGain);
    bladeGain.connect(dest);
    blade.start(now);
    blade.stop(now + 0.07);

    if (hit) {
      const tHit = now + 0.014;

      const thud = ctx.createOscillator();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(jitter(145, 0.1), tHit);
      thud.frequency.exponentialRampToValueAtTime(38, tHit + 0.085);

      const thudGain = ctx.createGain();
      thudGain.gain.setValueAtTime(0.45, tHit);
      thudGain.gain.exponentialRampToValueAtTime(0.001, tHit + 0.095);

      thud.connect(thudGain);
      thudGain.connect(dest);
      thud.start(tHit);
      thud.stop(tHit + 0.1);

      const tear = ctx.createBufferSource();
      const tearFilter = ctx.createBiquadFilter();
      tearFilter.type = 'bandpass';
      tearFilter.frequency.setValueAtTime(jitter(1900, 0.12), tHit);
      tearFilter.Q.value = 1.4;

      const tearGain = ctx.createGain();
      tearGain.gain.setValueAtTime(0.55, tHit);
      tearGain.gain.exponentialRampToValueAtTime(0.001, tHit + 0.08);

      tear.connect(tearFilter);
      tearFilter.connect(tearGain);
      tearGain.connect(dest);
      startCrackle(ctx, tear, tHit, 0.09);
    }
  },

  // Heavy Kevlar fabric rustle plus a metallic buckle snap.
  playArmorEquip(wx = null, wy = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = createSpatialChain(ctx, wx, wy, 0.05);
    if (!dest) return;
    const now = ctx.currentTime;

    const strap = ctx.createBufferSource();
    strap.buffer = getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.frequency.linearRampToValueAtTime(2200, now + 0.09);
    bp.Q.value = 1.5;

    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.28, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    strap.connect(bp);
    bp.connect(sGain);
    sGain.connect(dest);
    strap.start(now);
    strap.stop(now + 0.14);

    [0.075, 0.115].forEach((offset, idx) => {
      const click = ctx.createOscillator();
      const cGain = ctx.createGain();
      click.type = 'triangle';
      click.frequency.setValueAtTime(idx === 0 ? 1100 : 1650, now + offset);
      click.frequency.exponentialRampToValueAtTime(240, now + offset + 0.035);
      cGain.gain.setValueAtTime(0.32, now + offset);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.04);
      click.connect(cGain);
      cGain.connect(dest);
      click.start(now + offset);
      click.stop(now + offset + 0.045);
    });
  },

  // Arm lob plus a fluttering lit-rag flame.
  playMolotovThrow(wx = null, wy = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = createSpatialChain(ctx, wx, wy, 0.06);
    if (!dest) return;
    const now = ctx.currentTime;

    const whoosh = ctx.createBufferSource();
    whoosh.buffer = getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(360, now);
    filter.frequency.exponentialRampToValueAtTime(1350, now + 0.16);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    whoosh.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    whoosh.start(now);
    whoosh.stop(now + 0.26);

    const wick = ctx.createBufferSource();
    const wickBp = ctx.createBiquadFilter();
    wickBp.type = 'bandpass';
    wickBp.frequency.setValueAtTime(1600, now);
    wickBp.Q.value = 1.2;

    const wickGain = ctx.createGain();
    wickGain.gain.setValueAtTime(0.08, now);
    wickGain.gain.linearRampToValueAtTime(0.22, now + 0.14);
    wickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

    wick.connect(wickBp);
    wickBp.connect(wickGain);
    wickGain.connect(dest);
    startCrackle(ctx, wick, now, 0.46);
  },

  // Glass shatter + ignition boom + gasoline FWOOMPH + lingering crackle.
  playMolotovIgnite(wx = null, wy = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = createSpatialChain(ctx, wx, wy, 0.28);
    if (!dest) return;
    if (playCombatSample(ctx, dest, 'ignite')) return;
    const now = ctx.currentTime;

    for (let i = 0; i < 9; i++) {
      const t = now + rand(0, 0.16);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const freq = rand(3400, 7800);
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * rand(0.85, 1.08), t + 0.045);

      const g = ctx.createGain();
      g.gain.setValueAtTime(rand(0.06, 0.16), t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + rand(0.03, 0.07));

      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.08);
    }

    const crunch = ctx.createBufferSource();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2400, now);
    const crunchGain = ctx.createGain();
    crunchGain.gain.setValueAtTime(0.65, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    crunch.connect(hp);
    hp.connect(crunchGain);
    crunchGain.connect(dest);
    startCrackle(ctx, crunch, now, 0.2);

    const boom = ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(105, now + 0.015);
    boom.frequency.exponentialRampToValueAtTime(28, now + 0.32);

    const boomGain = ctx.createGain();
    boomGain.gain.setValueAtTime(0.001, now + 0.015);
    boomGain.gain.linearRampToValueAtTime(0.55, now + 0.035);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    boom.connect(boomGain);
    boomGain.connect(dest);
    boom.start(now + 0.015);
    boom.stop(now + 0.38);

    const roar = ctx.createBufferSource();
    roar.buffer = getNoiseBuffer(ctx);
    roar.loop = true;
    const roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'bandpass';
    roarFilter.Q.value = 1.3;
    roarFilter.frequency.setValueAtTime(180, now + 0.02);
    roarFilter.frequency.exponentialRampToValueAtTime(880, now + 0.18);
    roarFilter.frequency.exponentialRampToValueAtTime(260, now + 0.72);

    const roarGain = ctx.createGain();
    roarGain.gain.setValueAtTime(0.001, now + 0.02);
    roarGain.gain.linearRampToValueAtTime(0.42, now + 0.11);
    roarGain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);

    roar.connect(roarFilter);
    roarFilter.connect(roarGain);
    roarGain.connect(dest);
    roar.start(now + 0.02);
    roar.stop(now + 0.78);

    const crackle = ctx.createBufferSource();
    const cBp = ctx.createBiquadFilter();
    cBp.type = 'bandpass';
    cBp.frequency.setValueAtTime(2100, now + 0.06);
    cBp.Q.value = 1.6;

    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.001, now + 0.06);
    cGain.gain.linearRampToValueAtTime(0.38, now + 0.14);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);

    crackle.connect(cBp);
    cBp.connect(cGain);
    cGain.connect(dest);
    startCrackle(ctx, crackle, now + 0.06, 0.92);
  },

  // Glock 19: heavy 9mm chest punch, supersonic crack and slide clack.
  playGlock(wx = null, wy = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = createSpatialChain(ctx, wx, wy, 0.34);
    if (!dest) return;
    if (playCombatSample(ctx, dest, 'glock')) return;
    const now = ctx.currentTime;

    const shaper = createSaturation(ctx, 3.6);
    shaper.connect(dest);

    const crack = ctx.createBufferSource();
    crack.buffer = getNoiseBuffer(ctx);
    const crackBp = ctx.createBiquadFilter();
    crackBp.type = 'bandpass';
    crackBp.frequency.setValueAtTime(jitter(3100, 0.08), now);
    crackBp.Q.value = 0.85;

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(1.25, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);

    crack.connect(crackBp);
    crackBp.connect(crackGain);
    crackGain.connect(shaper);
    crack.start(now);
    crack.stop(now + 0.025);

    const punch = ctx.createOscillator();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(jitter(260, 0.06), now);
    punch.frequency.exponentialRampToValueAtTime(42, now + 0.085);

    const pGain = ctx.createGain();
    pGain.gain.setValueAtTime(0.95, now);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    punch.connect(pGain);
    pGain.connect(shaper);
    punch.start(now);
    punch.stop(now + 0.11);

    const blast = ctx.createBufferSource();
    blast.buffer = getNoiseBuffer(ctx);
    const blastLp = ctx.createBiquadFilter();
    blastLp.type = 'lowpass';
    blastLp.frequency.setValueAtTime(jitter(5200, 0.07), now);
    blastLp.frequency.exponentialRampToValueAtTime(480, now + 0.12);
    blastLp.frequency.exponentialRampToValueAtTime(150, now + 0.34);

    const blastGain = ctx.createGain();
    blastGain.gain.setValueAtTime(0.82, now);
    blastGain.gain.exponentialRampToValueAtTime(0.12, now + 0.07);
    blastGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    blast.connect(blastLp);
    blastLp.connect(blastGain);
    blastGain.connect(shaper);
    blast.start(now);
    blast.stop(now + 0.38);

    const tSlide = now + 0.032;
    const slide = ctx.createOscillator();
    slide.type = 'square';
    slide.frequency.setValueAtTime(jitter(2400, 0.08), tSlide);
    slide.frequency.exponentialRampToValueAtTime(950, tSlide + 0.024);

    const slideGain = ctx.createGain();
    slideGain.gain.setValueAtTime(0.16, tSlide);
    slideGain.gain.exponentialRampToValueAtTime(0.001, tSlide + 0.028);

    slide.connect(slideGain);
    slideGain.connect(dest);
    slide.start(tSlide);
    slide.stop(tSlide + 0.032);
  },

  // MP9: sharper short-barrel snap, tight punch and fast bolt clatter.
  playMp9(wx = null, wy = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = createSpatialChain(ctx, wx, wy, 0.28);
    if (!dest) return;
    const now = ctx.currentTime;

    const shaper = createSaturation(ctx, 4);
    shaper.connect(dest);

    const snap = ctx.createBufferSource();
    snap.buffer = getNoiseBuffer(ctx);
    const snapBp = ctx.createBiquadFilter();
    snapBp.type = 'bandpass';
    snapBp.frequency.setValueAtTime(jitter(3900, 0.09), now);
    snapBp.Q.value = 1.1;

    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(1.15, now);
    snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);

    snap.connect(snapBp);
    snapBp.connect(snapGain);
    snapGain.connect(shaper);
    snap.start(now);
    snap.stop(now + 0.022);

    const punch = ctx.createOscillator();
    punch.type = 'sawtooth';
    punch.frequency.setValueAtTime(jitter(310, 0.08), now);
    punch.frequency.exponentialRampToValueAtTime(56, now + 0.06);

    const punchLp = ctx.createBiquadFilter();
    punchLp.type = 'lowpass';
    punchLp.frequency.setValueAtTime(900, now);

    const pGain = ctx.createGain();
    pGain.gain.setValueAtTime(0.78, now);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.072);

    punch.connect(punchLp);
    punchLp.connect(pGain);
    pGain.connect(shaper);
    punch.start(now);
    punch.stop(now + 0.08);

    const blast = ctx.createBufferSource();
    blast.buffer = getNoiseBuffer(ctx);
    const blastBp = ctx.createBiquadFilter();
    blastBp.type = 'bandpass';
    blastBp.frequency.setValueAtTime(jitter(1650, 0.08), now);
    blastBp.Q.value = 0.65;

    const blastGain = ctx.createGain();
    blastGain.gain.setValueAtTime(0.72, now);
    blastGain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    blast.connect(blastBp);
    blastBp.connect(blastGain);
    blastGain.connect(shaper);
    blast.start(now);
    blast.stop(now + 0.19);

    const tBolt = now + 0.018;
    const bolt = ctx.createOscillator();
    bolt.type = 'triangle';
    bolt.frequency.setValueAtTime(jitter(3200, 0.1), tBolt);
    bolt.frequency.exponentialRampToValueAtTime(1400, tBolt + 0.016);

    const boltGain = ctx.createGain();
    boltGain.gain.setValueAtTime(0.22, tBolt);
    boltGain.gain.exponentialRampToValueAtTime(0.001, tBolt + 0.02);

    bolt.connect(boltGain);
    boltGain.connect(dest);
    bolt.start(tBolt);
    bolt.stop(tBolt + 0.024);
  },

  /** Backwards-compatible alias for callers that only know the old name. */
  playGunshot(wx = null, wy = null) {
    sfx.playGlock(wx, wy);
  },

  // Supersonic bullet whine plus a concrete chip.
  playRicochet(wx = null, wy = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = createSpatialChain(ctx, wx, wy, 0.22);
    if (!dest) return;
    if (playCombatSample(ctx, dest, 'ricochet')) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const startFreq = rand(2800, 4200);
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(rand(480, 780), now + 0.17);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.19);
  },

  // Formant scream or groan + vocal strain + breath rasp + body collapse.
  playDeath(isBoss = false, wx = null, wy = null, scream = Math.random() < 0.45) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = createSpatialChain(ctx, wx, wy, 0.18);
    if (!dest) return;
    const now = ctx.currentTime;
    const dur = scream ? (isBoss ? 1.15 : 0.85) : (isBoss ? 0.85 : 0.58);

    // Vocal cord pitch: screams spike high, groans stay low and drop.
    const baseFreq = scream
      ? isBoss
        ? rand(210, 245)
        : rand(250, 320)
      : isBoss
        ? rand(98, 114)
        : rand(118, 165);

    const glottis = ctx.createOscillator();
    glottis.type = 'sawtooth';

    if (scream) {
      glottis.frequency.setValueAtTime(baseFreq * 0.85, now);
      glottis.frequency.exponentialRampToValueAtTime(baseFreq * 1.28, now + 0.09);
      glottis.frequency.linearRampToValueAtTime(baseFreq * 1.05, now + dur * 0.55);
      glottis.frequency.exponentialRampToValueAtTime(baseFreq * 0.55, now + dur * 0.9);
    } else {
      glottis.frequency.setValueAtTime(baseFreq * 1.12, now);
      glottis.frequency.linearRampToValueAtTime(baseFreq, now + 0.07);
      glottis.frequency.exponentialRampToValueAtTime(baseFreq * 0.58, now + dur * 0.85);
    }

    // Vocal tremor: screams get a fast panicked vibrato.
    const vibrato = ctx.createOscillator();
    vibrato.type = 'sine';
    vibrato.frequency.setValueAtTime(scream ? rand(14, 21) : 7, now);
    const vibratoDepth = ctx.createGain();
    vibratoDepth.gain.setValueAtTime(scream ? 16 : 4, now);
    vibrato.connect(vibratoDepth);
    vibratoDepth.connect(glottis.frequency);

    const breath = ctx.createBufferSource();
    breath.buffer = getNoiseBuffer(ctx);
    breath.loop = true;
    const breathGain = ctx.createGain();
    breathGain.gain.setValueAtTime(scream ? 0.55 : 0.35, now);

    const vocalBus = createSaturation(ctx, scream ? 2.4 : 1.3);
    glottis.connect(vocalBus);
    breath.connect(breathGain);
    breathGain.connect(vocalBus);

    // Wide-open "AAAH" formants for screams, closed "UHH" for groans.
    const formants = scream
      ? [
          { freq: isBoss ? 740 : 830, Q: 4.2, gain: 0.75 },
          { freq: isBoss ? 1220 : 1360, Q: 5, gain: 0.55 },
          { freq: 2650, Q: 5.5, gain: 0.28 },
        ]
      : [
          { freq: isBoss ? 480 : 560, Q: 4.5, gain: 0.65 },
          { freq: isBoss ? 980 : 1120, Q: 5.5, gain: 0.42 },
          { freq: 2350, Q: 6, gain: 0.16 },
        ];

    const masterVocalEnv = ctx.createGain();
    masterVocalEnv.gain.setValueAtTime(0.001, now);
    masterVocalEnv.gain.linearRampToValueAtTime(
      scream ? (isBoss ? 0.72 : 0.6) : isBoss ? 0.68 : 0.55,
      now + 0.035
    );
    masterVocalEnv.gain.setValueAtTime(scream ? 0.52 : 0.45, now + dur * 0.45);
    masterVocalEnv.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.92);
    masterVocalEnv.connect(dest);

    for (const f of formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(f.freq, now);
      bp.frequency.linearRampToValueAtTime(f.freq * 0.85, now + dur * 0.9);
      bp.Q.value = f.Q;

      const fg = ctx.createGain();
      fg.gain.value = f.gain;

      vocalBus.connect(bp);
      bp.connect(fg);
      fg.connect(masterVocalEnv);
    }

    glottis.start(now);
    vibrato.start(now);
    breath.start(now);
    glottis.stop(now + dur);
    vibrato.stop(now + dur);
    breath.stop(now + dur);

    const tFall = now + (scream ? 0.48 : 0.24);
    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(isBoss ? 88 : 105, tFall);
    body.frequency.exponentialRampToValueAtTime(28, tFall + 0.16);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(isBoss ? 0.65 : 0.45, tFall);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, tFall + 0.18);

    body.connect(bodyGain);
    bodyGain.connect(dest);
    body.start(tFall);
    body.stop(tFall + 0.2);
  },

  /** Guaranteed agony scream for Molotov/fire deaths. */
  playBurnScream(isBoss = false, wx = null, wy = null) {
    sfx.playDeath(isBoss, wx, wy, true);
  },

  // Empty-chamber firing-pin tick.
  playDryFire(wx = null, wy = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = createSpatialChain(ctx, wx, wy, 0.06);
    if (!dest) return;
    const now = ctx.currentTime;

    const pin = ctx.createOscillator();
    pin.type = 'square';
    pin.frequency.setValueAtTime(jitter(3400, 0.08), now);
    pin.frequency.exponentialRampToValueAtTime(920, now + 0.018);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);

    pin.connect(gain);
    gain.connect(dest);
    pin.start(now);
    pin.stop(now + 0.025);
  },

  // Three-stage mechanical reload: mag eject, mag insert/latch, slide/bolt rack.
  playReload(weapon = 'glock', wx = null, wy = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = createSpatialChain(ctx, wx, wy, 0.08);
    if (!dest) return;
    const now = ctx.currentTime;
    const isSmg = weapon === 'mp9';

    const metalClick = (t, fStart, fEnd, dur, vol, type = 'triangle') => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(jitter(fStart, 0.06), t);
      osc.frequency.exponentialRampToValueAtTime(fEnd, t + dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.006);

      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + dur + 0.01);
    };

    const magSlide = (t, freq, dur, vol) => {
      const src = ctx.createBufferSource();
      src.buffer = getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freq, t);
      bp.frequency.linearRampToValueAtTime(freq * 1.35, t + dur);
      bp.Q.value = 2.4;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vol, t + dur * 0.3);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);

      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.start(t, Math.random() * 0.3);
      src.stop(t + dur + 0.01);
    };

    // Stage 1: magazine release and the empty mag sliding out.
    metalClick(now, isSmg ? 2400 : 2800, 750, 0.025, 0.28, 'square');
    magSlide(now + 0.015, isSmg ? 1800 : 2200, 0.09, 0.16);

    // Stage 2: fresh magazine into the magwell and the catch locking.
    const tInsert = now + (isSmg ? 0.28 : 0.23);
    magSlide(tInsert, isSmg ? 1650 : 2100, 0.075, 0.18);
    metalClick(tInsert + 0.065, isSmg ? 1450 : 1900, 320, 0.035, 0.42, 'triangle');
    metalClick(tInsert + 0.085, isSmg ? 3100 : 3600, 1100, 0.022, 0.3, 'square');

    // Stage 3: slide/charging-handle pull and the return-spring slam.
    const tRack = tInsert + (isSmg ? 0.24 : 0.19);
    metalClick(tRack, isSmg ? 2200 : 2600, 1200, 0.03, 0.26, 'sawtooth');
    metalClick(tRack + 0.055, isSmg ? 1750 : 2150, 260, 0.048, 0.48, 'triangle');
    metalClick(tRack + 0.062, isSmg ? 3800 : 4400, 1350, 0.028, 0.32, 'square');
  },

  // Ammo purchase: box thump, brass rounds and a short transaction chime.
  playBuyAmmo(wx = null, wy = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = wx !== null ? createSpatialChain(ctx, wx, wy, 0.08) : getAudioDest();
    if (!dest) return;
    const now = ctx.currentTime;

    const box = ctx.createBufferSource();
    box.buffer = getNoiseBuffer(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(680, now);
    lp.frequency.exponentialRampToValueAtTime(190, now + 0.11);

    const boxGain = ctx.createGain();
    boxGain.gain.setValueAtTime(0.35, now);
    boxGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    box.connect(lp);
    lp.connect(boxGain);
    boxGain.connect(dest);
    box.start(now);
    box.stop(now + 0.13);

    [0.03, 0.065, 0.095, 0.13].forEach((offset) => {
      const brass = ctx.createOscillator();
      brass.type = 'sine';
      const freq = rand(4600, 6800);
      brass.frequency.setValueAtTime(freq, now + offset);
      brass.frequency.exponentialRampToValueAtTime(freq * 0.94, now + offset + 0.045);

      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(rand(0.07, 0.13), now + offset);
      bGain.gain.exponentialRampToValueAtTime(0.0005, now + offset + 0.05);

      brass.connect(bGain);
      bGain.connect(dest);
      brass.start(now + offset);
      brass.stop(now + offset + 0.055);
    });

    [1318.5, 1975.5].forEach((freq, i) => {
      const t = now + 0.08 + i * 0.045;
      const chime = ctx.createOscillator();
      chime.type = 'triangle';
      chime.frequency.setValueAtTime(freq, t);

      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(0.11, t);
      cGain.gain.exponentialRampToValueAtTime(0.0005, t + 0.22);

      chime.connect(cGain);
      cGain.connect(dest);
      chime.start(t);
      chime.stop(t + 0.24);
    });
  },

  // Armor purchase: transaction chime, velcro rip and a heavy plate set-down.
  playBuyArmor(wx = null, wy = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = wx !== null ? createSpatialChain(ctx, wx, wy, 0.07) : getAudioDest();
    if (!dest) return;
    const now = ctx.currentTime;

    const rip = ctx.createBufferSource();
    rip.buffer = getNoiseBuffer(ctx);
    const ripBp = ctx.createBiquadFilter();
    ripBp.type = 'bandpass';
    ripBp.frequency.setValueAtTime(1500, now);
    ripBp.frequency.exponentialRampToValueAtTime(3300, now + 0.12);
    ripBp.Q.value = 1.2;
    const ripGain = ctx.createGain();
    ripGain.gain.setValueAtTime(0.001, now);
    ripGain.gain.linearRampToValueAtTime(0.22, now + 0.035);
    ripGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    rip.connect(ripBp);
    ripBp.connect(ripGain);
    ripGain.connect(dest);
    rip.start(now);
    rip.stop(now + 0.17);

    const plate = ctx.createOscillator();
    plate.type = 'sine';
    plate.frequency.setValueAtTime(jitter(120, 0.05), now + 0.09);
    plate.frequency.exponentialRampToValueAtTime(42, now + 0.2);
    const plateGain = ctx.createGain();
    plateGain.gain.setValueAtTime(0.34, now + 0.09);
    plateGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    plate.connect(plateGain);
    plateGain.connect(dest);
    plate.start(now + 0.09);
    plate.stop(now + 0.22);

    [1318.5, 1975.5].forEach((freq, i) => {
      const t = now + 0.1 + i * 0.045;
      const chime = ctx.createOscillator();
      chime.type = 'triangle';
      chime.frequency.setValueAtTime(freq, t);
      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(0.1, t);
      cGain.gain.exponentialRampToValueAtTime(0.0005, t + 0.2);
      chime.connect(cGain);
      cGain.connect(dest);
      chime.start(t);
      chime.stop(t + 0.22);
    });
  },

  // Generic weapon purchase confirmation: box thump plus a transaction chime.
  playPurchase(wx = null, wy = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const dest = wx !== null ? createSpatialChain(ctx, wx, wy, 0.07) : getAudioDest();
    if (!dest) return;
    const now = ctx.currentTime;

    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(jitter(135, 0.06), now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.16);
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.38, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    thud.connect(thudGain);
    thudGain.connect(dest);
    thud.start(now);
    thud.stop(now + 0.18);

    [1318.5, 1975.5].forEach((freq, i) => {
      const t = now + 0.08 + i * 0.045;
      const chime = ctx.createOscillator();
      chime.type = 'triangle';
      chime.frequency.setValueAtTime(freq, t);
      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(0.1, t);
      cGain.gain.exponentialRampToValueAtTime(0.0005, t + 0.2);
      chime.connect(cGain);
      cGain.connect(dest);
      chime.start(t);
      chime.stop(t + 0.22);
    });
  },

  playFactionEliminated() {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = getAudioDest();

    if (playCombatSample(ctx, dest, 'eliminated')) return;
    [220, 185, 146.83].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const t = now + i * 0.14;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  },

  playVictory() {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = getAudioDest();

    [329.63, 415.3, 493.88, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.12;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.56);
    });
  },
};
