// Faction art: Boss portraits resolved from docs/assets/portraits/ with a procedural
// fallback so an org without art never becomes a 404 or a broken image.
//
// The asset path mirrors the soundtrack precedent in audio/engine.js: files live under
// docs/assets/ (preserved by tools/build-pages.ps1 and embedded in the Windows exe) and
// resolve identically from the dev root and from the published /docs/ artifact.
//
// Portraits are UI identity only. Canvas units stay procedural in render/characters.js.

/**
 * Orgs that currently ship a portrait master. Add an id when its PNG lands in
 * assets-src/portraits/ and is normalized into docs/assets/portraits/.
 */
const ORG_WITH_PORTRAIT = new Set(['COSA_NOSTRA', 'BRATVA', 'YAKUZA', 'TRIADS']);

/** Neutral charcoal bust used for orgs without art, and for Police / Neutral. */
export const FALLBACK_BUST = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" fill="#18181b"/>' +
    '<circle cx="32" cy="23" r="11" fill="#3f3f46"/>' +
    '<path d="M6 64c0-14 11.6-22 26-22s26 8 26 22z" fill="#3f3f46"/>' +
    '</svg>'
)}`;

/** Org id to asset slug: COSA_NOSTRA -> cosa-nostra, NIGERIAN_AYE -> nigerian-aye. */
export function orgSlug(id) {
  return String(id || '').toLowerCase().replace(/_/g, '-');
}

/**
 * Asset root. The dev page serves the real assets under docs/assets/, while the published
 * artifact serves them at its own root; build-pages.ps1 rewrites the meta tag to ./assets/.
 * Mirrors the music-base precedent in audio/engine.js.
 */
function assetBase() {
  if (typeof document !== 'undefined') {
    const meta = document.querySelector('meta[name="asset-base"]');
    if (meta && meta.content) return new URL(meta.content, document.baseURI);
  }
  return new URL('../../docs/assets/', import.meta.url);
}

const ASSET_BASE = assetBase();

/** True when this org ships a portrait file. Police and Neutral never do. */
export function hasPortrait(meta) {
  return Boolean(meta && meta.id && ORG_WITH_PORTRAIT.has(meta.id));
}

/**
 * Absolute URL for a shipped portrait, or the inline fallback bust.
 * `meta` is a FACTION_META entry or an applyPalette() result; both carry `id`.
 */
export function portraitUrl(meta) {
  if (!hasPortrait(meta)) return FALLBACK_BUST;
  return new URL(`portraits/${orgSlug(meta.id)}.png`, ASSET_BASE).href;
}

/**
 * A rounded portrait tile: a zinc-800 frame with a 1 px seat-accent ring. Portraits
 * never render bare — near-black suits disappear on the near-black HUD without it.
 *
 * @param {object|null} meta FACTION_META entry or applyPalette() result.
 * @param {{ sizeClass?: string, dim?: boolean, title?: string }} [options]
 * @returns {HTMLElement|null} null outside a DOM (tests, headless imports).
 */
export function portraitTile(meta, options = {}) {
  if (typeof document === 'undefined') return null;
  const { sizeClass = 'w-7 h-7', dim = false, title = '' } = options;

  const tile = document.createElement('div');
  tile.className = [
    'faction-portrait',
    sizeClass,
    'rounded-md overflow-hidden bg-zinc-800 flex-shrink-0',
    dim ? 'opacity-60' : '',
  ].filter(Boolean).join(' ');
  const accent = (meta && meta.accent) || '#52525b';
  tile.style.boxShadow = `inset 0 0 0 1px ${accent}`;
  if (title) tile.title = title;

  const img = document.createElement('img');
  img.className = 'w-full h-full object-cover';
  img.src = portraitUrl(meta);
  img.alt = '';
  img.draggable = false;
  tile.append(img);

  return tile;
}

/**
 * Point an existing <img> at a faction portrait. Hides it when `meta` is falsy so a
 * hidden banner can never keep showing the previous match's Boss.
 */
export function setPortraitImage(img, meta) {
  if (!img) return;
  if (!meta) {
    img.removeAttribute('src');
    img.classList.add('hidden');
    return;
  }
  img.src = portraitUrl(meta);
  img.classList.remove('hidden');
}
