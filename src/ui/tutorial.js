// Tutorial presentation: coach card, UI highlights and completion actions.
// Scenario/step logic lives in sim/tutorial.js.

import { state } from '../core/state.js';
import { on } from '../core/events.js';
import {
  initTutorial,
  skipTutorialStep,
  stopTutorial,
} from '../sim/tutorial.js';
import { openSetupMenu, setSetupTab } from './menus.js';

let highlighted = null;

function q(id) {
  return document.getElementById(id);
}

function clearHighlight() {
  if (highlighted) highlighted.classList.remove('tutorial-highlight');
  highlighted = null;
  q('tutorial-arrow')?.classList.remove('is-visible');
}

function positionArrow(el) {
  const arrow = q('tutorial-arrow');
  if (!arrow || !el) return;
  const rect = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 8;
  const size = 36;
  const gap = 8;
  const spaceAbove = rect.top - margin;
  const spaceBelow = vh - rect.bottom - margin;
  const spaceLeft = rect.left - margin;
  const spaceRight = vw - rect.right - margin;
  const tall = rect.height > vh * 0.45;
  const wide = rect.width > vw * 0.6;

  let placement;
  if (tall) {
    if (spaceRight >= size) placement = 'right';
    else if (spaceLeft >= size) placement = 'left';
    else if (spaceAbove >= size) placement = 'above';
    else placement = 'below';
  } else if (rect.top < 64 && spaceBelow >= size) {
    placement = 'below';
  } else if (spaceAbove >= size) {
    placement = 'above';
  } else if (spaceBelow >= size) {
    placement = 'below';
  } else if (spaceRight >= size) {
    placement = 'right';
  } else if (spaceLeft >= size) {
    placement = 'left';
  } else {
    placement = wide ? 'above' : 'below';
  }

  let left;
  let top;
  let angle;
  if (placement === 'above') {
    left = rect.left + rect.width / 2 - size / 2;
    top = rect.top - size - gap;
    angle = 90;
  } else if (placement === 'below') {
    left = rect.left + rect.width / 2 - size / 2;
    top = rect.bottom + gap;
    angle = -90;
  } else if (placement === 'left') {
    left = rect.left - size - gap;
    top = rect.top + rect.height / 2 - size / 2;
    angle = 0;
  } else {
    left = rect.right + gap;
    top = rect.top + rect.height / 2 - size / 2;
    angle = 180;
  }

  left = Math.max(margin, Math.min(vw - size - margin, left));
  top = Math.max(margin, Math.min(vh - size - margin, top));
  arrow.style.left = `${Math.round(left)}px`;
  arrow.style.top = `${Math.round(top)}px`;
  arrow.style.transform = `rotate(${angle}deg)`;
  arrow.classList.add('is-visible');
}

function repositionArrow() {
  if (highlighted) positionArrow(highlighted);
}

function highlight(id) {
  clearHighlight();
  if (!id) return;
  const el = q(id);
  if (!el) return;
  el.classList.add('tutorial-highlight');
  highlighted = el;
  if (id !== 'gameCanvas') positionArrow(el);
}

function makeKey(label) {
  const key = document.createElement('span');
  key.className = 'tutorial-key';
  if (label === 'SHIFT' || label === 'SPACE') key.classList.add('tutorial-key-wide');
  key.textContent = label;
  return key;
}

function makeBlankKey() {
  const key = document.createElement('span');
  key.className = 'tutorial-key tutorial-key-blank';
  key.textContent = '·';
  return key;
}

function makeCluster(title, rows, note) {
  const cluster = document.createElement('div');
  cluster.className = 'tutorial-key-cluster';
  const label = document.createElement('span');
  label.className = 'tutorial-key-label';
  label.textContent = title;
  cluster.append(label);
  for (const row of rows) {
    const rowEl = document.createElement('div');
    rowEl.className = 'tutorial-key-row';
    for (const key of row) rowEl.append(key ? makeKey(key) : makeBlankKey());
    cluster.append(rowEl);
  }
  if (note) {
    const noteEl = document.createElement('span');
    noteEl.className = 'tutorial-key-note';
    noteEl.textContent = note;
    cluster.append(noteEl);
  }
  return cluster;
}

const ACTION_CHIPS = new Set([
  'SPRINT', 'KNIFE', 'GLOCK', 'BUY', 'AMMO', 'SAFEHOUSE', 'GLOBAL', 'LOCAL', 'RADAR',
]);

function renderControls(controls) {
  const el = q('tutorial-controls');
  if (!el) return;
  el.textContent = '';
  for (const control of controls || []) {
    if (control === 'WASD') {
      el.append(
        makeCluster(
          'MOVE',
          [
            [null, 'W', null],
            ['A', 'S', 'D'],
          ],
          'W north · A west · S south · D east'
        )
      );
      continue;
    }
    if (control === 'ARROWS') {
      el.append(
        makeCluster(
          'ARROWS',
          [
            [null, '↑', null],
            ['←', '↓', '→'],
          ],
          '↑ north · ← west · ↓ south · → east'
        )
      );
      continue;
    }
    if (control === 'MOUSE' || control === 'LMB' || control === 'RMB') {
      const key = makeKey(control);
      key.classList.add('tutorial-key-mouse');
      key.textContent = '';
      const icon = document.createElement('span');
      icon.className = 'tutorial-mouse-icon';
      icon.textContent = '🖱️';
      const label = document.createElement('span');
      label.textContent = control;
      key.append(icon, label);
      el.append(key);
      continue;
    }
    if (ACTION_CHIPS.has(control)) {
      const chip = makeKey(control);
      chip.classList.add('tutorial-key-action');
      el.append(chip);
      continue;
    }
    el.append(makeKey(control));
  }
}

function updateStepText({ prompt, hint } = {}) {
  if (prompt) {
    const promptEl = q('tutorial-prompt');
    if (promptEl) promptEl.textContent = prompt;
  }
  if (hint) {
    const hintEl = q('tutorial-hint');
    if (hintEl) {
      hintEl.textContent = hint;
      hintEl.classList.remove('hidden');
    }
  }
}

function showCoach(show) {
  q('tutorial-coach')?.classList.toggle('hidden', !show);
}

function showComplete(show) {
  q('tutorial-complete')?.classList.toggle('hidden', !show);
}

function showWelcome(show) {
  q('tutorial-welcome')?.classList.toggle('hidden', !show);
}

function showOverlay(show) {
  q('tutorial-overlay')?.classList.toggle('hidden', !show);
}

function hideHint() {
  const hint = q('tutorial-hint');
  if (hint) {
    hint.textContent = '';
    hint.classList.add('hidden');
  }
}

function renderStep(step) {
  if (!step) return;
  showOverlay(true);
  showWelcome(false);
  showCoach(true);
  showComplete(false);
  hideHint();
  const progress = q('tutorial-progress');
  const title = q('tutorial-title');
  const prompt = q('tutorial-prompt');
  if (progress) progress.textContent = `STEP ${step.index + 1} / ${step.total}`;
  if (title) title.textContent = step.title;
  if (prompt) prompt.textContent = step.prompt;
  renderControls(step.controls);
  q('btn-tutorial-next')?.classList.toggle('hidden', !step.info);
  q('btn-tutorial-skip-step')?.classList.toggle('hidden', Boolean(step.info));
  const hint = q('tutorial-hint');
  if (hint) hint.textContent = step.hint || '';
  highlight(step.highlight);
}

function showTutorialComplete() {
  clearHighlight();
  showWelcome(false);
  showCoach(false);
  showComplete(true);
  showOverlay(true);
}

export function startTutorial() {
  document.getElementById('setup-modal')?.classList.add('hidden');
  showOverlay(true);
  showWelcome(true);
  showCoach(false);
  showComplete(false);
  clearHighlight();
}

function beginTutorialTraining() {
  showWelcome(false);
  showCoach(true);
  showComplete(false);
  initTutorial();
}

export function exitTutorial(tab = 'manual') {
  stopTutorial();
  clearHighlight();
  showOverlay(false);
  showWelcome(false);
  showCoach(false);
  showComplete(false);
  openSetupMenu();
  if (tab === 'single') setSetupTab('single');
}

export function initTutorialUI() {
  q('btn-manual-tutorial')?.addEventListener('click', startTutorial);
  q('btn-tutorial-begin')?.addEventListener('click', beginTutorialTraining);
  q('btn-tutorial-welcome-back')?.addEventListener('click', () => exitTutorial('manual'));
  q('btn-tutorial-next')?.addEventListener('click', skipTutorialStep);
  q('btn-tutorial-hint')?.addEventListener('click', () => {
    const hint = q('tutorial-hint');
    if (hint) hint.classList.toggle('hidden');
  });
  q('btn-tutorial-skip-step')?.addEventListener('click', skipTutorialStep);
  q('btn-tutorial-skip')?.addEventListener('click', () => exitTutorial('manual'));
  q('btn-tutorial-finish')?.addEventListener('click', () => exitTutorial('single'));
  q('btn-tutorial-replay')?.addEventListener('click', startTutorial);
  q('btn-tutorial-manual')?.addEventListener('click', () => exitTutorial('manual'));

  on('tutorial:step', renderStep);
  on('tutorial:step-update', (payload) => {
    updateStepText(payload);
    // Expand/collapse can move or resize the highlighted button.
    repositionArrow();
    requestAnimationFrame(repositionArrow);
  });
  on('tutorial:step-highlight', ({ highlight: target }) => highlight(target));
  on('tutorial:completed', showTutorialComplete);
  window.addEventListener('resize', repositionArrow);
  on('match:initialized', () => {
    if (!state.tutorialMode) {
      clearHighlight();
      showOverlay(false);
    }
  });
}
