// @ts-check
// Multiplayer wire protocol: message types, versioned envelopes, and the
// snapshot shape shared by host and guests. Keep this module free of state
// mutation and presentation; it only describes what goes on the wire.

import { GAME_VERSION } from '../config/version.js';

/**
 * @typedef {Object} MessageEnvelope
 * @property {string} v
 * @property {string} type
 * @property {number} seq
 * @property {any} payload
 */

export const MSG = Object.freeze({
  HELLO: 'HELLO',
  LOBBY_STATE: 'LOBBY_STATE',
  REJECT: 'REJECT',
  INIT_MATCH: 'INIT_MATCH',
  SNAPSHOT: 'SNAPSHOT',
  INPUT: 'INPUT',
  CMD: 'CMD',
  EVENT: 'EVENT',
});

export const EVENT_KIND = Object.freeze({
  SHOT: 'SHOT',
  MOLOTOV: 'MOLOTOV',
  RELOAD: 'RELOAD',
  DRY_FIRE: 'DRY_FIRE',
  PURCHASE: 'PURCHASE',
  POLICE_RAID: 'POLICE_RAID',
  POLICE_VICTORY: 'POLICE_VICTORY',
  CITY_FREE: 'CITY_FREE',
  MATCH_VICTORY: 'MATCH_VICTORY',
});

/**
 * @param {string} type
 * @param {number} seq
 * @param {any} payload
 * @returns {MessageEnvelope}
 */
export function envelope(type, seq, payload) {
  return { v: GAME_VERSION, type, seq, payload };
}

/**
 * @param {{ v?: string } | null | undefined} env
 * @returns {boolean}
 */
export function isVersionCompatible(env) {
  if (!env) return false;
  return env.v === GAME_VERSION;
}

/**
 * Compact per-faction command posture: `{ FACTION: [globalStance, localOrder] }`.
 * @param {any} state
 * @returns {Record<string, number[]>}
 */
function encodeTactics(state) {
  const out = {};
  const factions = state.activeFactions || [];
  const records = state.factionTactics || {};
  for (const faction of factions) {
    const record = records[faction];
    if (record) out[faction] = [record.globalStance, record.localOrder];
  }
  return out;
}

/**
 * Host -> guest snapshot. Reads state but never mutates it.
 * @param {any} state
 * @returns {any}
 */
export function encodeSnapshot(state) {
  const chunkStates = [];
  for (const c of state.world.chunks.values()) {
    const safehouse = c.safehouse;
    chunkStates.push([
      c.cx,
      c.cy,
      c.faction,
      Math.round(c.captureProgress * 100) / 100,
      c.capturingFaction || '',
      safehouse ? (safehouse.status === 'building' ? 2 : 1) : 0,
      safehouse && safehouse.status === 'building' ? Number(safehouse.readyTick) || 0 : 0,
    ]);
  }

  const npcStates = state.npcs.map((u) => [
    u.id,
    u.faction,
    u.rank,
    Math.round(u.x * 10) / 10,
    Math.round(u.y * 10) / 10,
    Math.round(u.facing * 100) / 100,
    Math.round(u.hp),
    u.maxHp,
    Math.round(u.armor || 0),
    u.maxArmor || 0,
    u.slashAnimTimer > 0 ? 1 : 0,
    u.muzzleFlashTimer > 0 ? 1 : 0,
    u.humanPeerId || '',
    u.ammo ?? 0,
    Math.round((u.reloadTimer || 0) * 10) / 10,
    u.weapon === 'mp9' ? 3 : u.weapon === 'pistol' ? 1 : u.weapon === 'molotov' ? 2 : 0,
    u.pistolOwned ? 1 : 0,
    u.mp9Owned ? 1 : 0,
    u.spareMags == null ? -1 : u.spareMags,
    u.pistolMags == null ? -1 : u.pistolMags,
    u.mp9Mags == null ? -1 : u.mp9Mags,
    u.molotovOwned ? 1 : 0,
    Math.max(0, Math.floor(u.bottles || 0)),
    Math.round((u.molotovCooldown || 0) * 10) / 10,
    Math.round((u.burnTimer || 0) * 10) / 10,
  ]);

  const fireStates = (state.fires || []).map((f) => [
    f.id,
    Math.round(f.x),
    Math.round(f.y),
    f.radius,
    Math.round((f.remaining || 0) * 10) / 10,
    Math.round((f.delay || 0) * 10) / 10,
    f.faction,
  ]);

  return {
    gameHour: state.gameHour,
    tickTimer: Math.round(state.tickTimer * 100) / 100,
    raining: state.weather?.raining ? 1 : 0,
    treasuries: { ...state.treasuries },
    factionAlive: { ...state.factionAlive },
    kills: { ...state.factionKills },
    deaths: { ...state.factionDeaths },
    killHeat: { ...(state.factionKillHeat || {}) },
    tactics: encodeTactics(state),
    playerBoss: {
      x: Math.round(state.player.x * 10) / 10,
      y: Math.round(state.player.y * 10) / 10,
      facing: Math.round(state.player.facing * 100) / 100,
      hp: Math.round(state.player.hp),
      maxHp: state.player.maxHp,
      armor: Math.round(state.player.armor),
      maxArmor: state.player.maxArmor,
      alive: state.player.alive,
      slash: state.player.slashAnimTimer > 0 ? 1 : 0,
      shoot: state.player.muzzleFlashTimer > 0 ? 1 : 0,
      ammo: state.player.ammo,
      reload: Math.round((state.player.reloadTimer || 0) * 10) / 10,
      weapon: state.player.weapon === 'mp9' ? 3 : state.player.weapon === 'pistol' ? 1 : state.player.weapon === 'molotov' ? 2 : 0,
      pistol: state.player.pistolOwned ? 1 : 0,
      mp9: state.player.mp9Owned ? 1 : 0,
      mags: state.player.spareMags == null ? -1 : state.player.spareMags,
      pistolMags: state.player.pistolMags == null ? -1 : state.player.pistolMags,
      mp9Mags: state.player.mp9Mags == null ? -1 : state.player.mp9Mags,
      molotov: state.player.molotovOwned ? 1 : 0,
      bottles: Math.max(0, Math.floor(state.player.bottles || 0)),
      molotovCd: Math.round((state.player.molotovCooldown || 0) * 10) / 10,
      burn: Math.round((state.player.burnTimer || 0) * 10) / 10,
    },
    fires: fireStates,
    chunks: chunkStates,
    npcs: npcStates,
  };
}

/**
 * Guest -> apply boundary. Accepts the plain object/array payload from the wire.
 * @param {any} payload
 * @returns {any | null}
 */
export function decodeSnapshot(payload) {
  if (!payload || typeof payload !== 'object') return null;
  return payload;
}
