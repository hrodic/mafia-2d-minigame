---
name: mafia-ui-design
description: "Use when designing or polishing Hrodic's Mafia 2D interface: HUD, action bar, Field Manual, setup/lobby modals, banners, toasts and landing copy. Adapts general design guidance to the game's noir/gold language, Tailwind CDN, 4 Hz HUD cadence, DOM-id/test contracts and generated docs."
---

# Mafia 2D UI design

Read `AGENTS.md` first. This is design guidance for a dense top-down crime sim that runs
during a live match, not a marketing page. The best UI here is legible in one glance and
feels like the game's world.

## Hard constraints

- Styling is `styles.css` + Tailwind from the CDN; no new framework, icon font, npm package,
  bundler or font CDN. Current roles: `Inter` body, `Impact`-based `.font-display-mafia`
  for the brand, `ui-monospace` for numbers and data.
- `index.html` ids are a contract with `ui/*.js`, event wiring and the hidden fixtures in
  `tests/tests.html`. Never rename or remove an id/`data-*` hook without updating every
  consumer and the fixtures. Prefer adding a class to renaming an id.
- The HUD refreshes at 4 Hz via `ui/hudCadence.js`; banners/toasts are event-driven. Never
  add per-frame DOM writes or rAF loops in `ui/`.
- UI reads `state` and dispatches commands; gameplay and balance stay in `sim/`/config.
- `docs/` is generated: edit `index.html`, `styles.css` or `src/ui/**`, then run
  `tools/build-pages.ps1`. Never hand-edit the artifact.

## House style

- Base is near-black `#09090b` with zinc text `#f4f4f5`; panels are the existing
  `glass-panel` (`rgba(15, 18, 24, 0.82)` + hairline light border), not new card recipes.
- Gold chrome is the brand accent; action states use the existing rose/amber/violet/sky/
  emerald accents. Add at most one new accent per surface, and only if it carries meaning.
- Use the game's vernacular: Field Manual, Crew, Turf, Safehouse, Heat, Orders, Turf
  support. A dossier/case-file frame suits the Field Manual; a ledger or betting-slip frame
  suits economy. Do not import generic SaaS/dashboard styling.
- Keep HP, ammo and money visible; secondary detail (crew, leaderboard, expenses) stays
  collapsed until needed. Density beats whitespace here.

## Process

1. Name the surface and its single job (what the player decides there), then the audience
   (new player, mid-match, lobby host).
2. Write a small plan before code: 4–6 named hex values, type roles, an ASCII layout, and
   2–3 principles. Reuse the palette above before inventing.
3. Review the plan against the generic default. If it would also fit a fintech dashboard,
   revise the part that is generic and say what changed.
4. Build with the existing classes and one memorable element per screen; cut decoration that
   does not carry information.
5. Screenshot-review at 1366×768 and 1920×1080 in a live match, with the setup modal, a
   banner and a toast visible. Fix the first console error before continuing.
6. Verify: `tools/check.ps1`, `tools/typecheck.ps1`, tests `PASS`, then
   `tools/build-pages.ps1` and smoke `http://localhost:8123/docs/` when markup/styles changed.

## Reject these defaults

- The SaaS-card kit: identical rounded cards, one radius for every hierarchy level, the same
  soft shadow under each, gradient washes as decoration.
- Eyebrow labels and numbered `01/02/03` markers unless the content really is a sequence.
- All-caps tracked labels for ordinary controls; all-caps is for short status/brand moments.
- An accent on one arbitrary word in a heading, and gradients where a state color
  would communicate more.
- Hover lift/fade on everything. Reserve motion for clickable things and for one orchestrated
  moment (a capture banner, a promotion toast).

## Copy

- Label actions by outcome: "Recruit", "Buy armor", "Start match", not "Submit" or "Go".
- Keep vocabulary stable across button, toast and Field Manual; the same action keeps its
  name through the flow.
- Errors say what happened and how to fix it, in the interface's voice. A locked shop names
  the requirement ("Stand on an owned Safehouse, Armory or Precinct"), not "Unavailable".
- Empty states invite the next action instead of apologizing. Sentence case, no filler, no
  exclamation spam.
- The Field Manual is a player summary, not a manual dump: keep it short, practical and
  aligned with `BALANCE.md`; update its changelog for notable releases.

## Accessibility and data

- Keyboard reachable with a visible `:focus-visible`; popovers keep `aria-expanded`/
  `aria-controls` in sync.
- Do not encode faction, heat, armor or cooldown in color alone; pair with text, icon or fill.
- Body text on panels stays at 4.5:1 or better; money and timers use tabular/monospace and
  align right so they do not jitter at 4 Hz.
- Add reduced-motion variants to the existing `prefers-reduced-motion` blocks; test the HUD
  at the existing 980/720/640 breakpoints without sacrificing desktop density.
