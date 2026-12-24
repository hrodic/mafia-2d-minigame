// One looping bed per wet period. Never wait for decoding in the frame loop.
import { assetUrl } from '../core/assetUrl.js';
import { getAudioCtx, getAudioDest, isSoundEnabled } from './engine.js';

export function createRainPlayer() {
  let buffer = null;
  let loading = false;
  let active = null;
  let wanted = false;

  async function load(ctx) {
    loading = true;
    try {
      const response = await fetch(assetUrl('sfx/rain.wav'));
      if (!response.ok) return;
      buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      if (wanted && isSoundEnabled()) start(ctx);
    } catch {
      // Retry only on the next transition to rain.
    } finally {
      loading = false;
    }
  }

  function start(ctx) {
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    gain.connect(getAudioDest());
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 1);
    source.start();
    active = { source, gain };
  }

  return function update(raining) {
    const enabled = raining && isSoundEnabled();
    if (enabled === wanted) return;
    wanted = enabled;
    if (enabled) {
      if (loading) return;
      const ctx = getAudioCtx();
      if (!ctx) return;
      if (buffer) start(ctx);
      else return load(ctx);
    } else if (active) {
      const { source, gain } = active;
      active = null;
      const now = source.context.currentTime;
      const end = now + (raining ? 0.03 : 0.65);
      const level = gain.gain.value;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(level, now);
      gain.gain.linearRampToValueAtTime(0, end);
      source.stop(end);
    }
  };
}
