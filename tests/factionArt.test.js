// Faction art tests: portrait asset resolution and the fallback contract.
import { test, assert, assertEqual } from './harness.js';
import {
  FALLBACK_BUST,
  hasPortrait,
  orgSlug,
  portraitTile,
  portraitUrl,
  setPortraitImage,
} from '../src/ui/factionArt.js';

test('factionArt: org ids map to kebab-case asset slugs', () => {
  assertEqual(orgSlug('COSA_NOSTRA'), 'cosa-nostra');
  assertEqual(orgSlug('BRATVA'), 'bratva');
  assertEqual(orgSlug('NIGERIAN_AYE'), 'nigerian-aye');
  assertEqual(orgSlug('MOCRO_MAFFIA'), 'mocro-maffia');
  assertEqual(orgSlug(null), '');
  assertEqual(orgSlug(undefined), '');
});

test('factionArt: only shipped orgs resolve to a portrait file', () => {
  assert(hasPortrait({ id: 'BRATVA' }));
  assert(!hasPortrait({ id: 'CARTEL' }));
  assert(!hasPortrait({ id: 'POLICE' }));
  assert(!hasPortrait(null));
  assert(!hasPortrait({}));

  const url = portraitUrl({ id: 'TRIADS' });
  assert(url.endsWith('/docs/assets/portraits/triads.png'), `unexpected portrait URL: ${url}`);
});

test('factionArt: missing art, Police and Neutral fall back to the inline bust', () => {
  assertEqual(portraitUrl({ id: 'CARTEL' }), FALLBACK_BUST);
  assertEqual(portraitUrl({ id: 'NDRANGHETA' }), FALLBACK_BUST);
  assertEqual(portraitUrl({ id: 'POLICE' }), FALLBACK_BUST);
  assertEqual(portraitUrl({}), FALLBACK_BUST);
  assertEqual(portraitUrl(null), FALLBACK_BUST);
  assert(FALLBACK_BUST.startsWith('data:image/svg+xml'), 'fallback must be an inline SVG');
});

test('factionArt: portrait tiles clip the image and ring it with the seat accent', () => {
  const meta = { id: 'BRATVA', accent: '#60a5fa', paletteName: 'Sky' };
  const tile = portraitTile(meta, { title: 'Sky' });
  assert(tile, 'tile should be created in a DOM');
  assert(tile.className.includes('faction-portrait'));
  assert(tile.className.includes('overflow-hidden'));
  assert(tile.className.includes('bg-zinc-800'));
  assert(tile.style.boxShadow.includes('inset'), 'ring must be an inset 1px shadow');
  assert(!tile.className.includes('opacity-60'));
  assertEqual(tile.title, 'Sky');

  // Chromium normalises hex to rgb(), so prove the accent is applied by diffing tiles.
  const other = portraitTile({ id: 'BRATVA', accent: '#14b8a6' });
  assert(tile.style.boxShadow !== other.style.boxShadow, 'ring must follow the seat accent');

  const img = tile.querySelector('img');
  assert(img, 'tile must contain an image');
  assert(img.src.endsWith('/docs/assets/portraits/bratva.png'), `unexpected src: ${img.src}`);
  assert(img.className.includes('object-cover'));
});

test('factionArt: dim tiles stay dim and unshipped orgs use the fallback', () => {
  const tile = portraitTile({ id: 'CARTEL', accent: '#14b8a6' }, { sizeClass: 'w-6 h-6', dim: true });
  assert(tile.className.includes('opacity-60'));
  assert(tile.className.includes('w-6'));
  assertEqual(tile.querySelector('img').src, FALLBACK_BUST);
});

test('factionArt: setPortraitImage swaps and clears an existing image', () => {
  const img = document.createElement('img');
  document.body.append(img);
  try {
    setPortraitImage(img, { id: 'YAKUZA' });
    assert(img.src.endsWith('/docs/assets/portraits/yakuza.png'), `unexpected src: ${img.src}`);
    assert(!img.classList.contains('hidden'));

    setPortraitImage(img, null);
    assert(!img.hasAttribute('src'), 'clearing must drop the src');
    assert(img.classList.contains('hidden'), 'clearing must hide the image');
  } finally {
    img.remove();
  }
});
