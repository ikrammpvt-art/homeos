# Doctor Screen Readability and Device Layout Design

**Date:** 2026-12-24
**Status:** Draft for owner approval
**Branch:** `jkexp` (working tree already has the uncommitted Step 227 Case Paper follow-up header change; preserve it)

## Intent

Doctors use HomeOS for hours on clinic laptops, desktops and tablets. The doctor-facing screens are
built almost entirely from 9 to 12 px text and many nested, bordered boxes. On a tablet or a
1366 x 768 laptop the screens feel tiny and cluttered, so the doctor has to strain to read and
hunt for controls.

This change raises the readable floor and calms the visual noise across every doctor screen, while
keeping every existing control visible and every workflow unchanged. Layout must adapt to the
available width on laptop, desktop and tablet, not just squeeze the same tiny layout onto a
smaller screen.

## Locked decisions (owner, 2026-12-24)

- **All controls stay visible.** No moving buttons/fields into menus, drawers, popovers or extra
  clicks. Keep the existing layout order and structure.
- **All doctor screens together.** One design and one token system across the doctor workflow.
- **Devices:** laptop and desktop first, and tablet. Phone must remain usable with no regression.
- **antislop mode:** apply rules during the work (not an after-the-fact audit).
- **Approach chosen:** readable type and spacing pass inside the doctor components (approach 2
  below).

## Direction (antislop)

- Source of direction: `DESIGN.md` (warm-grey neutrals, ink/black actions, Inter Tight, 44 px
  targets, calm clinical tone, glass and soft UI on app surfaces).
- Design Read: clinical EMR working screens for doctors on laptop and tablet, calm clinical style,
  dial **ENERGY 1 / RHYTHM 2 / MOTION 1**.
- One focal point per screen: the screen title and patient identity, then the current working
  section. White space separates sections. One deliberate accent: black ink for primary actions;
  status colours (emerald, amber, rose, teal) only for real status or meaning.
- No new animation, no new gradients, no new glass layers, no new palette, no new typeface.
- No em dash characters in any UI text touched by this work.

## Scope

### Primary doctor workspaces

- `src/components/CasePaper.tsx`
- `src/components/OpdDesk.tsx`
- `src/components/PatientMaster.tsx`
- `src/components/RadarRepertoryDesk.tsx`
- `src/components/ClientMasterData.tsx`
- `src/components/DailyOpdSheet.tsx`
- `src/components/MessagesScreen.tsx` and `src/components/messages/*`
- `src/components/AiVoiceCaseTakingModal.tsx`, `src/components/voice/VoiceTranscriptReview.tsx`,
  `src/components/voice/VoiceAnalysisPanels.tsx`, `src/components/voice/VoiceRecordingPill.tsx`

### Panels and dialogs opened from doctor screens

- `src/components/FollowUpHistory.tsx` and `src/components/followUpHistory.css`
- `src/components/PhysicalGeneralsModal.tsx`, plus its children
  `src/components/AddictionSection.tsx` and `src/components/MenstrualHistorySection.tsx`
- `src/components/MenstrualSummary.tsx` (rendered inside CasePaper and FollowUpHistory)
- `src/components/LanguagesOfMindModal.tsx`
- `src/components/PatientTimelineTrajectory.tsx`
- `src/components/FunctionalMatrixView.tsx`
- `src/components/PrescriptionPrintOptionsModal.tsx`
- `src/components/BeforeCaseTakingGate.tsx`
- `src/components/DeleteVisitDialog.tsx` and its dialog primitive
  `src/components/AdminConfirmDialog.tsx`
- `src/components/WhatsAppDeskModal.tsx`
- `src/components/ExportDataModal.tsx` (opened from OpdDesk, PatientMaster and ClientMasterData)
- `src/components/BarcodeView.tsx` (screen rendering only; print appearance preserved)
- `src/components/PrescriptionPrintModal.tsx` (on-screen modal chrome, loading, error and
  Print/Close controls only; the A4 sheet markup and print rules stay unchanged)
- `src/components/PatientAvatar.tsx` (only if its text or control sizes need adjustment)

### Shared doctor shell

- `src/components/Header.tsx`
- `src/components/Sidebar.tsx`
- `src/components/MobileNav.tsx`
- `src/components/shell/SectionTabs.tsx`
- `src/components/shell/ShellActions.tsx`
- `src/components/CommandPaletteModal.tsx`

### Shared styling

- `src/index.css` for any shared design token or caption utility needed.

### Out of scope

- Admin, Help Desk, staff access, profile settings, sign-in/activation, clinic setup, landing/public
  pages, Google Sheets modal, auth and server code.
- The A4 sheet markup inside `PrescriptionPrintModal.tsx` and all `@media print` rules. The
  printed prescription and custom print output must stay visually unchanged. The modal frame,
  Print A4 / Close buttons, loading state and error state are on-screen chrome and are in scope.
- No database, migrations, RLS, API routes, secrets, Sheets mirror, new npm dependency or data
  behaviour change.

### Shared components and other roles

- Shared shell pieces (Header, Sidebar, MobileNav, SectionTabs, ShellActions, CommandPalette) and
  clinical screens used by receptionists (OpdDesk, PatientMaster, MessagesScreen) change globally
  for every role. There is no role-gated CSS or doctor-only wrapper.
- Any child component rendered by an in-scope screen is in scope for the readable floor and
  44 px target rule. Changes to shared components (for example `AdminConfirmDialog`) apply
  everywhere they are used.
- Where a shared component appears both on screen and in print (for example `BarcodeView`), the
  on-screen rendering meets the readable floor and print-only styling preserves the current
  printed size and layout.

## Type scale (the readable floor)

Keep the app base fixed at 16 px (no fluid root scaling; `DESIGN.md` says dense clinical screens
must not grow on big monitors). Device adaptation comes from layout, spacing and target size.

| Role | Size / weight | Use |
|---|---|---|
| Page title | 24 px (1.5rem) / 600, line-height 1.25 | Screen title (`h1`/top card title) |
| Section / card title | 17 to 18 px (1.0625 to 1.125rem) / 600, sentence case | Card and section headings |
| Body, clinical text, input values | 16 px / 400, line-height 1.55 | Textareas, inputs, clinical narrative, primary table text |
| Labels, buttons, tabs, nav, table cells | 14 px (0.875rem) / 500 to 600 | Field labels, buttons, tabs, row cells, controls |
| Caption / helper / metadata | 13 px (0.8125rem) / 400 to 500, muted ink | Helpers, timestamps, secondary details |
| Micro label / tag / status pill | 12 px (0.75rem) / 600, uppercase sparingly | Tags, badges, unit chips, field-group micro labels, keyboard hints |
| Absolute minimum | 12 px | Any doctor-facing text |

Rules:

- Remove every `text-[8px]`, `text-[9px]`, `text-[10px]`, `text-[11px]` and `text-[12px]` from
  doctor-facing files. Replace `text-xs` (12 px) with `text-sm` or `text-base` wherever it is
  readable content, a label, a button, a table cell or an input. Keep 12 px only for micro
  labels, tags, status pills and unit chips.
- Inputs, selects and textareas use 16 px text. This also stops iPad Safari from zooming the page
  when a field is focused.
- Number, PRN, ID and time values stay monospace with tabular numbers, at 14 to 16 px depending on
  role.
- No screen may use a font size below 12 px, including elements styled through template strings
  or conditional class names.

## Control, spacing and table sizes

- All interactive controls have a minimum hit area of 44 x 44 px: buttons, icon buttons, inputs,
  selects, tabs, toggles, table row actions and inline text actions. Adjacent targets keep at
  least 8 px gap.
- Inputs and selects: min-height 44 px, horizontal padding 12 px, 16 px text.
  Textareas: min-height 96 px, padding 12 px, 16 px text.
- Main buttons: min-height 44 px, horizontal padding 16 to 20 px, 14 to 15 px medium/semibold text.
- Cards and main panels: padding 16 px on phone, 20 px on tablet, 24 px on desktop. Inner grouped
  rows can use 12 to 16 px padding.
- Vertical rhythm: 12 to 16 px between fields/rows inside a card; 20 to 24 px between cards or
  sections. Labels sit 6 to 8 px above their field.
- Tables: header row 13 px / 600, body cells 14 px, primary identifying cell 15 to 16 px,
  row min-height 48 px, cell padding 10 to 12 px vertical and 12 px horizontal. Header stays
  visible while the table body scrolls where it already does.
- Tables and wide lists keep every column. If columns exceed the available width, scroll inside
  the table container, never sideways on the page. Existing sticky first/last columns stay.
- Keep focus outlines and reduced-motion rules from `src/index.css`.

## Device and width behaviour

Existing shell breakpoints stay: phone bottom nav below 768 px, 84 px icon rail from 768 to
1279 px, 240 px sidebar at 1280 px and above (collapsible). Device optimisation means content
reflows by available width, not only by viewport name. Account for the 84 px rail on tablet and
the 240 px sidebar when it is open.

Use content-based reflow (`auto-fit`/`minmax`, CSS container queries where practical) so a screen
adapts when the sidebar collapses or expands, not just when the window is resized. Verify at
390, 768, 1024, 1366, 1600 and 1920 px wide.

Specific layouts:

- **Case Paper vitals row:** 2 columns on phone, 4 columns on tablet and laptop (two rows of
  four), 8 columns only on wide screens where each box has at least about 140 px. Labels wrap
  cleanly; values never clip.
- **Case Paper two-panel areas** (chief complaints with life timeline, previous problem with
  prescribed medicine): stack in one column until the workbench has about 960 px of content
  width, then two columns. The Life Phase Timeline controls wrap onto multiple rows instead of
  shrinking.
- **Repertory:** the explorer and rubric matrix stack until each panel can be at least about
  440 to 480 px wide; side-by-side only on a wide workbench. Fixed pixel panel heights become
  content-friendly `min-height`/`max-height` values with `dvh` caps on stacked tablet layouts;
  equal-height side-by-side stays on wide screens.
- **Forms** (Patient Master, OPD vitals, follow-up, prescription builder): use grids with a
  minimum field width of about 12 rem, giving 1 column on phone, 2 on tablet and 3 to 4 on
  desktop. Long fields (address, complaints, notes, textarea) span the full row. Prescription
  builder rows wrap into two rows on tablet; nothing is clipped or hidden.
- **Case Paper sticky action bar:** wraps to two rows if needed on tablet and laptop, stays
  visible, and never covers the last field. Add bottom padding or scroll padding equal to the
  bar's height at each breakpoint.
- **Shell:** keep structure. Raise rail labels to 12 px, header search text to 15 px, palette
  rows to 15 px text with 48 px row height, and keep every shell target at least 44 x 44 px.
- **Phone:** keep the existing phone stacking and bottom nav. Confirm no horizontal page overflow
  and that bottom padding still clears the nav.

## Visual calm

- Convert literal ALL-CAPS screen, card and section heading strings to sentence case, keeping
  the same words and meaning. Acronyms and units (BP, BMI, SpO2, OPD, PRN, INR, cm, kg, mg/dL)
  keep their normal casing. Buttons keep their existing labels.
- Use `17 to 18 px / 600` sentence-case titles for major cards and sections instead of 11 to 12 px
  uppercase tracked text. Reserve 12 px uppercase tracked labels for small field-group labels,
  chips and tags only.
- Reduce nesting: one bordered or soft surface per group. Inside an existing card, grouped items
  use a quiet fill or 1 px divider instead of another bordered, shadowed card. Do not add new
  shadows, gradients or glows. Existing DESIGN.md glass/soft look and status tints remain.
- Keep coloured headings only where the colour is real meaning (danger/warning/status). Normal
  headings and data use ink or slate. Avoid decorative accent colours on normal clinical text.
- Keep existing icons and actions. Do not remove controls, icons or helper text to make space.
- The Follow-Up Clinical File keeps its amber attention treatment and collapsed/expanded behaviour.
- Em dash placeholders: while touching these screens, replace existing `—` empty-value fallbacks
  on screen with plain words ("Not recorded" or "Not set" where there is room) or an ASCII `-` in
  compact table cells/rows. New UI text must never use an em dash. Printed prescription output is
  frozen, so its existing placeholders are left unchanged.

## Approaches considered

1. **Global comfort layer only** (CSS overrides in `src/index.css` for tiny text and targets).
   Rejected: patches utility classes from outside, leaves dense grids and row heights cramped,
   and would easily overflow at tablet widths.
2. **Readable type and spacing pass in the doctor components** (chosen). Define the readable
   scale and spacing rules, then update each doctor screen's classes and responsive grids. Keeps
   every control visible, fixes the cause, and matches `DESIGN.md`.
3. **Automatic zoom or a Large text mode** (root/rem scaling plus optional switch). Rejected as
   the primary approach: many sizes are fixed pixels, so scaling creates overflow and blur, and
   crowding stays. Can be considered separately later if doctors still want a manual size switch.

## Constraints and risks

- Preserve the current uncommitted `CasePaper.tsx` Step 227 change. Build on top of it; do not
  reset or overwrite it.
- Do not implement this with an external patch script that rewrites files (antislop R-33). Edit
  source files directly.
- Class strings often use template literals and conditionals. Grep every touched file for
  `text-[`, `text-xs`, `text-sm`, `text-base`, `min-h-`, `h-`, fixed widths and grid templates,
  then inspect conditionals by hand.
- Larger type and 44 px controls increase page height. Prefer vertical scrolling over shrinking
  text. No content may be clipped or hidden to fit.
- Do not fight the existing unlayered design rules in `src/index.css` (button pills, focus rings,
  glass surfaces). Use the existing token classes and only add a shared caption token/utility if
  truly needed.
- Print output must remain byte-for-byte visually unchanged. Do not change `@media print` rules or
  print-only markup.

## Verification

- `npx -p node@22.23.4 npm test` passes; `npx -p node@22.23.4 npm run build` completes with zero
  errors; `git diff --check` is clean.
- Browser checks with a throwaway LOCALTEST clinic (fake data, removed afterwards), light and
  dark:
  - Every doctor screen and listed panel: computed font size of every visible text node is at
    least 12 px; inputs/body text meet the scale; no 9/10/11 px text remains.
  - Every interactive control measures at least 44 x 44 px, with spacing between adjacent
    controls.
  - Widths 390, 768, 1024, 1366, 1600 and 1920: no horizontal page overflow, no clipped or
    overlapping labels, sticky bars do not cover fields, tables scroll inside their container.
  - Key flows still work: register patient, OPD vitals, open Case Paper, add/save prescription,
    save case record, previous history/follow-up history, repertory search, voice case window,
    messages, print options and print preview.
  - Keyboard: Tab order, visible focus and Escape on dialogs still work.
  - No console or page errors.
- Run the antislop Delivery Gate before reporting done, with concrete evidence for each item.
- Record any real deviation from this design in `changes.md` and `memory.md`.

## Implementation chunks

Each chunk leaves the app building and tested. Report each chunk to the owner in plain language
before starting the next.

1. **Foundation and shell:** shared caption/type token if needed; Header, Sidebar, MobileNav,
   SectionTabs, ShellActions, CommandPaletteModal.
2. **Case Paper and its panels:** CasePaper, FollowUpHistory and CSS, MenstrualSummary,
   PhysicalGeneralsModal with AddictionSection and MenstrualHistorySection, LanguagesOfMindModal,
   PatientTimelineTrajectory, FunctionalMatrixView, BeforeCaseTakingGate,
   PrescriptionPrintOptionsModal.
3. **Patient flow:** PatientMaster, OpdDesk, ClientMasterData, DailyOpdSheet, MessagesScreen and
   messages components, ExportDataModal, BarcodeView (screen), DeleteVisitDialog with
   AdminConfirmDialog, WhatsAppDeskModal, PatientAvatar.
4. **Repertory, voice and print chrome:** RadarRepertoryDesk, AiVoiceCaseTakingModal and voice
   components, PrescriptionPrintModal on-screen chrome only.

## Left to the builder

- Choose exact Tailwind utilities and class names that implement the scale and spacing above,
  including whether a small `@theme` caption token is useful.
- Choose the exact column breakpoints within the stated content-width ranges after measuring in
  a browser, and decide between `auto-fit` grids and CSS container queries per screen.
- Adjust per-screen paddings and gaps within the stated range so the result stays calm and
  consistent without changing layout order.
- Choose between "Not recorded", "Not set" and ASCII `-` for each on-screen empty placeholder,
  keeping printed output unchanged.
- Split or adjust chunk boundaries if a screen is too large for one reviewable change.
