## Project memory protocol (MANDATORY, every session, no exceptions)
1. **Start of every session, before anything else:** read `memory.md` (compact whole-project context, current status, roadmap). Do not scan the whole repo; use `memory.md`'s code map and read only the files the task needs.
2. **After every task, without being asked:** update both files before replying.
   - `memory.md`: refresh anything that changed (status table, invariants, env vars, code map, gotchas). Keep it compact and accurate; rewrite stale lines, do not just append.
   - `changes.md`: append a new numbered step at the bottom of Part 2 in beginner language: what changed, why, what it means for the owner. Update the to-do list (Part 3) and the next-chunks table (Part 4).
3. The owner is a beginner: work in small chunks, give a plain guide, wait for their report before the next chunk. Never touch the live Railway app or the `main` branch; all work stays on `jkexp`.
4. Never write secret values into any file. Say what was not verified.
5. After any security-relevant change (auth, database rules, headers, secrets, logging, dependencies), update `securityaudit.md` (findings fixed, open items, test counts).

<!-- antislop:start -->
## antislop
For UI, copy, people, mobile layout, or code comments work, read `antislop.md` (core) and then the skill for the task:
- UI / visual: `skills/antislop-ui/SKILL.md`
- Copy & text: `skills/antislop-copywriting/SKILL.md`
- People: `skills/antislop-human/SKILL.md`
- Mobile / responsive: `skills/antislop-layoutmobile/SKILL.md`
- Code comments: `skills/antislop-code/SKILL.md`
Before starting, ask the user when antislop applies: during the work, or after it is done.
To update antislop later: download `antislop.md` again, or run `npx antislop-ai --update` if it was installed as skill folders.
<!-- antislop:end -->

## HomeoOS Architecture & System Guardrails (MANDATORY)
Before making ANY code or database modifications in this project:
1. **Read `ARCHITECTURE.md`:** Understand the 4 layers (browser app, Supabase, API server, Google Sheets mirror) and the 5 Inviolable Laws. It describes the new stack on `jkexp`; the old Railway app on `main` is a separate live track.
2. **Strict Multi-Tenant Isolation:** Every patient, OPD visit, prescription, and note belongs strictly to one clinic (`clinic_id`; `clinic_code` is only its label). The database (row-level security) enforces it, not the browser. Non-owner doctors can NEVER access, view, or modify the `PEACE` clinic or the owner's master spreadsheet.
3. **Google Sheets Single-Row 43-Column Totality (A–AQ + hidden AR):** Every visit is exactly 1 row; the `Patients` and `Certificates` tabs are separate. Never append a second row for the same visit and never delete rows. The worker (`server/sheetsMirror.js`, `sheetsWorker.js`) updates in place by normalized PRN + visit number (`normalizePrn`, `rowKey`, `buildRow`).
4. **Name Formatting Safety:** Never use naive string interpolation that creates double spaces (e.g. `Mr. ekram  qres`). Always use `formatFullName` (`src/utils/names.ts`), which is `[title, firstName, middleName, surname].filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ')`.
5. **No Regressions:** Always verify `npx -p node@22.23.4 npm run build` passes with zero errors and `npm test` passes before concluding any task. Explain what files will be touched before making structural changes.

