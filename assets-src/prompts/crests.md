# Faction crest prompts

Generation spec for the eight syndicate emblems. **Nothing has been generated yet** — this file
is the spec to work from, not a record.

Crests are a separate asset family from the Boss portraits (`prompts/portraits.md`) and are
needed before several UI surfaces can be wired:

| Surface | Size used | Blocked on crests |
|---|---|---|
| Faction leaderboard rows (`src/ui/hud.js`) | 18 px | yes |
| Live event feed icons (`event-feed-icon`) | 14–16 px | yes |
| Post-match scoreboard rows (`src/ui/scoreboard`) | 16 px | yes |
| Field Manual "The Families" strip | 40–48 px | yes |

Boss portraits are 28–160 px surfaces; a face at 18 px is mud, which is why every small slot
waits for crests rather than reusing a portrait.

## The hard constraint: 16 px

A crest is designed at 16 px and checked at 16 px. That inverts normal illustration priorities:

- **Silhouette first.** One dominant shape. If it is not identifiable as a black blob, it fails.
- **Three shapes maximum** (one dominant + up to two supports). No laurel wreaths, no ribbons,
  no scrollwork, no circular badge rings.
- **No interior detail smaller than ~1/12 of the canvas.** Anything finer disappears.
- **Two colours only:** charcoal `#18181b` and one warm gold `#fcd34d`. It must read as a
  two-tone stencil.
- **No transparency tricks** — flat fills, no soft edges, no glow. It will be composited on
  both `#09090b` and `#18181b`, and tinted by a seat accent ring.

## Master prompt

Generate one per call. Substitute `<EMBLEM>`.

```
Flat two-tone stencil emblem on a square 1:1 canvas with a transparent background.

<EMBLEM>

Design: bold silhouette-first icon, readable at 16 pixels. One dominant shape plus at most two
supporting shapes. Uniform heavy stroke, no interior detail finer than one twelfth of the
canvas. Solid charcoal fill (#18181b) with a single warm gold accent line (#fcd34d). Two
colours only, flat fills, hard edges.
Composition: centred, fills 78% of the canvas with equal margins, strictly square symmetry or a
clean diagonal.

Output: PNG, transparent background (alpha 0). No text, no letters, no numerals, no monogram.
No circular border ring, no badge frame, no shield outline, no laurel, no ribbon, no banner.
No gradient, no bevel, no glow, no drop shadow, no 3D, no texture.

Negative: text, lettering, numerals, circle frame, badge ring, laurel wreath, gradient, bevel,
3D, glow, drop shadow, gothic clutter, ornament, filigree, multiple icons.
```

## Per-org emblems

Deliberately simple — each is one weapon or tool plus one faction signifier, which is what
survives at 16 px.

| Org id | File | `<EMBLEM>` |
|---|---|---|
| `COSA_NOSTRA` | `cosa-nostra.png` | A fedora silhouette above a pair of crossed straight razors. |
| `BRATVA` | `bratva.png` | A fur hat outline with ear flaps, one brass knuckle beneath it. |
| `YAKUZA` | `yakuza.png` | A single vertical katana crossed by a wave crest bar. |
| `TRIADS` | `triads.png` | A pierced jade disc with three short equal bars below it. |
| `NDRANGHETA` | `ndrangheta.png` | A rosary cross interlocked with a curved pruning knife. |
| `CARTEL` | `cartel.png` | A steer skull above a single diagonal cartridge bar. |
| `NIGERIAN_AYE` | `nigerian-aye.png` | An adze axe head over a folded headwrap band. |
| `MOCRO_MAFFIA` | `mocro-maffia.png` | A hooded head profile with a ring of three keys beneath it. |

Rejected directions, so they are not retried: heraldic shields, circular seals, laurel wreaths,
crossed guns, skull-and-crossbones, letter monograms, city skylines, ornate scrollwork.

## Post-processing contract

1. Trim to content, keep square, centre on a 512×512 canvas at 78 % fill.
2. Reduce to two colours: threshold every pixel to either `#18181b` or `#fcd34d`, or to alpha.
   Anything in between becomes noise at 16 px.
3. Verify at 16 px on `#09090b` and on `#18181b`. If it does not read, simplify the emblem and
   regenerate — do not add detail.
4. Export 256×256 into `docs/assets/crests/` (the largest use is a 48 px manual strip at 2×).
5. Keep the 512 master in `assets-src/crests/`.

## Wiring notes for later

- Add `crestUrl(meta)` next to `portraitUrl(meta)` in `src/ui/factionArt.js`, with the same
  `ORG_WITH_CREST` allow-list and the same `new URL('../../docs/assets/crests/…')` pattern.
- The portrait fallback (`FALLBACK_BUST`) is portrait-specific; crests need their own fallback,
  most likely a plain seat-accent disc that matches the current colour dot.
- The event feed injects `event.icon` as text into `span.event-feed-icon`; switching it to an
  image means changing that render path, so treat it as its own commit, not a styling tweak.
