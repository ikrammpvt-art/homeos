# Repertory Colour Pass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Apply the approved sky + sand colour pass to the repertory screen in light and dark mode.

**Architecture:** A scoped stylesheet under `.rep-screen` defines light and dark colour tokens and small semantic classes; the component keeps its existing layout utilities and swaps neutral monochrome utility colours for the scoped classes. A pure helper maps Kent grades to grade tone classes.

**Tech Stack:** React 19, TypeScript, Tailwind 4 utilities, plain scoped CSS, Vitest, Vite.

**Spec:** `docs/superpowers/specs/2027-01-01-repertory-colour-design.md`

## Global Constraints

- Work only on `jkexp`; never touch `main`, Railway, the live deployment, the database, server routes or dependencies.
- Keep every layout size, text, control, click handler and data output unchanged.
- Follow `DESIGN.md`: one sky + sand accent family, ink primary/active actions, status colours only for meaning, AA text contrast in light and dark mode.
- No em dash characters in new UI copy or comments.
- Do not remove the global focus outline.
- Verify with `npx -p node@22.23.4 npm test` and `npx -p node@22.23.4 npm run build`.

## Review Focus

- Grade tone thresholds match the old logic: 4 or more is tone 4, 3 is tone 3, 2 is tone 2, everything else is tone 1.
- Dark mode keeps secondary controls, muted text and status badges readable on slate surfaces.
- Eliminated rows and disabled Rx buttons stay visibly inactive without losing text contrast.
- All text on tinted surfaces (sky wash, sand wash, count pills, grade chips, table head) passes 4.5:1.
- Existing layout at phone width has no horizontal overflow from the new borders, padding or radii.

---

### Task 1: Palette stylesheet, grade helper and failing tests

**Files:**
- Create: `src/utils/repertoryColour.ts`
- Create: `src/utils/repertoryColour.test.ts`
- Create: `src/components/repertoryColour.css`

**Interfaces:**
- Produces: `repertoryGradeClass(grade: number): 'rep-grade-1' | 'rep-grade-2' | 'rep-grade-3' | 'rep-grade-4'`.
- Produces: scoped CSS classes and `--rep-*` variables under `.rep-screen` / `.dark .rep-screen`.

- [x] **Step 1: Write the failing test**
  - Test `repertoryGradeClass` for 0, 1, 2, 3, 4, 5 and non-finite values.
  - Import `repertoryColour.css?raw`, parse the light `.rep-screen` and dark `.dark .rep-screen` blocks, read the `--rep-*` hex variables and assert every listed foreground/background pair is at least 4.5:1.
- [x] **Step 2: Run the new test and watch it fail** because the helper and stylesheet do not exist yet.
- [x] **Step 3: Implement the helper and stylesheet minimally**
  - Light and dark tokens from the approved preview.
  - Scoped rules for brand mark, tag, stat pill, soft buttons, primary button, segmented control, chapters, topics, count badges, clipboard buttons, result cards, tabs, Leading badge, rubric bar/chips/weight button, table wrapper/header/rows/rank/grade/dots/badges/actions, recommendation card, disabled Rx.
  - Stronger border tokens for interactive sky/sand controls; keep soft lines for containers.
- [x] **Step 4: Run the new test and watch it pass.**
- [x] **Step 5: Run the full unit suite** (new count should be previous 436 plus the new tests).

### Task 2: Wire the repertory component

**Files:**
- Modify: `src/components/RadarRepertoryDesk.tsx`

**Interfaces:**
- Consumes: `repertoryGradeClass` and the `.rep-*` classes from Task 1.

- [x] **Step 1:** Import `./repertoryColour.css` and `repertoryGradeClass`.
- [x] **Step 2:** Add `rep-screen` to the page root and replace only colour/shape utility classes with the scoped classes on the header, explorer, tabs, rubric chips, table and recommendation card.
- [x] **Step 3:** Replace visible low-contrast `text-slate-400` captions with `text-slate-600 dark:text-slate-400`; keep status colours on meaningful states.
- [x] **Step 4:** Run unit tests and build; fix only failures from this change.

### Task 3: Browser verification, antislop audit and memory update

**Files:**
- Modify: `memory.md`
- Modify: `changes.md`
- Audit output in chat (or `anti-slop/audit-001-2027-01-01.md` if needed).

- [x] **Step 1:** Run the dev app in a throwaway local test account, open Repertory, and verify light and dark mode at desktop and phone width. Check all controls, table, search mode if reachable, no console errors and no horizontal overflow.
- [x] **Step 2:** Run `npm test`, `npx -p node@22.23.4 npm run build`, `npm run secret-scan`, `git diff --check`.
- [x] **Step 3:** Run the antislop audit/Delivery Gate on the changed screen; report pass/fail items and any open findings.
- [x] **Step 4:** Update `memory.md` and `changes.md` (new step, to-do, next chunks). Do not commit or deploy.
