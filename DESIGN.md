# DESIGN.md: HomeOS design system

**Source of truth:** the public landing page (`public/home/`), approved by the owner on 2026-11-04.
Everything below is taken from it. The landing page itself is **not** redesigned from this file;
the rest of HomeOS (the app in `src/`, the About / Privacy / Terms pages) follows it.
Older rules (teal-led clinical palette, Plus Jakarta Sans) are replaced.

---

## 1. Identity

- **Product:** HomeOS, clinic records for classical homeopathy (registration, OPD queue, case paper,
  repertory, prescriptions, certificates, optional voice / WhatsApp / Sheets).
- **People:** doctors, front-desk staff, clinic owners. They work in the app for hours.
- **Feel:** calm, precise, modern, quiet confidence. White space and type do the work, not colour.
- **One sentence:** a monochrome page (near-black ink on white), one soft accent pair (sky blue + sand),
  black pill buttons, thin grey lines, generous space.
- **Brand mark:** the owner's "Homeos" logo as vector: `public/home/art/logo.svg`, dark mode `logo-dark.svg` (redrawn 2026-11-04 from the old `logo.webp`; word Poppins SemiBold, tagline Montserrat Regular, both SIL OFL, as outlines).
  Brand spelling Homeos vs HomeOS is still the owner's decision; until then text says "HomeOS".
- **Never** show a "by Mediaxlab" label, "© Mediaxlab" or "| Mediaxlab" in titles, headers or footers (owner rule).
  The company name appears only where the law needs it: the operator sentences in Privacy, Terms and About.

---

## 2. Colour

### 2.1 Core tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#ffffff` | `#0c0c0d` | Page background, cards, windows |
| `--soft` | `#f3f3f1` | `#161618` | Quiet panels, step boxes, table heads, chip/row fills |
| `--ink` | `#0b0b0c` | `#f4f4f2` | Headings, key text, primary buttons, active states, focus ring |
| `--body` | `#3d3d42` | `#c9c9cc` | Normal text |
| `--muted` | `#5e5e66` | `#a4a4ab` | Secondary text, captions, hints (min 4.5:1 on `--bg` and `--soft`) |
| `--line` | `#e2e2df` | `#2a2a2d` | All borders and dividers (1px) |
| `--pill` / `--pill-ink` | `#0b0b0c` / `#fff` | `#f4f4f2` / `#0b0b0c` | Primary button fill / its text |

The neutrals are **warm greys** (slightly yellow), not blue-grey slate.

### 2.2 Accent (decoration only, never text on white)

| Token | Value | Use |
|---|---|---|
| `--blue` | `#9ab2d6` (bars use `#a9c6d9`) | Start of the accent gradient |
| `--sand` | `#debea0` (bars use `#d9c3a8`) | End of the accent gradient |
| Accent gradient | `linear-gradient(90deg, #a9c6d9, #d9c3a8)` | Progress / score bars only |
| Avatar gradient | `linear-gradient(135deg, #cfe8ea, #e9dccd)`, text `#0b3b40` | Patient initials |
| Voice wave | `linear-gradient(#0f6e74, #8fc6cc)` | Audio waveform bars |

### 2.3 Status (meaning only)

Soft tinted pill: coloured text, pale fill, matching border. In dark mode: transparent fill, light text.

| Meaning | Text | Fill | Border | Dark text / border |
|---|---|---|---|---|
| Done / saved / success | `#0a6b4f` | `#eef8f4` | `#bfe3d5` | `#7fe0bd` / `#2c5a4b` |
| In progress / with doctor / info | `#0b5a63` | `#edf7f8` | `#bfe1e5` | `#8fd6df` / `#2c5359` |
| Waiting / neutral | `--body` | transparent | `--line` | same tokens |
| Attention / pending *(app extension)* | `#8a5300` | `#fdf6e9` | `#f0dcb4` | `#f2c27a` / `#5a4320` |
| Danger / delete / error *(app extension)* | `#9f1239` | `#fdf0f2` | `#f4c7d0` | `#f7a3b5` / `#5c2431` |

The last two are not on the landing page; they are the same recipe applied to amber and rose,
because the app needs warnings and destructive actions.

### 2.4 Never

- Blue-to-purple or neon gradients, glow effects, glassmorphism over text.
- Coloured headings or coloured body text for decoration.
- More than one accent family on a screen; rainbow badges.
- Pure black `#000` page or pure grey `#808080` text.

---

## 3. Typography

- **UI and headings:** `"Inter Tight", "Inter", system-ui, -apple-system, "Segoe UI", sans-serif`
  (Google Fonts, weights 400 / 500 / 600).
- **IDs, PRN, HomeOS Patient ID, times, numbers in tables:** `ui-monospace, SFMono-Regular, Menlo, monospace`;
  tabular numbers (`font-variant-numeric: tabular-nums`) wherever numbers line up.
- **Weights:** 400 body, **500 headings and emphasis**, 600 only for tiny uppercase labels and strong numbers.
  No 700/800 bold.
- **Heading tracking:** `letter-spacing: -0.025em` on headings; logo text `-0.04em`.
- **Line height:** 1.55 body, 1.1–1.25 headings.
- **Base size:**
  - Landing / public pages: fluid `clamp(100%, 0.42vw + 0.74rem, 125%)` (16 px phone to 20 px big monitor).
  - App (working screens): fixed `100%` (16 px). Dense clinical screens must not grow on big monitors.

| Role | Size | Weight | Notes |
|---|---|---|---|
| Page hero (landing only) | `clamp(1.6rem, 3.2vw, 3.6rem)` | 500 | |
| Section title | `clamp(1.9rem, 3.6vw, 2.9rem)` | 500 | App screens use 1.5–1.75rem |
| Card / step title | 1.0625–1.5rem | 500 | |
| Body | 0.9375–1rem | 400 | |
| Caption / helper | 0.8125rem | 400 | `--muted` |
| Uppercase label | 0.75rem | 600 | `letter-spacing: .04–.06em`, `--ink`; use sparingly (card titles, field groups) |
| Tag / chip | 0.6875–0.8125rem | 500 | |

---

## 4. Shape, lines and depth

| Thing | Radius |
|---|---|
| Buttons, tags, chips, status pills, toggles | `999px` (pill) |
| Icon buttons | circle, 44 × 44 px |
| Cards, steps, panels, contact box | `14px` (`--radius`) |
| App windows, modals, large panels | `16px` |
| List rows, inputs, small fills, bars | `8–12px` (inputs 12px) |

- **Lines:** everything is separated by 1px `--line`. Prefer lines and white space over boxes inside boxes.
- **Shadows:** almost none. Only floating things (modals, popovers, app windows) get
  `0 1px 0 rgba(0,0,0,.02), 0 24px 60px -30px rgba(12,40,44,.25)`. Cards are flat with a border.
- **Sticky header:** white at 92% (`color-mix(in srgb, var(--bg) 92%, transparent)`), 1px bottom line, 68px tall.

---

## 4b. Glass and soft UI (owner request 2026-11-04, app only)

The app (not the landing page) uses a soft glass look, from the owner's references (frosted pill, chrome "+" key, soft Confirm/Cancel pills, trash button with a pink ripple):
- **Background:** very soft blue and sand glows (the accent colours) behind the app, on `#f5f5f2`.
- **Top bar, sidebar, pop-up windows:** real frosted glass (`backdrop-filter: blur(22–24px) saturate(150–160%)`), white at about 60%.
- **Cards and panels:** translucent white (88% to 70%), bright 1px top edge, faint outline, soft long shadow. No blur on cards, to keep scrolling smooth.
- **Fields:** soft wells (white 82%, `#dcdcd7` border, tiny inner shadow); on focus: white, ink border, 4px blue glow.
- **Buttons:** black pills get a glossy top shine; white bordered buttons become raised soft pills; red/delete buttons show a pink ripple on hover.
- Text always sits on at least 70% white (or 72% dark), so readability does not depend on what is behind the glass.
- Lives in the "Glass and soft UI" block of `src/index.css`.

## 5. Components

### Buttons
- **Primary** `.pill-dark`: `--pill` fill, `--pill-ink` text, pill radius, min-height 44px, padding `0 1.4rem`,
  `0.9375rem / 500`. Hover: fill becomes transparent, text and border `--ink`.
- **Primary with arrow** `.pill-arrow`: as primary plus a 36px round `›` disc on the right in the inverted colours.
  For the one main forward action on a screen.
- **Secondary** `.pill-line`: transparent, 1px `--ink` border, `--ink` text. Hover: `--ink` fill, `--bg` text.
- **Small** `.pill-sm`: same height (44px), padding `0 1.1rem`, `0.875rem`.
- **Icon button:** 44px circle, 1px `--line` border, transparent, 18px stroke icon (1.8 stroke, round caps).
- **Danger:** secondary style with danger text and border; filled danger only inside a confirm dialog.
- Never more than one filled primary in a view.

### Cards and panels
- Card: `--bg`, 1px `--line`, radius 14px, padding 1–1.5rem, no shadow.
- Quiet panel: `--soft` fill, no border, radius 14px.
- Card title: uppercase label (0.75rem / 600 / `.04em`).

### App window (sample screens, modals)
- `--bg`, 1px `--line`, radius 16px, floating shadow, `overflow: hidden`.
- Title bar (landing mock-ups only): `--soft`, three 10px dots in `--line`, title 0.8125rem `--muted`.
  Real app modals use a plain title row instead of the dots.

### Lists and tables
- Rows separated by 1px `--line`, row padding ~0.85rem, last row no line.
- Token / number badge: 2.2rem square, radius 10px, `--soft`, monospace `--muted`.
- Table: 1px `--line` cells, head row `--soft` 600 `--ink`, body `--body`, tabular numbers.

### Status pill, tag, chip
- Status: see 2.3. `0.75rem / 500`, padding `.25rem .6rem`, pill.
- Tag (e.g. "Optional", "Normal"): 1px `--line`, `--muted` text, `0.6875rem`, pill.
- Chips (tabs / filters): 1px `--line`, `0.8125rem`, pill; active chip = `--ink` fill, `--bg` text.

### Forms *(app extension, same language)*
- Label above field, 0.875rem / 500 `--ink`; helper below in `--muted` 0.8125rem.
- Input: `--bg`, 1px `--line`, radius 12px, min-height 44px, padding `0 .9rem`, 1rem text.
  Focus: border `--ink` + 2px `--ink` outline offset 2px. Error: danger border + danger helper text.
- Required mark: a plain asterisk in `--muted`, never red.

### FAQ / disclosure
- `<details>` rows with 1px lines, 60px summary, `+` / `–` marker in `--muted`.

### Bars and scores
- Track `--soft`, fill accent gradient, radius 8px, label on the left, number on the right (tabular).

### Navigation
- Public pages header: logo left, text links (`0.9375rem`, pill hover fill `--soft`), actions right
  (theme icon button + Sign in pill). Phones: menu icon button, links drop down.
- **App shell (Step 138):** three places, Today / Patients / Repertory, plus the open patient while one is open.
  Rules in `src/utils/shellNav.ts`; one hook (`components/shell/useShellNav.ts`) feeds every surface.
  - Top bar (56px, all sizes): logo, search (⌘K / Ctrl K), light/dark icon button (same `homeos_theme` as the
    homepage), one black pill "New visit". Nothing else. `html.dark` sets `color-scheme: dark` so scrollbars,
    date pickers and dropdowns follow the theme.
  - Phone (< 768px): bottom tab bar (places + More); More opens a bottom sheet with tools and settings.
  - Tablet and small laptop (768 to 1279px): 84px icon rail, label under each icon.
  - Wide (>= 1280px): 240px sidebar with labels; "Collapse sidebar" turns it into the rail (saved in the browser).
  - Tools and settings (WhatsApp, Google Sheet, Staff, Admin, Help, Sign out) live only in the account
    menu at the foot of the sidebar, or the More sheet on phones.
  - A place with two screens shows a pill switch at the top: Today = Register | Queue & vitals,
    Patients = Intake | All records.

---

## 6. Layout and spacing

- **Width:** content fills the screen with side padding `clamp(1.25rem, 5vw, 7rem)`;
  max `160rem` (only reached on very large screens).
- **Section rhythm:** vertical padding `clamp(3rem, 8vw, 6rem)` on public pages; app screens 1.5–2rem.
- **Gaps:** 0.5 / 0.75 / 1 / 1.5 / 2 / 3rem. Two-column layouts use `clamp(2rem, 5vw, 4rem)` gaps.
- **Breakpoints:** phone ≤ 720px, tablet ≤ 960px, large ≥ 1600px, short landscape ≤ 560px tall.
- **Grids collapse** to one column on phones; side-by-side copy + visual stacks with the visual first.

---

## 7. Motion

- **Colour / border changes:** 150ms.
- **Reveals and panel switches:** opacity .45s ease + transform .6s `cubic-bezier(.2,.7,.2,1)`, small moves (≤ 20px).
- **Smooth wheel scrolling:** Lenis on public pages only (not in the app, where scroll must feel exact).
- **Big effects** (the glass break) belong to the landing page only. The app stays quiet: no parallax,
  no scroll-driven effects, no bouncing.
- **Always** honour `prefers-reduced-motion`: show the end state, no movement.

---

## 8. Imagery

- Real product, real homeopathy: the glass-tile bottle, globules, frosted glass shards, the logo.
- Sample screens show **sample data only** ("Patient A.", real ID formats, real Kent Synthesis rubrics) and say so.
- No stock photos, no AI-made people, no 3D blobs, no illustrations of doctors.

---

## 9. Accessibility (non-negotiable)

- Text contrast ≥ 4.5:1 in light and dark; large text ≥ 3:1.
- Every control ≥ 44 × 44px; visible focus: 2px `--ink` outline, 4px offset (inputs 2px).
- Skip link on every page; landmarks (`header`, `nav`, `main`, `footer`).
- Decorative images `alt=""` / `aria-hidden`; meaningful images described.
- Dark mode is a class on `<html>` (`.dark`), saved as `homeos_theme`, shared by app and public pages.

---

## 10. Words

- Plain, specific, honest. Short sentences. Say what the screen does ("OPD queue", "Ask for access").
- No hype ("revolutionary", "seamless", "AI-powered"), no invented numbers or quotes.
- Sample data is labelled as sample data.

---

## 11. Applying this to the app (`src/`)

The app is styled with Tailwind 4 utility classes (`slate-*`, `teal-*`) in about 45 components.
To avoid breaking screens, the redesign goes in small chunks:

1. **Foundation (one change, every screen):** in `src/index.css` `@theme`, remap the `slate` scale to the
   warm-grey neutrals above and the `teal` scale to the landing page's black ink (actions, active states, links);
   switch the font to Inter Tight + system mono; base 16px. No component files change.
2. **Buttons and inputs:** primary actions to black pills, secondary to outline pills, inputs to section 5.
3. **Shell:** header / sidebar / mobile nav in the landing header style, logo image.
4. **Screens one by one:** sign-in and activation, OPD desk, patient register, case paper, repertory,
   prescriptions and certificates, admin, modals.
5. **About / Privacy / Terms pages** (`public/public-pages.css`) to the same tokens.

Each chunk: build + `npm test` pass, checked in light and dark at phone and desktop sizes, owner looks before the next.

**Status (2026-11-04):** all 5 chunks applied (Steps 128 and 129). How it is wired:
- Colours, fonts, weights and corner sizes: `@theme` in `src/index.css`.
- Pills, field corners, focus outline: the un-layered "Design layer" block in `src/index.css`. A filled button that is really a big tile or list row opts out with `data-tile`.
- `teal` = ink: `bg-teal-800` is `#0b0b0c`. In dark mode, filled teal buttons become light pills (`#f4f4f2`) with dark text, like the homepage.
- Status colours (emerald / amber / rose) use the DESIGN.md 2.3 tints; progress bars use the blue-to-sand accent.
- New screens should use these classes directly: primary = `bg-teal-800 text-white` (becomes a black pill), secondary = `border border-slate-300 bg-white`, text greys `text-slate-600` / `dark:text-slate-400`.
