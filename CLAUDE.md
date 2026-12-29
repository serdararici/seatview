# seatview – instructions for Claude Code

## Project
seatview shows an approximate first-person view from a seat before the user buys a
ticket (open-air theaters, concert halls, cinemas; later train/bus window info).
Views are estimates and must always be labeled as such in the UI.

## Stack
- Monorepo: the Next.js app lives in `web/`, venue data in `venues/` at the repo root,
  a future backend goes in its own top-level folder (e.g. `api/`).
- Next.js (App Router) + TypeScript (run npm commands inside `web/`)
- Before writing any Next.js code, read `web/AGENTS.md` (this Next.js version has
  breaking changes; the docs ship in `web/node_modules/next/dist/docs/`).
- React Three Fiber (Three.js) + drei for 3D
- No backend yet (phase 2: Spring Boot + PostgreSQL)

## Architecture rules
- Venues are data: one JSON file per venue in `venues/`. Never hard-code venue
  geometry in components.
- Each venue type has its own generator in `web/src/engine/generators/`
  (amphitheater, cinema, train). Adding a venue = new JSON, adding a venue
  type = new generator.
- Keep 3D scene code in `web/src/viewer/`, pure seat-position math in `web/src/engine/`
  (no React or Three.js imports there, so it stays unit-testable).
- Colors, fonts and spacing live in one theme file so the design can change later.
- Sample or unverified measurements must be marked as sample data in the JSON.

## Working style
- Work in reasonably small steps and stop after each one to report. Within a step
  you have full freedom: create, edit, move or delete any file the step needs,
  including cleanup of leftovers (unused template files, dead code) and small
  fixes to config files such as .gitignore or tsconfig. Do not ask permission
  for these; just list what you changed.
- Dependencies: install what the step needs without asking, but say what each
  package is for and why. Ask first only for something unusual: paid services,
  large or unmaintained packages, or anything that changes the stack.
- NEVER run `git commit` or `git push`, and do not rewrite git history.
  The owner commits manually. After each step, suggest a commit message
  (Conventional Commits style, e.g. `feat: add amphitheater seat generator`).
  Read-only git commands (status, diff, log) are fine.
- Write all code, comments, identifiers and commit messages in English.
  Comment non-obvious logic (especially coordinate math and units: meters).
- Run lint and build after each step and report the result honestly.
  For anything visual, start the dev server and check it, or say clearly that
  you did not look at it in a browser. If something fails or is untested, say so.
- If a decision is genuinely ambiguous and expensive to undo, ask one short
  question. Otherwise pick a sensible default and mention it.
- Do not scrape ticketing sites. Venue seat data is entered by hand or
  provided by partners.

## Design
- Any UI work (pages, overlays, selectors, theme, copy, layout) must use the
  `frontend-design` skill for aesthetic direction (typography, hierarchy,
  restraint, no generic "AI look") and the `ui-ux-pro-max` skill for UX rules,
  accessibility, spacing and color-system decisions. Invoke them explicitly at
  the start of every UI task; do not rely on them triggering by themselves.
  Pure engine/math work does not need them.
- One source of truth for design tokens: `web/src/theme/` (CSS variables +
  a typed tokens file). Never hard-code colors, fonts or spacing in components,
  so the whole look can be changed in one place later.
- Direction (taken from Harbiye itself; change only with the owner):
  limestone base `#F4F5F1` (surfaces `#E6EAE3`, lines `#C6CFC5`), deep pine
  green ink `#10231C` (dark panels `#1B3A2E`, muted text `#4F6158`), pale roof
  green `#A9C7A4` as support, and the red of the painted row numbers as the only
  accent: `#E0342B` for large numerals only, `#C42B23` for small red text and the
  main button (white on it). No navy, amber, purple gradients or glass panels.
- Fonts (all with latin-ext for Turkish): Big Shoulders for headings, Big
  Shoulders Stencil for the signature painted-style row/seat numerals, Instrument
  Sans for body and controls.
- Signature element: large red stencil numerals where numbers carry meaning
  (row and seat, steps). Large surfaces have square corners; controls a small radius.
- All visible UI text is Turkish (`lang="tr"`); code, comments and identifiers
  stay English.
- Quality bar: real `<button>`/`<a>`/`<label>` elements, text contrast >= 4.5:1,
  touch targets >= 44px, works at phone width, no emoji used as icons.
- Every seat view must be labeled as an estimate ("Tahmini görünüm") and say
  in the seat card details that venue measurements are estimates while they are
  not verified on site. Do not put an "Örnek veri" tag over the 3D scene.

## Notes
- Planning notes live outside this repo in `../notes/`; do not move them here.
- Reference photos live in `../references/` and must not be committed.
