// Event subscribers translating combat facts into sound effects.
// Wired once in main.js; the simulation only emits events (see EVENTS.md).

import { state } from '../core/state.js';
import { sfx } from './sfx.js';

export function onUnitDied({ unit, isBoss, x, y }) {
  if (unit && unit.burnTimer > 0) {
    sfx.playBurnScream(isBoss, x, y);
  } else {
    sfx.playDeath(isBoss, x, y);
  }
}

export function onSlashPerformed({ hitCount, x, y }) {
  sfx.playSlash(hitCount > 0, x, y);
}

export function onShotStarted({ shooter, shooterX, shooterY }) {
  if (shooter && shooter.weapon === 'mp9') {
    sfx.playMp9(shooterX, shooterY);
  } else {
    sfx.playGunshot(shooterX, shooterY);
  }
}

export function onShotFired({ impact }) {
  if (impact && impact.blocked) {
    sfx.playRicochet(impact.x, impact.y);
  }
}

export function onArmorEquipped({ unit }) {
  sfx.playArmorEquip(unit.x, unit.y);
}

export function onMolotovThrown({ x1, y1 }) {
  sfx.playMolotovThrow(x1, y1);
}

export function onMolotovIgnited({ x, y }) {
  sfx.playMolotovIgnite(x, y);
}

export function onReloadStarted({ weapon, x, y }) {
  sfx.playReload(weapon, x, y);
}

export function onDryFire({ x, y }) {
  sfx.playDryFire(x, y);
}

/** Purchase confirmations are for human bosses only; AI shopping stays silent. */
export function onShopPurchase({ unit, item, x, y }) {
  if (!unit) return;
  if (unit !== state.player && !unit.humanPeerId) return;
  if (item === 'armor') sfx.playBuyArmor(x, y);
  else if (item === 'ammo') sfx.playBuyAmmo(x, y);
  else sfx.playPurchase(x, y);
}
