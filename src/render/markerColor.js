// Marker colors: landmark glyphs inherit the owning faction's brightest accent.
// Neutral blocks use a black glyph with a light outline so it still reads.

import { Faction } from '../config/enums.js';
import { FACTION_META } from '../config/organizations.js';

function parseHex(hex) {
  if (typeof hex !== 'string') return null;
  let value = hex.trim();
  if (!value.startsWith('#')) return null;
  value = value.slice(1);
  if (value.length === 3) {
    value = value.split('').map((ch) => ch + ch).join('');
  }
  if (value.length !== 6) return null;
  const num = Number.parseInt(value, 16);
  if (!Number.isFinite(num)) return null;
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function toHex(rgb) {
  return `#${[rgb.r, rgb.g, rgb.b]
    .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0'))
    .join('')}`;
}

/** Mix a hex colour toward white to get its strong highlight version. */
export function boostColor(hex, amount = 0.45) {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const lift = Math.max(0, Math.min(1, amount));
  return toHex({
    r: rgb.r + (255 - rgb.r) * lift,
    g: rgb.g + (255 - rgb.g) * lift,
    b: rgb.b + (255 - rgb.b) * lift,
  });
}

/** Bright marker colour for the faction owning the block. */
export function factionMarkerColor(faction) {
  if (!faction || faction === Faction.NEUTRAL) return '#000000';
  const meta = FACTION_META[faction];
  return boostColor(meta?.accent || '#a1a1aa', 0.15);
}

/** Outline that keeps the marker readable over both dark and coloured cells. */
export function factionMarkerOutline(faction) {
  return faction === Faction.NEUTRAL
    ? 'rgba(244, 244, 245, 0.9)'
    : 'rgba(9, 9, 11, 0.92)';
}
