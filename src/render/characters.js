// Character and corpse drawing: directional fedora figures, weapons, bars.

import { DEFAULT_SKIN_COLOR } from '../config/organizations.js';
import { ctx } from './canvas.js';


export function drawDeadBody(body) {
  const alpha = Math.min(1, body.life / 3);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(body.x, body.y);

  // Expanding dark crimson blood pool beneath fallen body
  ctx.fillStyle = 'rgba(127, 29, 29, 0.82)';
  ctx.beginPath();
  ctx.ellipse(body.collapseDir * 3, 2, body.poolRadius, body.poolRadius * 0.56, body.tiltAngle, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(69, 10, 10, 0.9)';
  ctx.beginPath();
  ctx.ellipse(body.collapseDir * 2, 2, body.poolRadius * 0.62, body.poolRadius * 0.34, body.tiltAngle, 0, Math.PI * 2);
  ctx.fill();

  // Sideways collapsed character silhouette
  ctx.save();
  ctx.rotate(body.collapseDir * (Math.PI * 0.46) + body.tiltAngle);

  // Legs
  ctx.fillStyle = '#09090b';
  ctx.fillRect(-5, 3, 4, 12);
  ctx.fillRect(1, 3, 4, 12);

  // Suit torso
  ctx.fillStyle = body.coatColor;
  ctx.beginPath();
  ctx.roundRect(-8, -11, 16, 16, 4);
  ctx.fill();

  // Shirt & tie
  ctx.fillStyle = '#e4e4e7';
  ctx.fillRect(-2, -10, 4, 9);
  ctx.fillStyle = body.accentColor;
  ctx.fillRect(-1, -9, 2, 7);

  // Head with closed eyes
  ctx.fillStyle = body.skinColor || DEFAULT_SKIN_COLOR;
  ctx.beginPath();
  ctx.arc(0, -17, 6.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#18181b';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-3.2, -17);
  ctx.lineTo(-1.0, -17);
  ctx.moveTo(1.0, -17);
  ctx.lineTo(3.2, -17);
  ctx.stroke();

  ctx.restore();

  // Knocked-off fedora hat resting nearby on the asphalt
  const hatX = -body.collapseDir * 17;
  const hatY = 5;
  ctx.fillStyle = body.isBoss ? '#18181b' : '#27272a';
  ctx.beginPath();
  ctx.ellipse(hatX, hatY, 8, 3.2, -0.25 * body.collapseDir, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(hatX - 4.5, hatY - 4.5, 9, 4.5);
  ctx.fillStyle = body.accentColor;
  ctx.fillRect(hatX - 4.5, hatY - 1.5, 9, 1.5);

  ctx.restore();
}

/** Sleeve and cuff from shoulder to weapon grip. */
function drawWeaponArm(shoulderX, shoulderY, handX, handY, coatColor, accentColor) {
  const dx = handX - shoulderX;
  const dy = handY - shoulderY;
  const len = Math.hypot(dx, dy) || 1;
  const midX = (shoulderX + handX) * 0.5 - (dy / len) * 1.3;
  const midY = (shoulderY + handY) * 0.5 + (dx / len) * 1.3;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(shoulderX, shoulderY);
  ctx.quadraticCurveTo(midX, midY, handX, handY);
  ctx.strokeStyle = 'rgba(9, 9, 11, 0.4)';
  ctx.lineWidth = 4.6;
  ctx.stroke();
  ctx.strokeStyle = coatColor;
  ctx.lineWidth = 3.4;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Cuff near the wrist.
  const px = -dy / len;
  const py = dx / len;
  const cuffX = shoulderX + dx * 0.82;
  const cuffY = shoulderY + dy * 0.82;
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cuffX - px * 1.8, cuffY - py * 1.8);
  ctx.lineTo(cuffX + px * 1.8, cuffY + py * 1.8);
  ctx.stroke();
}

/** Hand wrapped around the weapon grip (drawn after the weapon). */
function drawWeaponHand(skinColor) {
  ctx.fillStyle = skinColor;
  ctx.beginPath();
  ctx.arc(0, 0, 1.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(9, 9, 11, 0.35)';
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(120, 80, 50, 0.5)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(-1.2, -0.8);
  ctx.lineTo(1, 0.8);
  ctx.stroke();
}

/** Knife sprite: dark handle behind the hand, slim steel blade forward. */
function drawKnifeSprite(length) {
  // Handle, pommel, bolster and rivet.
  ctx.fillStyle = '#3f1d12';
  ctx.fillRect(-3, -1.4, 5.6, 2.8);
  ctx.fillStyle = '#7c2d12';
  ctx.fillRect(-3, -0.4, 5.6, 0.8);
  ctx.fillStyle = '#a1a1aa';
  ctx.fillRect(-3.4, -1.6, 0.8, 3.2);
  ctx.fillRect(2.4, -2.2, 1.1, 4.4);
  ctx.fillStyle = '#d6d3d1';
  ctx.fillRect(-1.6, -0.4, 0.7, 0.8);

  // Slim clip-point blade.
  ctx.fillStyle = '#d4d4d8';
  ctx.beginPath();
  ctx.moveTo(3.5, -1.3);
  ctx.lineTo(length - 1.5, -0.9);
  ctx.lineTo(length, 0);
  ctx.quadraticCurveTo(length - 3, 1.2, 3.5, 1.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(24, 24, 27, 0.75)';
  ctx.lineWidth = 0.6;
  ctx.stroke();

  // Spine shadow and bright cutting edge.
  ctx.strokeStyle = 'rgba(39, 39, 42, 0.55)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(3.8, -1.1);
  ctx.lineTo(length - 1.8, -0.82);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.beginPath();
  ctx.moveTo(4, 1.05);
  ctx.quadraticCurveTo(length - 4, 1.15, length - 0.8, 0.1);
  ctx.stroke();
}

/** Molotov bottle held in the ready hand. */
function drawMolotovSprite() {
  ctx.fillStyle = '#166534';
  ctx.fillRect(-2.6, -5.4, 5.2, 10.4);
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(-2.1, -4.8, 1.2, 8.6);
  ctx.fillStyle = '#d4d4d8';
  ctx.fillRect(-1.2, -8.6, 2.4, 3.4);
  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.moveTo(0, -8.8);
  ctx.quadraticCurveTo(3, -11.4, 1.6, -13.2);
  ctx.quadraticCurveTo(-1.2, -11.2, 0, -8.8);
  ctx.fill();
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.arc(0.6, -10.4, 1.1, 0, Math.PI * 2);
  ctx.fill();
}

/** Glock 19 or MP9 sprite in gun-local coordinates (grip near x = 0 after offset). */
function drawGunSprite(type, isShooting) {
  if (type === 'mp9') {
    // Compact receiver, barrel, magazine and folded stock.
    ctx.fillStyle = '#18181b';
    ctx.fillRect(4, -1.6, 5, 3.2); // stock
    ctx.fillRect(9, -2.8, 8, 5); // receiver
    ctx.fillRect(17, -1.2, 6, 2.4); // barrel
    ctx.fillStyle = '#3f3f46';
    ctx.fillRect(10, -2.1, 6, 1.1); // top rail
    ctx.fillRect(11.5, 2.2, 2.8, 4.2); // magazine
    ctx.fillRect(17.2, 1.2, 1.8, 2.8); // foregrip
    ctx.fillStyle = '#a1a1aa';
    ctx.fillRect(18, -0.9, 4.8, 0.9); // barrel highlight
    ctx.fillStyle = '#27272a';
    ctx.fillRect(9, 1.8, 2.4, 2.6); // pistol grip
  } else {
    // Glock 19: slide, frame, grip and muzzle.
    ctx.fillStyle = '#27272a';
    ctx.fillRect(6, -2.2, 10, 3.2); // slide
    ctx.fillStyle = '#3f3f46';
    ctx.fillRect(7, -0.6, 6, 1.6); // frame
    ctx.fillStyle = '#18181b';
    ctx.beginPath(); // grip, angled back like a Glock
    ctx.moveTo(7, 1);
    ctx.lineTo(9.8, 1);
    ctx.lineTo(8.8, 6.2);
    ctx.lineTo(5.8, 6.2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#71717a';
    ctx.fillRect(13.4, -1.7, 0.9, 2.2); // rear serration
    ctx.fillRect(15.1, -1.7, 0.9, 2.2);
    ctx.fillRect(7.2, -1.3, 4.2, 0.8); // slide highlight
    ctx.fillStyle = '#18181b';
    ctx.fillRect(16, -1.3, 2.4, 1.4); // muzzle
  }
  if (isShooting) {
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(type === 'mp9' ? 24 : 19, 0, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Classic wide-brim fedora used by the American Mafia and as a safe fallback. */
function drawFedora(isBoss, accentColor) {
  ctx.fillStyle = isBoss ? '#09090b' : '#18181b';
  ctx.beginPath();
  ctx.ellipse(0, -36.5, isBoss ? 11.5 : 10, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.roundRect(isBoss ? -6.5 : -5.5, -42.5, isBoss ? 13 : 11, 6.5, 2.5);
  ctx.fill();

  ctx.fillStyle = accentColor;
  ctx.fillRect(isBoss ? -6.5 : -5.5, -38.2, isBoss ? 13 : 11, 1.8);
}

/** Dark hood shell drawn behind the head so the face stays readable. */
function drawFactionHoodBack(style, hitFlash) {
  if (!style || style.collar !== 'hood') return;
  ctx.save();
  ctx.fillStyle = hitFlash ? 'rgba(255, 255, 255, 0.92)' : 'rgba(24, 24, 27, 0.96)';
  ctx.beginPath();
  ctx.roundRect(-9.5, -42, 19, 22, 8);
  ctx.fill();
  ctx.restore();
}

/** Faction collar / lapel silhouette; drawn after the shirt but before the head. */
function drawFactionCollar(style, hitFlash, accentColor) {
  if (!style) return;
  const dark = hitFlash ? '#ffffff' : 'rgba(9, 9, 11, 0.74)';
  const trim = hitFlash ? '#ffffff' : accentColor;
  const fur = hitFlash ? '#ffffff' : '#52525b';
  const furLight = hitFlash ? '#ffffff' : '#71717a';

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (style.collar) {
    case 'lapel': {
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-7.5, -26);
      ctx.lineTo(-1.5, -19.5);
      ctx.moveTo(7.5, -26);
      ctx.lineTo(1.5, -19.5);
      ctx.stroke();
      ctx.fillStyle = hitFlash ? '#ffffff' : '#f4f4f5';
      ctx.beginPath();
      ctx.arc(-2.8, -22.5, 0.75, 0, Math.PI * 2);
      ctx.arc(2.8, -22.5, 0.75, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'fur': {
      ctx.fillStyle = fur;
      ctx.beginPath();
      ctx.roundRect(-9.5, -27.5, 19, 4.5, 2.5);
      ctx.fill();
      ctx.fillStyle = furLight;
      for (let x = -8; x <= 8; x += 2.4) {
        ctx.beginPath();
        ctx.arc(x, -25.4, 1.05, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'high': {
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.moveTo(-7.5, -26.5);
      ctx.lineTo(-3, -29.5);
      ctx.lineTo(-1.5, -22);
      ctx.lineTo(-6, -21);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(7.5, -26.5);
      ctx.lineTo(3, -29.5);
      ctx.lineTo(1.5, -22);
      ctx.lineTo(6, -21);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = trim;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(-5.8, -25.2);
      ctx.lineTo(-2.8, -26.8);
      ctx.moveTo(5.8, -25.2);
      ctx.lineTo(2.8, -26.8);
      ctx.stroke();
      break;
    }
    case 'mandarin': {
      ctx.fillStyle = trim;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.roundRect(-4.5, -28.5, 9, 3.2, 1.2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = dark;
      ctx.fillRect(-0.8, -28.2, 1.6, 2.6);
      break;
    }
    case 'scarf': {
      ctx.fillStyle = trim;
      ctx.globalAlpha = 0.88;
      ctx.beginPath();
      ctx.roundRect(-7.5, -28.2, 15, 3.2, 1.6);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(3.6, -26);
      ctx.lineTo(6.3, -18.5);
      ctx.lineTo(4.5, -17.8);
      ctx.lineTo(2.2, -25.2);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    }
    case 'vest': {
      ctx.fillStyle = hitFlash ? '#ffffff' : 'rgba(9, 9, 11, 0.34)';
      ctx.beginPath();
      ctx.roundRect(-6, -25, 12, 14.5, 3);
      ctx.fill();
      ctx.fillStyle = trim;
      for (let y = -22; y <= -14; y += 3) {
        ctx.beginPath();
        ctx.arc(0, y, 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'sash': {
      ctx.strokeStyle = trim;
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.moveTo(-8, -24.5);
      ctx.lineTo(5.5, -12.5);
      ctx.stroke();
      ctx.fillStyle = trim;
      ctx.beginPath();
      ctx.arc(-8, -24.5, 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    }
    case 'hood': {
      ctx.strokeStyle = dark;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-8, -27);
      ctx.quadraticCurveTo(-9, -20, 0, -18);
      ctx.quadraticCurveTo(9, -20, 8, -27);
      ctx.stroke();
      ctx.strokeStyle = trim;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-3, -23);
      ctx.lineTo(-3.2, -17.5);
      ctx.moveTo(3, -23);
      ctx.lineTo(3.2, -17.5);
      ctx.stroke();
      ctx.fillStyle = trim;
      ctx.beginPath();
      ctx.arc(-3.2, -17.2, 0.9, 0, Math.PI * 2);
      ctx.arc(3.2, -17.2, 0.9, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

/** Small chest prop; skipped when the unit faces away. */
function drawFactionChestProp(style, hitFlash, accentColor, facingUp) {
  if (!style || facingUp) return;
  const ink = hitFlash ? '#ffffff' : '#d4d4d8';
  const dark = hitFlash ? '#ffffff' : '#3f3f46';
  const trim = hitFlash ? '#ffffff' : accentColor;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (style.prop) {
    case 'chain': {
      ctx.strokeStyle = hitFlash ? '#ffffff' : '#facc15';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-4.5, -24);
      ctx.quadraticCurveTo(0, -19.5, 4.5, -24);
      ctx.stroke();
      ctx.fillStyle = hitFlash ? '#ffffff' : '#fde047';
      ctx.beginPath();
      ctx.arc(0, -21.2, 1.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'axe': {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(0, -18.5);
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.moveTo(-2.8, -23.5);
      ctx.lineTo(2.8, -23.5);
      ctx.lineTo(1.6, -21);
      ctx.lineTo(-1.6, -21);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = dark;
      ctx.fillRect(-0.7, -21.2, 1.4, 2.4);
      break;
    }
    case 'rosary': {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-3.5, -24);
      ctx.quadraticCurveTo(0, -18.8, 3.5, -24);
      ctx.stroke();
      ctx.fillStyle = ink;
      for (let i = -3; i <= 3; i += 1.5) {
        const t = (i + 3) / 6;
        const y = -24 + Math.sin(t * Math.PI) * 4.3;
        ctx.beginPath();
        ctx.arc(i * 0.95, y, 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillRect(-0.45, -19.5, 0.9, 2.6);
      ctx.fillRect(-1.3, -18.7, 2.6, 0.8);
      break;
    }
    case 'jade': {
      ctx.fillStyle = hitFlash ? '#ffffff' : '#4ade80';
      ctx.beginPath();
      ctx.roundRect(-1.6, -23.5, 3.2, 4, 1.2);
      ctx.fill();
      ctx.fillStyle = hitFlash ? '#ffffff' : '#bbf7d0';
      ctx.beginPath();
      ctx.arc(-0.5, -22.4, 0.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'bulletbelt': {
      ctx.strokeStyle = dark;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-7, -24);
      ctx.lineTo(6, -16.5);
      ctx.stroke();
      ctx.fillStyle = hitFlash ? '#ffffff' : '#facc15';
      for (let i = 0; i < 4; i++) {
        const x = -5.5 + i * 2.8;
        const y = -23.2 + i * 1.8;
        ctx.fillRect(x - 0.55, y - 1.2, 1.1, 2.4);
      }
      break;
    }
    case 'keys': {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(4.8, -18.5, 1.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(4.8, -17);
      ctx.lineTo(4.2, -14.5);
      ctx.moveTo(5.2, -17);
      ctx.lineTo(5.8, -14.8);
      ctx.stroke();
      ctx.fillStyle = trim;
      ctx.beginPath();
      ctx.arc(4.2, -14.3, 0.6, 0, Math.PI * 2);
      ctx.arc(5.8, -14.5, 0.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

/** Face detail drawn over the head but under the headwear. */
function drawFactionFace(style, hitFlash, facingUp) {
  if (!style || facingUp || style.face === 'clean') return;
  const ink = hitFlash ? '#ffffff' : '#18181b';
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineCap = 'round';

  const mustache = (width, thickness) => {
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.moveTo(-width, -28.4);
    ctx.quadraticCurveTo(-width * 0.45, -27.5, 0, -28.1);
    ctx.quadraticCurveTo(width * 0.45, -27.5, width, -28.4);
    ctx.stroke();
  };

  switch (style.face) {
    case 'mustache':
      mustache(3, 1.3);
      break;
    case 'thinmustache':
      mustache(2.6, 0.9);
      break;
    case 'fullmustache':
      mustache(3.4, 1.9);
      break;
    case 'goatee':
      mustache(2.8, 1.2);
      ctx.beginPath();
      ctx.ellipse(0, -25.6, 2.2, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'beard':
      mustache(3.4, 1.6);
      ctx.beginPath();
      ctx.ellipse(0, -26.8, 5.3, 4.6, 0, 0, Math.PI);
      ctx.fill();
      break;
    case 'stubble':
      ctx.globalAlpha = 0.34;
      ctx.beginPath();
      ctx.ellipse(0, -26.8, 5.5, 4.5, 0, 0, Math.PI);
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    default:
      break;
  }
  ctx.restore();
}

/** Faction headwear. Officers and soldiers can wear different silhouettes. */
function drawFactionHeadwear(style, isOfficer, isBoss, hitFlash, accentColor, horizShift) {
  if (!style) {
    if (isOfficer) drawFedora(isBoss, accentColor);
    return;
  }
  const hat = isOfficer ? style.hat : style.soldierHat;
  if (!hat || hat === 'none') return;

  const dark = hitFlash ? '#ffffff' : '#18181b';
  const mid = hitFlash ? '#ffffff' : '#27272a';
  const trim = hitFlash ? '#ffffff' : accentColor;
  const fur = hitFlash ? '#ffffff' : '#52525b';
  const furLight = hitFlash ? '#ffffff' : '#71717a';

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (hat) {
    case 'fedora':
      drawFedora(isBoss, accentColor);
      break;
    case 'flatcap': {
      ctx.fillStyle = mid;
      ctx.beginPath();
      ctx.roundRect(-7, -40, 14, 6, 3);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(horizShift * 2, -34.8, 13, 2.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = trim;
      ctx.fillRect(-7, -37.4, 14, 1.4);
      ctx.beginPath();
      ctx.arc(0, -40.3, 1, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'coppola': {
      ctx.fillStyle = mid;
      ctx.beginPath();
      ctx.roundRect(-7.5, -39.8, 15, 5.4, 3);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(horizShift * 2.5, -35, 12.5, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = trim;
      ctx.fillRect(-7.5, -37.5, 15, 1.2);
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.arc(0, -39.8, 0.9, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'ushanka': {
      ctx.fillStyle = mid;
      ctx.beginPath();
      ctx.roundRect(-7.5, -42.5, 15, 8.5, 4);
      ctx.fill();
      ctx.fillStyle = fur;
      ctx.beginPath();
      ctx.roundRect(-9.5, -37.5, 4, 7, 2);
      ctx.roundRect(5.5, -37.5, 4, 7, 2);
      ctx.fill();
      ctx.fillStyle = furLight;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(-8.1 + i * 5.4, -38.2, 1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = trim;
      ctx.fillRect(-7.5, -37.2, 15, 1.5);
      break;
    }
    case 'roundcap': {
      ctx.fillStyle = mid;
      ctx.beginPath();
      ctx.arc(0, -36.2, 7, Math.PI, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(horizShift * 2, -35.2, 9, 2.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = trim;
      ctx.fillRect(-7, -36.8, 14, 1.2);
      break;
    }
    case 'vaquero': {
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.ellipse(0, -35.2, 15.5, 3.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = mid;
      ctx.beginPath();
      ctx.roundRect(-5.5, -45, 11, 9.5, 3);
      ctx.fill();
      ctx.fillStyle = trim;
      ctx.fillRect(-5.5, -38.2, 11, 1.6);
      ctx.strokeStyle = dark;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(-3, -44);
      ctx.quadraticCurveTo(0, -42.5, 3, -44);
      ctx.stroke();
      break;
    }
    case 'headband': {
      ctx.fillStyle = trim;
      ctx.globalAlpha = 0.9;
      ctx.fillRect(-7.5, -36.2, 15, 2.2);
      const side = horizShift >= 0 ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(side * 7, -36);
      ctx.lineTo(side * 10.5, -33.5);
      ctx.lineTo(side * 9.8, -31.8);
      ctx.lineTo(side * 6.8, -34.2);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.arc(side * 6.6, -35.2, 1.1, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'bandana': {
      ctx.fillStyle = trim;
      ctx.globalAlpha = 0.88;
      ctx.fillRect(-8, -36.6, 16, 3);
      const side = horizShift >= 0 ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(side * 8, -36.4);
      ctx.lineTo(side * 11.5, -34.2);
      ctx.lineTo(side * 10.4, -31.5);
      ctx.lineTo(side * 7.4, -34.4);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    }
    case 'headwrap': {
      ctx.fillStyle = trim;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.roundRect(-8, -39.5, 16, 4, 2);
      ctx.fill();
      ctx.globalAlpha = 0.75;
      ctx.beginPath();
      ctx.roundRect(-7.5, -36, 15, 3, 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      const side = horizShift >= 0 ? -1 : 1;
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.arc(side * 7.5, -38, 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(side * 7.5, -37);
      ctx.lineTo(side * 10.5, -33.5);
      ctx.lineTo(side * 9.2, -32.2);
      ctx.lineTo(side * 6.8, -35.5);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'hood': {
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.moveTo(-3.5, -41);
      ctx.lineTo(0, -45);
      ctx.lineTo(3.5, -41);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = dark;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, -31.5, 8.7, Math.PI * 0.94, Math.PI * 2.06);
      ctx.stroke();
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.moveTo(-9.2, -34);
      ctx.lineTo(-8.2, -22.5);
      ctx.lineTo(-6.2, -22.5);
      ctx.lineTo(-7.2, -34);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(9.2, -34);
      ctx.lineTo(8.2, -22.5);
      ctx.lineTo(6.2, -22.5);
      ctx.lineTo(7.2, -34);
      ctx.closePath();
      ctx.fill();
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

/** Mouth-level prop drawn after the face. */
function drawFactionMouthProp(style, hitFlash, horizShift, facingUp) {
  if (!style || facingUp || style.prop !== 'cigar') return;
  const dir = horizShift >= 0 ? 1 : -1;
  ctx.save();
  ctx.strokeStyle = hitFlash ? '#ffffff' : '#78350f';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(dir * 2.4, -28.4);
  ctx.lineTo(dir * 7.4, -28.1);
  ctx.stroke();
  ctx.fillStyle = hitFlash ? '#ffffff' : '#f97316';
  ctx.beginPath();
  ctx.arc(dir * 7.4, -28.1, 0.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Boss cape and underboss shoulder mantle, drawn behind the torso. */
function drawRankMantle(rankTier, hitFlash, accentColor) {
  if (rankTier < 2) return;
  ctx.save();
  if (rankTier === 3) {
    ctx.fillStyle = hitFlash ? '#ffffff' : 'rgba(9, 9, 11, 0.92)';
    ctx.beginPath();
    ctx.moveTo(-9.5, -25);
    ctx.lineTo(9.5, -25);
    ctx.lineTo(12.5, -8);
    ctx.lineTo(7, -6.5);
    ctx.lineTo(0, -11);
    ctx.lineTo(-7, -6.5);
    ctx.lineTo(-12.5, -8);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = hitFlash ? '#ffffff' : accentColor;
    ctx.lineWidth = 0.9;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(-11.2, -22);
    ctx.lineTo(-12.5, -8);
    ctx.moveTo(11.2, -22);
    ctx.lineTo(12.5, -8);
    ctx.stroke();
  } else {
    ctx.fillStyle = hitFlash ? '#ffffff' : 'rgba(9, 9, 11, 0.76)';
    ctx.beginPath();
    ctx.moveTo(-10, -25);
    ctx.lineTo(10, -25);
    ctx.lineTo(9, -14.5);
    ctx.lineTo(4, -12);
    ctx.lineTo(0, -14.5);
    ctx.lineTo(-4, -12);
    ctx.lineTo(-9, -14.5);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = hitFlash ? '#ffffff' : accentColor;
    ctx.lineWidth = 0.8;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.moveTo(-9.6, -22);
    ctx.lineTo(-9, -14.5);
    ctx.moveTo(9.6, -22);
    ctx.lineTo(9, -14.5);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

/** Rank insignia on the torso: boss crest, underboss epaulettes, captain chevron. */
function drawRankInsignia(rankTier, hitFlash, accentColor) {
  if (rankTier <= 0) return;
  const trim = hitFlash ? '#ffffff' : accentColor;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = trim;
  ctx.strokeStyle = trim;

  if (rankTier === 3) {
    ctx.beginPath();
    ctx.moveTo(-6.4, -23.2);
    ctx.lineTo(-5.3, -21.8);
    ctx.lineTo(-6.4, -20.4);
    ctx.lineTo(-7.5, -21.8);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-9, -24.2);
    ctx.lineTo(-5.8, -24.2);
    ctx.moveTo(5.8, -24.2);
    ctx.lineTo(9, -24.2);
    ctx.stroke();
  } else if (rankTier === 2) {
    ctx.beginPath();
    ctx.roundRect(-9.6, -25.4, 4.1, 1.8, 0.9);
    ctx.roundRect(5.5, -25.4, 4.1, 1.8, 0.9);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-7.6, -25.6);
    ctx.lineTo(-7.6, -26.8);
    ctx.moveTo(7.6, -25.6);
    ctx.lineTo(7.6, -26.8);
    ctx.stroke();
  } else if (rankTier === 1) {
    ctx.beginPath();
    ctx.roundRect(-9.2, -25.2, 3.2, 1.5, 0.7);
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-6.5, -22.6);
    ctx.lineTo(-4.2, -20.7);
    ctx.lineTo(-6.5, -18.8);
    ctx.stroke();
  }
  ctx.restore();
}

/** Boss-only plume/crest above the faction headwear. */
function drawRankHatAccent(rankTier, style, isOfficer, hitFlash, accentColor) {
  if (rankTier !== 3 || !style) return;
  const hat = isOfficer ? style.hat : style.soldierHat;
  const tops = {
    fedora: -43,
    ushanka: -43,
    flatcap: -40.5,
    coppola: -40,
    roundcap: -36.5,
    vaquero: -45.5,
    headband: -36.5,
    bandana: -37,
    headwrap: -40,
    hood: -45.5,
  };
  const top = tops[hat] ?? -40;
  const trim = hitFlash ? '#ffffff' : accentColor;
  ctx.save();
  ctx.strokeStyle = trim;
  ctx.fillStyle = trim;
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0, top);
  ctx.quadraticCurveTo(2.8, top - 4, 1.2, top - 8);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(1.2, top - 8.2, 1.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawCharacter(x, y, config) {
  const {
    coatColor,
    accentColor,
    skinColor = DEFAULT_SKIN_COLOR,
    style = null,
    label,
    hp,
    maxHp,
    armor = 0,
    maxArmor = 0,
    facing = 0,
    isBoss = false,
    isUnderboss = false,
    isCaptain = false,
    isCop = false,
    isSpecialForce = false,
    isAttacking = false,
    slashProgress = 0,
    slashArc = 150 / 360,
    isMoving = false,
    walkPhase = 0,
    weapon = 'pistol',
    isShooting = false,
    hitFlash = false,
  } = config;

  const cosF = Math.cos(facing);
  const sinF = Math.sin(facing);
  const facingUp = sinF < -0.45;
  const horizShift = Math.max(-1, Math.min(1, cosF));
  const rankTier = isBoss ? 3 : isUnderboss ? 2 : isCaptain ? 1 : 0;

  ctx.save();
  ctx.translate(x, y);

  // Ground contact shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.beginPath();
  ctx.ellipse(0, 2, isBoss ? 13 : 11, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const walking = isMoving && !isAttacking;
  const step = walking ? Math.sin(walkPhase) : 0;
  const bob = walking ? Math.abs(step) * 1.2 : 0;
  ctx.save();
  ctx.translate(0, -bob);
  if (isAttacking) {
    // A short visual lunge into the swing; world position is unchanged.
    const lunge = Math.sin(slashProgress * Math.PI) * 1.6;
    ctx.translate(Math.cos(facing) * lunge, Math.sin(facing) * lunge * 0.6);
  }

  // Legs: alternate a small forward swing and foot lift while walking.
  const legSwing = walking ? step * 2.2 : 0;
  const liftL = walking ? Math.max(0, step) * 1.4 : 0;
  const liftR = walking ? Math.max(0, -step) * 1.4 : 0;
  ctx.fillStyle = '#09090b';
  ctx.fillRect(-5.5 + legSwing, -10 - liftL, 4.5, 11);
  ctx.fillRect(1 - legSwing, -10 - liftR, 4.5, 11);

  // Rank silhouette sits behind the coat so bosses read as a larger shape.
  drawRankMantle(rankTier, hitFlash, accentColor);

  // Suit coat torso
  ctx.fillStyle = hitFlash ? '#ffffff' : coatColor;
  ctx.beginPath();
  ctx.roundRect(-9.5, -26, 19, 18, 5);
  ctx.fill();

  // Kevlar / tactical vest overlay if armored
  if (armor > 0) {
    const vestFill = isSpecialForce
      ? 'rgba(0, 0, 0, 0.82)'
      : isCop
        ? 'rgba(24, 24, 27, 0.7)'
        : 'rgba(9, 9, 11, 0.35)';
    const vestStroke = isCop || isSpecialForce ? 'rgba(244, 244, 245, 0.8)' : 'rgba(226, 232, 240, 0.7)';
    ctx.fillStyle = vestFill;
    ctx.strokeStyle = vestStroke;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-8.5, -25, 17, 14, 3);
    ctx.fill();
    ctx.stroke();
  }

  if (!facingUp) {
    // Shirt & tie shifted horizontally with facing direction
    const lapelX = horizShift * 2.4;
    ctx.fillStyle = '#f4f4f5';
    ctx.beginPath();
    ctx.moveTo(lapelX - 3, -25);
    ctx.lineTo(lapelX + 3, -25);
    ctx.lineTo(lapelX, -14);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = accentColor;
    ctx.fillRect(lapelX - 1, -24, 2, 9);
  } else {
    // Back coat center seam when moving away (up)
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(0, -9);
    ctx.stroke();
  }

  // Faction collar, chest prop and rank insignia sit on the torso before the head.
  drawFactionCollar(style, hitFlash, accentColor);
  drawFactionChestProp(style, hitFlash, accentColor, facingUp);
  drawRankInsignia(rankTier, hitFlash, accentColor);
  drawFactionHoodBack(style, hitFlash);

  // Head
  ctx.fillStyle = hitFlash ? '#ffffff' : skinColor;
  ctx.beginPath();
  ctx.arc(0, -31.5, 6.8, 0, Math.PI * 2);
  ctx.fill();

  // Coherent Directional Eyes (Right -> right, Left -> left, Down -> center, Up -> hidden)
  if (!facingUp) {
    const eyeOffsetX = horizShift * 2.5;
    const eyeY = -31.2 + Math.max(0, sinF) * 0.8;

    // Eye whites
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(eyeOffsetX - 2.2, eyeY, 1.45, 1.15, 0, 0, Math.PI * 2);
    ctx.ellipse(eyeOffsetX + 2.2, eyeY, 1.45, 1.15, 0, 0, Math.PI * 2);
    ctx.fill();

    // Dark pupils tracking look direction
    const pupilShiftX = horizShift * 0.55;
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.arc(eyeOffsetX - 2.2 + pupilShiftX, eyeY, 0.85, 0, Math.PI * 2);
    ctx.arc(eyeOffsetX + 2.2 + pupilShiftX, eyeY, 0.85, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Back of hair when facing up
    ctx.fillStyle = '#18181b';
    ctx.beginPath();
    ctx.arc(0, -31.2, 6.6, Math.PI * 0.1, Math.PI * 0.9);
    ctx.fill();
  }

  // Fedora / faction headwear (officers and soldiers may wear different shapes)
  const isOfficer = isBoss || isUnderboss || isCaptain;
  if (!isCop && !isSpecialForce) {
    drawFactionFace(style, hitFlash, facingUp);
    drawRankHatAccent(rankTier, style, isOfficer, hitFlash, accentColor);
    drawFactionHeadwear(style, isOfficer, isBoss, hitFlash, accentColor, horizShift);
  }

  // Police cap: black crown with minimal white trim and badge.
  if (isCop) {
    ctx.fillStyle = coatColor;
    ctx.beginPath();
    ctx.roundRect(-7.5, -39, 15, 6.5, 3);
    ctx.fill();
    ctx.fillStyle = accentColor;
    ctx.fillRect(-8.5, -34.2, 17, 2.4);
    ctx.beginPath();
    ctx.arc(0, -36.2, 2.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // Special-force helmet: all-black shell with a minimal white visor line.
  if (isSpecialForce) {
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(0, -31.5, 7.4, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(-7.4, -32.4, 14.8, 4.6);
    ctx.fillStyle = accentColor;
    ctx.fillRect(-5.6, -31.7, 11.2, 1.3);
    ctx.fillRect(-7.4, -28.4, 1.6, 3.2);
    ctx.fillRect(5.8, -28.4, 1.6, 3.2);
  }

  drawFactionMouthProp(style, hitFlash, horizShift, facingUp);

  // Active hand weapon. Guns belong to bosses, underbosses, cops and special forces.
  const gunRank = isBoss || isUnderboss || isCop || isSpecialForce;
  const mainWeapon = !gunRank
    ? 'knife'
    : weapon === 'molotov'
      ? 'molotov'
      : weapon === 'mp9'
        ? 'mp9'
        : isUnderboss || isCop || isSpecialForce || weapon === 'pistol'
          ? 'pistol'
          : 'knife';
  // In this side-view sprite the visible weapon hand is the right hand, which
  // flips to the leading side when the character turns around.
  const handSide = Math.cos(facing) >= 0 ? 1 : -1;
  const shoulderX = handSide * 2.5;
  const shoulderY = -21;
  const knifeLength = isBoss ? 15 : 12;

  if (isAttacking) {
    // Swing the whole arm + blade through the exact hit cone (facing ± halfArc).
    const halfArc = Math.PI * slashArc;
    const startAngle = facing - halfArc;
    const swingAngle = startAngle + slashProgress * halfArc * 2;
    const armLen = isBoss ? 10 : 9;
    const handX = shoulderX + Math.cos(swingAngle) * armLen;
    const handY = shoulderY + Math.sin(swingAngle) * armLen;

    // Annular motion blur behind the blade, centred on the shoulder.
    const trailRadius = armLen + knifeLength * 0.92;
    const innerRadius = armLen * 0.7;
    ctx.fillStyle = 'rgba(244, 63, 94, 0.08)';
    ctx.beginPath();
    ctx.arc(shoulderX, shoulderY, trailRadius, startAngle, swingAngle);
    ctx.arc(shoulderX, shoulderY, innerRadius, swingAngle, startAngle, true);
    ctx.closePath();
    ctx.fill();

    drawWeaponArm(shoulderX, shoulderY, handX, handY, hitFlash ? '#ffffff' : coatColor, accentColor);
    ctx.save();
    ctx.translate(handX, handY);
    ctx.rotate(swingAngle);
    drawKnifeSprite(knifeLength);
    drawWeaponHand(skinColor);
    ctx.restore();
  } else {
    // Idle ready pose: weapon hand at the character's right side.
    const handX = handSide * 10;
    const handY = -16.5;
    drawWeaponArm(shoulderX, shoulderY, handX, handY, hitFlash ? '#ffffff' : coatColor, accentColor);
    ctx.save();
    ctx.translate(handX, handY);
    ctx.rotate(facing);
    if (mainWeapon === 'knife') {
      drawKnifeSprite(knifeLength);
    } else if (mainWeapon === 'molotov') {
      ctx.translate(2, 0);
      drawMolotovSprite();
    } else {
      // Align the gun grip with the hand, then draw the gun forward.
      ctx.translate(mainWeapon === 'mp9' ? -9 : -6, 0);
      drawGunSprite(mainWeapon, isShooting);
    }
    drawWeaponHand(skinColor);
    ctx.restore();
  }

  ctx.restore();
  ctx.restore();
}

/** Always-on-top name, armor and HP badge for a unit. */
export function drawCharacterBadge(x, y, config) {
  const {
    label,
    hp,
    maxHp,
    armor = 0,
    maxArmor = 0,
    isBoss = false,
    accentColor = '#f4f4f5',
  } = config;
  const hasArmor = armor > 0 && maxArmor > 0;
  const barW = isBoss ? 36 : 28;
  const barH = 3.5;
  const barTopY = y + (hasArmor ? -53 : -48);

  if (hasArmor) {
    ctx.fillStyle = 'rgba(9, 9, 11, 0.85)';
    ctx.fillRect(x - barW / 2 - 1, barTopY - 1, barW + 2, barH + 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(x - barW / 2, barTopY, barW * Math.max(0, Math.min(1, armor / maxArmor)), barH);
  }

  const hpY = hasArmor ? barTopY + 5 : barTopY;
  ctx.fillStyle = 'rgba(9, 9, 11, 0.85)';
  ctx.fillRect(x - barW / 2 - 1, hpY - 1, barW + 2, barH + 2);

  const hpRatio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  ctx.fillStyle = hpRatio > 0.5 ? '#10b981' : hpRatio > 0.25 ? '#f59e0b' : '#ef4444';
  ctx.fillRect(x - barW / 2, hpY, barW * hpRatio, barH);

  if (label) {
    ctx.font = isBoss ? 'bold 10px Inter, sans-serif' : '700 9px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(9, 9, 11, 0.85)';
    ctx.fillText(label, x + 1, barTopY - 3);
    ctx.fillStyle = isBoss ? '#fef08a' : accentColor;
    ctx.fillText(label, x, barTopY - 4);
  }
}
