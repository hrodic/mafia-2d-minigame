import { assetUrl } from '../core/assetUrl.js';

const groups = {
  eliminated: ['faction-eliminated'],
  glock: ['glock-a', 'glock-b'],
  ricochet: ['ricochet-a', 'ricochet-b'],
  miss: ['knife-miss'],
  hit: ['knife-hit'],
  ignite: ['molotov-ignite', 'molotov-fire'],
};

// Decode once per context. A missing file must never silence a combat event.
const banks = new WeakMap();
export function prepareCombatSamples(ctx) {
  if (!ctx) return;
  if (banks.has(ctx)) return banks.get(ctx).ready;
  const bank = { buffers: new Map(), next: new Map() };
  banks.set(ctx, bank);
  bank.ready = Promise.all(Object.values(groups).flat().map(async name => {
    try {
      const response = await fetch(assetUrl('sfx/' + name + '.wav'));
      if (!response.ok) return;
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      bank.buffers.set(name, buffer);
    } catch { /* Keep the synthesized effect. */ }
  }));
  return bank.ready;
}

export function playCombatSample(ctx, dest, kind) {
  if (!ctx) return false;
  if (!banks.has(ctx)) prepareCombatSamples(ctx);
  const bank = banks.get(ctx);
  const names = groups[kind];
  if (!bank || !names || !names.every(name => bank.buffers.has(name))) return false;

  const start = ctx.currentTime;
  const play = (name, delay = 0) => {
    const source = ctx.createBufferSource();
    source.buffer = bank.buffers.get(name);
    source.connect(dest);
    source.start(start + delay);
  };
  if (kind === 'ignite') {
    play(names[0]);
    play(names[1], 0.17);
  } else {
    const index = bank.next.get(kind) || 0;
    play(names[index]);
    bank.next.set(kind, (index + 1) % names.length);
  }
  return true;
}
