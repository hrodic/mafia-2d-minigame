// Bottom action bar: ability readiness, cooldown overlays and secondary costs.

import {
  SLASH,
  WEAPONS,
  COST_BOSS_ARMOR,
  ARMOR_COOLDOWN_TICKS,
  COST_BOSS_GLOCK,
  COST_BOSS_MP9,
  COST_BOSS_AMMO,
  MOLOTOV,
  AMMO_ROUNDS_PER_PURCHASE,
  PISTOL_MAG_CAP,
  MP9_MAG_CAP,
  MAX_BOSS_ARMOR,
} from '../config/balance.js';
import { SPRINT_COOLDOWN_DURATION } from '../config/constants.js';
import { GLOBAL_STANCE, GLOBAL_STANCE_LABELS, LOCAL_ORDER, LOCAL_ORDER_LABELS } from '../config/tactics.js';
import { state, getLocalBoss, getLocalFaction, getHudFaction, isLocalBossAlive } from '../core/state.js';
import { isOnShopTurf, isOnOwnedArmory } from '../sim/combat.js';

const els = {
  weapon: document.getElementById('btn-weapon'),
  buyMenu: document.getElementById('btn-buy-menu'),
  armor: document.getElementById('btn-buy-armor'),
  ammo: document.getElementById('btn-buy-ammo'),
  glock: document.getElementById('btn-buy-glock'),
  mp9: document.getElementById('btn-buy-mp9'),
  molotov: document.getElementById('btn-buy-molotov'),
  sprint: document.getElementById('btn-sprint'),
  weaponCd: document.getElementById('cooldown-weapon'),
  armorCd: document.getElementById('cooldown-armor'),
  sprintCd: document.getElementById('cooldown-sprint'),
  weaponStatus: document.getElementById('action-status-weapon'),
  weaponAmmo: document.getElementById('ammo-weapon'),
  weaponMags: document.getElementById('mags-weapon'),
  weaponLabel: document.getElementById('action-label-weapon'),
  knifeIcon: document.getElementById('weapon-icon-knife'),
  pistolIcon: document.getElementById('weapon-icon-pistol'),
  mp9Icon: document.getElementById('weapon-icon-mp9'),
  molotovIcon: document.getElementById('weapon-icon-molotov'),
  buyStatus: document.getElementById('action-status-buy'),
  buyLock: document.getElementById('buy-menu-lock'),
  armorStatus: document.getElementById('action-status-armor'),
  ammoStatus: document.getElementById('action-status-ammo'),
  glockStatus: document.getElementById('action-status-glock'),
  mp9Status: document.getElementById('action-status-mp9'),
  molotovStatus: document.getElementById('action-status-molotov'),
  sprintStatus: document.getElementById('sprint-text'),
  ordersGlobal: document.getElementById('btn-order-global'),
  ordersLocal: document.getElementById('btn-order-local'),
  orderGlobalValue: document.getElementById('order-global-value'),
  orderLocalValue: document.getElementById('order-local-value'),
};

function setDisabled(el, disabled) {
  if (!el) return;
  el.classList.toggle('is-disabled', disabled);
  el.disabled = disabled;
  el.setAttribute('aria-disabled', disabled ? 'true' : 'false');
}

function setCooldown(el, remaining, total) {
  if (!el) return;
  const ratio = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;
  el.style.setProperty('--progress', ratio.toFixed(4));
}

function setState(el, state) {
  if (el) el.dataset.state = state;
}

function setStatus(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

export function updateActionBar() {
  const boss = getLocalBoss();
  const started = Boolean(state.gameStarted);
  const alive = started && Boolean(boss) && isLocalBossAlive();
  const cash = state.treasuries[getLocalFaction()] || 0;

  const attackCd = boss ? Math.max(0, boss.attackCooldown || 0) : 0;
  const molotovCd = boss ? Math.max(0, boss.molotovCooldown || 0) : 0;
  const weaponKey = boss?.weapon || 'knife';
  const isKnife = weaponKey === 'knife' || weaponKey === 'none';
  const isMolotov = weaponKey === 'molotov';
  const noGun = isKnife || isMolotov;
  const weapon = noGun ? null : WEAPONS[weaponKey] || null;
  const hasGun = Boolean(weapon);
  const isMp9 = weapon === WEAPONS.mp9;
  const pistolOwned = Boolean(boss && boss.pistolOwned);
  const bottles = boss ? Math.max(0, Math.floor(boss.bottles || 0)) : 0;
  const molotovOwned = Boolean(boss && boss.molotovOwned);
  const ammo = isMolotov
    ? bottles
    : !isKnife && boss && Number.isFinite(boss.ammo)
      ? Math.max(0, Math.floor(boss.ammo))
      : weapon
        ? weapon.magazine
        : 0;
  const mags = isMolotov
    ? 0
    : !isKnife && boss && Number.isFinite(boss.spareMags)
      ? Math.max(0, Math.floor(boss.spareMags))
      : weapon
        ? null
        : 0;
  const magsCap = isMp9 ? MP9_MAG_CAP : PISTOL_MAG_CAP;
  const mp9Owned = Boolean(boss && boss.mp9Owned);
  const rearmKey = !noGun
    ? weaponKey
    : mp9Owned
      ? 'mp9'
      : pistolOwned
        ? 'pistol'
        : null;
  const rearmWeapon = rearmKey ? WEAPONS[rearmKey] || null : null;
  const rearmMagsField = rearmKey === 'mp9' ? 'mp9Mags' : 'pistolMags';
  const rearmMagsCap = rearmKey === 'mp9' ? MP9_MAG_CAP : PISTOL_MAG_CAP;
  const rearmMags = !rearmWeapon
    ? null
    : boss && Number.isFinite(boss[rearmMagsField])
      ? Math.max(0, Math.floor(boss[rearmMagsField]))
      : boss && rearmKey === weaponKey && Number.isFinite(boss.spareMags)
        ? Math.max(0, Math.floor(boss.spareMags))
        : null;
  const canBuyAmmo = Boolean(rearmWeapon) && rearmMags !== null && rearmMags < rearmMagsCap;
  const reloadWeaponKey =
    boss && (boss.reloadTimer || 0) > 0 ? boss.reloadWeapon || boss.weapon : null;
  const reloadCd =
    reloadWeaponKey && reloadWeaponKey === weaponKey
      ? Math.max(0, boss.reloadTimer || 0)
      : 0;
  const armorCd = boss ? Math.max(0, boss.armorCooldown || 0) : 0;
  const sprintCd = boss ? Math.max(0, boss.sprintCooldown || 0) : 0;
  const armorVal = boss ? Math.max(0, boss.armor || 0) : 0;
  const armorFull = armorVal >= MAX_BOSS_ARMOR;
  const shopOpen = Boolean(boss) && isOnShopTurf(boss);
  const shopLocked = Boolean(alive && boss && !shopOpen);
  const freeArmory = Boolean(boss) && isOnOwnedArmory(boss);
  const armorCost = freeArmory ? 0 : COST_BOSS_ARMOR;
  const ammoCost = freeArmory ? 0 : COST_BOSS_AMMO;
  const glockCost = freeArmory ? 0 : COST_BOSS_GLOCK;
  const mp9Cost = freeArmory ? 0 : COST_BOSS_MP9;

  const outOfAmmo = isMolotov
    ? bottles <= 0
    : hasGun && ammo <= 0 && mags !== null && mags <= 0;
  const canAttack = isKnife
    ? attackCd <= 0
    : isMolotov
      ? bottles > 0 && molotovCd <= 0
      : hasGun && reloadCd <= 0 && ammo > 0 && attackCd <= 0;
  const weaponState = !alive ? 'disabled' : canAttack ? 'ready' : 'cooldown';
  setDisabled(els.weapon, !alive || !canAttack);
  setCooldown(
    els.weaponCd,
    isMolotov ? molotovCd : reloadCd > 0 ? reloadCd : attackCd,
    isKnife
      ? SLASH.humanBoss.cooldown
      : isMolotov
        ? MOLOTOV.throwCooldown
        : reloadCd > 0 && weapon
          ? weapon.reloadTime
          : weapon
            ? weapon.fireCooldown
            : 1
  );
  setState(els.weapon, weaponState);
  setStatus(
    els.weaponStatus,
    isKnife
      ? attackCd > 0
        ? `${attackCd.toFixed(1)}s`
        : 'READY'
      : isMolotov
        ? molotovCd > 0
          ? `${molotovCd.toFixed(1)}s`
          : outOfAmmo
            ? 'NO BOTTLES'
            : 'READY'
        : reloadCd > 0
          ? `${reloadCd.toFixed(1)}s`
          : outOfAmmo
            ? 'NO AMMO'
            : attackCd > 0
              ? `${attackCd.toFixed(1)}s`
              : 'READY'
  );
  if (els.weaponLabel) {
    els.weaponLabel.textContent = isKnife
      ? 'Knife'
      : isMolotov
        ? 'Molotov'
        : reloadCd > 0
          ? 'RELOADING'
          : isMp9
            ? 'MP9'
            : 'Glock 19';
  }
  if (els.weapon) {
    const tip = isKnife
      ? 'Knife — LMB/Space attacks, E cycles available weapons'
      : isMolotov
        ? `Molotov — LMB throws at the cursor, ${bottles}/${MOLOTOV.maxBottles} bottles, 3s between throws (E cycles)`
        : isMp9
          ? 'MP9 SMG — LMB fires, hold for 0.1s automatic fire, 4s reload (E cycles, R reloads)'
          : 'Glock 19 9mm — LMB fires, 10 rounds, 3s reload (E cycles, R reloads)';
    els.weapon.dataset.tip = tip;
  }
  if (els.weaponAmmo) {
    els.weaponAmmo.classList.toggle('hidden', isKnife);
    els.weaponAmmo.textContent = String(ammo);
    const lowAmmo = isMolotov ? bottles <= 1 : ammo <= 3;
    els.weaponAmmo.classList.toggle('is-low', !isKnife && reloadCd <= 0 && ammo > 0 && lowAmmo);
    els.weaponAmmo.classList.toggle('is-empty', !isKnife && ammo <= 0 && reloadCd <= 0);
    els.weaponAmmo.classList.toggle('is-reloading', !isKnife && !isMolotov && reloadCd > 0);
  }
  if (els.weaponMags) {
    els.weaponMags.classList.toggle('hidden', isKnife || isMolotov);
    els.weaponMags.textContent = mags == null ? '∞' : `×${mags}`;
    els.weaponMags.title = mags == null
      ? 'Unlimited magazines'
      : `${mags}/${magsCap} spare magazines`;
    els.weaponMags.classList.toggle('is-low', !isKnife && !isMolotov && mags === 1);
    els.weaponMags.classList.toggle('is-empty', !isKnife && !isMolotov && mags === 0);
  }
  if (els.knifeIcon) els.knifeIcon.classList.toggle('hidden', !isKnife);
  if (els.pistolIcon) els.pistolIcon.classList.toggle('hidden', isKnife || isMp9 || isMolotov);
  if (els.mp9Icon) els.mp9Icon.classList.toggle('hidden', !isMp9);
  if (els.molotovIcon) els.molotovIcon.classList.toggle('hidden', !isMolotov);

  setDisabled(els.buyMenu, !alive);
  setState(els.buyMenu, !alive ? 'disabled' : 'ready');
  setStatus(els.buyStatus, 'BUY');
  if (els.buyLock) els.buyLock.classList.toggle('hidden', !shopLocked);

  const armorState = !alive || shopLocked
    ? 'disabled'
    : armorFull
      ? 'full'
      : armorCd > 0
        ? 'cooldown'
        : cash >= armorCost
          ? 'affordable'
          : 'unaffordable';
  setDisabled(els.armor, !alive || shopLocked || armorFull || armorCd > 0 || cash < armorCost);
  setCooldown(els.armorCd, armorCd, state.tickDuration * ARMOR_COOLDOWN_TICKS);
  setState(els.armor, armorState);
  setStatus(
    els.armorStatus,
    armorFull
      ? 'FULL'
      : shopLocked
        ? 'NO SHOP'
        : freeArmory
          ? 'FREE'
          : `$${COST_BOSS_ARMOR.toLocaleString()}`
  );

  const ammoState = !alive || shopLocked
    ? 'disabled'
    : !rearmWeapon
      ? 'disabled'
      : !canBuyAmmo
        ? 'full'
        : cash >= ammoCost
          ? 'affordable'
          : 'unaffordable';
  setDisabled(els.ammo, !alive || shopLocked || !rearmWeapon || !canBuyAmmo || cash < ammoCost);
  setState(els.ammo, ammoState);
  setStatus(
    els.ammoStatus,
    !rearmWeapon
      ? 'NO GUN'
      : shopLocked
        ? 'NO SHOP'
        : !canBuyAmmo
          ? 'MAX'
          : freeArmory
            ? `${AMMO_ROUNDS_PER_PURCHASE} rds · FREE`
            : `${AMMO_ROUNDS_PER_PURCHASE} rds · $${COST_BOSS_AMMO.toLocaleString()}`
  );

  const glockState = !alive || shopLocked
    ? 'disabled'
    : pistolOwned
      ? 'full'
      : cash >= glockCost
        ? 'affordable'
        : 'unaffordable';
  setDisabled(els.glock, !alive || shopLocked || pistolOwned || cash < glockCost);
  setState(els.glock, glockState);
  setStatus(
    els.glockStatus,
    pistolOwned
      ? 'OWNED'
      : shopLocked
        ? 'NO SHOP'
        : freeArmory
          ? 'FREE'
          : `$${COST_BOSS_GLOCK.toLocaleString()}`
  );

  const mp9State = !alive || shopLocked
    ? 'disabled'
    : mp9Owned
      ? 'full'
      : !pistolOwned
        ? 'disabled'
        : cash >= mp9Cost
          ? 'affordable'
          : 'unaffordable';
  setDisabled(els.mp9, !alive || shopLocked || !pistolOwned || mp9Owned || cash < mp9Cost);
  setState(els.mp9, mp9State);
  setStatus(
    els.mp9Status,
    mp9Owned
      ? 'OWNED'
      : !pistolOwned
        ? 'LOCKED'
        : shopLocked
          ? 'NO SHOP'
          : freeArmory
            ? 'FREE'
            : `$${COST_BOSS_MP9.toLocaleString()}`
  );

  const molotovCost = freeArmory ? 0 : MOLOTOV.cost;
  const bottlesFull = bottles >= MOLOTOV.maxBottles;
  const molotovState = !alive || shopLocked
    ? 'disabled'
    : bottlesFull
      ? 'full'
      : cash >= molotovCost
        ? 'affordable'
        : 'unaffordable';
  setDisabled(els.molotov, !alive || shopLocked || bottlesFull || cash < molotovCost);
  setState(els.molotov, molotovState);
  setStatus(
    els.molotovStatus,
    bottlesFull
      ? 'FULL'
      : shopLocked
        ? 'NO SHOP'
        : freeArmory
          ? 'FREE'
          : `$${MOLOTOV.cost}`
  );
  if (els.molotov) {
    els.molotov.dataset.tip = molotovOwned
      ? `Molotov refill — +1 bottle (${bottles}/${MOLOTOV.maxBottles}), $${MOLOTOV.cost}, free at an Armory [B → 5]`
      : `Molotov — boss-only fire bomb, +1 bottle (${bottles}/${MOLOTOV.maxBottles}), $${MOLOTOV.cost}, free at an Armory [B → 5]`;
  }

  const sprintActive = Boolean(boss && boss.isSprinting);
  const sprintState = !alive
    ? 'disabled'
    : sprintActive
      ? 'active'
      : sprintCd > 0
        ? 'cooldown'
        : 'ready';
  setDisabled(els.sprint, !alive);
  setCooldown(els.sprintCd, sprintCd, SPRINT_COOLDOWN_DURATION);
  setState(els.sprint, sprintState);
  setStatus(els.sprintStatus, sprintActive ? 'RUN' : sprintCd > 0 ? `${sprintCd.toFixed(1)}s` : 'RDY');
  if (els.sprint) els.sprint.classList.toggle('is-active', sprintActive);

  const tactics = state.factionTactics ? state.factionTactics[getHudFaction()] : null;
  if (els.orderGlobalValue) {
    els.orderGlobalValue.textContent = tactics ? GLOBAL_STANCE_LABELS[tactics.globalStance] : 'Expand';
  }
  if (els.orderLocalValue) {
    els.orderLocalValue.textContent = tactics ? LOCAL_ORDER_LABELS[tactics.localOrder] : 'Attack';
  }
  setDisabled(els.ordersGlobal, !alive);
  setDisabled(els.ordersLocal, !alive);
  if (els.ordersGlobal) {
    els.ordersGlobal.dataset.state =
      tactics && tactics.globalStance === GLOBAL_STANCE.DEFEND ? 'defend' : 'expand';
  }
  if (els.ordersLocal) {
    els.ordersLocal.dataset.state = tactics && tactics.localOrder === LOCAL_ORDER.GUARD ? 'guard' : 'attack';
  }
}
