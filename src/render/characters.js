// Character and corpse drawing: directional fedora figures, weapons, bars.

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
  ctx.fillStyle = '#eab38f';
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
function drawWeaponHand() {
  ctx.fillStyle = '#f1c29b';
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

export function drawCharacter(x, y, config) {
  const {
    coatColor,
    accentColor,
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

  // Head
  ctx.fillStyle = hitFlash ? '#ffffff' : '#f1c29b';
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

  // Fedora Hat (Bosses, Underbosses & Captains)
  if (!isCop && (isBoss || isUnderboss || isCaptain)) {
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

  // Active hand weapon. Guns belong to bosses, underbosses, cops and special forces.
  const gunRank = isBoss || isUnderboss || isCop || isSpecialForce;
  const mainWeapon = !gunRank
    ? 'knife'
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
    drawWeaponHand();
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
    } else {
      // Align the gun grip with the hand, then draw the gun forward.
      ctx.translate(mainWeapon === 'mp9' ? -9 : -6, 0);
      drawGunSprite(mainWeapon, isShooting);
    }
    drawWeaponHand();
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
