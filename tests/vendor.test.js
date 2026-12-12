// Offline-asset contract: no third-party code is fetched from a CDN at runtime.
// Guards the vendoring invariant after it replaced the Tailwind Play CDN and the
// esm.sh/jsDelivr signaling imports.
import { test, assert, assertEqual } from './harness.js';

const readText = async (path) => {
  const res = await fetch(path, { cache: 'no-store' });
  assert(res.ok, `fetch ${path} failed: ${res.status}`);
  return res.text();
};

test('vendor: transport imports signaling bundles by relative path', async () => {
  const src = await readText('../src/net/transport.js');
  assert(!/https:\/\/(esm\.sh|cdn\.jsdelivr\.net)/.test(src), 'transport still points at a signaling CDN');
  assert(src.includes("'../vendor/trystero-nostr.js'"), 'transport must import the vendored nostr bundle');
  assert(src.includes("'../vendor/trystero-mqtt.js'"), 'transport must import the vendored mqtt bundle');
  // Relays stay remote on purpose; only the library is local.
  assert(src.includes('wss://'), 'transport should still use public relays for signaling');
});

test('vendor: bundled signaling modules load and expose joinRoom', async () => {
  for (const file of ['trystero-nostr.js', 'trystero-mqtt.js']) {
    const mod = await import(`../src/vendor/${file}`);
    assert(typeof mod.joinRoom === 'function', `${file} must export joinRoom`);
  }
});

test('vendor: the page shell does not load the Tailwind JIT', async () => {
  const src = await readText('../index.html');
  assert(!src.includes('cdn.tailwindcss.com'), 'index.html must not load the Tailwind Play CDN');
  assert(
    src.includes('./docs/assets/vendor/tailwind.css'),
    'index.html must link the compiled Tailwind stylesheet'
  );
});

test('vendor: the published artifact serves a compiled Tailwind stylesheet', async () => {
  const html = await readText('../docs/index.html');
  assert(!html.includes('cdn.tailwindcss.com'), 'docs/index.html must not load the Tailwind Play CDN');
  assert(html.includes('./assets/vendor/tailwind.css'), 'docs must link ./assets/vendor/tailwind.css');
  const css = await readText('../docs/assets/vendor/tailwind.css');
  assert(css.length > 4000, 'compiled Tailwind stylesheet looks empty');
  assert(css.includes('--tw-'), 'compiled Tailwind stylesheet has no utilities');
  // Utility used only inside a JS template string: proves the content scan reaches src/.
  assert(css.includes('text-amber-300'), 'content scan missed utilities built in src/ui/*.js');
});

test('vendor: no CDN references remain in shipped modules', async () => {
  const files = ['../docs/src/main.js', '../docs/src/net/transport.js'];
  for (const file of files) {
    const text = await readText(file);
    assert(!/https:\/\/(esm\.sh|cdn\.jsdelivr\.net|cdn\.tailwindcss\.com)/.test(text), `${file} references a CDN`);
  }
});

test('vendor: bootstrap never waits on window load', async () => {
  const src = await readText('../src/main.js');
  assert(
    !/window\.addEventListener\(\s*['"]load['"]/.test(src),
    'main.js must not gate the game loop on load; a stalled third-party script would delay the first frame'
  );
  assert(src.includes("DOMContentLoaded"), 'main.js should start the loop at DOM ready');
});
