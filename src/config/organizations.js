// Syndicate organizations (cosmetic identity + rank names) and the faction meta
// used by the renderer/HUD. `FACTION_META` is intentionally mutable: `initWorld`
// assigns one organization per active faction slot.

import { Faction } from './enums.js';

// Canonical structural rank names used where the concept matters (manual tables,
// setup summaries). Each organization below keeps its own in-world titles.
export const RANK_LABELS = Object.freeze({
  BOSS: 'Boss',
  UNDERBOSS: 'Underboss',
  CAPTAIN: 'Captain',
  SOLDIER: 'Soldier',
});

// Keys/IDs are stable internal identifiers (also used in lobby/save state);
// `name`/`short` are the full display names shown throughout the UI.
//
// Faction palette: six widely separated hues and values. `coat` colors the unit
// sprite, `accent` the tie/hat band/label, and `badge` the turf, minimap and UI
// swatches. Keep all three cohesive and mutually distinct across organizations.
export const ORGANIZATIONS = {
  COSA_NOSTRA: {
    id: 'COSA_NOSTRA',
    name: 'American Mafia',
    origin: 'Sicily & USA',
    short: 'American Mafia',
    ranks: {
      BOSS: 'Boss',
      UNDERBOSS: 'Sottocapo',
      CAPTAIN: 'Caporegime',
      SOLDIER: 'Soldato',
    },
    tint: 'rgba(132, 204, 22, 0.14)',
    border: 'rgba(132, 204, 22, 0.85)',
    badge: '#84cc16',
    coat: '#3f6212',
    accent: '#a3e635',
  },
  BRATVA: {
    id: 'BRATVA',
    name: 'Russian Bratva',
    origin: 'Russia / Post-Soviet',
    short: 'Russian Bratva',
    ranks: {
      BOSS: 'Pakhan',
      UNDERBOSS: 'Avtoritet',
      CAPTAIN: 'Brigadier',
      SOLDIER: 'Boyevik',
    },
    tint: 'rgba(14, 165, 233, 0.14)',
    border: 'rgba(14, 165, 233, 0.85)',
    badge: '#0ea5e9',
    coat: '#0369a1',
    accent: '#60a5fa',
  },
  YAKUZA: {
    id: 'YAKUZA',
    name: 'Yakuza',
    origin: 'Japan',
    short: 'Yakuza',
    ranks: {
      BOSS: 'Oyabun',
      UNDERBOSS: 'Wakagashira',
      CAPTAIN: 'Shateigashira',
      SOLDIER: 'Kobun',
    },
    tint: 'rgba(244, 63, 94, 0.14)',
    border: 'rgba(244, 63, 94, 0.85)',
    badge: '#f43f5e',
    coat: '#7f1d1d',
    accent: '#fda4af',
  },
  TRIADS: {
    id: 'TRIADS',
    name: 'Chinese Triads',
    origin: 'Hong Kong / China',
    short: 'Chinese Triads',
    ranks: {
      BOSS: 'Shan Chu',
      UNDERBOSS: 'Fu Shan Chu',
      CAPTAIN: 'Hung Kwan',
      SOLDIER: 'Sei Kau Tsai',
    },
    tint: 'rgba(234, 179, 8, 0.14)',
    border: 'rgba(234, 179, 8, 0.85)',
    badge: '#eab308',
    coat: '#a16207',
    accent: '#fbbf24',
  },
  NDRANGHETA: {
    id: 'NDRANGHETA',
    name: 'Sicilian Mafia',
    origin: 'Sicily, Italy',
    short: 'Sicilian Mafia',
    ranks: {
      BOSS: 'Capofamiglia',
      UNDERBOSS: 'Contabile',
      CAPTAIN: 'Caposocietà',
      SOLDIER: 'Picciotto',
    },
    tint: 'rgba(168, 85, 247, 0.14)',
    border: 'rgba(168, 85, 247, 0.85)',
    badge: '#a855f7',
    coat: '#7e22ce',
    accent: '#c084fc',
  },
  CARTEL: {
    id: 'CARTEL',
    name: 'Mexican Cartel',
    origin: 'Mexico',
    short: 'Mexican Cartel',
    ranks: {
      BOSS: 'Patrón',
      UNDERBOSS: 'Lugarteniente',
      CAPTAIN: 'Jefe de Plaza',
      SOLDIER: 'Sicario',
    },
    tint: 'rgba(20, 184, 166, 0.14)',
    border: 'rgba(20, 184, 166, 0.85)',
    badge: '#14b8a6',
    coat: '#0d9488',
    accent: '#2dd4bf',
  },
};

export const DEFAULT_SINGLE_BOSS_NAME = 'Player';

/** Strip angle brackets/spaces and cap the display name at 16 chars. */
export function sanitizeBossName(raw, fallback = '') {
  const cleaned = String(raw ?? '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, 16);
  return cleaned || fallback;
}

/** Default human boss name for a multiplayer seat (0 = host). */
export function defaultHumanBossName(slotIdx = 0) {
  return `Player${Math.max(0, slotIdx) + 1}`;
}

/** Default AI boss name in non-human seat order (1-based). */
export function defaultAiBossName(index) {
  return `AI ${Math.max(1, index)}`;
}

export const ALL_ORG_IDS = Object.keys(ORGANIZATIONS);

export const FACTION_META = {
  [Faction.NEUTRAL]: {
    name: 'Neutral',
    short: 'Neutral',
    ranks: RANK_LABELS,
    tint: 'rgba(113, 113, 122, 0.04)',
    border: 'rgba(113, 113, 122, 0.32)',
    badge: '#52525b',
    coat: '#52525b',
    accent: '#a1a1aa',
  },
  [Faction.PLAYER]: { ...ORGANIZATIONS.COSA_NOSTRA },
  [Faction.RIVAL_1]: { ...ORGANIZATIONS.BRATVA },
  [Faction.RIVAL_2]: { ...ORGANIZATIONS.TRIADS },
  [Faction.RIVAL_3]: { ...ORGANIZATIONS.CARTEL },
  [Faction.POLICE]: {
    name: 'Police',
    short: 'Police',
    ranks: {
      BOSS: 'Commissioner',
      UNDERBOSS: 'Captain',
      CAPTAIN: 'Sergeant',
      SOLDIER: 'Officer',
      COP: 'Cop',
      SPECIAL_FORCE: 'Special Force',
    },
    tint: 'rgba(244, 244, 245, 0.05)',
    border: 'rgba(244, 244, 245, 0.7)',
    badge: '#f4f4f5',
    coat: '#09090b',
    accent: '#f4f4f5',
  },
};

export const ALL_FACTION_SLOTS = [
  Faction.PLAYER,
  Faction.RIVAL_1,
  Faction.RIVAL_2,
  Faction.RIVAL_3,
];

/** Clamp a requested player count to the supported 2..4 range. */
export function clampFactionCount(count) {
  return Math.max(2, Math.min(4, Number(count) || 4));
}

/**
 * Active slots for a match. 2P keeps the host and the last rival; 3P uses the first
 * three slots; 4P uses all. Single source for setup and multiplayer lobby seats.
 */
export function getActiveFactionSlots(count) {
  const n = clampFactionCount(count);
  if (n === 2) return [Faction.PLAYER, Faction.RIVAL_3];
  if (n === 3) return [Faction.PLAYER, Faction.RIVAL_1, Faction.RIVAL_2];
  return [...ALL_FACTION_SLOTS];
}

/**
 * Return exactly 4 org ids, filling missing/duplicate/invalid entries with the first
 * unused organization. Used by both match setup and the multiplayer lobby.
 */
export function ensureUniqueOrgs(list) {
  const used = new Set();
  const result = [];
  for (let i = 0; i < 4; i++) {
    let candidate = list?.[i];
    if (!candidate || !ORGANIZATIONS[candidate] || used.has(candidate)) {
      candidate = ALL_ORG_IDS.find((id) => !used.has(id)) || ALL_ORG_IDS[0];
    }
    used.add(candidate);
    result.push(candidate);
  }
  return result;
}
