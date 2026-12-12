# Boss portrait prompts

Generation spec for `assets-src/portraits/` and the shipped `docs/assets/portraits/`.
Keep this file updated when an org is generated — it is the record of what the set is supposed
to look like, and the only way a future session can extend it consistently.

## Status

| Org id | File | Status |
|---|---|---|
| `COSA_NOSTRA` | `cosa-nostra.png` | **generated** |
| `BRATVA` | `bratva.png` | **generated** |
| `YAKUZA` | `yakuza.png` | **generated** |
| `TRIADS` | `triads.png` | **generated** |
| `NDRANGHETA` | `ndrangheta.png` | pending |
| `CARTEL` | `cartel.png` | pending |
| `NIGERIAN_AYE` | `nigerian-aye.png` | pending |
| `MOCRO_MAFFIA` | `mocro-maffia.png` | pending |

Pending orgs render the inline SVG bust from `src/ui/factionArt.js` until their master lands.

## Provenance of the generated four

| Field | Value |
|---|---|
| Tool | **ChatGPT image generation** (web app) |
| Model | not recorded — the app does not expose it |
| Date | 2026-12-12, ~16:00–16:03 local |
| Output | 1254 × 1254 PNG, RGBA, transparent background |
| Batch | all four produced in one session, ~50 s apart |

Two things follow from this, and both matter for the next four:

- **All four came out of one conversation**, which is why the ink weight matches. The style was
  carried by the thread, not by a seed.
- **There is no seed to reproduce.** ChatGPT image generation does not expose one, so the only
  way back to this style is the same chat thread, or these four files as references.

## The achieved style (this is the contract, not the original brief)

The first four came back as **graphic-novel ink**, heavier than the flat-vector direction they
were briefed with. That is now the house style: whatever is generated next must match **these
four images**, not an idealised spec. Concretely, what the delivered set has in common:

| Property | Value |
|---|---|
| Rendering | Graphic-novel / comic ink illustration, hand-inked feel |
| Outline | Thick, near-black, confident, slightly varied weight; outlines also used inside the face |
| Shading | Hard-edged cel shading, two tones plus one deep shadow; no soft gradients, no airbrush |
| Skin | Warm, fairly saturated tan/olive; flat base plus one shadow shape |
| Wardrobe | Near-black charcoal, with material read through highlights (pinstripe, fur, fabric sheen) |
| Accent | Exactly one warm gold family (`#e0a94a`–`#fcd34d`) on one or two details |
| Palette | Charcoal, warm skin, bone white, gold. No blues, no reds, no teal |
| Crop | Head-and-shoulders, shoulders bleeding off left/right/bottom |
| Pose | Slight 3/4 turn, face to camera, eye level |
| Framing | Head top at 5–7 % of canvas height, head fills ~50 % of height |
| Background | Fully transparent (alpha 0), no vignette, no backdrop, no shadow |

Two hard rules that come from the game, not from taste:

- **No saturated accent beyond the single gold.** The tile ring carries the player's seat
  palette (lime / sky / rose / amber / violet / teal). A portrait with its own strong hue
  fights it.
- **No drop shadow and no backdrop.** The UI draws its own tile and ring.

## Master prompt

Generate one image per call. Substitute `<SUBJECT>`.

```
Graphic-novel ink illustration, head-and-shoulders portrait of a crime syndicate Boss.

<SUBJECT>

Style: hand-inked comic illustration. Thick near-black outlines, hard-edged cel shading in two
tones plus one deep shadow, no gradients, no airbrush, no painterly texture, no 3D render, no
photographic detail. Skin warm tan with one flat shadow shape. Wardrobe near-black charcoal
with the material read through highlights only.
Colour: charcoal, warm skin, bone white, and exactly one warm gold accent (#e0a94a to #fcd34d)
on one or two small details. No other hues. No blue, no red, no teal, no neon.
Lighting: single key light from the upper left. No rim light, no backlight, no glow.
Mood: a case-file mugshot of a dangerous man. Cold, restrained, unsmiling.

Framing: square 1:1 canvas. Centred. Head top sits 6% below the top edge and the head fills
about half the canvas height. Shoulders bleed off the left, right and bottom edges. The body is
a slight three-quarter turn toward the viewer's left, face to camera, eye level. No tilt, no
perspective distortion.

Output: PNG with a genuinely transparent background (alpha 0, not a painted backdrop).
No border, no frame, no vignette, no background texture, no drop shadow. No text, no letters,
no numerals, no signature, no logo, no watermark. One subject only.

Negative: background scenery, gradient backdrop, glow, blur, depth of field, motion blur,
extra limbs, extra hands, deformed face, asymmetric eyes, open mouth, teeth, photorealistic
skin pores, 3D render, anime, chibi, oversized head, colour cast, neon, saturated accent,
grid, sprite sheet, multiple characters, border, bed sheet texture, paper texture.
```

## Per-org subjects

### Generated — recorded as built

These describe the delivered images. Use them as reference anchors, not as regeneration prompts.

**`COSA_NOSTRA` — American Mafia**
Sicilian-American Mafia Boss, age 50s. Wide-brim black fedora with a warm gold hat band. Clean
jaw with a thin moustache. Black pinstripe double-breasted suit, peaked lapels, bone-white
shirt, gold tie. A cigar at the corner of the mouth with a single ember. Heavy brow, level
stare, gold pocket square.

**`BRATVA` — Russian Bratva**
Slavic Bratva Boss, age 40s. Grey fur ushanka, ear flaps down, thick fur texture. Full square
beard. Heavy fur-collared overcoat over a black shirt buttoned to the throat. Thick gold chain
at the collar. Flat, cold gaze, scarred brow.

**`YAKUZA` — Japanese Yakuza**
Japanese Yakuza Boss, age 50s. White headband, knotted with the tail hanging to one side.
Goatee. High-collared black jacket closed to the throat with gold piping along the collar edge.
Shaved temples, shaved sides, direct confrontational stare.

**`TRIADS` — Chinese Triads**
Chinese Triad Boss, age 40s. Round black cap with a small top button. Thin moustache. Black
mandarin-collar jacket buttoned high, gold trim on the placket and a gold medallion pendant at
the throat. Calm, unreadable, slight 3/4 turn.

### Pending

**`NDRANGHETA` — Calabrian 'Ndrangheta**
Calabrian 'Ndrangheta Boss, age 50s. Dark coppola cap, flat crown, short brim. Full heavy
moustache. Dark overcoat over a heavy scarf tucked inside the collar, coarse wool read through
highlights. A rosary across the chest, beads as small gold points and a plain gold cross.
Weathered, unsmiling, deep-set eyes.

**`CARTEL` — Mexican Cartel**
Mexican Cartel Boss, age 40s. Tall-crowned vaquero hat, wide brim, embroidered band read as
gold stitching. Goatee. Open dark vest over a bone-white shirt, sleeves rolled. A bullet belt
diagonal across the chest with gold cartridge tips. Hard jaw, level stare.

**`NIGERIAN_AYE` — Nigerian Aye**
West African Aye Boss, age 40s. Patterned headwrap folded low across the forehead, knot at the
side. Close stubble beard. Dark tailored jacket with a diagonal sash across the chest and a
small gold clasp. Dignified, severe, chin slightly raised.

**`MOCRO_MAFFIA` — Mocro Maffia**
Moroccan Mocro Maffia Boss, age 30s. Deep hood pulled up, face shadowed at the edges but both
eyes clearly lit and readable. Stubble. Black zip jacket, high collar. A ring of three keys on
a short gold chain at the chest. Young, watchful, guarded.

## Consistency workflow

1. **Generate the next four in the same ChatGPT thread** if you still have it, one image per
   message. The thread is the style anchor; a fresh conversation drifts immediately. If the
   thread is gone, start a new chat, upload all four approved PNGs, and ask it to match their
   line weight, shading and palette before you request anything new.
2. Keep the subject block the **only** thing that changes between messages. Changing the style
   wording between generations is what causes drift, not the subject.
3. Ask for **one image per message**. Requests for several at once reliably regress to a
   lighter, less inked rendering.
4. Compare each new image side by side with `cosa-nostra.png` at 32 px. If it reads lighter,
   thinner-outlined or more colourful, re-roll rather than patch — and say "same style as the
   last four, only the subject changes".
5. Never ask it to "improve" or "redo" an approved image. That silently replaces a character
   the set already depends on.

## Post-processing contract

The model will not honour exact pixels or hexes; the export step is what enforces the set.

1. Trim to the content bounding box.
2. Confirm the aspect is 1:1 and the head top sits at 5–7 % of height. If the model returned a
   different crop, regenerate — do not stretch.
3. Confirm alpha 0 outside the figure. No painted backdrop, no vignette.
4. Sample the wardrobe and the accent. Any hue outside charcoal / warm skin / bone / gold is a
   reject — a stray colour cast is the most common failure.
5. Save the master at 1254×1254 (or any square ≥ 1024) into `assets-src/portraits/`.
6. Export 320×320 per `assets-src/README.md`.

## Known failure modes to re-roll on

- White or grey fringe around the silhouette (the model composited on white then cut it).
- A shadow or floor plane baked into the alpha.
- Saturated colour sneaking into the wardrobe (a red tie, blue shirt).
- Different ink weight than the approved four — the single biggest give-away in a lobby row.
- Head too large, or shoulders not reaching the bottom edge.
- Two subjects, or a hand entering the frame.
