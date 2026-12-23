# Transcript-based Case Analysis Design

**Date:** 2026-12-24  
**Status:** Approved in conversation; implementation chunk 1

## Intent

Add speaker-wise consultation transcripts, doctor review, a short factual Case Synthesis, verified rubric suggestions and database-based remedy comparison in HomeoOS — without auto-writing any other clinical field.

## Locked decisions

- New workflow uses **AssemblyAI Pre-recorded STT-3.7 + speaker diarization** only. No GPT calls, no dual-provider alignment/fallback in the new flow.
- Existing GPT code/data stay untouched in the repo; if AssemblyAI quality is rejected, roll back to the current stage.
- Only the existing Case Synthesis field (`caseHistory.summaryOfTheCase`, labelled “Case Synthesis & Miasmatic Totality”) is automatically filled, and only when empty. Non-empty text gets an explicit Replace Case Synthesis action.
- Speaker identity is separate from role. Roles start unknown; the doctor assigns Doctor / Patient / Caregiver / Other / Unknown. No guessing from speech content.
- Structured original/reviewed turns and analyses live in new clinic-scoped tables, separate from manual clinical JSON.
- AssemblyAI gets only the consultation audio and random identifiers; API key stays server-side.
- No new npm dependency. Use Node 22 `fetch`.

## Chunk 1 architecture (speech + storage)

1. Browser keeps recording the same 18–28 s WAV pieces, then uploads each piece to private Supabase Storage bucket `voice-staging` at `<clinic_id>/<visit_id>/<session_id>/<index>.wav` (insert only, clinical roles).
2. `POST /api/ai-voice/assembly/start` verifies the signed-in owner/doctor's clinic and visit, downloads the pieces, joins them into one WAV, uploads it to AssemblyAI Pre-recorded STT and creates a job (`speech_models: ["assemblyai-stt-3-7"]`, `speaker_labels: true`, `speaker_options.include_speaker_confidence: true`, language hints/detection). Returns a server job id.
3. `GET /api/ai-voice/assembly/status?jobId=...` polls AssemblyAI through the server, maps completed utterances to ordered turns (`speakerId`, `role: "unknown"`, `text`, optional `startMs`/`endMs`/`speakerConfidence`), stores the result in the server-only job row and deletes staging audio + provider transcript best-effort.
4. Browser saves the returned turns into `visit_voice_transcripts` (original + reviewed copies). Doctor edits later increment revision via trigger.

## Tables and storage

- `visit_voice_transcripts`: one active row per visit; `clinic_id`, `patient_id`, `visit_id`, `revision`, `language`, `original_turns`, `reviewed_turns`, `diarization_status`, `diarization_error`; unique `visit_id`; RLS clinical only; no browser delete; revision trigger on turn/language changes.
- `visit_voice_analyses`: tied to `transcript_id`, `transcript_revision`, `transcript_hash`; immutable `analysis` JSON plus mutable `selected_rubric_ids`/`synthesis_applied_at`; RLS clinical only; no browser delete.
- `voice_diarization_jobs`: server-only (RLS on, no browser rights); tracks job/provider id/status/result/expiry.
- Bucket `voice-staging`: private, WAV only, 2 MB per object; path policy requires `is_clinical(clinic_id)` and a visit in that clinic.

## Failure and security rules

- Provider error bodies/keys never return to the browser or logs; fixed error codes only.
- Missing key → 503 notSetUp; receptionist → 403 via existing auth gate; foreign/missing visit → not found.
- Missing/corrupt pieces → clean 4xx; temp objects and provider transcripts cleaned on terminal jobs.
- If diarization fails, browser keeps recorded pieces/transcript for retry/manual labels (frontend chunk).
- All new server routes go through existing auth gate, activation, suspension, rate limits.

## Later chunks (not in chunk 1)

- Frontend transcript review/revisions and role assignment.
- Case analysis backend with quoted turn references, negation/family/caregiver distinctions.
- Repertory search over all DB sources with verified IDs and deduping; remedy comparison from verified grades.
- Five-tab results UI; synthesis auto-fill/replace; failure handling; end-to-end validation.

## Validation

- Fake-provider unit/route tests, WAV join tests, RLS/migration checks on PGlite where available, existing unit/voice checks, production build, secret scan, diff check.
- Real AssemblyAI call/audio accuracy is **not** verified until the owner adds `ASSEMBLYAI_API_KEY` and a de-identified test clip is run.

## Non-goals for chunk 1

No UI edits, no GPT route changes, no automatic clinical-field writes, no prescribing/potency/fee/follow-up changes, no live deployment.
