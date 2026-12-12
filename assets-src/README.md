# assets-src/ — source art masters

Originals for shipped art. This directory is **not** part of the game payload and is never
referenced by `src/`. Only the normalized copies under `docs/assets/` are fetched at runtime.

`tools/build-pages.ps1` copies `src/`, `index.html`, `styles.css`, `favicon.ico` and
`.nojekyll` into `docs/`; nothing here is copied. Verified 2026-12-12.

```
assets-src/
  portraits/    1254x1254 PNG masters, transparent background
    cosa-nostra.png
    bratva.png
    yakuza.png
    triads.png
  prompts/      the exact generation specs, per asset family
    portraits.md
    crests.md
  README.md     this file
```

## Why the masters are committed

Image generation is not deterministic. A regenerated "Bratva Boss" will not be the same
character — different face, different fur, different proportions. The committed master is
therefore the **only** copy of that character, and every future export (larger banner, store
art, a crest matching the portrait) has to come from it. Losing it means the set can never be
extended consistently.

Sizes are small enough to keep in git: 4 masters = 4.2 MB, the full 8-org set ≈ 9 MB. Git's
limits are 100 MB per file and ~1 GB per repo; this is nowhere near.

If the set ever grows past ~30 MB (rank variants, alternates), re-export the masters to 512×512
before committing new ones and keep the 1254² originals outside the repo. 512 is still 1.6×
the largest on-screen use, so it loses nothing that ships.

## Measured facts (2026-12-12)

| File | Bytes | Dimensions | Format |
|---|---:|---|---|
| `portraits/cosa-nostra.png` | 1,174,209 | 1254 × 1254 | PNG, RGBA |
| `portraits/bratva.png` | 1,459,451 | 1254 × 1254 | PNG, RGBA |
| `portraits/yakuza.png` | 1,114,105 | 1254 × 1254 | PNG, RGBA |
| `portraits/triads.png` | 988,316 | 1254 × 1254 | PNG, RGBA |

All four: square, genuinely transparent background (alpha 0 at the top corners), opaque
content starting at 5–7 % of canvas height, shoulders bleeding off the left, right and bottom
edges. Silhouette scale is consistent within ~15 %; the spread is headwear width.

**The batch is already normalized — no trim, crop, re-centre or head-height rescale is
required.** Do not "fix" the framing of future masters either; match it.

## Export pipeline

1. Drop the master in `assets-src/portraits/<org-slug>.png`, where `<org-slug>` is the
   `ORGANIZATIONS` key lowercased with `_` → `-` (`NIGERIAN_AYE` → `nigerian-aye`).
2. Run `tools/normalize-portraits.ps1` (uses built-in `System.Drawing`; no installs, no npm).
   It downscales to **320 × 320** PNG with alpha into `docs/assets/portraits/`.
3. Add the org id to `ORG_WITH_PORTRAIT` in `src/ui/factionArt.js`. Orgs absent from that set
   fall back to the inline SVG bust, with no 404.
4. Rebuild the Pages artifact: `tools/build-pages.ps1`, then smoke `http://localhost:8123/docs/`.

320 is the export size because the largest use is a 160 px banner tile at 2× device pixel
ratio. Output cost: 86–129 KB per file, ~830 KB for all eight.

## Do not

- Do not reference `assets-src/` from `src/` — the runtime only reads `docs/assets/`.
- Do not hand-edit `docs/assets/portraits/`; regenerate from the master plus the script.
- Do not commit intermediate exports, contact sheets or generated variants.

## Provenance

Prompts, style contract and per-org notes live in `prompts/`. The table in
`prompts/portraits.md` records which orgs are generated and which are still procedural, so the
next session can continue without guessing.
