// Static UI integration checks for index.html (zero dependencies, no network beyond
// fetching the page itself). Guards the Ko-fi support button and the modal header.
import { test, assert, assertEqual, assertDeepEqual } from './harness.js';
import { GAME_VERSION } from '../src/config/version.js';

async function fetchIndexHtml() {
  const response = await fetch('../index.html', { cache: 'no-store' });
  assert(response.ok, `index.html fetch failed: ${response.status}`);
  return response.text();
}

test('ui: top bar separates brand, critical telemetry and session controls', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const left = doc.getElementById('hud-zone-left');
  const center = doc.getElementById('hud-zone-center');
  const right = doc.getElementById('hud-zone-right');

  assert(left && center && right, 'top bar must have left, center and right zones');
  assert(left.contains(doc.getElementById('btn-hud-info')), 'brand zone needs the info button');
  assert(left.contains(doc.getElementById('btn-support')), 'Tip me must stay visible in the top bar');
  assert(left.textContent.includes('Tip me'), 'Tip me must be readable, not icon-only');
  assertEqual(doc.querySelector('.hud-brand-tag'), null, 'the 2D badge is removed');
  assert(center.contains(doc.getElementById('hp-text')), 'HP belongs in the center telemetry');
  assert(center.contains(doc.getElementById('cash-text')), 'treasury belongs in the center telemetry');
  assert(center.textContent.includes('Treasury'), 'top-bar cash label should read Treasury');
  assert(center.contains(doc.getElementById('hour-text')), 'hour belongs in the center telemetry');
  assert(center.contains(doc.getElementById('tick-bar-fill')), 'tick bar belongs in the center');
  assert(center.contains(doc.getElementById('hour-icon')), 'day/night icon belongs in the hour telemetry');
  assert(center.contains(doc.getElementById('rain-icon')), 'rain icon belongs in the hour telemetry');
  assertEqual(doc.getElementById('hour-hud-box').lastElementChild.id, 'rain-icon', 'weather icons follow the hour bar');
  assert(right.contains(doc.getElementById('btn-toggle-music')), 'music belongs in session controls');
  assert(right.contains(doc.getElementById('btn-toggle-sound')), 'SFX belongs in session controls');
  assert(right.contains(doc.getElementById('btn-reset')), 'reset belongs in session controls');

  const infoBtn = doc.getElementById('btn-hud-info');
  const popover = doc.getElementById('hud-info-popover');
  assert(infoBtn && popover, 'session info popover and trigger must exist');
  assertEqual(infoBtn.getAttribute('aria-controls'), 'hud-info-popover');
  assertEqual(infoBtn.getAttribute('aria-expanded'), 'false');
  assert(popover.classList.contains('hidden'), 'session info starts collapsed');
  assert(popover.contains(doc.getElementById('hud-version-label')), 'version belongs in the popover');
  assert(popover.contains(doc.getElementById('world-seed-hud')), 'seed belongs in the popover');
  assert(!popover.contains(doc.getElementById('btn-support')), 'Tip me stays outside the popover');

  const support = doc.getElementById('btn-support');
  assertEqual(support.getAttribute('href'), 'https://ko-fi.com/hrodic');
  assert(support.textContent.includes('Tip me'));

  assert(
    html.includes('storage.ko-fi.com/cdn/scripts/overlay-widget.js'),
    'Ko-fi popup widget script should be loaded'
  );
  assert(html.includes("kofiWidgetOverlay.draw('hrodic'"), 'Ko-fi popup init missing');

  const cssResponse = await fetch('../styles.css', { cache: 'no-store' });
  assert(cssResponse.ok, `styles.css fetch failed: ${cssResponse.status}`);
  const css = await cssResponse.text();
  assert(
    /\.floatingchat-container-wrap[\s\S]*opacity:\s*0\s*!important/.test(css),
    'Ko-fi floating launcher should be hidden'
  );
  assert(
    /\.floatingchat-container-wrap[\s\S]*pointer-events:\s*none\s*!important/.test(css),
    'Ko-fi floating launcher should not be clickable'
  );
});

test('ui: crew panel exposes switches, cap hit targets and tier accents', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const panel = doc.getElementById('management-panel');
  const body = doc.getElementById('management-body');
  const collapse = doc.getElementById('btn-management-collapse');
  assert(panel && body && collapse, 'crew panel needs a collapsible body and trigger');
  assertEqual(collapse.getAttribute('aria-controls'), 'management-body');
  assertEqual(collapse.getAttribute('aria-expanded'), 'true');

  for (const rank of ['soldier', 'captain', 'underboss']) {
    const toggle = doc.getElementById(`btn-toggle-${rank}`);
    assertEqual(toggle.getAttribute('role'), 'switch');
    assert(toggle.hasAttribute('aria-checked'), `${rank} switch needs aria-checked`);
    assert(toggle.querySelector('.mgmt-switch-knob'), `${rank} switch needs a knob`);
    const inc = doc.getElementById(`btn-cap-${rank}-inc`);
    const dec = doc.getElementById(`btn-cap-${rank}-dec`);
    const min = doc.getElementById(`btn-cap-${rank}-min`);
    const max = doc.getElementById(`btn-cap-${rank}-max`);
    assert(inc.classList.contains('mgmt-cap-btn'), `${rank} + needs a cap hit target`);
    assert(dec.classList.contains('mgmt-cap-btn'), `${rank} - needs a cap hit target`);
    assert(min.classList.contains('mgmt-cap-preset'), `${rank} MIN needs a preset button`);
    assert(max.classList.contains('mgmt-cap-preset'), `${rank} MAX needs a preset button`);
    assert(doc.getElementById(`mgmt-price-${rank}`), `${rank} price element missing`);
    assert(doc.getElementById(`mgmt-upkeep-${rank}`), `${rank} upkeep element missing`);
  }
  assertEqual(doc.querySelectorAll('.mgmt-cap-btn').length, 12);
  assertEqual(doc.querySelectorAll('.mgmt-cap-preset').length, 6);
  assertEqual(doc.querySelectorAll('.mgmt-tier-economy').length, 3);
  assert(doc.querySelector('.mgmt-tier-soldier'), 'soldier tier accent missing');
  assert(doc.querySelector('.mgmt-tier-captain'), 'captain tier accent missing');
  assert(doc.querySelector('.mgmt-tier-underboss'), 'underboss tier accent missing');

  const cssResponse = await fetch('../styles.css', { cache: 'no-store' });
  const css = await cssResponse.text();
  assert(
    /\.mgmt-cap-btn\s*\{[^}]*min-width:\s*24px/s.test(css) &&
      /\.mgmt-cap-btn\s*\{[^}]*min-height:\s*24px/s.test(css),
    'cap buttons need compact 24px hit targets'
  );
  assert(
    /\.mgmt-tier-economy\s*\{[^}]*flex-direction:\s*column/s.test(css),
    'price and upkeep must stack in one column'
  );
  assert(/\.mgmt-tier-soldier\s*\{[^}]*border-left-color:\s*#b87333/s.test(css), 'soldier copper accent missing');
  assert(/\.mgmt-tier-captain\s*\{[^}]*border-left-color:\s*#c0c0c0/s.test(css), 'captain silver accent missing');
  assert(/\.mgmt-tier-underboss\s*\{[^}]*border-left-color:\s*#d4af37/s.test(css), 'underboss gold accent missing');
});

test('ui: action dock uses bottom keybinds and transform cooldown fills', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  assertEqual(doc.querySelectorAll('#action-bar .action-key').length, 3);
  assertEqual(doc.querySelectorAll('#action-bar .action-cooldown').length, 2);
  assertEqual(doc.querySelectorAll('#action-bar .buy-cooldown').length, 1);

  const cssResponse = await fetch('../styles.css', { cache: 'no-store' });
  const css = await cssResponse.text();
  assert(/\.action-key\s*\{[^}]*bottom:/s.test(css), 'keybinds must sit at the bottom');
  assert(/\.action-cooldown\s*\{[^}]*transform:\s*scaleY\(var\(--progress/s.test(css), 'cooldown overlay must use --progress');
  assert(/\.action-cooldown\s*\{[^}]*transform-origin:\s*bottom/s.test(css), 'cooldown overlay must grow from the bottom');
  assert(/\.action-btn\[data-state='ready'\]/s.test(css), 'ready-state styling missing');
  assert(/\.action-btn\[data-state='affordable'\]/s.test(css), 'affordable-state styling missing');
});

test('ui: setup screen has a visible CTA, unified manual and live impact summary', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const cta = doc.getElementById('setup-cta-bar');
  const start = doc.getElementById('btn-start-game');
  assert(cta && start, 'setup CTA bar and start button must exist');
  assert(cta.contains(start), 'start button must live in the sticky CTA bar');
  assertEqual(doc.querySelectorAll('#btn-start-game').length, 1);
  assert(cta.classList.contains('hidden'), 'CTA should start hidden behind the Field Manual');

  const setupTabs = doc.querySelectorAll('.setup-tab');
  assertEqual(setupTabs.length, 4);
  assertEqual(setupTabs[0].dataset.setupTab, 'manual');
  assertEqual(setupTabs[0].getAttribute('role'), 'tab');
  assertEqual(setupTabs[0].getAttribute('aria-selected'), 'true');
  assert(!doc.getElementById('setup-panel-manual').classList.contains('hidden'));
  assert(doc.getElementById('setup-panel-play').classList.contains('hidden'));
  assert(doc.getElementById('btn-manual-play'), 'Field Manual needs the experienced-player action');
  assert(doc.getElementById('btn-manual-tutorial'), 'Field Manual needs the tutorial action');
  assert(doc.getElementById('btn-manual-play').textContent.includes('I know how to play'));
  assert(doc.getElementById('btn-manual-play').textContent.includes("Let's go!"));
  assert(doc.getElementById('btn-manual-tutorial').textContent.includes("I'm new"));
  assert(doc.getElementById('btn-manual-tutorial').textContent.includes('Teach me how to play'));
  assertEqual(doc.querySelectorAll('.manual-entry-card').length, 2);
  const actions = doc.querySelector('.manual-entry-actions');
  assertEqual(actions.children[0].id, 'btn-manual-tutorial', 'tutorial should come first');
  assertEqual(actions.children[1].id, 'btn-manual-play');
  assert(doc.getElementById('tutorial-overlay'), 'tutorial overlay missing');
  assert(doc.getElementById('tutorial-welcome'), 'tutorial welcome screen missing');
  assert(doc.getElementById('btn-tutorial-begin'), 'tutorial welcome needs a start button');
  assert(doc.getElementById('btn-tutorial-next'), 'tutorial info steps need a Next button');

  assertEqual(doc.querySelectorAll('#setup-panel-manual .manual-tab').length, 0);
  assertEqual(doc.querySelectorAll('#setup-panel-manual .manual-section').length, 6);
  const manualText = doc.getElementById('setup-panel-manual').textContent;
  assert(manualText.includes('Quick Summary'), 'quick summary section missing');
  assert(manualText.includes('Manual & Wiki'), 'manual/wiki section missing');
  assert(manualText.includes('Changelog'), 'changelog section missing');
  assert(manualText.includes('City & Turf'), 'city/turf section missing');
  assert(manualText.includes('Faction Equivalents'), 'faction equivalence section missing');
  assert(manualText.includes('Expand radar'), 'radar shortcut missing');
  assertEqual(doc.querySelectorAll('.manual-changelog-list li').length, 10);
  // The newest changelog entry tracks the current MINOR line (changelog is MAJOR.MINOR).
  const releaseLine = GAME_VERSION.split('.').slice(0, 2).join('.');
  assertEqual(doc.querySelector('.manual-changelog-version').textContent.trim(), releaseLine);
  const guide = doc.getElementById('multiplayer-guide');
  assert(guide, 'multiplayer guide missing');
  assert(doc.getElementById('mp-join-panel').contains(guide), 'multiplayer guide belongs in the Join tab');
  assert(doc.getElementById('match-impact-summary'), 'live match impact summary missing');
  assertEqual(doc.querySelector('.match-impact-label').textContent.trim(), 'YOUR SETUP');

  const cssResponse = await fetch('../styles.css', { cache: 'no-store' });
  const css = await cssResponse.text();
  assert(/\.setup-cta-bar\s*\{[^}]*position:\s*sticky/s.test(css), 'CTA bar must be sticky');
  assert(/\.setup-cta-bar\s*\{[^}]*top:\s*0/s.test(css), 'CTA bar must stick to the top');
  assert(
    /\.manual-entry-card-tutorial\s*\{[^}]*animation:/s.test(css),
    'tutorial card should pulse for new players'
  );
  assert(/\.setup-tab\[aria-selected='true'\]/s.test(css), 'active setup tab style missing');
});

test('ui: multiplayer guide is player-facing and lives in the Join tab', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const panel = doc.getElementById('multiplayer-guide');
  assert(panel, 'multiplayer guide missing');
  const text = panel.textContent;
  for (const phrase of ['Host Multiplayer', 'Create Room', 'Copy Invitation', 'Join Multiplayer', 'Connect']) {
    assert(text.includes(phrase), `multiplayer guide should mention "${phrase}"`);
  }
  assert(!/WebRTC|Trystero|P2P|host-authoritative|snapshot/i.test(text), 'guide should avoid engine jargon');
  assertEqual(panel.querySelectorAll('.manual-step').length, 3);
});

test('ui: single-player setup has a boss name defaulting to Player', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const input = doc.getElementById('single-boss-name');
  assert(input, 'single-player boss name input missing');
  assertEqual(input.value, 'Player');
  assertEqual(input.getAttribute('maxlength'), '16');
});

test('ui: hierarchy manual is one comprehensive faction/rank table', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const panel = doc.getElementById('setup-panel-manual');
  assert(panel, 'field manual panel missing');
  const table = panel.querySelector('table.manual-faction-table');
  assert(table, 'combined faction/rank table missing');
  assert(table.textContent.includes('Boss'), 'boss title missing');
  assert(table.textContent.includes('Pakhan'), 'per-syndicate boss titles missing');
  assert(table.textContent.includes('Sottocapo'), 'underboss titles missing');
  assert(table.textContent.includes('Axe Head'), 'new Aye boss title missing');
  assert(table.textContent.includes('De Baas'), 'new Mocro boss title missing');
  assert(!panel.querySelector('table.manual-rank-table'), 'the old separate rank table should be gone');

  const footer = table.querySelector('tfoot');
  assert(footer, 'shared rank stats footer missing');
  const statText = footer.textContent;
  for (const value of [
    '$2,000', '$1,250', '$400', '$300', '$150', '$40',
    '800', '600', '350', '+600 armor', '+200 armor', '+100 armor',
    '5/s', '4/s', '2/s', '1/s', '30–40', '25–35', '20–30', '15–25',
    'crew share 1', 'crew share 1/10', 'crew share 2/10', 'crew share 7/10',
  ]) {
    assert(statText.includes(value), `combined rank stats should show ${value}`);
  }

  assert(panel.textContent.includes('Critical hits'), 'critical-hit explanation missing');
  assert(panel.textContent.includes('20%'), 'back-hit critical chance missing');
  const glockIcon = panel.querySelector('.manual-card-gun .manual-card-icon-glock svg');
  const mp9Icon = panel.querySelector('.manual-card-gun .manual-card-icon-mp9 svg');
  assert(glockIcon, 'Glock card should use the button icon');
  assert(mp9Icon, 'MP9 card should use the button icon');
  const normalizeSvg = (el) => el.innerHTML.replace(/\s+/g, '');
  assertEqual(normalizeSvg(glockIcon), normalizeSvg(doc.getElementById('weapon-icon-pistol')));
  assertEqual(normalizeSvg(mp9Icon), normalizeSvg(doc.getElementById('weapon-icon-mp9')));

  const controls = panel.querySelector('table.manual-controls');
  assert(controls, 'field manual needs the controls shortcut table');
  const controlHeaders = [...controls.querySelectorAll('thead th')].map((th) => th.textContent.trim().toLowerCase());
  assert(controlHeaders.includes('shortcut'), 'controls table needs a Shortcut column');
  const shortcutCells = [...controls.querySelectorAll('tbody tr')].map((row) =>
    row.children[1].textContent.replace(/\s+/g, ' ').trim()
  );
  assert(shortcutCells.includes('T or B → 2'), `ammo shortcut should read T or B → 2; got ${shortcutCells.join(' | ')}`);
  assert(shortcutCells.includes('Q or B → 1'), 'armor shortcut should read Q or B → 1');
  assert(!panel.querySelector('.manual-shortcuts'), 'no duplicate shortcut strip above the table');

  const css = await (await fetch('../styles.css', { cache: 'no-store' })).text();
  assert(/\.manual-table\s*\{[^}]*border-collapse/s.test(css), 'manual table styling missing');
  assert(/\.manual-table-wrap\s*\{[^}]*overflow-x:\s*auto/s.test(css), 'manual table needs horizontal fallback');
  for (const value of ['Mobility & Capture', 'Attack Timing', '1 capture point/tick', '0.8s cooldown', '1.5× for 4.0s', 'MP9 SMG', '0.1s automatic fire', '601–700']) {
    assert(panel.textContent.includes(value), `manual should expose ${value}`);
  }
});

test('ui: faction equivalents table keeps every rank title and a future feature slot', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const panel = doc.getElementById('setup-panel-manual');
  const table = panel.querySelector('table.manual-faction-table');
  assert(table, 'faction equivalence table missing');
  assertEqual(
    table.getAttribute('aria-label'),
    'Faction rank equivalents and reserved unique feature slots'
  );

  const headers = [...table.querySelectorAll('thead th')].map((th) =>
    th.textContent.trim().toLowerCase()
  );
  for (const header of ['faction', 'boss', 'underboss', 'captain', 'soldier', 'unique feature']) {
    assert(headers.includes(header), `faction table missing "${header}" column`);
  }

  const rows = [...table.querySelectorAll('tbody tr')];
  assertEqual(rows.length, 9, 'eight playable factions plus the Police reference row');
  const text = table.textContent;
  for (const value of [
    'American Mafia', 'Russian Bratva', 'Japanese Yakuza', 'Chinese Triads', 'Sicilian Mafia',
    'Mexican Cartel', 'Nigerian Aye', 'Mocro Maffia', 'Police',
    'Axe Head', 'Chief Priest', 'Chief Butcher', 'Axemen',
    'De Baas', 'Rechterhand', 'Makelaar', 'Uitvoerders',
    'Commissioner', 'Sergeant', 'Officer',
  ]) {
    assert(text.includes(value), `faction table should expose ${value}`);
  }

  const featureCells = rows.map((row) => row.lastElementChild.textContent.trim());
  assertEqual(
    featureCells.filter((value) => value === '—').length,
    8,
    'each playable faction keeps an empty reserved feature slot'
  );
  assert(
    featureCells.some((value) => value.includes('Non-playable')),
    'Police row should explain that it is not playable'
  );

  const rankTable = table;
  for (const alias of ['Axe Head', 'De Baas', 'Chief Priest', 'Rechterhand', 'Chief Butcher', 'Makelaar', 'Axemen', 'Uitvoerders']) {
    assert(rankTable.textContent.includes(alias), `rank aliases should include ${alias}`);
  }
  assert(table.querySelector('.manual-rank-stats-row'), 'shared rank stats row missing');

  const css = await (await fetch('../styles.css', { cache: 'no-store' })).text();
  assert(/\.manual-faction-table\s*\{[^}]*min-width:\s*640px/s.test(css), 'faction table needs a scroll-safe width');
  assert(/\.manual-feature-empty\s*\{/s.test(css), 'reserved feature slot styling missing');
  assert(/\.manual-rank-stats-row\s+th/s.test(css), 'shared rank stats styling missing');
});

test('ui: setup modal is top-aligned with a stable height', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const card = doc.querySelector('#setup-modal .setup-modal-card');
  assert(card, 'setup modal card needs a dedicated sizing class');
  assert(!card.className.includes('max-w-4xl'), 'fixed 4xl cap should be removed');
  assert(doc.getElementById('setup-modal').className.includes('items-start'), 'modal should align to the top');
  assert(doc.getElementById('setup-scroll'), 'modal needs an inner scroll region');

  const manual = doc.getElementById('setup-panel-manual');
  assert(manual, 'manual panel needs an id');
  assert(!manual.className.includes('lg:col-span-7'), 'manual should take the full panel width');
  assert(manual.querySelector('#btn-manual-play'), 'manual needs the experienced-player action');
  assert(manual.querySelector('#btn-manual-tutorial'), 'manual needs the tutorial action');

  const css = await (await fetch('../styles.css', { cache: 'no-store' })).text();
  assert(
    /\.setup-modal-card\s*\{[^}]*width:\s*100%/s.test(css),
    'modal should fill the available width'
  );
  assert(
    /\.setup-modal-card\s*\{[^}]*max-width:\s*78rem/s.test(css),
    'modal max width should be raised on wide screens'
  );
  assert(
    /\.setup-modal-card\s*\{[^}]*height:\s*min\(92vh,\s*62rem\)/s.test(css),
    'modal needs a stable height across tabs'
  );
});

test('ui: hierarchy tiers use the same metals as the crew panel', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const table = doc.querySelector('#setup-panel-manual table.manual-weapon-table');
  const rows = [...table.querySelectorAll('tbody tr')];
  assertEqual(rows.length, 4);
  assert(rows[0].classList.contains('tier-diamond'), 'Boss should be diamond');
  assert(rows[1].classList.contains('tier-gold'), 'Underboss should be gold');
  assert(rows[2].classList.contains('tier-silver'), 'Captain should be silver');
  assert(rows[3].classList.contains('tier-copper'), 'Soldier should be copper');

  const css = await (await fetch('../styles.css', { cache: 'no-store' })).text();
  const metal = (name) => css.match(new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`))?.[1] || '';
  assert(metal('tier-diamond').includes('--tier-ink: #f8fafc'), 'diamond ink missing');
  assert(metal('tier-gold').includes('--tier-ink: #fcd34d'), 'gold ink missing');
  assert(metal('tier-silver').includes('--tier-ink: #e5e7eb'), 'silver ink missing');
  assert(metal('tier-copper').includes('--tier-ink: #e6b07c'), 'copper ink missing');
});

test('ui: settings cards are grouped by priority with the seed last', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const wrapper = doc.getElementById('match-settings-wrapper');
  const cards = [...wrapper.children];
  const last = cards[cards.length - 1];
  assert(last.querySelector('label[for="world-seed-input"]'), 'World Seed should be the last settings card');
  assertEqual(doc.getElementById('crew-limits-card').className.includes('xl:col-span-2'), true);
  const summary = doc.getElementById('match-impact-summary');
  assertEqual(summary.querySelector('.match-impact-label').textContent.trim(), 'YOUR SETUP');
  assert(summary.querySelector('#match-impact-text').textContent.includes('Soldiers'));
  assert(summary.querySelector('#match-impact-text').textContent.includes('Captains'));
  assert(summary.querySelector('#match-impact-text').textContent.includes('Underbosses'));

  const presets = [...summary.querySelectorAll('.match-preset')];
  assertEqual(presets.length, 3);
  assertEqual(presets[0].dataset.preset, 'turbo');
  assertEqual(presets[1].dataset.preset, 'normal');
  assertEqual(presets[2].dataset.preset, 'long');
  assertEqual(presets[1].getAttribute('aria-pressed'), 'true');
  assertEqual(doc.getElementById('tick-speed-slider').value, '15');
  assertEqual(doc.getElementById('tick-speed-display').textContent.trim(), '15s (Normal)');
  assert(doc.getElementById('income-tier-display').textContent.includes('$1,000'));
  assert(doc.querySelector('.income-tier-btn[data-income="MID"]').className.includes('bg-emerald-500/20'));
  assert(summary.querySelector('#match-impact-text').textContent.includes('15s ticks'));
});

test('ui: floating HUD panels use noir glass and pass map clicks through', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const overlay = doc.getElementById('hud-overlay');
  assert(overlay, 'hud overlay wrapper missing');
  assert(!overlay.contains(doc.getElementById('gameCanvas')), 'canvas must stay outside the HUD overlay');
  assert(overlay.querySelector('#management-panel'), 'crew panel should live in the HUD overlay');
  assert(overlay.querySelector('#action-bar'), 'action bar should live in the HUD overlay');
  assert(overlay.querySelector('#radar-panel'), 'radar should live in the HUD overlay');
  assert(overlay.querySelector('#orders-strip'), 'orders strip should live in the HUD overlay');
  assert(overlay.querySelector('#police-alert'), 'police tracker should live in the HUD overlay');
  assert(overlay.querySelector('#event-feed'), 'live feed should live in the HUD overlay');
  assertEqual(doc.querySelectorAll('.hud-interactive').length, 8);

  const css = await (await fetch('../styles.css', { cache: 'no-store' })).text();
  assert(
    /\.glass-panel\s*\{[^}]*background:\s*rgba\(15,\s*18,\s*24,\s*0\.82\)/s.test(css),
    'floating panels need the dark noir surface'
  );
  assert(/\.glass-panel\s*\{[^}]*backdrop-filter:\s*blur\(8px\)/s.test(css), 'floating panels need blur');
  assert(
    /\.glass-panel\s*\{[^}]*border:\s*1px solid rgba\(255,\s*255,\s*255,\s*0\.12\)/s.test(css),
    'floating panels need the light hairline border'
  );
  assert(/\.hud-overlay\s*\{[^}]*pointer-events:\s*none/s.test(css), 'HUD overlay must not block the map');
  assert(/\.hud-interactive\s*\{[^}]*pointer-events:\s*auto/s.test(css), 'interactive panels must accept input');
});

test('ui: weather is normal gameplay without a Noir toggle', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  assertEqual(doc.getElementById('btn-toggle-noir'), null);
  assertEqual(doc.querySelectorAll('#hud-zone-right .hud-util-btn').length, 3);
});

test('ui: crew totals, collapsible leaderboard and expandable radar', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const board = doc.getElementById('faction-board');
  assert(board, 'faction board missing');
  assert(board.classList.contains('hud-interactive'));
  assert(board.contains(doc.getElementById('btn-faction-collapse')), 'leaderboard collapse button missing');
  assert(doc.getElementById('faction-board-body'), 'leaderboard body missing');

  const radar = doc.getElementById('radar-panel');
  assert(radar.contains(doc.getElementById('btn-radar-expand')), 'radar expand button missing');

  const totals = doc.querySelector('.mgmt-totals');
  assert(totals, 'crew totals missing');
  for (const id of [
    'mgmt-total-cash',
    'mgmt-income-turf',
    'mgmt-crew-support',
    'mgmt-safehouse-upkeep',
    'mgmt-total-gross',
    'mgmt-total-net',
    'mgmt-expenses-crew',
    'mgmt-total-upkeep',
    'mgmt-turf-admin',
    'mgmt-crew-corruption',
    'mgmt-legal-admin',
    'mgmt-total-expenses',
  ]) {
    assert(totals.querySelector(`#${id}`), `${id} missing`);
  }
  for (const id of ['mgmt-safehouse-count', 'mgmt-safehouse-status', 'btn-build-safehouse']) {
    assert(doc.getElementById(id), `${id} missing`);
  }
  assert(totals.textContent.includes('Gross'), 'gross income label missing');
  assert(totals.textContent.includes('Net'), 'net income label missing');
  assert(totals.textContent.includes('Crew corruption'), 'crew corruption row missing');
  assert(totals.textContent.includes('Turf admin'), 'turf administration row missing');
  assert(!totals.textContent.includes('in hand'), 'treasury widget should not show an in-hand hint');
  const labels = [...totals.querySelectorAll('.mgmt-total-label')].map((el) => el.textContent.trim());
  assertDeepEqual(labels, ['Treasury', 'Income', 'Expenses']);

  const css = await (await fetch('../styles.css', { cache: 'no-store' })).text();
  assert(/#radar-panel\.is-expanded canvas/s.test(css), 'expanded radar sizing missing');
  assert(/\.mgmt-total-expenses\s*\{[^}]*grid-column/s.test(css), 'expenses widget should span the row');
});

test('ui: critical HUD values are tabular and bars are transform-driven', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const id of ['hp-text', 'armor-text', 'cash-text', 'hour-text']) {
    assert(doc.getElementById(id).classList.contains('hud-num'), `${id} needs tabular numerals`);
  }
  for (const id of ['hp-bar-fill', 'armor-bar-fill', 'tick-bar-fill']) {
    const bar = doc.getElementById(id);
    assert(bar.classList.contains('hud-bar-fill'), `${id} needs the transform fill class`);
    assertEqual(bar.style.width, '', `${id} must not animate width`);
    assert(bar.style.transform.includes('scaleX'), `${id} must use scaleX`);
  }

  const cssResponse = await fetch('../styles.css', { cache: 'no-store' });
  const css = await cssResponse.text();
  assert(/\.hud-num\s*\{[^}]*tabular-nums/s.test(css), 'tabular numerals need a CSS rule');
  assert(/\.hud-bar-fill\s*\{[^}]*transform-origin:\s*left/s.test(css), 'bars must grow from the left');
  assert(/\.hud-bar-fill\s*\{[^}]*transition:\s*transform/s.test(css), 'bars must transition transform');
});

test('ui: action bar uses the position indicator, compact icons, larger keys and no Free text', async () => {
  const html = await fetchIndexHtml();
  assert(html.includes('id="weapon-icon-knife"'), 'weapon button needs a knife icon');
  assert(html.includes('id="weapon-icon-pistol"'), 'weapon button needs a Glock icon');
  assert(html.includes('id="weapon-icon-mp9"'), 'weapon button needs the MP9 icon');
  assert(html.includes('id="ammo-weapon"'), 'weapon button should show bullets left');
  assert(html.includes('id="btn-buy-mp9"'), 'action bar needs an MP9 purchase button');
  assert(html.includes('id="action-status-mp9"'), 'MP9 button needs a cost/owned status');
  assert(html.includes('id="btn-buy-menu"'), 'action bar needs a Buy menu button');
  assert(html.includes('id="buy-menu"'), 'buy menu container missing');
  assert(html.includes('id="btn-buy-ammo"'), 'buy menu needs a 9mm ammo item');
  assert(html.includes('id="mags-weapon"'), 'weapon button must show spare magazines');
  assert(!html.includes('>Free</span>'), 'Free action-bar labels should be removed');

  const cssResponse = await fetch('../styles.css', { cache: 'no-store' });
  assert(cssResponse.ok, `styles.css fetch failed: ${cssResponse.status}`);
  const css = await cssResponse.text();
  assert(/\.action-icon\s*\{[^}]*font-size:\s*15px/s.test(css), 'action icons should be 15px');
  assert(/\.action-key\s*\{[^}]*font-size:\s*9px/s.test(css), 'action key badges should be 9px');
});

test('ui: removed build/border controls are not present', async () => {
  const html = await fetchIndexHtml();
  for (const id of ['btn-toggle-expand-click', 'btn-expand-ring', 'btn-toggle-grid']) {
    assert(!html.includes(`id="${id}"`), `${id} should be removed`);
  }
});

test('ui: radar canvas is larger, square and click-discoverable', async () => {
  const html = await fetchIndexHtml();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const canvas = doc.getElementById('minimapCanvas');
  assert(canvas, 'minimap canvas not found');
  assertEqual(canvas.width, canvas.height);
  assert(canvas.width >= 160, `radar should be at least 160px, got ${canvas.width}`);
  assert(canvas.classList.contains('cursor-crosshair'), 'radar should use a crosshair cursor');
  assert(doc.getElementById('minimap-coords').classList.contains('hud-num'), 'radar coordinates must be tabular');
});

test('ui: setup modal shows the version in place of the old edition label', async () => {
  const html = await fetchIndexHtml();
  assert(!html.includes('Criminal Empire Edition'), 'old "Criminal Empire Edition" text still present');
  const label = html.match(/id="modal-version-label"[^>]*>\s*([^<]*?)\s*</);
  assert(label, 'modal version label not found');
  assert(
    !html.includes(GAME_VERSION),
    'index.html must not hardcode GAME_VERSION; applyVersionLabels() sets it at runtime'
  );
  assert(
    !html.includes('4 SYNDICATES · 1 CITY · BETA'),
    'version should only appear once in the modal header (moved to the label)'
  );
});
