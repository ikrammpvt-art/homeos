# Messages Feature Design

## Goal

Let doctors and receptionists send click-to-chat WhatsApp thank-you messages to newly registered patients and follow-up reminders to patients overdue by at least 2 days, with clinic-shared saved templates and shared reminder tracking.

## Existing constraints

- Patients and visits live in Supabase and load through `ClinicContext`; no duplicate scheduling table.
- `Patient.registeredDate` is stored as `DD-MM-YY` by the form, while `OpdVisit.followUpDate` is ISO `YYYY-MM-DD`. All date rules use pure helpers and India calendar dates.
- `is_member(clinic_id)` RLS already allows owner, doctor and receptionist and checks activation and suspension. Certificates and `whatsapp_messages` are clinical-only.
- The existing WhatsApp desk and `whatsapp_messages` belong to the parked Cloud API path. They are not reused.
- Google Sheets and the 43-column mirror are unchanged.
- Opening WhatsApp uses `https://wa.me/<digits>?text=<encoded>`. The app cannot confirm a Send tap.

## Data model

Forward-only migration adds two tables.

### `message_templates`

`id`, `clinic_id`, `kind` (`new_patient` or `overdue_followup`), `name`, `body`, `archived_at`, `created_at`, `updated_at`.

- Shared across the clinic.
- RLS select/insert/update through `is_member(clinic_id)`; no browser delete.
- Column grants allow inserting id, clinic, kind, name, body and updating name, body, archived_at.
- Unique active name per clinic and kind.
- Two starter templates are created on first load when the clinic has no template rows.

### `message_reminders`

`id`, `clinic_id`, `patient_id`, `kind`, `source_visit_id` (null for new patients), `anchor_date`, `status` (`opened`, `contacted`, `skipped`), `last_opened_at`, `contacted_at`, `skipped_at`, `created_at`, `updated_at`.

- New patient unique key: `(clinic_id, patient_id, anchor_date)`.
- Overdue unique key: `(clinic_id, source_visit_id, anchor_date)`.
- RLS select/insert/update through `is_member(clinic_id)`; no browser delete.
- Column grants allow inserting row data and updating status and action timestamps only.
- Triggers use `force_clinic_id()`, `guard_patient_clinic()`, a source-visit same-clinic/same-patient guard, and `touch_updated_at()`.
- No message body, phone snapshot or sent timestamp is stored.

## Rules

- New patients: patients whose registration date (fallback earliest visit date) is in the chosen inclusive date range and has no contacted/skipped row for that date. Default range Today; presets Yesterday, Last 7 days, Custom.
- Overdue follow-ups: completed source visit with valid follow-up date, at least 2 calendar days before today, whose patient has no later visit by date and visit number. Any later visit removes the patient. Sorted newest follow-up date first.
- Last action: no row is Ready; active opened row is Opened today or Opened; contacted and skipped rows are removed from active lists.
- Open in WhatsApp is a native link; clicking records opened asynchronously and never marks contacted. Logging failure does not block WhatsApp.
- Phone helper accepts Indian 10-digit mobiles and +91 forms, producing country-code digits. Missing/invalid phone shows Add number, which updates `Patient.phone` through existing `updatePatient`.
- Template tokens: `{Patient name}` (first name, else formatted full name via `formatFullName` without title), `{Follow-up date}` (long date from anchor), `{Clinic name}`. New patient templates cannot use Follow-up date. Unknown tokens fail validation.
- Composer starts from rendered selected template. Insert adds a token at the caret. Preview and the WhatsApp link render tokens found in the composer text. Reset restores selected template. Per-patient edits stay in memory.
- Tab counts are active eligible patients for the tab before search/status filter. Search reuses existing patient search over name, PRN and mobile.

## Navigation and files

- `src/utils/shellNav.ts`: add `messages` AppTab/ShellSection and primary place after Patients for both roles.
- `src/components/shell/useShellNav.ts`: add Messages icon.
- `src/context/ClinicContext.tsx` and `src/App.tsx`: allow the tab and lazy-load the screen.
- `src/utils/messages.ts` and `messages.test.ts`: pure rules.
- `src/services/messageService.ts`: Supabase access.
- `src/components/MessagesScreen.tsx` plus `src/components/messages/` subcomponents: list, composer, saved templates modal, add-mobile dialog.
- Migration `supabase/migrations/20261221120000_messages.sql`.
- `scripts/messages-db-check.mjs`: PGlite RLS/isolation/grant checks.

## UI

Take layout from the mockup: header with Edit saved templates, two counted tabs, filters, split list/composer, overdue explanation strip, last action, recipient/due summary, template selector, message box, token chips, preview, primary WhatsApp action, Mark as contacted and Skip reminder.

Use existing DESIGN.md and glass/soft classes, light and dark themes, existing ink primary button style and status tints. Desktop two-pane; phone list then detail with Back. Include loading, error, empty, no-template, no-phone, focus, keyboard and aria-live states. No new dependency. No em dashes in UI copy.

## Verification

- Pure unit tests, updated shell navigation tests.
- PGlite migration/RLS/trigger/grant checks.
- `npx -p node@22.23.4 npm test` and `npx -p node@22.23.4 npm run build`.
- Run the dev server and verify the screen loads and navigation works.
- Update `securityaudit.md`, `memory.md`, `changes.md`. Do not apply the migration to production or touch main/Railway.
