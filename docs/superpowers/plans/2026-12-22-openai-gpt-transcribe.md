# OpenAI gpt-transcribe Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Replace the Lemonfox/Whisper speech-to-text integration with OpenAI `gpt-transcribe` while keeping the existing record → transcribe → doctor review → save flow.

**Architecture:** One server-only adapter (`server/openaiSpeech.js`) calls `/v1/audio/transcriptions` with `model=gpt-transcribe`, multipart WAV/audio files, `languages[]` hints and a static clinic-context prompt. `voiceChunkApi.js` and the `transcribeOnly` branch of `repertoryApi.js` use it; `/api/ai-voice/status` reports `openaiKeySet`. Old Lemonfox/Gemini-audio modules and Whisper-only helpers are removed. The optional Gemini text-only refined draft stays unchanged.

**Tech Stack:** Node 22.23.4 native `fetch`/`FormData`/`Blob`, existing auth gate/rate limits, React frontend unchanged except stale copy, Node test runner.

**Spec:** design approved in conversation (2026-12-22): accuracy-first replacement; keep Gemini text-only refined draft; no DB/RLS/Sheets changes; no new npm dependency.

## Global Constraints
- Work only on branch `jkexp`; never push; never touch `main` or the live Railway app.
- `OPENAI_API_KEY` stays server-side (env / Secret Manager); never logged, returned, or written to a file.
- `gpt-transcribe` file cap 25 MB; keep existing chunk/body limits and MIME allowlist.
- Keep existing response shape for the browser: `{ success, index, lines:[{text,unsure}], dropped, language, engine }`.
- Keep the Gemini text-only refined draft route `/api/ai-voice/refine` and its UI unchanged.
- Verify with `npx -p node@22.23.4 npm test`, `npx -p node@22.23.4 npm run voice-check`, `npx -p node@22.23.4 npm run build`, `npm run secret-scan`, `git diff --check`.

## Review Focus
- UI `en-IN` means "Hindi + English mixed", never English-only; mapping must produce `['hi','en']`.
- `gpt-transcribe` returns plain `{text, languages}`, not Whisper segments; frontend still needs non-empty `lines` and `dropped:0`.
- Provider error bodies and keys must never reach browser responses or logs.
- Existing saved pieces / missing key / busy (429) / overload (5xx) must preserve the piece for retry or show `notSetUp`.
- Client copy must not claim behavior from the removed Whisper/Gemini conversion step.

---
### Task 1: OpenAI speech adapter

**Files:**
- Create: `server/openaiSpeech.js`
- Create: `scripts/openai-speech.test.mjs`

**Interfaces:**
- Produces: `openaiLanguagesFor(language): string[]`, `speechServicesSet(): { openai: boolean }`, `transcribeWithOpenAI(audioBuffer, mimeType, opts): Promise<{ text, lines, dropped, service, language }>`, `splitTranscriptLines(text)`, `MAX_AUDIO_BYTES`, `AudioTooLargeError`.

- [x] Write `scripts/openai-speech.test.mjs` first: mapping, multipart request fields, response parsing, retries/error status, size cap, missing key, status helper.
- [x] Run `npx -p node@22.23.4 node --test scripts/openai-speech.test.mjs` and watch it fail (module missing).
- [x] Implement `server/openaiSpeech.js` minimally.
- [x] Run the new test and watch it pass.

### Task 2: Route rewrite and old provider removal

**Files:**
- Modify: `server/voiceChunkApi.js`
- Modify: `server/repertoryApi.js`
- Modify: `server/voiceTranscript.js`
- Delete: `server/lemonfoxSpeech.js`, `server/geminiAudioTranscribe.js`

- [x] Rewrite `scripts/voice-chunk.test.mjs` fake provider to OpenAI JSON; assert engine `openai`, language hints, 429/error/missing-key behavior.
- [x] Rewrite affected parts of `scripts/voice-route.test.mjs` fake provider/status to OpenAI; assert `openaiKeySet`, `transcriber: 'openai'`, `language` in transcribeOnly response.
- [x] Update `scripts/voice-transcript.test.mjs`: remove deleted-helper tests, expect `voiceTranscriber() === 'openai'`.
- [x] Run `npm run voice-check` and watch new expectations fail.
- [x] Implement route/adapter changes, delete old files/helpers, rerun `voice-check` green.

### Task 3: Frontend copy and comments

**Files:**
- Modify: `src/components/AiVoiceCaseTakingModal.tsx`
- Modify: `src/utils/voiceLanguages.ts`, `src/utils/voicePieces.ts`, `src/utils/voiceChunker.ts`, `src/utils/voiceAudio.ts`, `src/services/chunkedVoiceRecorder.ts`, `src/services/transliteration.ts`, `src/services/transliteration.test.ts`, `src/services/hindiCaseSynthesizer.ts`
- Update stale test names/comments.

- [x] Remove dead `heardNote`/`(?)` confidence UI tied to Whisper; replace Urdu-script warning with provider-neutral copy; fix "English letters" language copy.
- [x] Rename `whisperLanguage` type to `detectedLanguage`.
- [x] Run `npm test` and build.

### Task 4: Scripts, deploy config and docs

**Files:**
- Delete: `scripts/voice-english-check.mjs`; create `scripts/voice-openai-check.mjs`.
- Modify: `scripts/preflight.mjs`, `scripts/attack-check.mjs`, `deploy/cloudrun/deploy.sh`, `DEPLOY.md`, `README.md`, `STRUCTURE.md`, `securityaudit.md`, `memory.md`, `changes.md`.

- [x] Replace key checks/deploy secrets with `OPENAI_API_KEY`; remove old voice env settings.
- [x] Rewrite live-check script for OpenAI.
- [x] Update security audit, memory and changes (Step 222).

## Security: threats and mitigations
- **Assets:** consultation audio/transcripts, OpenAI API key.
- **Trust boundaries:** doctor browser → Cloud Run API → OpenAI API.
- **Threats & controls:** doctor-only auth, activation and rate limits unchanged; fixed provider URL/model; 25 MB cap and MIME allowlist before upload; API key read only from server env; responses/logs use fixed messages and status codes, never provider bodies or key; no audio persisted on server; adapter tests prove size/MIME rejection, missing-key 503, and no secret text in responses. Existing `auth-gate-check`/`secret-scan` checks cover the route gate/key hygiene.
- **Residual risks:** OpenAI becomes a third-party audio processor; owner must review its terms/retention before real patients and set billing limits (`O-48` update).
