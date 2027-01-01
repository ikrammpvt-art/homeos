# Repertory Colour Pass Design

**Date:** 2027-01-01
**Status:** Approved from browser preview (2027-01-01)
**Branch:** `jkexp`

## Intent

The Synthesis Repertory screen is almost completely monochrome. Give the controls and key states a small, calm amount of colour so actions are easier to scan without making the clinical screen look decorative or noisy.

## Direction

- Source of direction: `DESIGN.md` (warm grey neutrals, ink primary actions, one sky + sand accent pair, Inter Tight, soft glass app).
- Design Read: clinical EMR working screen for doctors, calm clinical style, dial ENERGY 1 / RHYTHM 2 / MOTION 1.
- Antislop mode chosen by owner: AFTER the work, as an audit.
- One deliberate accent family: the existing sky blue and sand pair. No new hue family.
- Primary actions and active navigation pills stay ink black in light mode and invert to the standard light pill in dark mode.
- Sky marks controls and data: soft wash for secondary buttons and inactive tabs, deep sky for Rx and grade 3.
- Sand marks quiet highlights: chapter chips, open topic header, Leading badge, top remedy row and recommendation card.
- Status colours keep meaning only: green for Simillimum, rose for eliminative, remove and error states.

## Scope

- New scoped stylesheet `src/components/repertoryColour.css`, all rules under `.rep-screen` and `.dark .rep-screen`.
- New pure helper `src/utils/repertoryColour.ts` for grade tone classes.
- Update `src/components/RadarRepertoryDesk.tsx` only.
- No layout, data, API, database, routing, security or dependency changes.

## Accessibility and themes

- All text and background token pairs must meet WCAG AA (4.5:1) in light and dark mode; a unit test reads the stylesheet tokens and checks the actual values.
- Interactive controls keep the existing global focus outline; no focus outline is removed.
- Dark mode uses dark tinted surfaces from the DESIGN.md tokens, with the standard light inverted active pills.
- Status badges keep their text labels, never colour alone.

## Verification

- Write and watch the new palette/helper test fail before creating the stylesheet and helper.
- `npx -p node@22.23.4 npm test` (all tests pass).
- `npx -p node@22.23.4 npm run build` (zero errors).
- Browser check on the real repertory screen in light and dark mode at desktop and phone width; verify no horizontal overflow, no console errors and readable controls.
- Antislop audit and Delivery Gate report; update `memory.md` and `changes.md`.
