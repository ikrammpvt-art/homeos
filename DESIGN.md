# DESIGN.md — Clinical Practice Suite (HomeoOS)

## 1. Product Identity & Purpose
- **Product**: Homeopathy Clinical Practice Management Suite (EMR, OPD Intake, Classical Case Taking, Repertorization, Prescription Generation, Certificates).
- **Audience**: Homeopathic practitioners, clinical assistants, and front-desk receptionists.
- **Personality**: Calm, clinical, trustworthy, authoritative, effortless.
- **Environment**: High-focus clinical workspace. Doctors and receptionists use this for hours at a stretch. Zero visual noise, zero artificial fluff, maximum clarity and readability.

## 2. Palette & Contrast (Restrained & Purposeful)
- **Neutral Base**:
  - App Background: Clean crisp slate/zinc (`#f8fafc` / `bg-slate-50`)
  - Elevated Cards / Surfaces: Pure solid white (`#ffffff` / `bg-white`)
  - Dividers & Structural Borders: Subdued slate (`#e2e8f0` / `border-slate-200`)
  - Primary Text: Deep Charcoal (`#0f172a` / `text-slate-900`)
  - Secondary Text / Labels: Neutral Slate (`#475569` / `text-slate-600` or `#64748b` / `text-slate-500`)
- **Primary Clinical Color**:
  - Deep Medical Teal (`#0f766e` / `teal-700` and `#115e59` / `teal-800`). Natural, healing, calm, classical homeopathy tone.
  - Hover / Active: `#134e4a` (`teal-900`).
- **Functional Accent Colors (Reserved exclusively for semantic state)**:
  - Success / Saved / Dispensed: Emerald (`#059669` / `emerald-600`)
  - Attention / Pending: Warm Amber (`#d97706` / `amber-600`)
  - Danger / Cancelled / Urgent: Crimson Rose (`#e11d48` / `rose-600`)
- **Forbidden Colors**:
  - Generic AI blue-to-purple / magenta gradients.
  - Rainbow badges with 5+ competing hues on one screen.
  - Black-and-neon cyberpunk dark modes.

## 3. Typography & Hierarchy
- **Primary Font**: Modern humanist sans-serif (`Inter`, system-ui, `-apple-system`, `BlinkMacSystemFont`, `Segoe UI`, `Roboto`).
- **Monospace**: For medical IDs, PRNs, and timestamps (`ui-monospace`, `SFMono-Regular`, `Menlo`, `monospace`).
- **Hierarchy Scale**:
  - Page Titles: `text-xl` or `text-lg font-bold text-slate-900 tracking-tight`
  - Section Headers: `text-sm font-semibold text-slate-800`
  - Body / Input Text: `text-sm text-slate-700`
  - Secondary / Captions / Helpers: `text-xs text-slate-500`
  - Micro-tags / Badges: `text-[11px] font-medium` (strictly legible, no unreadable ultra-tiny text)

## 4. Surfaces, Radius & Shadows (Anti-Slop Craftsmanship)
- **Border Radius**:
  - Consistent structural radius: `rounded-lg` (8px) for buttons, inputs, pills, and cards; `rounded-xl` (12px) for major panels and modals.
  - No excessive pill shapes (`rounded-full`) applied to rectangular cards or inputs.
- **Elevation / Shadows**:
  - Flat/matte baseline with crisp 1px borders (`border border-slate-200`).
  - Subtle `shadow-xs` or `shadow-sm` for floating dropdowns and modals only.
  - No massive blurry shadows that make the UI feel like it is floating detached from reality.
- **Glassmorphism / Blur**:
  - Strictly capped: solid backgrounds for readability. Modals use a clean translucent backdrop overlay (`bg-slate-900/40`), but modal contents are 100% solid white.

## 5. Copywriting & Tone (Anti-Slop Standard)
- Honest, direct, clinical terminology.
- No AI marketing hype ("Unlock the future of healthcare", "Next-Gen AI-Powered EMR", "Cutting-edge seamless synergy").
- Functional labels: "New Patient Registration", "OPD Queue", "Prescription", "Case Record", "Sign Out".

## 6. Liveliness Dials
- **ENERGY: 1** — Quiet, clinical, dignified. Designed for medical precision.
- **RHYTHM: 2** — Clear, balanced grids, structured spacing scale (`space-y-4`, `gap-4`, `p-6`).
- **MOTION: 1** — Snappy, functional micro-transitions (`transition-colors duration-150`, no distracting bouncy animations).
