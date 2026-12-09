// Shared mutable game state for the current match.
//
// Every cross-module mutable value lives here as a property of this single `state`
// object. `createGameState()` is the single source for a fresh match; `initWorld`
// copies it onto the exported singleton so importers keep the same object identity.
//
// `state.world` is null until main.js assigns the CityMap instance, and `state.net`
// is null until main.js assigns the multiplayer bridge.

import { Faction, UnitRank } from '../config/enums.js';
import {
  BOSS_MAX_HP,
  INCOME_TIERS,
  MAX_BOSS_ARMOR,
  RANK_STATS,
  UNIT_CAPS,
  clampMatchUnitCaps,
  defaultSpawnCaps,
} from '../config/balance.js';
import { DEFAULT_GRID_SIZE, DEFAULT_TICK_DURATION, TILE_SIZE } from '../config/constants.js';
import {
  ALL_FACTION_SLOTS,
  DEFAULT_SINGLE_BOSS_NAME,
  clampFactionCount,
  defaultPalettesForOrgs,
  ensureUniqueOrgs,
  ensureUniquePalettes,
  getActiveFactionSlots,
} from '../config/organizations.js';
import { createFactionTactics } from '../config/tactics.js';
import { createWeatherState } from './weather.js';

const DEFAULT_ORG_ROSTER = ['COSA_NOSTRA', 'BRATVA', 'TRIADS', 'CARTEL'];

/** Fresh aggregate/per-faction post-match statistics. */
function createMatchStats() {
  const peakTurf = {};
  const totalCashEarned = {};
  const raidsSurvived = {};
  const landmarksCaptured = {};
  for (const faction of ALL_FACTION_SLOTS) {
    peakTurf[faction] = 0;
    totalCashEarned[faction] = 0;
    raidsSurvived[faction] = 0;
    landmarksCaptured[faction] = 0;
  }
  return { ticksElapsed: 0, peakTurf, totalCashEarned, raidsSurvived, landmarksCaptured };
}

/**
 * Build a complete fresh state object for a new match.
 *
 * `config` mirrors the `initWorld` arguments: `gridSize`, `tickDuration`,
 * `incomeTier`, `factionCount`, `orgRoster`, `paletteRoster`, `seed`, `autoStart`,
 * plus the long-lived `world` and `net` references that a reset must preserve.
 */
export function createGameState(config = {}) {
  const currentGridSize = Math.max(5, Math.min(25, config.gridSize ?? DEFAULT_GRID_SIZE));
  const tickDuration = Math.max(10, Math.min(30, config.tickDuration ?? DEFAULT_TICK_DURATION));
  const currentIncomeTier = INCOME_TIERS[config.incomeTier] ? config.incomeTier : 'HIGH';
  const activeFactionCount = clampFactionCount(config.factionCount);
  const selectedFactionOrgs = ensureUniqueOrgs(config.orgRoster ?? DEFAULT_ORG_ROSTER);
  const selectedFactionPalettes = ensureUniquePalettes(
    config.paletteRoster ?? defaultPalettesForOrgs(selectedFactionOrgs)
  );
  const activeFactions = getActiveFactionSlots(activeFactionCount);
  const matchUnitCaps = clampMatchUnitCaps(currentGridSize, config.unitCaps);
  const playerDefaultCaps = defaultSpawnCaps(matchUnitCaps, UNIT_CAPS.humanCapFraction);
  const aiDefaultCaps = defaultSpawnCaps(matchUnitCaps, 1);

  const treasuries = {};
  const factionAlive = {};
  const factionKills = {};
  const factionDeaths = {};
  const factionTactics = {};
  for (const faction of ALL_FACTION_SLOTS) {
    const isActive = activeFactions.includes(faction);
    treasuries[faction] = isActive ? 5000 : 0;
    factionAlive[faction] = isActive;
    factionKills[faction] = 0;
    factionDeaths[faction] = 0;
    factionTactics[faction] = createFactionTactics();
  }
  factionAlive[Faction.POLICE] = true;
  factionKills[Faction.POLICE] = 0;
  factionDeaths[Faction.POLICE] = 0;

  const factionKillHeat = {};
  const policeRaids = {};
  for (const faction of activeFactions) {
    factionKillHeat[faction] = 0;
    policeRaids[faction] = { cooldown: 0, reprisalCooldown: 0, wasActive: false };
  }

  const playerSpawnX = 1.5 * TILE_SIZE;
  const playerSpawnY = 1.5 * TILE_SIZE;
  const bossStats = RANK_STATS[UnitRank.BOSS];

  return {
    // --- world / entities ---------------------------------------------------
    world: config.world ?? null,
    npcs: [],
    fires: [],
    nextFireId: 1,
    fireTickTimer: 0.5,
    floatingTexts: [],
    eventFeed: [],
    spatialBuckets: new Map(),
    bucketPool: [],
    bucketedUnits: new Set(),
    bucketSeen: new Set(),
    bucketSpatialMap: null,
    bucketCollisionMap: null,
    bucketNpcCount: -1,
    bucketsDirty: true,
    collisionBuckets: new Map(),
    collisionBucketPool: [],
    nextNpcId: 1,
    astarBudgetThisFrame: 0,

    // --- factions / economy -------------------------------------------------
    treasuries,
    factionAlive,
    factionKills,
    factionDeaths,
    factionTactics,
    factionKillHeat,
    policeRaids,
    economySummaryCache: null,
    economySummaryDirty: true,

    // --- local player boss --------------------------------------------------
    player: {
      id: 0,
      faction: Faction.PLAYER,
      rank: UnitRank.BOSS,
      control: 'local',
      x: playerSpawnX,
      y: playerSpawnY,
      targetX: null,
      targetY: null,
      path: null,
      pathTimer: 0,
      bodyRadius: bossStats.radius,
      speed: bossStats.speedHuman,
      facing: 0,
      hp: bossStats.hp,
      maxHp: bossStats.hp,
      armor: bossStats.startArmor,
      maxArmor: bossStats.maxArmor,
      armorCooldown: 0,
      sprintTimer: 0,
      sprintCooldown: 0,
      isSprinting: false,
      minDmg: bossStats.minDmg,
      maxDmg: bossStats.maxDmg,
      alive: !config.spectatorMode,
      attackCooldown: 0,
      slashAnimTimer: 0,
      muzzleFlashTimer: 0,
      hitFlashTimer: 0,
      weapon: 'knife',
      pistolOwned: false,
      ammo: 0,
      spareMags: 0,
      pistolAmmo: 0,
      pistolMags: 0,
      mp9Owned: false,
      mp9Ammo: 0,
      mp9Mags: 0,
      molotovOwned: false,
      bottles: 0,
      molotovCooldown: 0,
      burnTimer: 0,
      burnFaction: null,
      reloadTimer: 0,
      reloadWeapon: null,
    },
    camera: {
      x: playerSpawnX,
      y: playerSpawnY,
    },
    mouse: {
      screenX: null,
      screenY: null,
      inside: false,
    },
    mouseFiring: false,
    aimWorldX: 0,
    aimWorldY: 0,
    aimInside: false,
    buyMenuOpen: false,
    ordersMenu: null,
    keys: new Set(),
    sprintButtonHeld: false,

    // --- match configuration ------------------------------------------------
    playerBossName: config.playerBossName ?? DEFAULT_SINGLE_BOSS_NAME,
    activeFactions,
    selectedFactionOrgs,
    selectedFactionPalettes,
    activeFactionCount,
    currentGridSize,
    tickDuration,
    currentIncomeTier,
    currentWorldSeed: config.seed ?? null,
    matchStats: createMatchStats(),

    // --- recruitment --------------------------------------------------------
    matchUnitCaps,
    playerSpawnCaps: { ...playerDefaultCaps },
    // Per-faction recruitment preferences (used by remote human players in multiplayer)
    factionRecruitmentPrefs: {
      [Faction.PLAYER]: { autoSoldier: true, autoCaptain: true, autoUnderboss: true, caps: { ...playerDefaultCaps } },
      [Faction.RIVAL_1]: { autoSoldier: true, autoCaptain: true, autoUnderboss: true, caps: { ...aiDefaultCaps } },
      [Faction.RIVAL_2]: { autoSoldier: true, autoCaptain: true, autoUnderboss: true, caps: { ...aiDefaultCaps } },
      [Faction.RIVAL_3]: { autoSoldier: true, autoCaptain: true, autoUnderboss: true, caps: { ...aiDefaultCaps } },
    },
    autoRecruitSoldier: true,
    autoRecruitCaptain: true,
    autoRecruitUnderboss: true,

    // --- match / UI flags & timers -----------------------------------------
    gameStarted: Boolean(config.autoStart),
    isSpectating: Boolean(config.spectatorMode),
    spectatorMode: Boolean(config.spectatorMode),
    tutorialMode: false,
    tutorial: null,
    radarExpanded: false,
    spectateFollowFaction: null,
    simSpeedMultiplier: 1,
    gameOver: false,
    victoryShown: false,
    cityFreeShown: false,
    policeVictoryShown: false,
    tickTimer: 0,
    gameHour: 19,
    weather: createWeatherState(config.seed ?? 1),
    hudUpdateTimer: 0,
    minimapCacheTimer: 1.0,
    tacticsTimer: 0,
    depenetrationTimer: 0,
    captureCleanupTimer: 0,

    // --- multiplayer bridge (assigned by main.js after mpNet init) ----------
    net: config.net ?? null,
  };
}

// The exported singleton keeps its identity for every importer across match resets.
export const state = createGameState();

// ---------------------------------------------------------------------------
// Unit views. `state.player` stays a separate singleton and `state.npcs` stays
// non-player-only; these helpers are for systems that genuinely need every
// combatant, without making either collection the other's source of truth.
// ---------------------------------------------------------------------------

/** Visit the living local player first, then every non-player unit. */
export function forEachUnit(fn) {
  if (state.player.alive) fn(state.player);
  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (unit) fn(unit);
  }
}

/** Resolve any unit by id, including the local player (id 0). */
export function getUnitById(id) {
  if (state.player.id === id) return state.player;
  for (let i = 0; i < state.npcs.length; i++) {
    if (state.npcs[i].id === id) return state.npcs[i];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Local faction / boss selectors (moved from main.js)
// ---------------------------------------------------------------------------

// Reused when the local rival boss is dead/removed; avoids allocating per call.
const deadLocalBoss = {
  x: 0,
  y: 0,
  facing: 0,
  hp: 0,
  maxHp: BOSS_MAX_HP,
  armor: 0,
  maxArmor: MAX_BOSS_ARMOR,
  alive: false,
  attackCooldown: 0,
  armorCooldown: 0,
  sprintTimer: 0,
  sprintCooldown: 0,
  isSprinting: false,
  targetX: null,
  targetY: null,
  weapon: 'none',
  pistolOwned: false,
  mp9Owned: false,
};

export function getLocalFaction() {
  return state.net && state.net.isActive() ? state.net.localFaction : Faction.PLAYER;
}

export function getLocalBoss() {
  const faction = getLocalFaction();
  if (faction === Faction.PLAYER && !state.spectatorMode) return state.player;
  const bossNpc = state.npcs.find((n) => n.faction === faction && n.rank === UnitRank.BOSS);
  if (bossNpc) return bossNpc;
  deadLocalBoss.x = state.camera.x;
  deadLocalBoss.y = state.camera.y;
  return deadLocalBoss;
}

export function isLocalBossAlive() {
  const faction = getLocalFaction();
  if (faction === Faction.PLAYER && !state.spectatorMode) return state.player.alive;
  return Boolean(
    state.factionAlive[faction] &&
      state.npcs.some((n) => n.faction === faction && n.rank === UnitRank.BOSS)
  );
}

/**
 * Resolve the living Boss for any faction (spectator camera follow target).
 * The local player counts for PLAYER outside spectator mode; otherwise the
 * faction's Boss NPC must still be alive in `state.npcs`.
 */
export function getBossForFaction(faction) {
  if (faction === Faction.PLAYER && !state.spectatorMode && state.player.alive) {
    return state.player;
  }
  for (let i = 0; i < state.npcs.length; i++) {
    const unit = state.npcs[i];
    if (!unit || unit.faction !== faction || unit.rank !== UnitRank.BOSS) continue;
    if (unit.alive === false || unit.hp <= 0) continue;
    return unit;
  }
  return null;
}

/** Faction that drives the top-bar readouts: followed faction while spectating. */
export function getHudFaction() {
  if (state.isSpectating && state.spectateFollowFaction) return state.spectateFollowFaction;
  return getLocalFaction();
}

/** Boss that drives the top-bar HP/armor readouts for the focused faction. */
export function getHudBoss() {
  const faction = getHudFaction();
  if (faction === Faction.PLAYER && !state.spectatorMode) return state.player;
  const boss = getBossForFaction(faction);
  if (boss) return boss;
  deadLocalBoss.x = state.camera.x;
  deadLocalBoss.y = state.camera.y;
  return deadLocalBoss;
}

/** Whether the focused HUD boss is currently alive. */
export function isHudBossAlive() {
  const faction = getHudFaction();
  if (faction === Faction.PLAYER && !state.spectatorMode) return state.player.alive;
  return Boolean(getBossForFaction(faction));
}
