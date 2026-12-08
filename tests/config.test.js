// Config tests: enums, balance tables, organizations and helper invariants.
import { test, assert, assertEqual, assertDeepEqual } from './harness.js';
import {
  CHUNK_SIZE,
  TILE_SIZE,
  CHUNK_PX,
  DEFAULT_GRID_SIZE,
  DEFAULT_TICK_DURATION,
  MAX_PISTOL_RANGE,
  MAX_MP9_RANGE,
  HIT_FLASH_DURATION,
  SIM_DT,
  MAX_FRAME_DELTA,
  MAX_SIM_STEPS,
} from '../src/config/constants.js';
import { INCOME_TIERS } from '../src/config/balance.js';
import { TileType, PropType, Faction, UnitRank } from '../src/config/enums.js';
import {
  ORGANIZATIONS,
  ALL_ORG_IDS,
  FACTION_PALETTES,
  ALL_PALETTE_IDS,
  DEFAULT_PALETTE_ID,
  DEFAULT_SINGLE_BOSS_NAME,
  DEFAULT_SKIN_COLOR,
  FACTION_META,
  ALL_FACTION_SLOTS,
  RANK_LABELS,
  applyPalette,
  defaultAiBossName,
  defaultHumanBossName,
  defaultPalettesForOrgs,
  ensureUniqueOrgs,
  ensureUniquePalettes,
  getActiveFactionSlots,
  sanitizeBossName,
  clampFactionCount,
  skinColorFor,
} from '../src/config/organizations.js';

test('config: geometry constants are consistent', () => {
  assertEqual(CHUNK_PX, CHUNK_SIZE * TILE_SIZE);
  assert(CHUNK_SIZE > 0 && TILE_SIZE > 0);
  assertEqual(DEFAULT_GRID_SIZE, 15);
  assertEqual(DEFAULT_TICK_DURATION, 10);
  assertEqual(MAX_PISTOL_RANGE, 600);
  assertEqual(MAX_MP9_RANGE, 700);
  assertEqual(HIT_FLASH_DURATION, 0.16);
  assertEqual(SIM_DT, 1 / 120);
  assertEqual(MAX_FRAME_DELTA, 0.25);
  assert(MAX_SIM_STEPS >= 1 && MAX_SIM_STEPS <= 15, `unexpected max steps: ${MAX_SIM_STEPS}`);
});

test('config: enums have unique values', () => {
  for (const enumDef of [TileType, PropType, Faction, UnitRank]) {
    const values = Object.values(enumDef);
    assertEqual(new Set(values).size, values.length);
  }
});

test('config: faction count clamps to 2..4 (invalid falls back to 4)', () => {
  assertEqual(clampFactionCount(2), 2);
  assertEqual(clampFactionCount(3), 3);
  assertEqual(clampFactionCount(4), 4);
  assertEqual(clampFactionCount('3'), 3);
  assertEqual(clampFactionCount(1), 2);
  assertEqual(clampFactionCount(9), 4);
  assertEqual(clampFactionCount(undefined), 4);
  assertEqual(clampFactionCount(0), 4);
});

test('config: active faction slots derive from the clamped count', () => {
  assertDeepEqual(getActiveFactionSlots(2), [Faction.PLAYER, Faction.RIVAL_3]);
  assertDeepEqual(getActiveFactionSlots(3), [Faction.PLAYER, Faction.RIVAL_1, Faction.RIVAL_2]);
  assertDeepEqual(getActiveFactionSlots(4), ALL_FACTION_SLOTS);
  assertDeepEqual(getActiveFactionSlots(1), getActiveFactionSlots(2));
  assertDeepEqual(getActiveFactionSlots(9), ALL_FACTION_SLOTS);
});

test('config: income tiers are ordered and valid', () => {
  assert(INCOME_TIERS.LOW.min < INCOME_TIERS.MID.min);
  assert(INCOME_TIERS.MID.min < INCOME_TIERS.HIGH.min);
  for (const [key, tier] of Object.entries(INCOME_TIERS)) {
    assert(tier.max >= tier.min, `${key} has max < min`);
    assert(tier.label, `${key} is missing a label`);
  }
});

test('config: every organization is complete', () => {
  assertEqual(ALL_ORG_IDS.length, 8);
  assertDeepEqual(RANK_LABELS, {
    BOSS: 'Boss',
    UNDERBOSS: 'Underboss',
    CAPTAIN: 'Captain',
    SOLDIER: 'Soldier',
  });
  assertEqual(ORGANIZATIONS.COSA_NOSTRA.name, 'American Mafia');
  assertEqual(ORGANIZATIONS.COSA_NOSTRA.ranks.BOSS, 'Boss');
  assertEqual(ORGANIZATIONS.BRATVA.ranks.BOSS, 'Pakhan');
  assertEqual(ORGANIZATIONS.YAKUZA.name, 'Japanese Yakuza');
  assertEqual(ORGANIZATIONS.YAKUZA.short, 'Japanese Yakuza');
  assertEqual(ORGANIZATIONS.TRIADS.ranks.BOSS, 'Shan Chu');
  assertEqual(ORGANIZATIONS.NDRANGHETA.name, 'Sicilian Mafia');
  assertEqual(ORGANIZATIONS.NDRANGHETA.ranks.BOSS, 'Capofamiglia');
  assertEqual(ORGANIZATIONS.CARTEL.name, 'Mexican Cartel');
  assertEqual(ORGANIZATIONS.CARTEL.ranks.BOSS, 'Patrón');
  assertEqual(ORGANIZATIONS.NIGERIAN_AYE.name, 'Nigerian Aye');
  assertEqual(ORGANIZATIONS.NIGERIAN_AYE.ranks.BOSS, 'Axe Head');
  assertEqual(ORGANIZATIONS.NIGERIAN_AYE.ranks.UNDERBOSS, 'Chief Priest');
  assertEqual(ORGANIZATIONS.NIGERIAN_AYE.ranks.CAPTAIN, 'Chief Butcher');
  assertEqual(ORGANIZATIONS.NIGERIAN_AYE.ranks.SOLDIER, 'Axemen');
  assertEqual(ORGANIZATIONS.MOCRO_MAFFIA.name, 'Mocro Maffia');
  assertEqual(ORGANIZATIONS.MOCRO_MAFFIA.ranks.BOSS, 'De Baas');
  assertEqual(ORGANIZATIONS.MOCRO_MAFFIA.ranks.UNDERBOSS, 'Rechterhand');
  assertEqual(ORGANIZATIONS.MOCRO_MAFFIA.ranks.CAPTAIN, 'Makelaar');
  assertEqual(ORGANIZATIONS.MOCRO_MAFFIA.ranks.SOLDIER, 'Uitvoerders');
  for (const id of ALL_ORG_IDS) {
    const org = ORGANIZATIONS[id];
    assert(org, `missing organization ${id}`);
    assertEqual(org.id, id);
    assertEqual(org.short, org.name, `${id} should use the full syndicate name everywhere`);
    assert(org.name && org.short && org.palette);
    assert(FACTION_PALETTES[org.palette], `${id} has an invalid default palette`);
    assert(Array.isArray(org.skins) && org.skins.length > 0, `${id} is missing skin tones`);
    for (const skin of org.skins) {
      assert(/^#[0-9a-f]{6}$/i.test(skin), `${id} has an invalid skin tone: ${skin}`);
    }
    assert(org.style, `${id} is missing a unit style`);
    for (const key of ['hat', 'soldierHat', 'face', 'collar', 'prop']) {
      assert(
        typeof org.style[key] === 'string' && org.style[key],
        `${id} is missing unit style.${key}`
      );
    }
    for (const rank of [UnitRank.BOSS, UnitRank.UNDERBOSS, UnitRank.CAPTAIN, UnitRank.SOLDIER]) {
      assert(org.ranks[rank], `${id} is missing rank name ${rank}`);
    }
  }
});

test('config: seat palettes are visually distinct from each other and Police', () => {
  const rgb = (value) => {
    const raw = String(value).replace('#', '');
    return [
      parseInt(raw.slice(0, 2), 16),
      parseInt(raw.slice(2, 4), 16),
      parseInt(raw.slice(4, 6), 16),
    ];
  };
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  assertEqual(ALL_PALETTE_IDS.length, 6);

  for (const key of ['coat', 'accent', 'badge']) {
    for (let i = 0; i < ALL_PALETTE_IDS.length; i++) {
      for (let j = i + 1; j < ALL_PALETTE_IDS.length; j++) {
        const a = ALL_PALETTE_IDS[i];
        const b = ALL_PALETTE_IDS[j];
        const d = distance(rgb(FACTION_PALETTES[a][key]), rgb(FACTION_PALETTES[b][key]));
        assert(
          d >= 45,
          `${a} and ${b} ${key} colors are too close (RGB distance ${d.toFixed(1)})`
        );
      }
    }
    for (const id of ALL_PALETTE_IDS) {
      const d = distance(
        rgb(FACTION_PALETTES[id][key]),
        rgb(FACTION_META[Faction.POLICE][key])
      );
      assert(d >= 45, `${id} ${key} is too close to Police (RGB distance ${d.toFixed(1)})`);
    }
  }

  for (const id of ALL_PALETTE_IDS) {
    const palette = FACTION_PALETTES[id];
    assertEqual(palette.id, id);
    assert(palette.name && palette.badge && palette.coat && palette.accent);
    assert(palette.tint.startsWith('rgba(') && palette.border.startsWith('rgba('));
  }
  assertEqual(DEFAULT_PALETTE_ID, 'LIME');
});

test('config: palette rosters stay unique for every seat count', () => {
  assertDeepEqual(
    ensureUniquePalettes(['LIME', 'LIME', 'NOPE', 'ROSE']),
    ['LIME', 'SKY', 'ROSE', 'AMBER']
  );
  assertDeepEqual(ensureUniquePalettes([]), ['LIME', 'SKY', 'ROSE', 'AMBER']);
  assertDeepEqual(
    ensureUniquePalettes(['TEAL', 'LIME', 'SKY', 'ROSE']),
    ['TEAL', 'LIME', 'SKY', 'ROSE'],
    'a valid unique roster keeps its order'
  );
  assertDeepEqual(
    defaultPalettesForOrgs(['COSA_NOSTRA', 'BRATVA', 'TRIADS', 'CARTEL']),
    ['LIME', 'SKY', 'AMBER', 'TEAL']
  );
  assertDeepEqual(
    defaultPalettesForOrgs(['NIGERIAN_AYE', 'MOCRO_MAFFIA', 'COSA_NOSTRA', 'TRIADS']),
    ['LIME', 'AMBER', 'SKY', 'ROSE'],
    'shared organization defaults resolve to the next free palette'
  );
});

test('config: applyPalette changes only the seat colors, not the organization', () => {
  const meta = applyPalette(ORGANIZATIONS.NIGERIAN_AYE, 'SKY');
  assertEqual(meta.id, 'NIGERIAN_AYE');
  assertEqual(meta.name, 'Nigerian Aye');
  assertEqual(meta.paletteId, 'SKY');
  assertEqual(meta.paletteName, 'Sky');
  assertEqual(meta.badge, FACTION_PALETTES.SKY.badge);
  assertEqual(meta.coat, FACTION_PALETTES.SKY.coat);
  assertEqual(meta.accent, FACTION_PALETTES.SKY.accent);
  assertEqual(meta.tint, FACTION_PALETTES.SKY.tint);
  assertEqual(meta.border, FACTION_PALETTES.SKY.border);
  assertEqual(applyPalette(ORGANIZATIONS.YAKUZA).paletteId, 'ROSE');
  assertEqual(applyPalette(ORGANIZATIONS.YAKUZA, 'NOPE').paletteId, 'ROSE');
});

test('config: faction unit styles are unique cosmetic signatures', () => {
  const signatures = ALL_ORG_IDS.map((id) => {
    const style = ORGANIZATIONS[id].style;
    return [style.hat, style.soldierHat, style.face, style.collar, style.prop].join('|');
  });
  assertEqual(new Set(signatures).size, ALL_ORG_IDS.length);
  assertEqual(ORGANIZATIONS.COSA_NOSTRA.style.hat, 'fedora');
  assertEqual(ORGANIZATIONS.BRATVA.style.hat, 'ushanka');
  assertEqual(ORGANIZATIONS.NDRANGHETA.style.hat, 'coppola');
  assertEqual(ORGANIZATIONS.MOCRO_MAFFIA.style.hat, 'hood');
});

test('config: skin palettes keep the documented base tones', () => {
  assertEqual(ORGANIZATIONS.COSA_NOSTRA.skins[0], '#DFAF92');
  assertEqual(ORGANIZATIONS.NDRANGHETA.skins[0], '#D8B08C');
  assertEqual(ORGANIZATIONS.YAKUZA.skins[0], '#EDD1B0');
  assertEqual(ORGANIZATIONS.TRIADS.skins[0], '#E0B88A');
  assertEqual(ORGANIZATIONS.CARTEL.skins[0], '#BA825A');
  assertEqual(ORGANIZATIONS.NIGERIAN_AYE.skins[0], '#5C3824');
  assertEqual(ORGANIZATIONS.BRATVA.skins[0], '#E3BFA4');
  assertEqual(ORGANIZATIONS.MOCRO_MAFFIA.skins[0], '#8F6B47');
  assertEqual(DEFAULT_SKIN_COLOR, '#C99B72');
});

test('config: skinColorFor is stable and stays inside the faction palette', () => {
  for (const id of ALL_ORG_IDS) {
    const palette = ORGANIZATIONS[id].skins;
    const first = skinColorFor(id, 42);
    assertEqual(first, skinColorFor(id, 42), `${id} skin tone must be stable`);
    assert(palette.includes(first), `${id} returned a tone outside its palette: ${first}`);
  }
  assertEqual(skinColorFor('NOPE', 1), DEFAULT_SKIN_COLOR);
  const tones = new Set();
  for (let id = 1; id <= 12; id++) tones.add(skinColorFor('COSA_NOSTRA', id));
  assert(tones.size > 1, 'sequential unit ids should not all share one tone');
});

test('config: boss name defaults and sanitizing', () => {
  assertEqual(DEFAULT_SINGLE_BOSS_NAME, 'Player');
  assertEqual(defaultHumanBossName(0), 'Player1');
  assertEqual(defaultHumanBossName(1), 'Player2');
  assertEqual(defaultHumanBossName(3), 'Player4');
  assertEqual(defaultAiBossName(1), 'AI 1');
  assertEqual(defaultAiBossName(3), 'AI 3');
  assertEqual(sanitizeBossName('  <Vito>  '), 'Vito');
  assertEqual(sanitizeBossName('', 'Player'), 'Player');
  assertEqual(sanitizeBossName('A'.repeat(30)).length, 16);
});

test('config: faction meta covers neutral and every faction slot', () => {
  assert(FACTION_META[Faction.NEUTRAL], 'neutral meta missing');
  for (const faction of ALL_FACTION_SLOTS) {
    const meta = FACTION_META[faction];
    assert(meta, `faction meta missing for ${faction}`);
    assert(meta.ranks.BOSS && meta.badge && meta.coat && meta.accent);
  }
  assertEqual(ALL_FACTION_SLOTS.length, 4);
});

test('config: police faction has its own meta and cop rank', () => {
  const meta = FACTION_META[Faction.POLICE];
  assert(meta, 'police meta missing');
  assertEqual(meta.name, 'Police');
  assertEqual(meta.ranks[UnitRank.COP], 'Cop');
  assertEqual(meta.ranks[UnitRank.SPECIAL_FORCE], 'Special Force');
  assert(meta.badge && meta.coat && meta.accent);
  assertEqual(Faction.POLICE, 'POLICE');
  assertEqual(UnitRank.COP, 'COP');
  assertEqual(UnitRank.SPECIAL_FORCE, 'SPECIAL_FORCE');
});

test('organizations: ensureUniqueOrgs returns 4 unique valid orgs', () => {
  const cases = [
    ['COSA_NOSTRA', 'BRATVA', 'TRIADS', 'CARTEL'],
    ['COSA_NOSTRA', 'COSA_NOSTRA', 'COSA_NOSTRA', 'COSA_NOSTRA'],
    ['BRATVA', undefined, 'NOPE', 'BRATVA'],
    ['CARTEL', 'COSA_NOSTRA', 'BRATVA', 'TRIADS'],
    [],
    undefined,
    null,
  ];
  for (const input of cases) {
    const result = ensureUniqueOrgs(input);
    assertEqual(result.length, 4);
    assertEqual(new Set(result).size, 4);
    for (const id of result) {
      assert(ORGANIZATIONS[id], `invalid org id returned: ${id}`);
    }
  }
});

test('organizations: ensureUniqueOrgs keeps a valid input order', () => {
  const input = ['CARTEL', 'BRATVA', 'COSA_NOSTRA', 'TRIADS'];
  assertDeepEqual(ensureUniqueOrgs(input), input);
});
