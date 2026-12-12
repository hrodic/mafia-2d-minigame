// Menu tests: toast, banners, map-size preview and faction slot rendering.
import { test, assert, assertEqual, assertDeepEqual } from './harness.js';
import { Faction } from '../src/config/enums.js';
import { state } from '../src/core/state.js';
import {
  showToast,
  showPoliceRaidAlert,
  hidePoliceRaidAlert,
  renderFactionSlotsUI,
  setActiveFactionCount,
  updateMapSizePreview,
  resetMatchUI,
  showVictoryBanner,
  showDefeatBanner,
  showPoliceVictoryNotice,
  showCityFreeNotice,
  hidePoliceVictoryNotice,
  getRematchConfig,
  setWorldSeedDisplay,
  toggleHudInfo,
  setSetupTab,
  setSetupUnitCap,
  applyMatchPreset,
  updateMatchImpactSummary,
  syncSpectateSpeedButton,
  cycleSpectateSpeed,
} from '../src/ui/menus.js';

test('menus: showToast writes the message and makes it visible', () => {
  showToast('hello world');
  const toast = document.getElementById('toast');
  assertEqual(toast.textContent, 'hello world');
  assertEqual(toast.style.opacity, '1');
});

test('menus: police raid alert shows the cop count, then hides', () => {
  const alert = document.getElementById('police-alert');
  const text = document.getElementById('police-alert-text');
  alert.classList.add('hidden');
  alert.classList.remove('is-pulsing');
  try {
    showPoliceRaidAlert(9);
    assert(!alert.classList.contains('hidden'));
    assert(alert.classList.contains('is-pulsing'));
    assertEqual(text.textContent, '9 cops are hitting your turf');

    showPoliceRaidAlert(1);
    assertEqual(text.textContent, '1 cop is hitting your turf');

    showPoliceRaidAlert(30, 2);
    assertEqual(text.textContent, '30 cops are hitting 2 of your blocks');

    showPoliceRaidAlert(20, 2, 4);
    assertEqual(text.textContent, '20 cops + 4 Special Force are hitting 2 of your blocks');

    hidePoliceRaidAlert();
    assert(alert.classList.contains('hidden'));
    assert(!alert.classList.contains('is-pulsing'));
  } finally {
    hidePoliceRaidAlert();
  }
});

test('menus: session info popover toggles visibility and aria-expanded', () => {
  const button = document.createElement('button');
  button.id = 'btn-hud-info';
  button.setAttribute('aria-expanded', 'false');
  const popover = document.createElement('div');
  popover.id = 'hud-info-popover';
  popover.className = 'hud-info-popover hidden';
  popover.hidden = true;
  document.body.append(button, popover);

  try {
    toggleHudInfo(false);
    assert(popover.classList.contains('hidden'));
    assertEqual(button.getAttribute('aria-expanded'), 'false');

    toggleHudInfo(true);
    assert(!popover.classList.contains('hidden'));
    assertEqual(popover.hidden, false);
    assertEqual(button.getAttribute('aria-expanded'), 'true');

    toggleHudInfo();
    assert(popover.classList.contains('hidden'));
    assertEqual(popover.hidden, true);
    assertEqual(button.getAttribute('aria-expanded'), 'false');
  } finally {
    button.remove();
    popover.remove();
  }
});

test('menus: resetMatchUI hides banners, clears the feed and sets the tick tooltip', () => {
  document.getElementById('defeat-banner').classList.remove('hidden');
  document.getElementById('victory-banner').classList.remove('hidden');
  document.getElementById('spectator-banner').classList.remove('hidden');
  state.eventFeed = [
    { kind: 'raid', text: 'Raid on Russian Bratva', x: 1, y: 2, hour: 20 },
    { kind: 'boss', text: 'Don down', x: 3, y: 4, hour: 20 },
  ];
  resetMatchUI(12);
  assert(document.getElementById('defeat-banner').classList.contains('hidden'));
  assert(document.getElementById('victory-banner').classList.contains('hidden'));
  assert(document.getElementById('spectator-banner').classList.contains('hidden'));
  assertEqual(state.eventFeed.length, 0);
  assertEqual(
    document.getElementById('hour-hud-box').title,
    'Every 12 seconds an hour passes: blocks pay & toggled units spawn'
  );
});

test('menus: spectator speed cycles 1× → 2× → 4× and resets with the match', () => {
  const button = document.getElementById('btn-spectate-speed');
  const saved = {
    net: state.net,
    speed: state.simSpeedMultiplier,
    follow: state.spectateFollowFaction,
    spectator: state.spectatorMode,
  };
  try {
    state.net = null;
    state.spectatorMode = true;
    state.simSpeedMultiplier = 1;
    state.spectateFollowFaction = null;
    syncSpectateSpeedButton();
    assertEqual(button.textContent, '1×');
    assertEqual(button.getAttribute('aria-label'), 'Simulation speed 1x');
    assert(!button.classList.contains('hidden'));

    assertEqual(cycleSpectateSpeed(), 2);
    assertEqual(button.textContent, '2×');
    assertEqual(state.simSpeedMultiplier, 2);
    assertEqual(cycleSpectateSpeed(), 4);
    assertEqual(button.textContent, '4×');
    assertEqual(cycleSpectateSpeed(), 1);
    assertEqual(button.textContent, '1×');

    state.simSpeedMultiplier = 4;
    state.spectateFollowFaction = 'RIVAL_3';
    resetMatchUI(10);
    assertEqual(state.simSpeedMultiplier, 1);
    assertEqual(state.spectateFollowFaction, null);
    assertEqual(button.textContent, '1×');
  } finally {
    state.net = saved.net;
    state.simSpeedMultiplier = saved.speed;
    state.spectateFollowFaction = saved.follow;
    state.spectatorMode = saved.spectator;
    syncSpectateSpeedButton();
  }
});

test('menus: spectator speed hides while a multiplayer room is active', () => {
  const button = document.getElementById('btn-spectate-speed');
  const savedNet = state.net;
  const savedSpeed = state.simSpeedMultiplier;
  try {
    state.net = { isActive: () => true };
    state.simSpeedMultiplier = 4;
    syncSpectateSpeedButton();
    assert(button.classList.contains('hidden'));
    assertEqual(button.disabled, true);

    state.net = null;
    syncSpectateSpeedButton();
    assert(!button.classList.contains('hidden'));
    assertEqual(button.disabled, false);
  } finally {
    state.net = savedNet;
    state.simSpeedMultiplier = savedSpeed;
    syncSpectateSpeedButton();
  }
});

test('menus: victory and defeat banners show their content', () => {
  document.getElementById('victory-banner').classList.add('hidden');
  showVictoryBanner('All rivals down.');
  assertEqual(document.getElementById('victory-summary').textContent, 'All rivals down.');
  assert(!document.getElementById('victory-banner').classList.contains('hidden'));

  document.getElementById('defeat-banner').classList.add('hidden');
  showDefeatBanner();
  assert(!document.getElementById('defeat-banner').classList.contains('hidden'));
});

test('menus: end banners show the winning and the local Boss portrait', () => {
  const victoryImg = document.createElement('img');
  victoryImg.id = 'victory-portrait';
  const defeatImg = document.createElement('img');
  defeatImg.id = 'defeat-portrait';
  const victoryBanner = document.getElementById('victory-banner');
  const defeatBanner = document.getElementById('defeat-banner');
  victoryBanner.append(victoryImg);
  defeatBanner.append(defeatImg);

  try {
    showVictoryBanner({ faction: Faction.RIVAL_1, summary: 'Bratva takes the city.' });
    assert(
      victoryImg.src.endsWith('/docs/assets/portraits/bratva.png'),
      `unexpected victory portrait: ${victoryImg.src}`
    );

    showDefeatBanner();
    assert(
      defeatImg.src.endsWith('/docs/assets/portraits/cosa-nostra.png'),
      `unexpected defeat portrait: ${defeatImg.src}`
    );
  } finally {
    victoryImg.remove();
    defeatImg.remove();
  }
});

test('menus: resetMatchUI clears stale end-banner portraits', () => {
  const victoryImg = document.createElement('img');
  victoryImg.id = 'victory-portrait';
  const defeatImg = document.createElement('img');
  defeatImg.id = 'defeat-portrait';
  document.getElementById('victory-banner').append(victoryImg);
  document.getElementById('defeat-banner').append(defeatImg);
  victoryImg.src = 'stale.png';
  defeatImg.src = 'stale.png';

  try {
    resetMatchUI(10);
    assert(!victoryImg.hasAttribute('src'), 'victory portrait must be cleared');
    assert(!defeatImg.hasAttribute('src'), 'defeat portrait must be cleared');
  } finally {
    victoryImg.remove();
    defeatImg.remove();
  }
});

test('menus: victory banner names the winner and shows everyone final stats', () => {
  const saved = {
    world: state.world,
    activeFactions: state.activeFactions,
    factionKills: state.factionKills,
    factionDeaths: state.factionDeaths,
    factionAlive: state.factionAlive,
    treasuries: state.treasuries,
    matchStats: state.matchStats,
    currentWorldSeed: state.currentWorldSeed,
    tickDuration: state.tickDuration,
    spectatorMode: state.spectatorMode,
    isSpectating: state.isSpectating,
    net: state.net,
  };
  try {
    state.world = {
      chunks: new Map([
        ['a', { faction: Faction.RIVAL_1 }],
        ['b', { faction: Faction.RIVAL_1 }],
        ['c', { faction: Faction.PLAYER }],
      ]),
    };
    state.activeFactions = [Faction.PLAYER, Faction.RIVAL_1];
    state.factionKills = { [Faction.PLAYER]: 3, [Faction.RIVAL_1]: 7 };
    state.factionDeaths = { [Faction.PLAYER]: 4, [Faction.RIVAL_1]: 1 };
    state.factionAlive = { [Faction.PLAYER]: false, [Faction.RIVAL_1]: true };
    state.treasuries = { [Faction.PLAYER]: 0, [Faction.RIVAL_1]: 900 };
    state.matchStats = {
      ticksElapsed: 12,
      peakTurf: { [Faction.PLAYER]: 2, [Faction.RIVAL_1]: 3 },
      totalCashEarned: { [Faction.PLAYER]: 1200, [Faction.RIVAL_1]: 3400 },
      raidsSurvived: { [Faction.PLAYER]: 1, [Faction.RIVAL_1]: 2 },
      landmarksCaptured: { [Faction.PLAYER]: 0, [Faction.RIVAL_1]: 0 },
    };
    state.currentWorldSeed = 4242;
    state.tickDuration = 10;
    state.spectatorMode = false;
    state.isSpectating = false;
    state.net = null;

    showVictoryBanner({
      faction: Faction.RIVAL_1,
      blocks: 2,
      totalBlocks: 3,
      cash: 900,
      crew: 5,
    });

    const title = document.getElementById('victory-title');
    const outcome = document.getElementById('victory-outcome');
    assert(title.textContent.includes('Russian Bratva'), title.textContent);
    assert(title.textContent.includes('wins'), title.textContent);
    assertEqual(outcome.textContent, 'You lost the turf war.');
    assertEqual(outcome.dataset.outcome, 'loss');
    assert(
      document.getElementById('victory-summary').textContent.includes('2/3 neighborhoods'),
      document.getElementById('victory-summary').textContent
    );

    const rows = document.querySelectorAll(
      '#post-match-stats .match-scoreboard-row:not(.is-header)'
    );
    assertEqual(rows.length, 2);
    assert(rows[0].classList.contains('is-winner'));
    assert(rows[0].textContent.includes('Russian Bratva'));
    assert(rows[0].textContent.includes('Winner'));
    assert(rows[0].textContent.includes('$3,400'), rows[0].textContent);
    assert(rows[0].textContent.includes('2'), rows[0].textContent);
    assert(rows[1].textContent.includes('(You)'));
    assert(rows[1].textContent.includes('Out'));
    assert(
      document.getElementById('post-match-stats').textContent.includes('2m 0s'),
      document.getElementById('post-match-stats').textContent
    );
    assert(
      document.getElementById('post-match-stats').textContent.includes('4242'),
      document.getElementById('post-match-stats').textContent
    );
    assert(document.getElementById('defeat-post-match-stats').innerHTML.length > 0);
    assert(document.getElementById('police-post-match-stats').innerHTML.length > 0);

    showPoliceVictoryNotice();
    const policeRows = document.querySelectorAll(
      '#police-post-match-stats .match-scoreboard-row:not(.is-header)'
    );
    assertEqual(policeRows.length, 2);
    assert(policeRows[0].textContent.includes('Out'), policeRows[0].textContent);
    assert(!document.getElementById('police-victory-notice').classList.contains('hidden'));
  } finally {
    Object.assign(state, saved);
  }
});

test('menus: police city-sweep notice shows and clears', () => {
  const notice = document.getElementById('police-victory-notice');
  notice.classList.add('hidden');
  try {
    showPoliceVictoryNotice();
    assert(!notice.classList.contains('hidden'));
    hidePoliceVictoryNotice();
    assert(notice.classList.contains('hidden'));
  } finally {
    hidePoliceVictoryNotice();
  }
});

test('menus: rematch config reuses the current seed and settings', () => {
  const saved = {
    currentWorldSeed: state.currentWorldSeed,
    currentGridSize: state.currentGridSize,
    tickDuration: state.tickDuration,
    currentIncomeTier: state.currentIncomeTier,
    activeFactionCount: state.activeFactionCount,
    selectedFactionOrgs: state.selectedFactionOrgs,
    selectedFactionPalettes: state.selectedFactionPalettes,
    matchUnitCaps: state.matchUnitCaps,
    spectatorMode: state.spectatorMode,
  };
  try {
    state.currentWorldSeed = 4242;
    state.currentGridSize = 10;
    state.tickDuration = 12;
    state.currentIncomeTier = 'LOW';
    state.activeFactionCount = 3;
    state.selectedFactionOrgs = ['BRATVA', 'CARTEL', 'TRIADS', 'YAKUZA'];
    state.selectedFactionPalettes = ['SKY', 'TEAL', 'VIOLET', 'ROSE'];
    state.matchUnitCaps = { maxSoldiers: 120, maxCaptains: 20, maxUnderbosses: 10 };
    state.spectatorMode = true;

    const config = getRematchConfig();
    assertEqual(config.seed, 4242);
    assertEqual(config.gridSize, 10);
    assertEqual(config.tickDuration, 12);
    assertEqual(config.incomeTier, 'LOW');
    assertEqual(config.factionCount, 3);
    assertDeepEqual(config.orgRoster, ['BRATVA', 'CARTEL', 'TRIADS', 'YAKUZA']);
    assertDeepEqual(config.paletteRoster, ['SKY', 'TEAL', 'VIOLET', 'ROSE']);
    assertDeepEqual(config.unitCaps, { maxSoldiers: 120, maxCaptains: 20, maxUnderbosses: 10 });
    assertEqual(config.spectatorMode, true);
  } finally {
    Object.assign(state, saved);
  }
});

test('menus: city-free notice reports that the syndicates retreated', () => {
  const notice = document.getElementById('police-victory-notice');
  notice.classList.add('hidden');
  try {
    showCityFreeNotice();
    assert(!notice.classList.contains('hidden'));
    assertEqual(document.getElementById('police-victory-badge').textContent, 'NO BOSSES');
    assertEqual(document.getElementById('police-victory-title').textContent, 'Syndicates retreat!');
    assertEqual(
      document.getElementById('police-victory-text').textContent,
      'Every Boss is dead. The city is free again.'
    );
    assert(!document.getElementById('btn-police-rematch').classList.contains('hidden'));
  } finally {
    hidePoliceVictoryNotice();
  }
});

test('menus: seed display shows the current seed and hides when absent', () => {
  const hud = document.getElementById('world-seed-hud');
  const last = document.getElementById('last-world-seed');
  setWorldSeedDisplay(12345);
  assert(!hud.classList.contains('hidden'));
  assert(hud.textContent.includes('12345'), hud.textContent);
  assertEqual(last.textContent, 'Last: 12345');

  setWorldSeedDisplay(null);
  assert(hud.classList.contains('hidden'));
  assertEqual(last.textContent, 'Last: —');
});

test('menus: setup tabs toggle panels, CTA and the Play shortcut target', () => {
  const ids = [
    'setup-panel-manual',
    'setup-panel-play',
    'mp-host-panel',
    'mp-join-panel',
    'match-settings-wrapper',
    'setup-cta-bar',
    'btn-start-game',
    'setup-scroll',
    'single-player-name-card',
  ];
  const els = ids.map((id) => {
    const el = document.createElement('div');
    el.id = id;
    document.body.append(el);
    return el;
  });
  const tabs = ['manual', 'single', 'host', 'join'].map((tab) => {
    const button = document.createElement('button');
    button.className = 'setup-tab';
    button.dataset.setupTab = tab;
    button.setAttribute('aria-selected', tab === 'manual' ? 'true' : 'false');
    document.body.append(button);
    return button;
  });
  const scroller = els[ids.indexOf('setup-scroll')];
  scroller.style.height = '20px';
  scroller.style.overflowY = 'auto';
  scroller.innerHTML = '<div style="height:200px"></div>';
  try {
    setSetupTab('manual');
    assert(!els[0].classList.contains('hidden'), 'manual panel visible');
    assert(els[1].classList.contains('hidden'), 'play panel hidden on manual');
    assert(els[5].classList.contains('hidden'), 'CTA hidden on manual');
    assert(els[8].classList.contains('hidden'), 'single name hidden on manual');
    assertEqual(tabs[0].getAttribute('aria-selected'), 'true');
    els[7].scrollTop = 100;

    setSetupTab('single');
    assert(els[0].classList.contains('hidden'));
    assert(!els[1].classList.contains('hidden'), 'play panel visible on single');
    assert(!els[4].classList.contains('hidden'), 'settings visible on single');
    assert(!els[5].classList.contains('hidden'), 'CTA visible on single');
    assert(!els[8].classList.contains('hidden'), 'single name visible on single');
    assertEqual(els[6].textContent, 'Launch Turf War');
    assertEqual(els[7].scrollTop, 0, 'tab switch should reset the scroll position');
    assertEqual(tabs[1].getAttribute('aria-selected'), 'true');

    setSetupTab('host');
    assert(!els[2].classList.contains('hidden'), 'host panel visible on host');
    assert(els[3].classList.contains('hidden'), 'join panel hidden on host');
    assert(!els[4].classList.contains('hidden'), 'settings visible on host');
    assert(els[8].classList.contains('hidden'), 'single name hidden on host');

    setSetupTab('join');
    assert(els[2].classList.contains('hidden'), 'host panel hidden on join');
    assert(!els[3].classList.contains('hidden'), 'join panel visible on join');
    assert(els[4].classList.contains('hidden'), 'settings hidden on join');
    assert(els[5].classList.contains('hidden'), 'CTA hidden on join');
    assertEqual(tabs[3].getAttribute('aria-selected'), 'true');
  } finally {
    for (const el of [...els, ...tabs]) el.remove();
  }
});

test('menus: war summary follows the 2/3/4 syndicate buttons', () => {
  const savedCount = state.activeFactionCount;
  const savedCaps = state.matchUnitCaps;
  try {
    state.activeFactionCount = 4;
    updateMatchImpactSummary();
    const summary = document.getElementById('match-impact-summary');
    assert(summary.textContent.includes('4 syndicates'), summary.textContent);

    setActiveFactionCount(2);
    assertEqual(state.activeFactionCount, 2);
    assert(summary.textContent.includes('2 syndicates'), summary.textContent);
    assert(!summary.textContent.includes('4 syndicates'), summary.textContent);

    setActiveFactionCount(3);
    assertEqual(state.activeFactionCount, 3);
    assert(summary.textContent.includes('3 syndicates'), summary.textContent);

    setActiveFactionCount(4);
    assertEqual(state.activeFactionCount, 4);
    assert(summary.textContent.includes('4 syndicates'), summary.textContent);
  } finally {
    state.activeFactionCount = savedCount;
    state.matchUnitCaps = savedCaps;
    updateMapSizePreview(15);
  }
});

test('menus: match impact summary follows grid, tick and income choices', () => {
  const savedTier = state.currentIncomeTier;
  const savedCaps = state.matchUnitCaps;
  try {
    state.matchUnitCaps = null;
    state.currentIncomeTier = 'HIGH';
    updateMapSizePreview(10);
    const summary = document.getElementById('match-impact-summary').textContent;
    assert(summary.includes('100 neighborhoods'), summary);
    assert(summary.includes('85 / 24 / 12'), summary);
    assert(summary.includes('121 crew total'), summary);
    assert(summary.includes('10s ticks'), summary);
    assert(summary.includes('turf income per tick'), summary);
    assert(summary.includes('$1,500'), summary);

    state.currentIncomeTier = 'LOW';
    updateMatchImpactSummary();
    assert(document.getElementById('match-impact-summary').textContent.includes('$500'));
  } finally {
    state.currentIncomeTier = savedTier;
    state.matchUnitCaps = savedCaps;
    updateMapSizePreview(15);
  }
});

test('menus: crew limits follow the grid ceiling and can be lowered', () => {
  const saved = { ...state.matchUnitCaps };
  try {
    state.matchUnitCaps = { maxSoldiers: 183, maxCaptains: 52, maxUnderbosses: 26 };
    updateMapSizePreview(15);

    const soldier = document.getElementById('setup-cap-soldier');
    assertEqual(soldier.max, '183');
    soldier.value = '80';
    setSetupUnitCap('soldier', 80);
    assertEqual(state.matchUnitCaps.maxSoldiers, 80);
    assertEqual(document.getElementById('setup-cap-soldier-value').textContent, '80');
    assertEqual(document.getElementById('setup-crew-total').textContent, '158');
    assert(document.getElementById('match-impact-summary').textContent.includes('80 / 52 / 26'));

    updateMapSizePreview(5);
    assertEqual(soldier.max, '22');
    assertEqual(soldier.value, '22');
    assertEqual(state.matchUnitCaps.maxSoldiers, 22);
    assertEqual(document.getElementById('setup-cap-captain').max, '6');
    assertEqual(document.getElementById('setup-cap-captain').value, '6');
    assertEqual(document.getElementById('setup-cap-underboss').max, '3');
    assertEqual(document.getElementById('setup-cap-underboss').value, '3');
    assertEqual(document.getElementById('setup-crew-total').textContent, '31');
  } finally {
    state.matchUnitCaps = saved;
    document.getElementById('setup-cap-soldier').value = String(saved.maxSoldiers);
    document.getElementById('setup-cap-captain').value = String(saved.maxCaptains);
    document.getElementById('setup-cap-underboss').value = String(saved.maxUnderbosses);
    updateMapSizePreview(15);
    state.matchUnitCaps = saved;
  }
});

test('menus: presets apply grid, tick and income together', () => {
  const savedTier = state.currentIncomeTier;
  const savedCaps = state.matchUnitCaps;
  try {
    applyMatchPreset('turbo');
    assertEqual(document.getElementById('map-size-slider').value, '10');
    assertEqual(document.getElementById('tick-speed-slider').value, '10');
    assertEqual(state.currentIncomeTier, 'HIGH');
    assertDeepEqual(state.matchUnitCaps, { maxSoldiers: 85, maxCaptains: 24, maxUnderbosses: 12 });
    assertEqual(document.getElementById('setup-cap-soldier').value, '85');
    assert(document.getElementById('match-impact-summary').textContent.includes('100 neighborhoods'));
    assert(document.getElementById('match-impact-summary').textContent.includes('85 / 24 / 12'));
    assert(document.getElementById('match-impact-summary').textContent.includes('121 crew total'));
    assert(document.getElementById('match-impact-summary').textContent.includes('10s ticks'));
    assert(document.getElementById('match-impact-summary').textContent.includes('$1,500'));
    assertEqual(
      document.querySelector('.match-preset[data-preset="turbo"]').getAttribute('aria-pressed'),
      'true'
    );

    applyMatchPreset('normal');
    assertEqual(document.getElementById('map-size-slider').value, '15');
    assertEqual(document.getElementById('tick-speed-slider').value, '15');
    assertEqual(state.currentIncomeTier, 'MID');
    assertDeepEqual(state.matchUnitCaps, { maxSoldiers: 183, maxCaptains: 52, maxUnderbosses: 26 });
    assert(document.getElementById('match-impact-summary').textContent.includes('225 neighborhoods'));
    assert(document.getElementById('match-impact-summary').textContent.includes('183 / 52 / 26'));
    assert(document.getElementById('match-impact-summary').textContent.includes('261 crew total'));
    assert(document.getElementById('match-impact-summary').textContent.includes('15s ticks'));
    assert(document.getElementById('match-impact-summary').textContent.includes('$1,000'));

    applyMatchPreset('long');
    assertEqual(document.getElementById('map-size-slider').value, '20');
    assertEqual(document.getElementById('tick-speed-slider').value, '25');
    assertEqual(state.currentIncomeTier, 'MID');
    assertDeepEqual(state.matchUnitCaps, { maxSoldiers: 306, maxCaptains: 87, maxUnderbosses: 43 });
    assert(document.getElementById('match-impact-summary').textContent.includes('400 neighborhoods'));
    assert(document.getElementById('match-impact-summary').textContent.includes('306 / 87 / 43'));
    assert(document.getElementById('match-impact-summary').textContent.includes('436 crew total'));
    assert(document.getElementById('match-impact-summary').textContent.includes('25s ticks'));
    assert(document.getElementById('match-impact-summary').textContent.includes('$500'));
    assertEqual(
      document.querySelector('.match-preset[data-preset="long"]').getAttribute('aria-pressed'),
      'true'
    );
  } finally {
    state.currentIncomeTier = savedTier;
    state.matchUnitCaps = savedCaps;
    updateMapSizePreview(15);
  }
});

test('menus: map size preview updates display and caps', () => {
  updateMapSizePreview(10);
  assertEqual(document.getElementById('map-size-slider').value, '10');
  assertEqual(document.getElementById('map-size-display').textContent, '10×10');
  const preview = document.getElementById('map-cap-preview').textContent;
  assert(preview.includes('100 neighborhoods'), preview);
  assert(preview.includes('85 Soldiers · 24 Captains · 12 Underbosses'), preview);
  assert(preview.includes('121 crew'), preview);

  updateMapSizePreview(25);
  assertEqual(document.getElementById('map-size-slider').value, '25');
  assertEqual(document.getElementById('map-size-display').textContent, '25×25');
  const bigPreview = document.getElementById('map-cap-preview').textContent;
  assert(bigPreview.includes('625 neighborhoods'), bigPreview);
  assert(bigPreview.includes('463 Soldiers · 132 Captains · 66 Underbosses'), bigPreview);
  assert(bigPreview.includes('661 crew'), bigPreview);
  assertEqual(document.getElementById('setup-crew-total').textContent, '661');

  updateMapSizePreview(15);
  assertEqual(document.getElementById('map-size-display').textContent, '15×15 (Default)');
});

test('menus: faction slots render independent seat palettes without duplicates', () => {
  const savedCount = state.activeFactionCount;
  const savedOrgs = state.selectedFactionOrgs;
  const savedPalettes = state.selectedFactionPalettes;
  const savedNet = state.net;
  try {
    state.activeFactionCount = 2;
    state.selectedFactionOrgs = ['BRATVA', 'CARTEL', 'TRIADS', 'YAKUZA'];
    state.selectedFactionPalettes = ['SKY', 'TEAL', 'VIOLET', 'ROSE'];
    state.net = null;
    renderFactionSlotsUI();

    const strips = document.querySelectorAll('#faction-slots-container .faction-palette-strip');
    assertEqual(strips.length, 2);
    assertEqual(strips[0].querySelectorAll('.faction-palette-btn').length, 6);
    assertEqual(
      document.querySelectorAll('#faction-slots-container .faction-palette-btn.is-selected').length,
      2
    );
    assert(document.querySelector('[data-palette="SKY"].is-selected'), 'seat 1 should start on Sky');
    assert(document.querySelector('[data-palette="TEAL"].is-selected'), 'seat 2 should start on Teal');

    // Clicking a palette already used by the other seat swaps them, never duplicates.
    document.querySelector('[data-slot-idx="0"][data-palette="TEAL"]').click();
    assertDeepEqual(state.selectedFactionPalettes, ['TEAL', 'SKY', 'VIOLET', 'ROSE']);
    assertEqual(new Set(state.selectedFactionPalettes).size, 4);
  } finally {
    state.activeFactionCount = savedCount;
    state.selectedFactionOrgs = savedOrgs;
    state.selectedFactionPalettes = savedPalettes;
    state.net = savedNet;
    document.getElementById('faction-slots-container').innerHTML = '';
  }
});

test('menus: faction slots render the active seats and selected organizations', () => {
  const savedCount = state.activeFactionCount;
  const savedOrgs = state.selectedFactionOrgs;
  const savedPalettes = state.selectedFactionPalettes;
  const savedNet = state.net;
  try {
    state.activeFactionCount = 2;
    state.selectedFactionOrgs = ['BRATVA', 'CARTEL', 'TRIADS', 'YAKUZA'];
    state.selectedFactionPalettes = ['SKY', 'TEAL', 'VIOLET', 'ROSE'];
    state.net = null;
    renderFactionSlotsUI();
    const selects = document.querySelectorAll('#faction-slots-container .faction-org-select');
    assertEqual(selects.length, 2);
    assertEqual(selects[0].value, 'BRATVA');
    assertEqual(selects[1].value, 'CARTEL');
    assertEqual(selects[0].options.length, 8);
    assert(selects[0].textContent.includes('Pakhan (Russian Bratva)'), 'org picker keeps syndicate titles');
    assert(selects[0].textContent.includes('Axe Head (Nigerian Aye)'), 'new Aye syndicate is selectable');
    assert(selects[0].textContent.includes('De Baas (Mocro Maffia)'), 'new Mocro syndicate is selectable');
    assertEqual(document.getElementById('setup-rank-soldier').textContent, 'Boyevik');
    assertEqual(document.getElementById('setup-rank-captain').textContent, 'Brigadier');
    assertEqual(document.getElementById('setup-rank-underboss').textContent, 'Avtoritet');
  } finally {
    state.activeFactionCount = savedCount;
    state.selectedFactionOrgs = savedOrgs;
    state.selectedFactionPalettes = savedPalettes;
    state.net = savedNet;
    document.getElementById('faction-slots-container').innerHTML = '';
  }
});
