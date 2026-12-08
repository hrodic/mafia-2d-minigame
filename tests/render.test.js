// Render layer tests: canvas sizing, primitive drawing and full-frame smoke tests.
import { test, assert, assertEqual } from './harness.js';
import { Faction, LandmarkType, UnitRank } from '../src/config/enums.js';
import { ALL_FACTION_SLOTS, FACTION_META, ORGANIZATIONS } from '../src/config/organizations.js';
import { TILE_SIZE, CHUNK_PX } from '../src/config/constants.js';
import { state } from '../src/core/state.js';
import { CityMap } from '../src/world/city.js';
import { ASPHALT_COLOR, DistrictChunk } from '../src/world/chunk.js';
import { canvas, ctx, minimapCanvas } from '../src/render/canvas.js';
import { resetEffects } from '../src/render/effects.js';
import { resizeCanvas, render, formatBossLabel, getGroundCacheStats } from '../src/render/renderer.js';
import { drawBuilding, drawProp, drawStreetlightGlows, isWindowLit, windowLightAlpha, buildingOccludesUnit, drawStreetDetail, buildingWallHeight } from '../src/render/world.js';
import { updateAndDrawRain, lampIntensityAt, sunIntensityAt, drawAmbientLight } from '../src/render/weather.js';
import {
  createWeatherState,
  updateWeatherForHour,
  isRaining,
  isDayHour,
  rainChanceForHour,
} from '../src/core/weather.js';
import { drawCharacter, drawCharacterBadge, drawDeadBody } from '../src/render/characters.js';
import { renderMinimap, setMinimapExpanded } from '../src/render/minimap.js';
import { drawCityEdge, edgeThemesForSeed } from '../src/render/cityEdge.js';
import { drawLandmarkFacade, landmarkBuildingForChunk, landmarkFacadeInfo } from '../src/render/landmarkFacade.js';
import {
  drawSemaphore,
  semaphorePhaseAt,
  SEMAPHORE_GREEN_SECONDS,
  SEMAPHORE_AMBER_SECONDS,
  SEMAPHORE_RED_SECONDS,
} from '../src/render/semaphore.js';

const STATE_KEYS = [
  'world',
  'player',
  'camera',
  'npcs',
  'mouse',
  'minimapCacheTimer',
  'floatingTexts',
  'net',
  'currentWorldSeed',
  'gameHour',
  'tickTimer',
  'tickDuration',
  'weather',
];
const GENERATION = {
  seed: 5150,
  gridSize: 15,
  incomeTier: 'HIGH',
  activeFactions: ALL_FACTION_SLOTS,
};

function makePlayer(overrides = {}) {
  return {
    x: 330,
    y: 330,
    hp: 400,
    maxHp: 400,
    armor: 0,
    maxArmor: 300,
    alive: true,
    facing: 0,
    speed: 225,
    minDmg: 20,
    maxDmg: 40,
    attackCooldown: 0,
    slashAnimTimer: 0,
    muzzleFlashTimer: 0,
    hitFlashTimer: 0,
    armorCooldown: 0,
    sprintTimer: 0,
    sprintCooldown: 0,
    isSprinting: false,
    targetX: null,
    targetY: null,
    ...overrides,
  };
}

function withRenderState(opts, fn) {
  const saved = {};
  for (const key of STATE_KEYS) saved[key] = state[key];

  const map = opts.map || new CityMap(GENERATION);
  if (opts.prepareMap) opts.prepareMap(map);
  state.world = map;
  state.player = opts.player || makePlayer();
  state.camera = { x: state.player.x, y: state.player.y };
  state.npcs = opts.npcs || [];
  state.mouse = { screenX: null, screenY: null, inside: false };
  state.minimapCacheTimer = 1.0;
  state.floatingTexts = [];
  state.net = null;
  state.currentWorldSeed = 5150;
  state.gameHour = 12;
  state.tickTimer = 0;
  state.tickDuration = 15;
  state.weather = opts.weather || { raining: false };
  resetEffects();

  try {
    return fn({ map });
  } finally {
    for (const key of STATE_KEYS) state[key] = saved[key];
    resetEffects();
  }
}

test('render: resizeCanvas sizes the canvas to at least the minimum', () => {
  withRenderState({}, () => {
    resizeCanvas();
    assert(canvas.width >= 320, `canvas width ${canvas.width}`);
    assert(canvas.height >= 240, `canvas height ${canvas.height}`);
  });
});

test('render: buildings and every prop type draw without throwing', () => {
  withRenderState(
    {
      prepareMap: (map) => {
        map.generateChunk(0, 0);
        map.generateChunk(1, 0);
      },
    },
    ({ map }) => {
      const chunk = map.getChunk(0, 0);
      assert(chunk.buildingRenderList.length > 0, 'chunk should have buildings');
      for (let i = 0; i < Math.min(4, chunk.buildingRenderList.length); i++) {
        drawBuilding(chunk.buildingRenderList[i]);
      }
      for (let i = 0; i < Math.min(4, chunk.propRenderList.length); i++) {
        drawProp(chunk.propRenderList[i]);
      }
      for (const prop of [1, 2, 3, 4, 5]) {
        drawProp({ wx: 10, wy: 10, prop, color: '#18181b', vertical: prop % 2 === 0, curbSide: 'N' });
      }
    }
  );
});

test('render: streetlight glows and dark asphalt establish ambient contrast', () => {
  assertEqual(ASPHALT_COLOR, '#111318');
  withRenderState({}, () => {
    const x = 120;
    const y = 120;
    state.gameHour = 23;
    state.tickTimer = 0;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const before = ctx.getImageData(x, y, 1, 1).data;
    drawStreetlightGlows([{ wx: x - 22, wy: y - 26 }]);
    const after = ctx.getImageData(x, y, 1, 1).data;
    const beforeSum = before[0] + before[1] + before[2] + before[3];
    const afterSum = after[0] + after[1] + after[2] + after[3];
    assert(afterSum > beforeSum, 'lamp glow should warm the ground pixels at night');
  });
});

test('render: lamps turn off by day and ambient light turns sunny', () => {
  assertEqual(lampIntensityAt(7), 1);
  assertEqual(lampIntensityAt(7.5), 0.5);
  assertEqual(lampIntensityAt(8), 0);
  assertEqual(lampIntensityAt(12), 0);
  assertEqual(lampIntensityAt(21), 0);
  assertEqual(lampIntensityAt(21.5), 0.5);
  assertEqual(lampIntensityAt(22), 1);
  assertEqual(lampIntensityAt(2), 1);
  assertEqual(sunIntensityAt(12), 1);

  const fills = [];
  const fakeCtx = {
    fillStyle: '',
    globalCompositeOperation: 'source-over',
    save() {},
    restore() {},
    fillRect() { fills.push(this.fillStyle); },
  };
  drawAmbientLight(fakeCtx, 800, 600, 12);
  assertEqual(fills.length, 1);
  assert(fills[0].startsWith('rgba(255, 214, 160'), fills[0]);
  fills.length = 0;
  drawAmbientLight(fakeCtx, 800, 600, 23);
  assertEqual(fills.length, 1);
  assertEqual(fills[0], 'rgba(18, 30, 52, 0.480)');

  withRenderState({}, () => {
    const x = 120;
    const y = 120;
    state.gameHour = 12;
    state.tickTimer = 0;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawStreetlightGlows([{ wx: x - 22, wy: y - 26 }]);
    assertEqual(ctx.getImageData(x, y, 1, 1).data[3], 0, 'daytime lamps should not glow');
    state.gameHour = 23;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawStreetlightGlows([{ wx: x - 22, wy: y - 26 }]);
    assert(ctx.getImageData(x, y, 1, 1).data[3] > 0, 'night lamps should glow');
  });
});

test('render: unit badges can be drawn as a separate above-world overlay', () => {
  drawCharacterBadge(100, 100, {
    label: 'Boss <Player> (American Mafia)',
    hp: 420,
    maxHp: 800,
    armor: 120,
    maxArmor: 600,
    isBoss: true,
    accentColor: '#a3e635',
  });
  drawCharacterBadge(140, 100, {
    label: 'Soldier',
    hp: 50,
    maxHp: 350,
    isBoss: false,
    accentColor: '#60a5fa',
  });
});

test('render: ground floor is taller than the upper floors', () => {
  assertEqual(buildingWallHeight(2), 42);
  assertEqual(buildingWallHeight(3), 60);
  assertEqual(buildingWallHeight(8), 150);
});

test('render: a building roof only occludes units north of its footprint', () => {
  const building = {
    wx: 0,
    wy: 0,
    sortY: TILE_SIZE,
    elev: 4,
    style: 0,
    seed: 1,
    hasSouthBuilding: false,
  };
  assert(buildingOccludesUnit(building, 10, -10), 'unit behind the roof should be occluded');
  assert(
    !buildingOccludesUnit(building, -10, -10),
    'a unit on the left sidewalk must not fade the roof'
  );
  assert(
    !buildingOccludesUnit(building, 76, -10),
    'a unit on the right sidewalk must not fade the roof'
  );
  assert(
    !buildingOccludesUnit(building, 10, 10),
    'a unit beside the building at its own row must not cut a tile away'
  );
  assert(!buildingOccludesUnit(building, 10, 200), 'south of the building is not occluded');
  assert(!buildingOccludesUnit(building, 500, -10), 'far to the side is not occluded');
  assert(
    buildingOccludesUnit({ ...building, hasSouthBuilding: true }, 10, -10),
    'a terraced building still has a roof that can cover a unit north of it'
  );
  assert(
    !buildingOccludesUnit({ ...building, elev: 0 }, 10, -10),
    'a flat building roof does not reach a unit north of it'
  );
});

test('render: edge themes are seed-driven and use four different sides', () => {
  const first = edgeThemesForSeed(1);
  const values = new Set(Object.values(first));
  assertEqual(values.size, 4, 'all four sides must use different themes');
  assertEqual(JSON.stringify(edgeThemesForSeed(1)), JSON.stringify(first), 'same seed is stable');
  const variants = new Set(
    [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => JSON.stringify(edgeThemesForSeed(seed)))
  );
  assert(variants.size > 1, 'different seeds should rearrange the themes');
  for (let seed = 1; seed <= 24; seed++) {
    const t = edgeThemesForSeed(seed);
    const sides = [t.top, t.right, t.bottom, t.left];
    const water = (theme) => theme === 'river' || theme === 'sea';
    for (let i = 0; i < 4; i++) {
      const a = sides[i];
      const b = sides[(i + 1) % 4];
      assert(
        !(water(a) && water(b)),
        `seed ${seed} has touching water sides: ${a} / ${b}`
      );
    }
  }
});

test('render: perimeter highway belt draws at the city edge', () => {
  withRenderState({}, () => {
    const originalFillRect = ctx.fillRect;
    let fills = 0;
    ctx.fillRect = function (...args) {
      fills++;
      return originalFillRect.apply(this, args);
    };
    try {
      drawCityEdge(ctx, -200, -200, canvas.width, canvas.height);
    } finally {
      ctx.fillRect = originalFillRect;
    }
    assert(fills > 0, 'the perimeter belt should draw at least one segment');
  });
});

test('render: landmark chunks select a south-facing building for a special facade', () => {
  withRenderState(
    {
      prepareMap: (map) => {
        map.generateChunk(0, 0);
      },
    },
    ({ map }) => {
      const chunk = map.getChunk(0, 0);
      chunk.landmark = LandmarkType.BANK;
      const info = landmarkFacadeInfo(chunk);
      const largest = chunk.footprints.reduce(
        (best, footprint) => (!best || footprint.area > best.area ? footprint : best),
        null
      );
      assertEqual(info.footprint, largest, 'landmarks must use the largest footprint');
      assertEqual(
        info.centerTile.wx,
        chunk.cx * CHUNK_PX + info.footprint.doorTile.x * TILE_SIZE,
        'the sign must sit on the anchor door tile'
      );
      assertEqual(
        info.centerTile.wy,
        chunk.cy * CHUNK_PX + info.footprint.doorTile.y * TILE_SIZE,
        'the sign must sit on the anchor door tile'
      );
      const building = landmarkBuildingForChunk(chunk);
      assert(building, 'a bank chunk should select a facade building');
      drawLandmarkFacade(building);
      chunk.landmark = LandmarkType.CASINO;
      drawLandmarkFacade(building);
      chunk.landmark = LandmarkType.ARMORY;
      drawLandmarkFacade(building);
      chunk.landmark = LandmarkType.PRECINCT;
      drawLandmarkFacade(building);
    }
  );
});

test('render: street detail furniture and markings draw on a generated chunk', () => {
  withRenderState(
    {
      prepareMap: (map) => {
        map.generateChunk(0, 0);
      },
    },
    ({ map }) => {
      const chunk = map.getChunk(0, 0);
      assert(Array.isArray(chunk.streetDetailList), 'street detail list missing');
      assert(chunk.streetDetailList.length > 0, 'street detail list should contain furniture');
      assert(
        !chunk.streetDetailList.some((item) => item.kind === 'trafficLight'),
        'random corner traffic lights must not duplicate the intersection semaphore'
      );
      assert(
        !chunk.streetDetailList.some(
          (item) => item.wx === TILE_SIZE && item.wy === TILE_SIZE
        ),
        'street furniture must leave the semaphore corner free'
      );
      for (const item of chunk.streetDetailList) drawStreetDetail(item);
      render();
    }
  );
});

test('render: semaphore cycle is 10s green, 2s amber and 10s red', () => {
  assertEqual(semaphorePhaseAt(0), 'green');
  assertEqual(semaphorePhaseAt(SEMAPHORE_GREEN_SECONDS - 0.01), 'green');
  assertEqual(semaphorePhaseAt(SEMAPHORE_GREEN_SECONDS), 'amber');
  assertEqual(
    semaphorePhaseAt(SEMAPHORE_GREEN_SECONDS + SEMAPHORE_AMBER_SECONDS - 0.01),
    'amber'
  );
  assertEqual(
    semaphorePhaseAt(SEMAPHORE_GREEN_SECONDS + SEMAPHORE_AMBER_SECONDS),
    'red'
  );
  assertEqual(
    semaphorePhaseAt(
      SEMAPHORE_GREEN_SECONDS + SEMAPHORE_AMBER_SECONDS + SEMAPHORE_RED_SECONDS - 0.01
    ),
    'red'
  );
  assertEqual(
    semaphorePhaseAt(
      SEMAPHORE_GREEN_SECONDS + SEMAPHORE_AMBER_SECONDS + SEMAPHORE_RED_SECONDS
    ),
    'green'
  );
  assertEqual(semaphorePhaseAt(-0.01), 'red', 'the cycle wraps safely');
});

test('render: internal intersections own one semaphore and map edges own none', () => {
  const generation = {
    seed: 7,
    gridSize: 15,
    incomeTier: 'HIGH',
    activeFactions: ALL_FACTION_SLOTS,
  };
  const internal = new DistrictChunk(1, 1, generation);
  assertEqual(internal.semaphoreList.length, 1, 'one semaphore per internal intersection');
  const semaphore = internal.semaphoreList[0];
  assertEqual(semaphore.type, 'semaphore');
  assertEqual(semaphore.wx, CHUNK_PX + TILE_SIZE);
  assertEqual(semaphore.wy, CHUNK_PX + TILE_SIZE);
  assertEqual(new DistrictChunk(0, 1, generation).semaphoreList.length, 0);
  assertEqual(new DistrictChunk(1, 0, generation).semaphoreList.length, 0);
  assertEqual(new DistrictChunk(14, 14, generation).semaphoreList.length, 1);
});

test('render: semaphore heads draw in every phase', () => {
  for (const phase of ['green', 'amber', 'red']) {
    drawSemaphore({ wx: 0, wy: 0 }, phase);
  }
});

test('render: ground cache uses bounded 7-tile patches', () => {
  withRenderState(
    {
      prepareMap: (map) => {
        map.generateChunk(0, 0);
      },
    },
    () => {
      render(0);
      const stats = getGroundCacheStats();
      assert(stats.patches > 0, 'render should cache ground patches');
      assert(stats.patches <= stats.max, 'patch cache must stay bounded');
      assert(
        stats.bytes <= stats.max * 8 * 8 * TILE_SIZE * TILE_SIZE * 4,
        'patch memory must stay under the cap'
      );
    }
  );
});

test('render: chunk ground layers and building sprites are cached', () => {
  withRenderState(
    {
      prepareMap: (map) => {
        map.generateChunk(0, 0);
      },
    },
    ({ map }) => {
      const chunk = map.getChunk(0, 0);
      const building = chunk.buildingRenderList[0];
      drawBuilding(building);
      assert(building.sprite, 'building sprite should be cached');
      const firstSprite = building.sprite;
      drawBuilding(building);
      assertEqual(building.sprite, firstSprite, 'building sprite should be reused');

      drawBuilding(building, true);
      assert(building.cutawaySprite, 'cutaway sprite should be cached');
      const firstCutaway = building.cutawaySprite;
      drawBuilding(building, true);
      assertEqual(building.cutawaySprite, firstCutaway, 'cutaway sprite should be reused');

      render();
      const firstGround = getGroundCacheStats();
      assert(firstGround.patches > 0, 'ground patches should be built on first render');
      render();
      const secondGround = getGroundCacheStats();
      assertEqual(
        secondGround.patches,
        firstGround.patches,
        'ground patches should be reused'
      );
    }
  );
});

test('render: facade window lighting stays between 15 and 25 percent', () => {
  let lit = 0;
  for (let i = 0; i < 500; i++) {
    if (isWindowLit(5150, i * TILE_SIZE, (i % 7) * TILE_SIZE, i % 5, i % 3, 0)) lit++;
  }
  assert(lit >= 75 && lit <= 125, `lit windows ${lit}/500`);
  for (let i = 0; i < 20; i++) {
    const alpha = windowLightAlpha(i * 97, i % 24, i / 3);
    assert(alpha >= 0.35 && alpha <= 0.85, `window alpha ${alpha}`);
  }
  const slowA = windowLightAlpha(12345, 0, 0, 15);
  const slowB = windowLightAlpha(12345, 0, 10, 15);
  assert(Math.abs(slowA - slowB) < 0.01, 'window flicker should take about 10 seconds');
});

test('render: rain covers both halves of the viewport', () => {
  const xs = [];
  const fakeCtx = {
    strokeStyle: '',
    lineWidth: 1,
    save() {},
    restore() {},
    beginPath() {},
    stroke() {},
    moveTo(x) { xs.push(x); },
    lineTo() {},
  };
  for (let frame = 0; frame < 300; frame++) {
    xs.length = 0;
    updateAndDrawRain(fakeCtx, 800, 600, 1 / 60, true);
  }
  const left = xs.filter((x) => x < 400).length;
  const right = xs.filter((x) => x >= 400).length;
  assert(left >= 20 && right >= 20, `rain distribution left=${left} right=${right}`);
});

test('render: rain decisions happen only at day/night boundaries', () => {
  assert(isDayHour(8) && isDayHour(21));
  assert(!isDayHour(22) && !isDayHour(7));
  assertEqual(rainChanceForHour(12), 0.25);
  assertEqual(rainChanceForHour(23), 0.5);

  let changes = 0;
  for (let seed = 0; seed < 30; seed++) {
    const weather = createWeatherState(seed);
    const day = updateWeatherForHour(weather, 8);
    assertEqual(updateWeatherForHour(weather, 9), day);
    assertEqual(updateWeatherForHour(weather, 21), day);
    const night = updateWeatherForHour(weather, 22);
    assertEqual(updateWeatherForHour(weather, 23), night);
    assertEqual(updateWeatherForHour(weather, 7), night);
    assertEqual(isRaining(weather), night);
    if (day !== night) changes++;
  }
  assert(changes > 0, 'night decisions should sometimes differ from day decisions');
});

test('render: night lamp pools reach twice the old radius', () => {
  withRenderState({}, () => {
    state.gameHour = 23;
    state.tickTimer = 0;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawStreetlightGlows([{ wx: 100, wy: 100 }]);
    const cx = 100 + TILE_SIZE / 2;
    const cy = 100 + TILE_SIZE * 0.6;
    const sample = ctx.getImageData(Math.round(cx + 80), Math.round(cy), 1, 1).data;
    assert(sample[3] > 0, 'lamp glow should extend beyond the old 64px radius');
  });
});

test('render: rain overlay is capped and can be suppressed by the schedule flag', () => {
  const counts = { moves: 0, lines: 0 };
  const fakeCtx = {
    strokeStyle: '',
    lineWidth: 1,
    save() {},
    restore() {},
    beginPath() {},
    moveTo() { counts.moves++; },
    lineTo() { counts.lines++; },
    stroke() {},
  };
  let segments = 0;
  for (let i = 0; i < 120; i++) {
    segments = updateAndDrawRain(fakeCtx, 800, 600, 1 / 60, true);
  }
  assert(segments >= 60 && segments <= 80, `rain segments ${segments}`);
  assertEqual(counts.moves, counts.lines);
  assertEqual(updateAndDrawRain(fakeCtx, 800, 600, 1 / 60, false), 0);
});

test('render: boss labels put the optional alias before the full syndicate', () => {
  assertEqual(formatBossLabel('Boss', null, 'American Mafia'), 'Boss <Player> (American Mafia)');
  assertEqual(formatBossLabel('Boss', 'Player', 'American Mafia'), 'Boss <Player> (American Mafia)');
  assertEqual(formatBossLabel('Boss', 'Hrodic', 'American Mafia'), 'Boss <Hrodic> (American Mafia)');
  assertEqual(formatBossLabel('Patrón', '', 'Mexican Cartel'), 'Patrón <Player> (Mexican Cartel)');
  assertEqual(
    formatBossLabel('Capofamiglia', 'Vito', 'Sicilian Mafia'),
    'Capofamiglia <Vito> (Sicilian Mafia)'
  );
});

test('render: characters draw in all visual states and corpses do not throw', () => {
  withRenderState({}, () => {
    const base = {
      coatColor: '#065f46',
      accentColor: '#34d399',
      label: 'Boss',
      hp: 400,
      maxHp: 400,
      armor: 0,
      maxArmor: 300,
      facing: 0,
      isBoss: true,
      isAttacking: false,
      slashProgress: 0,
      isShooting: false,
      hitFlash: false,
    };
    drawCharacter(100, 100, base);
    drawCharacter(100, 100, { ...base, facing: Math.PI / 2, isAttacking: true, slashProgress: 0.5 });
    drawCharacter(100, 100, { ...base, isBoss: false, isUnderboss: true, armor: 120, isShooting: true, weapon: 'pistol' });
    drawCharacter(100, 100, { ...base, isBoss: false, isCaptain: true, facing: -Math.PI / 2, hitFlash: true });
    drawCharacter(100, 100, { ...base, weapon: 'knife' });
    drawCharacter(100, 100, { ...base, weapon: 'knife', isAttacking: true, slashProgress: 0.35, facing: Math.PI / 2 });
    drawCharacter(100, 100, { ...base, weapon: 'pistol', isShooting: true, facing: -Math.PI / 2 });
    drawCharacter(100, 100, { ...base, weapon: 'mp9', facing: Math.PI });
    drawCharacter(100, 100, { ...base, isBoss: false, isCaptain: true, weapon: 'knife', isAttacking: true, slashProgress: 0.8 });
    drawCharacter(100, 100, { ...base, isBoss: false, facing: Math.PI });
    drawCharacter(100, 100, { ...base, hp: 50, facing: -Math.PI });
    drawDeadBody({
      x: 100,
      y: 100,
      coatColor: '#065f46',
      accentColor: '#34d399',
      isBoss: true,
      collapseDir: 1,
      tiltAngle: 0.1,
      poolRadius: 4,
      maxPoolRadius: 22,
      life: 14,
      maxLife: 14,
    });
    assert(true);
  });
});

test('render: characters use the supplied skin tone on the head', () => {
  withRenderState({}, () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawCharacter(100, 100, {
      coatColor: '#166534',
      accentColor: '#86efac',
      skinColor: '#5C3824',
      hp: 100,
      maxHp: 100,
      facing: 0,
    });
    const pixel = ctx.getImageData(100, 72, 1, 1).data;
    assertEqual(
      `${pixel[0]},${pixel[1]},${pixel[2]}`,
      '92,56,36',
      'the head should use the supplied skin tone, not the old hardcoded peach'
    );
  });
});

test('render: every faction cosmetic style draws in every facing and rank', () => {
  withRenderState({}, () => {
    const base = {
      coatColor: '#065f46',
      accentColor: '#34d399',
      skinColor: '#BA825A',
      hp: 400,
      maxHp: 400,
      armor: 0,
      maxArmor: 300,
      isAttacking: false,
      slashProgress: 0,
      isShooting: false,
      hitFlash: false,
      weapon: 'knife',
    };
    for (const id of Object.keys(ORGANIZATIONS)) {
      const style = ORGANIZATIONS[id].style;
      for (const facing of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        drawCharacter(100, 100, {
          ...base,
          style,
          facing,
          isBoss: true,
          isMoving: true,
          walkPhase: 1,
        });
        drawCharacter(100, 100, {
          ...base,
          style,
          facing,
          isUnderboss: true,
          isAttacking: true,
          slashProgress: 0.5,
        });
        drawCharacter(100, 100, {
          ...base,
          style,
          facing,
          isCaptain: true,
          weapon: 'pistol',
          isShooting: true,
        });
        drawCharacter(100, 100, {
          ...base,
          style,
          facing,
          isBoss: false,
          weapon: 'knife',
          hitFlash: true,
        });
      }
    }
    assert(true);
  });
});

test('render: every faction rank renders a distinct sprite', () => {
  withRenderState({}, () => {
    const base = {
      coatColor: '#065f46',
      accentColor: '#34d399',
      skinColor: '#BA825A',
      hp: 400,
      maxHp: 400,
      facing: 0,
      weapon: 'pistol',
    };
    const ranks = [
      {},
      { isCaptain: true },
      { isUnderboss: true },
      { isBoss: true },
    ];
    for (const id of ['NDRANGHETA', 'YAKUZA', 'MOCRO_MAFFIA']) {
      const style = ORGANIZATIONS[id].style;
      const frames = ranks.map((flags) => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        drawCharacter(100, 100, { ...base, style, ...flags });
        return ctx.getImageData(70, 40, 60, 70).data.join(',');
      });
      assertEqual(new Set(frames).size, 4, `${id} ranks should render differently`);
    }
  });
});

test('render: a full frame renders a city and updates the radar coordinates', () => {
  withRenderState(
    {
      prepareMap: (map) => {
        map.generateChunk(0, 0);
      },
    },
    () => {
      render();
      const pixel = canvas.getContext('2d').getImageData(0, 0, 1, 1).data;
      assert(pixel[3] > 0, 'canvas should not be fully transparent');
      const coords = document.getElementById('minimap-coords').textContent;
      assert(/^\(\d+, \d+\)$/.test(coords), `unexpected coords: ${coords}`);
      assertEqual(coords, '(0, 0)');
    }
  );
});

test('render: the aim label shows only the chance percentage', () => {
  withRenderState(
    {
      prepareMap: (map) => map.generateChunk(0, 0),
    },
    () => {
      state.mouse = {
        screenX: canvas.width / 2 + 120,
        screenY: canvas.height / 2,
        inside: true,
      };
      const ctx = canvas.getContext('2d');
      const originalFillText = ctx.fillText.bind(ctx);
      const texts = [];
      ctx.fillText = (text, x, y) => {
        texts.push(String(text));
        return originalFillText(text, x, y);
      };
      try {
        render();
      } finally {
        ctx.fillText = originalFillText;
      }
      assert(
        texts.some((text) => /^\d+% chance$/.test(text)),
        `expected a simplified chance label; got ${texts.join(' | ')}`
      );
      assert(
        !texts.some((text) => /ACC|MISS|DMG|OUT OF RANGE/.test(text)),
        `old accuracy label text should be gone; got ${texts.join(' | ')}`
      );
    }
  );
});

test('render: visible chunks draw their income labels', () => {
  withRenderState(
    {
      prepareMap: (map) => map.generateChunk(0, 0),
    },
    () => {
      const ctx = canvas.getContext('2d');
      const originalFillText = ctx.fillText.bind(ctx);
      const texts = [];
      ctx.fillText = (text, x, y) => {
        texts.push(text);
        return originalFillText(text, x, y);
      };
      try {
        render();
      } finally {
        ctx.fillText = originalFillText;
      }
      const chunk = state.world.getChunk(0, 0);
      assert(
        texts.includes(chunk.incomeLabel),
        `expected ${chunk.incomeLabel} to be drawn; got ${texts.join(' | ')}`
      );
      const factionSuffix =
        chunk.faction === Faction.NEUTRAL ? '' : ` (${FACTION_META[chunk.faction].name})`;
      if (factionSuffix) {
        assert(
          texts.includes(factionSuffix),
          `expected faction suffix ${factionSuffix}; got ${texts.join(' | ')}`
        );
      }
    }
  );
});

test('render: landmark income pills draw their type name', () => {
  withRenderState(
    {
      prepareMap: (map) => {
        const chunk = map.generateChunk(0, 0);
        chunk.setLandmark(LandmarkType.CASINO);
      },
    },
    ({ map }) => {
      const chunk = map.getChunk(0, 0);
      const ctx2 = canvas.getContext('2d');
      const originalFillText = ctx2.fillText.bind(ctx2);
      const texts = [];
      ctx2.fillText = (text, x, y) => {
        texts.push(text);
        return originalFillText(text, x, y);
      };
      try {
        render();
      } finally {
        ctx2.fillText = originalFillText;
      }
      assert(texts.includes('Casino'), `expected Casino label; got ${texts.join(' | ')}`);
      assert(texts.includes(chunk.incomeLabel), 'landmark income label still drawn');
      const factionSuffix =
        chunk.faction === Faction.NEUTRAL ? '' : ` (${FACTION_META[chunk.faction].name})`;
      if (factionSuffix) {
        assert(
          texts.includes(factionSuffix),
          `expected landmark faction suffix ${factionSuffix}; got ${texts.join(' | ')}`
        );
      }
    }
  );
});

test('render: safehouse labels append the property after income', () => {
  withRenderState(
    {
      prepareMap: (map) => {
        const chunk = map.generateChunk(0, 0);
        chunk.safehouse = { status: 'active', readyTick: 0 };
      },
    },
    () => {
      const chunk = state.world.getChunk(0, 0);
      const ctx2 = canvas.getContext('2d');
      const originalFillText = ctx2.fillText.bind(ctx2);
      const texts = [];
      ctx2.fillText = (text, x, y) => {
        texts.push(text);
        return originalFillText(text, x, y);
      };
      try {
        render();
      } finally {
        ctx2.fillText = originalFillText;
      }
      assert(
        texts.includes(`${chunk.incomeLabel} · Safehouse`),
        `expected safehouse suffix; got ${texts.join(' | ')}`
      );
      const factionSuffix =
        chunk.faction === Faction.NEUTRAL ? '' : ` (${FACTION_META[chunk.faction].name})`;
      if (factionSuffix) {
        assert(
          texts.includes(factionSuffix),
          `expected safehouse faction suffix ${factionSuffix}; got ${texts.join(' | ')}`
        );
      }
    }
  );
});

test('render: every boss radar marker is the same glowing faction-colored circle', () => {
  const bossNpc = { x: 330, y: 330, rank: UnitRank.BOSS, faction: Faction.RIVAL_1 };
  withRenderState(
    {
      prepareMap: (map) => map.generateChunk(0, 0),
      npcs: [bossNpc],
      player: makePlayer({ x: 60, y: 60 }),
    },
    () => {
      const g = minimapCanvas.getContext('2d');
      const originalArc = g.arc;
      const originalFillRect = g.fillRect;
      const arcs = [];
      const fills = [];
      g.arc = function (x, y, r, start, end) {
        arcs.push({
          r,
          style: String(this.fillStyle).toLowerCase(),
          shadow: String(this.shadowColor).toLowerCase(),
        });
        return originalArc.call(this, x, y, r, start, end);
      };
      g.fillRect = function (x, y, w, h) {
        fills.push({ w, h });
        return originalFillRect.call(this, x, y, w, h);
      };
      try {
        renderMinimap();
      } finally {
        g.arc = originalArc;
        g.fillRect = originalFillRect;
      }
      const bossAccent = FACTION_META[Faction.RIVAL_1].accent.toLowerCase();
      const playerAccent = FACTION_META[Faction.PLAYER].accent.toLowerCase();
      const bossArc = arcs.find((arc) => arc.r === 3.2 && arc.style === bossAccent);
      assert(bossArc, `expected a boss circle in ${bossAccent}`);
      assertEqual(bossArc.shadow, '#ffffff');
      assert(
        arcs.some((arc) => arc.r === 3.2 && arc.style === playerAccent && arc.shadow === '#ffffff'),
        'the local boss must use the same glowing circle'
      );
      assert(
        !fills.some((fill) => fill.w === 6 && fill.h === 6),
        'boss dots must not be drawn as squares'
      );
    }
  );
});

test('render: the radar follows the boss into another chunk', () => {
  withRenderState(
    {
      prepareMap: (map) => {
        map.generateChunk(0, 0);
        map.generateChunk(1, 0);
      },
      player: makePlayer({ x: CHUNK_PX + 50, y: 100 }),
    },
    () => {
      renderMinimap();
      assertEqual(document.getElementById('minimap-coords').textContent, '(1, 0)');
      const pixel = minimapCanvas.getContext('2d').getImageData(10, 10, 1, 1).data;
      assert(pixel[3] > 0, 'minimap should be painted');
    }
  );
});

test('render: radar expands to double size and shrinks back', () => {
  assertEqual(setMinimapExpanded(false), false);
  assertEqual(minimapCanvas.width, 168);
  assertEqual(setMinimapExpanded(true), true);
  assertEqual(minimapCanvas.width, 672);
  assertEqual(minimapCanvas.height, 672);
  assertEqual(setMinimapExpanded(false), false);
  assertEqual(minimapCanvas.width, 168);
  assertEqual(minimapCanvas.height, 168);
});

test('render: radar cache timer advances by the supplied frame dt', () => {
  withRenderState(
    {
      prepareMap: (map) => map.generateChunk(0, 0),
    },
    () => {
      state.minimapCacheTimer = 0.2;
      renderMinimap(0.1);
      assertEqual(state.minimapCacheTimer.toFixed(1), '0.3');
    }
  );
});

test('render: a local rival boss renders with its multiplayer alias', () => {
  withRenderState(
    {
      prepareMap: (map) => map.generateChunk(0, 0),
      npcs: [
        {
          id: 42,
          faction: Faction.RIVAL_1,
          rank: UnitRank.BOSS,
          x: 330,
          y: 330,
          bodyRadius: 13.5,
          hp: 400,
          maxHp: 400,
          armor: 0,
          maxArmor: 300,
          facing: 0,
          slashAnimTimer: 0,
          muzzleFlashTimer: 0,
          hitFlashTimer: 0,
        },
      ],
    },
    () => {
      state.net = {
        isActive: () => true,
        localFaction: Faction.RIVAL_1,
        getAliasForFaction: (faction) => (faction === Faction.RIVAL_1 ? 'GuestTest' : null),
      };
      render();
      assert(true);
    }
  );
});

test('render: rendering an empty world is safe', () => {
  withRenderState({ map: new CityMap() }, () => {
    render();
    assert(true);
  });
});
