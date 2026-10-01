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
1. **Read `ARCHITECTURE.md`:** Understand the 4 data layers (Frontend, Backend, Database, Google Sheets) and the 5 Inviolable Laws.
2. **Strict Multi-Tenant Isolation:** Every patient, OPD visit, prescription, and note belongs strictly to its `clinic_code`. Non-owner doctors can NEVER access, view, or modify the `PEACE` clinic or the owner's master spreadsheet.
3. **Google Sheets Single-Row 32-Column Totality:** Every visit is exactly 1 row. Never append a second row for the same visit. Always use smart in-place upsert (`mergeVal`), normalizers (`normalizePrn`, `normalizeName`, `normalizePhone`), and auto-deduplication.
4. **Name Formatting Safety:** Never use naive string interpolation that creates double spaces (e.g. `Mr. ekram  qres`). Always use `[title, firstName, middleName, surname].filter(Boolean).map(s => String(s).trim()).join(' ')`.
5. **No Regressions:** Always verify `npm run build` passes with zero errors before concluding any task. Explain what files will be touched before making structural changes.

