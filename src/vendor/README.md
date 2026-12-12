# Vendored runtime dependencies

Third-party code that the game used to pull from a CDN at runtime. It is tracked
here so the web build, the Windows exe and an offline session all load the exact
same bytes with no network request.

| File | Package | Version | License |
|---|---|---|---|
| `trystero-nostr.js` | `@trystero-p2p/nostr` | 0.27.0 | MIT, (c) 2021 Dan Motzenbecker |
| `trystero-mqtt.js` | `@trystero-p2p/mqtt` | 0.27.0 | MIT, (c) 2021 Dan Motzenbecker |

Source: `https://esm.sh/@trystero-p2p/<pkg>@0.27.0/es2022/<pkg>.bundle.mjs`, the
self-contained bundle behind esm.sh's `?bundle` shim. Each file keeps a header with
its origin; license texts ship in `docs/assets/third-party/`.

- `src/net/transport.js` imports these with relative paths, so the dev tree and
  `docs/` resolve them identically (esbuild minifies them like any other module).
- Regenerate and bump versions with `tools/vendor-assets.ps1 -Force`.
- Revision is intentional: change the pinned version in that script, not here.
- Relays (`wss://…`) are still remote. Only the library is local; cross-machine
  multiplayer still needs internet, while single-player and same-origin multi-tab
  play do not.
