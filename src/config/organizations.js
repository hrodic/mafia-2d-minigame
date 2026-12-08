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
// Colour is a per-seat choice, not a permanent organization property. The six
// curated palettes below are deliberately far apart in hue and luminance so a
// 2-4 seat match can always use unique colours. `palette` on an organization is
// only its quick-play default; the setup/lobby picker can override it.
//
// `skins` is the population-grounded skin-tone palette for the organization. The
// first entry is the documented base tone; the rest are realistic variations
// within the same population. Keep the palette on the organization rather than
// on the unit so replicated state stays unchanged.
const SKIN_PALETTES = Object.freeze({
  // Documented bases: neutral-warm American peach, Mediterranean olive, Japanese
  // ivory, Chinese golden, Mexican bronze and West African espresso. Slavic and
  // North African sets are curated extensions; Police deliberately spans the
  // city's population instead of representing one group.
  AMERICAN: Object.freeze(['#DFAF92', '#D8B08C', '#C08A62', '#8A5A3C']),
  SLAVIC: Object.freeze(['#E3BFA4', '#D6B094', '#C69C7E']),
  JAPANESE: Object.freeze(['#EDD1B0', '#E3C39F', '#D8B58E']),
  CHINESE: Object.freeze(['#E0B88A', '#D3A878', '#C49966']),
  ITALIAN: Object.freeze(['#D8B08C', '#C99F78', '#B98D64']),
  MEXICAN: Object.freeze(['#BA825A', '#A9714B', '#99633E']),
  WEST_AFRICAN: Object.freeze(['#5C3824', '#4A2C1C', '#6B442E']),
  NORTH_AFRICAN: Object.freeze(['#8F6B47', '#A17A53', '#7A5838']),
  POLICE: Object.freeze(['#DFAF92', '#BA825A', '#8F6B47', '#5C3824']),
  NEUTRAL: Object.freeze(['#C99B72']),
});

export const DEFAULT_SKIN_COLOR = SKIN_PALETTES.NEUTRAL[0];

// Purely cosmetic unit profiles. These are deliberately independent of the
// selected seat palette: hat shape, facial hair, collar cut and one small prop
// carry the faction identity even after every colour is swapped. The renderer
// reads these fields from FACTION_META; they never affect hitboxes or stats.
const UNIT_STYLES = Object.freeze({
  COSA_NOSTRA: Object.freeze({
    hat: 'fedora',
    soldierHat: 'none',
    face: 'mustache',
    collar: 'lapel',
    prop: 'cigar',
  }),
  BRATVA: Object.freeze({
    hat: 'ushanka',
    soldierHat: 'flatcap',
    face: 'beard',
    collar: 'fur',
    prop: 'chain',
  }),
  YAKUZA: Object.freeze({
    hat: 'headband',
    soldierHat: 'headband',
    face: 'goatee',
    collar: 'high',
    prop: 'none',
  }),
  TRIADS: Object.freeze({
    hat: 'roundcap',
    soldierHat: 'none',
    face: 'thinmustache',
    collar: 'mandarin',
    prop: 'jade',
  }),
  NDRANGHETA: Object.freeze({
    hat: 'coppola',
    soldierHat: 'coppola',
    face: 'fullmustache',
    collar: 'scarf',
    prop: 'rosary',
  }),
  CARTEL: Object.freeze({
    hat: 'vaquero',
    soldierHat: 'bandana',
    face: 'goatee',
    collar: 'vest',
    prop: 'bulletbelt',
  }),
  NIGERIAN_AYE: Object.freeze({
    hat: 'headwrap',
    soldierHat: 'none',
    face: 'stubble',
    collar: 'sash',
    prop: 'axe',
  }),
  MOCRO_MAFFIA: Object.freeze({
    hat: 'hood',
    soldierHat: 'hood',
    face: 'stubble',
    collar: 'hood',
    prop: 'keys',
  }),
});

// Curated seat palettes. `coat` colors the unit sprite, `accent` the tie/hat band
// and labels, and `badge` the turf, minimap and UI swatches. Keep all six
// mutually distinct and readable on the dark city palette.
export const FACTION_PALETTES = Object.freeze({
  LIME: Object.freeze({
    id: 'LIME',
    name: 'Lime',
    tint: 'rgba(132, 204, 22, 0.14)',
    border: 'rgba(132, 204, 22, 0.85)',
    badge: '#84cc16',
    coat: '#3f6212',
    accent: '#a3e635',
  }),
  SKY: Object.freeze({
    id: 'SKY',
    name: 'Sky',
    tint: 'rgba(14, 165, 233, 0.14)',
    border: 'rgba(14, 165, 233, 0.85)',
    badge: '#0ea5e9',
    coat: '#0369a1',
    accent: '#60a5fa',
  }),
  ROSE: Object.freeze({
    id: 'ROSE',
    name: 'Rose',
    tint: 'rgba(244, 63, 94, 0.14)',
    border: 'rgba(244, 63, 94, 0.85)',
    badge: '#f43f5e',
    coat: '#7f1d1d',
    accent: '#fda4af',
  }),
  AMBER: Object.freeze({
    id: 'AMBER',
    name: 'Amber',
    tint: 'rgba(234, 179, 8, 0.14)',
    border: 'rgba(234, 179, 8, 0.85)',
    badge: '#eab308',
    coat: '#a16207',
    accent: '#fbbf24',
  }),
  VIOLET: Object.freeze({
    id: 'VIOLET',
    name: 'Violet',
    tint: 'rgba(168, 85, 247, 0.14)',
    border: 'rgba(168, 85, 247, 0.85)',
    badge: '#a855f7',
    coat: '#7e22ce',
    accent: '#c084fc',
  }),
  TEAL: Object.freeze({
    id: 'TEAL',
    name: 'Teal',
    tint: 'rgba(20, 184, 166, 0.14)',
    border: 'rgba(20, 184, 166, 0.85)',
    badge: '#14b8a6',
    coat: '#0d9488',
    accent: '#2dd4bf',
  }),
});

export const ALL_PALETTE_IDS = Object.keys(FACTION_PALETTES);
export const DEFAULT_PALETTE_ID = 'LIME';

/** Merge an organization with one seat palette without changing its identity. */
export function applyPalette(org, paletteId = null) {
  const safeOrg = org || ORGANIZATIONS.COSA_NOSTRA;
  const palette =
    FACTION_PALETTES[paletteId] ||
    FACTION_PALETTES[safeOrg.palette] ||
    FACTION_PALETTES[DEFAULT_PALETTE_ID];
  return {
    ...safeOrg,
    paletteId: palette.id,
    paletteName: palette.name,
    tint: palette.tint,
    border: palette.border,
    badge: palette.badge,
    coat: palette.coat,
    accent: palette.accent,
  };
}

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
    palette: 'LIME',
    skins: SKIN_PALETTES.AMERICAN,
    style: UNIT_STYLES.COSA_NOSTRA,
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
    palette: 'SKY',
    skins: SKIN_PALETTES.SLAVIC,
    style: UNIT_STYLES.BRATVA,
  },
  YAKUZA: {
    id: 'YAKUZA',
    name: 'Japanese Yakuza',
    origin: 'Japan',
    short: 'Japanese Yakuza',
    ranks: {
      BOSS: 'Oyabun',
      UNDERBOSS: 'Wakagashira',
      CAPTAIN: 'Shateigashira',
      SOLDIER: 'Kobun',
    },
    palette: 'ROSE',
    skins: SKIN_PALETTES.JAPANESE,
    style: UNIT_STYLES.YAKUZA,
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
    palette: 'AMBER',
    skins: SKIN_PALETTES.CHINESE,
    style: UNIT_STYLES.TRIADS,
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
    palette: 'VIOLET',
    skins: SKIN_PALETTES.ITALIAN,
    style: UNIT_STYLES.NDRANGHETA,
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
    palette: 'TEAL',
    skins: SKIN_PALETTES.MEXICAN,
    style: UNIT_STYLES.CARTEL,
  },
  NIGERIAN_AYE: {
    id: 'NIGERIAN_AYE',
    name: 'Nigerian Aye',
    origin: 'Nigeria',
    short: 'Nigerian Aye',
    ranks: {
      BOSS: 'Axe Head',
      UNDERBOSS: 'Chief Priest',
      CAPTAIN: 'Chief Butcher',
      SOLDIER: 'Axemen',
    },
    palette: 'LIME',
    skins: SKIN_PALETTES.WEST_AFRICAN,
    style: UNIT_STYLES.NIGERIAN_AYE,
  },
  MOCRO_MAFFIA: {
    id: 'MOCRO_MAFFIA',
    name: 'Mocro Maffia',
    origin: 'Morocco / Netherlands',
    short: 'Mocro Maffia',
    ranks: {
      BOSS: 'De Baas',
      UNDERBOSS: 'Rechterhand',
      CAPTAIN: 'Makelaar',
      SOLDIER: 'Uitvoerders',
    },
    palette: 'AMBER',
    skins: SKIN_PALETTES.NORTH_AFRICAN,
    style: UNIT_STYLES.MOCRO_MAFFIA,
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
    skins: SKIN_PALETTES.NEUTRAL,
  },
  [Faction.PLAYER]: applyPalette(ORGANIZATIONS.COSA_NOSTRA),
  [Faction.RIVAL_1]: applyPalette(ORGANIZATIONS.BRATVA),
  [Faction.RIVAL_2]: applyPalette(ORGANIZATIONS.TRIADS),
  [Faction.RIVAL_3]: applyPalette(ORGANIZATIONS.CARTEL),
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
    skins: SKIN_PALETTES.POLICE,
  },
};

/**
 * Pick a stable skin tone for a unit. The palette's first entry is the group's
 * documented base tone; extra entries provide realistic variation within the
 * population. Hashing the unit id keeps a unit's tone consistent across frames,
 * snapshots and its corpse without adding a replicated unit field.
 */
export function skinColorFor(faction, seed = 0) {
  // Accept a live faction slot (PLAYER/RIVAL_1/…) or a stable organization id
  // (COSA_NOSTRA/…) so setup previews and corpse calls can share one helper.
  const meta =
    FACTION_META[faction] || ORGANIZATIONS[faction] || FACTION_META[Faction.NEUTRAL];
  const palette =
    Array.isArray(meta?.skins) && meta.skins.length > 0 ? meta.skins : [DEFAULT_SKIN_COLOR];
  const value = Number(seed);
  const safeSeed = Number.isFinite(value) ? Math.trunc(value) : 0;
  const mixed = Math.imul(safeSeed + 1, 2654435761) >>> 0;
  return palette[mixed % palette.length];
}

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

/**
 * Return exactly 4 unique palette ids. A 2-4 seat match can therefore always keep
 * colours distinct; invalid or duplicate input falls back to the first unused
 * palette. Used by setup, the lobby and `createGameState`.
 */
export function ensureUniquePalettes(list) {
  const used = new Set();
  const result = [];
  for (let i = 0; i < 4; i++) {
    let candidate = list?.[i];
    if (!candidate || !FACTION_PALETTES[candidate] || used.has(candidate)) {
      candidate = ALL_PALETTE_IDS.find((id) => !used.has(id)) || ALL_PALETTE_IDS[0];
    }
    used.add(candidate);
    result.push(candidate);
  }
  return result;
}

/** Derive a seat palette roster from each organization's quick-play default. */
export function defaultPalettesForOrgs(orgIds) {
  const requested = [];
  for (let i = 0; i < 4; i++) {
    requested.push(ORGANIZATIONS[orgIds?.[i]]?.palette || DEFAULT_PALETTE_ID);
  }
  return ensureUniquePalettes(requested);
}
