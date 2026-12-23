# Voice Case Analysis — Chunk 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Prepare the database/storage and server-side AssemblyAI pre-recorded speech + diarization pipeline for the new transcript-review workflow.

**Architecture:** Browser uploads WAV pieces to a private Supabase bucket; the server combines them, uploads one WAV to AssemblyAI, submits an async STT-3.7 job with speaker diarization, polls on status requests and stores completed turns in a server-only job row. Browser later writes transcript/analysis rows through RLS. GPT code is untouched.

**Tech Stack:** Node 22.23.4 native fetch/streams, Supabase Postgres RLS/Storage, AssemblyAI REST v2, node:test, PGlite migration check.

**Spec:** `docs/superpowers/specs/2026-12-24-voice-case-analysis-design.md`

## Global Constraints
- Work only on `jkexp`; never touch `main`/Railway; no push/deploy.
- No new npm dependency; keys only in env (`ASSEMBLYAI_API_KEY`, optional `ASSEMBLYAI_BASE_URL`).
- New speech path is AssemblyAI only; leave all existing GPT/OpenAI speech code and tests working unless a status test key list is updated.
- Clinical fields other than the existing Case Synthesis box must never be written by this pipeline.
- Never log/return provider error bodies or API keys; cleanup temp audio/provider transcripts on terminal jobs.
- Verify with `npx -p node@22.23.4 npm test`, `npx -p node@22.23.4 npm run voice-check`, `npx -p node@22.23.4 npm run build`, `npm run secret-scan`, `git diff --check`.

## Review Focus
- WAV pieces include headers; joining must remove per-piece headers and reject mismatched formats.
- `en-IN` means Hindi + English, never English-only; status/result must preserve speaker identity and order.
- Missing key, missing pieces, foreign visit, receptionist and provider failures return clean fixed errors, not provider text.
- Completion must return cached turns on repeat polls and clean staging objects/provider transcript.
- Migration must block cross-clinic/receptionist access and delete cascades; no browser delete.

---

### Task 1: Migration and RLS DB check

**Files:**
- Create: `supabase/migrations/20261224120000_voice_case_analysis.sql`
- Create: `scripts/voice-analysis-db-check.mjs`
- Modify: `package.json` (add `voice-analysis-db-check` script)
- Modify: `server/supabaseAdmin.js` (binary storage download/delete helpers if needed by route)

**Interfaces:**
- Tables: `visit_voice_transcripts`, `visit_voice_analyses`, `voice_diarization_jobs`; bucket `voice-staging`.
- Produces: RLS/guards/grants + revision trigger; DB check exits 0 on success.

- [x] Write DB check for compile, clinical RLS, receptionist/stranger/cross-clinic denial, visit/patient/clinic guards, revision bump, immutable analysis/turn constraints, bucket insert policy.
- [x] Run it and watch it fail before migration exists.
- [x] Write migration and minimal helpers; run check green (PGlite module in `/tmp` if available, otherwise report unverified).

### Task 2: AssemblyAI speech adapter

**Files:**
- Create: `server/assemblySpeech.js`
- Create: `scripts/assembly-speech.test.mjs`

**Interfaces:**
- Produces: `assemblyServicesSet(): { assemblyai: boolean }`, `assemblyBaseUrl()`, `assemblyRequestFields(language)`, `combineWavPieces(buffers): Buffer`, `startAssemblyJob(wavBuffer, { language, fetchImpl }): Promise<{ providerJobId, status }>`, `fetchAssemblyJob(id, { fetchImpl }): Promise<object>`, `deleteAssemblyJob(id, { fetchImpl }): Promise<void>`, `turnsFromAssemblyResult(result): turns[]`.
- Turns: `{ id, speakerId, role: 'unknown', text, startMs?, endMs?, speakerConfidence? }`.

- [x] Write failing unit tests: payload/model/diarization options, language mapping (`en-IN` -> `['hi','en']`), upload/submit auth and URLs, utterance mapping/order/unknown roles, word fallback, WAV combine/reject, error mapping/missing key/no provider leak.
- [x] Run test and watch it fail (module missing).
- [x] Implement `server/assemblySpeech.js` minimally; run test green.

### Task 3: AssemblyAI server routes and status key

**Files:**
- Create: `server/voiceAssemblyApi.js`
- Modify: `server/repertoryApi.js` (thin route hook + `/api/ai-voice/status` adds `assemblyKeySet`)
- Modify: `server/authGate.js` (rate limits for start/status)
- Modify: `scripts/voice-route.test.mjs` (status key expectation)
- Create: `scripts/voice-assembly-route.test.mjs`

**Interfaces:**
- `POST /api/ai-voice/assembly/start` body `{ visitId, sessionId, pieceCount, language }` -> 202 `{ success, jobId, status }`.
- `GET /api/ai-voice/assembly/status?jobId=` -> `{ success, status, turns?, language?, errorCode? }`.
- Consumes Task 2 adapter and `voice-staging` storage.

- [x] Write failing route tests with fake Supabase/Storage/AssemblyAI: doctor start/status success, receptionist 403, missing key 503, foreign visit 404, missing pieces 409, completed result cached, provider failure fixed error, cleanup DELETE calls, status key list.
- [x] Run tests and watch them fail.
- [x] Implement routes and helpers minimally; run route + adapter tests green.

### Task 4: Config, docs, verification

**Files:**
- Modify: `deploy/cloudrun/deploy.sh` (attach optional `ASSEMBLYAI_API_KEY`)
- Modify: `DEPLOY.md` (mention key; no secret values)
- Modify: `scripts/voice-openai-check.mjs` or add `scripts/voice-assembly-check.mjs` if useful
- Modify: `securityaudit.md`, `memory.md`, `changes.md`
- Modify: `package.json` voice-check to include new node tests.

- [x] Add deploy secret wiring and docs.
- [x] Run all voice tests, unit tests, build, secret scan, diff check; record exact counts and any unverified PGlite/live provider items.
- [x] Update securityaudit/memory/changes (chunk 1 only).
