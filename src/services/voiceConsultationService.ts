/**
 * Voice consultation data layer: staged WAV uploads, AssemblyAI job routes, saved transcript
 * revisions and case-analysis/remedy-comparison calls. The browser stores directly in Supabase
 * (RLS decides access); secret work goes through the existing apiFetch proxy.
 */
import { apiFetch } from './apiClient';
import { supabase } from './supabaseClient';

export type VoiceTurnRole = 'doctor' | 'patient' | 'caregiver' | 'other' | 'unknown';

export interface VoiceTurn {
  id: string;
  speakerId: string;
  role: VoiceTurnRole;
  text: string;
  startMs?: number;
  endMs?: number;
  speakerConfidence?: number;
}

export interface VoiceTranscriptRecord {
  id: string;
  clinic_id: string;
  patient_id: string;
  visit_id: string;
  revision: number;
  language: string;
  original_turns: VoiceTurn[];
  reviewed_turns: VoiceTurn[];
  diarization_status: 'pending' | 'processing' | 'completed' | 'failed' | 'manual';
  diarization_error?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface VoiceObservation {
  id: string;
  category: string;
  about: string;
  status: string;
  text: string;
  quote: string;
  turnIds: string[];
}

export interface VoiceUnclearItem {
  text: string;
  reason?: string;
}

export interface VoiceAnalysisPayload {
  caseSynthesis: string;
  observations: VoiceObservation[];
  unclear: VoiceUnclearItem[];
  /** Full validated rubric/result snapshot so a saved analysis can be reopened after reload. */
  rubricGroups?: RubricGroup[];
  unmatched?: UnmatchedItem[];
  remedyComparison?: RemedyComparison;
  repertoryUnavailable?: boolean;
}

export interface RubricMatch {
  id: number;
  chapter: string;
  rubric_name: string;
  full_path: string;
  source: string;
  remedy_count: number;
  evidence?: string;
}

export interface RubricGroup {
  observationId: string;
  symptom: string;
  quote: string;
  role: string;
  turnIds: string[];
  uncertain: boolean;
  matches: RubricMatch[];
}

export interface UnmatchedItem {
  text: string;
  quote?: string;
  role?: string;
  reason: string;
}

export interface RemedyContribution {
  rubricId: number;
  fullPath: string;
  grade: number;
}

export interface RemedyCompareRow {
  remedyId: number;
  name: string;
  abbrev?: string;
  coverage: number;
  weightedScore: number;
  totalSelected: number;
  contributions: RemedyContribution[];
}

export interface RemedyComparison {
  selectedRubricIds: number[];
  rows: RemedyCompareRow[];
  totalSelected: number;
}

export interface VoiceAnalysisRecord {
  id: string;
  clinic_id: string;
  patient_id: string;
  visit_id: string;
  transcript_id: string;
  transcript_revision: number;
  transcript_hash: string;
  analysis: VoiceAnalysisPayload;
  selected_rubric_ids: number[];
  model: string;
  prompt_version: string;
  synthesis_applied_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface VoiceAnalysisResponse {
  model: string;
  promptVersion: string;
  transcriptRevision: number;
  transcriptHash: string;
  analysis: VoiceAnalysisPayload;
  rubricGroups: RubricGroup[];
  unmatched: UnmatchedItem[];
  remedyComparison: RemedyComparison;
  repertoryUnavailable?: boolean;
}

export type VoiceJobStatus =
  | {
      status: 'uploading' | 'queued' | 'processing' | 'completed' | 'failed';
      turns?: VoiceTurn[];
      originalTurns?: VoiceTurn[];
      language?: string;
      errorCode?: string;
    }
  | { status: 'error'; retry: boolean; message: string };

const VOICE_STAGING_BUCKET = 'voice-staging';
const VOICE_UPLOAD_CONCURRENCY = 4;

function requireSupabase() {
  if (!supabase) throw new Error('Voice storage is not available.');
  return supabase;
}

function errorText(data: unknown, fallback: string): string {
  if (data && typeof data === 'object') {
    const record = data as { message?: unknown; error?: unknown };
    if (typeof record.message === 'string' && record.message.trim()) return record.message.trim();
    if (typeof record.error === 'string' && record.error.trim()) return record.error.trim();
  }
  return fallback;
}

function cleanRubricIds(ids: number[]): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const id of Array.isArray(ids) ? ids : []) {
    if (typeof id !== 'number' || !Number.isFinite(id) || !Number.isInteger(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function isDuplicateUploadError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'object') {
    const entry = error as { statusCode?: unknown; status?: unknown; message?: unknown };
    if (String(entry.statusCode ?? '') === '409' || String(entry.status ?? '') === '409') return true;
    return /already exists|duplicate/i.test(String(entry.message ?? ''));
  }
  return /already exists|duplicate/i.test(String(error));
}

async function readJsonObject(resp: Response): Promise<unknown> {
  try {
    const data = await resp.json();
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

/** Uploads each recorded WAV piece once to the private staging bucket. Duplicate retries are treated as done. */
export async function uploadVoicePieces({
  clinicId,
  visitId,
  sessionId,
  pieces,
}: {
  clinicId: string;
  visitId: string;
  sessionId: string;
  pieces: { index: number; wav: Blob }[];
}): Promise<void> {
  const client = supabase;
  const clinic = String(clinicId ?? '').trim();
  const visit = String(visitId ?? '').trim();
  const session = String(sessionId ?? '').trim();
  if (!client || !clinic || !visit || !session) {
    throw new Error('Voice storage is not available.');
  }
  const bucket = client.storage.from(VOICE_STAGING_BUCKET);
  const ordered = (Array.isArray(pieces) ? pieces : []).slice().sort((a, b) => a.index - b.index);
  let nextIndex = 0;
  let failed = false;
  const uploadWorker = async () => {
    while (!failed) {
      const position = nextIndex;
      nextIndex += 1;
      if (position >= ordered.length) return;
      const piece = ordered[position];
      const path = `${clinic}/${visit}/${session}/${piece.index}.wav`;
      let uploadError: unknown = null;
      try {
        const { error } = await bucket.upload(path, piece.wav, {
          contentType: 'audio/wav',
          upsert: false,
        });
        uploadError = error;
      } catch (error) {
        uploadError = error;
      }
      if (!uploadError || isDuplicateUploadError(uploadError)) continue;
      failed = true;
      return;
    }
  };
  const workerCount = Math.min(VOICE_UPLOAD_CONCURRENCY, ordered.length);
  await Promise.all(Array.from({ length: workerCount }, () => uploadWorker()));
  if (failed) throw new Error('An audio piece could not be uploaded. Try again.');
}

/** Kicks off server-side WAV joining + AssemblyAI STT-3.7 diarization for the already uploaded pieces. */
export async function startAssemblyJob({
  visitId,
  sessionId,
  pieceCount,
  language,
}: {
  visitId: string;
  sessionId: string;
  pieceCount: number;
  language: string;
}): Promise<{ jobId: string; status: 'queued' | 'processing' }> {
  let resp: Response;
  try {
    resp = await apiFetch('/api/ai-voice/assembly/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitId, sessionId, pieceCount, language }),
    });
  } catch {
    throw new Error('The speech service could not be reached. Try again.');
  }
  const data = (await readJsonObject(resp)) as {
    success?: boolean;
    jobId?: unknown;
    status?: unknown;
  } | null;
  if (!resp.ok || !data || data.success === false) {
    throw new Error(errorText(data, 'The speech service could not start. Try again.'));
  }
  const jobId = typeof data.jobId === 'string' || typeof data.jobId === 'number'
    ? String(data.jobId).trim()
    : '';
  if (!jobId) throw new Error('The speech service could not start. Try again.');
  return { jobId, status: data.status === 'processing' ? 'processing' : 'queued' };
}

/** Polls job status. Network/HTTP failures come back as a plain error status with retry guidance. */
export async function getAssemblyJobStatus(jobId: string): Promise<VoiceJobStatus> {
  let resp: Response;
  try {
    resp = await apiFetch(`/api/ai-voice/assembly/status?jobId=${encodeURIComponent(String(jobId ?? '').trim())}`, {
      method: 'GET',
    });
  } catch {
    return { status: 'error', retry: true, message: 'The speech service could not be reached. Try again.' };
  }
  const data = (await readJsonObject(resp)) as {
    success?: boolean;
    status?: unknown;
    turns?: unknown;
    originalTurns?: unknown;
    language?: unknown;
    errorCode?: unknown;
    retry?: unknown;
    message?: unknown;
    error?: unknown;
  } | null;
  const retryable = (data?.retry === true) || resp.status === 408 || resp.status === 429 || resp.status >= 500;
  if (!resp.ok || !data || data.success === false) {
    const fallback = resp.status >= 500
      ? 'The speech service could not be reached. Try again.'
      : 'The speech status could not be checked.';
    return { status: 'error', retry: retryable, message: errorText(data, fallback) };
  }
  const status = typeof data.status === 'string' ? data.status : '';
  if (status === 'uploading' || status === 'queued' || status === 'processing') return { status };
  if (status === 'completed') {
    const turns = Array.isArray(data.turns) ? (data.turns as VoiceTurn[]) : [];
    const originalTurns = Array.isArray(data.originalTurns) ? (data.originalTurns as VoiceTurn[]) : null;
    return {
      status: 'completed',
      turns,
      ...(originalTurns && originalTurns.length === turns.length ? { originalTurns } : {}),
      ...(typeof data.language === 'string' ? { language: data.language } : {}),
    };
  }
  if (status === 'failed') {
    return {
      status: 'failed',
      ...(typeof data.errorCode === 'string' && data.errorCode ? { errorCode: data.errorCode } : {}),
    };
  }
  return { status: 'error', retry: true, message: 'The speech service sent an unexpected reply. Try again.' };
}

/** Loads the active saved transcript for a visit, or null when none exists yet. */
export async function loadVoiceTranscript(visitId: string): Promise<VoiceTranscriptRecord | null> {
  const client = requireSupabase();
  const visit = String(visitId ?? '').trim();
  if (!visit) return null;
  const { data, error } = await client
    .from('visit_voice_transcripts')
    .select('*')
    .eq('visit_id', visit)
    .maybeSingle();
  if (error) throw new Error('The saved voice transcript could not be loaded.');
  return (data as VoiceTranscriptRecord | null) ?? null;
}

/** Stores diarized turns as both original and reviewed copies for the visit (update-in-place if present). */
export async function saveDiarizedTranscript({
  clinicId,
  patientId,
  visitId,
  language,
  turns,
  originalTurns,
}: {
  clinicId: string;
  patientId: string;
  visitId: string;
  language: string;
  turns: VoiceTurn[];
  originalTurns?: VoiceTurn[];
}): Promise<VoiceTranscriptRecord> {
  const client = requireSupabase();
  const storedTurns = Array.isArray(turns) ? turns : [];
  const storedOriginalTurns = Array.isArray(originalTurns) && originalTurns.length === storedTurns.length
    ? originalTurns
    : storedTurns;
  const existing = await loadVoiceTranscript(visitId);
  if (existing) {
    const { data, error } = await client
      .from('visit_voice_transcripts')
      .update({
        original_turns: storedOriginalTurns,
        reviewed_turns: storedTurns,
        language,
        diarization_status: 'completed',
      })
      .eq('id', existing.id)
      .select('*')
      .single();
    if (error || !data) throw new Error('The transcript could not be saved. Try again.');
    return data as VoiceTranscriptRecord;
  }
  const { data, error } = await client
    .from('visit_voice_transcripts')
    .insert({
      clinic_id: clinicId,
      patient_id: patientId,
      visit_id: visitId,
      language,
      original_turns: storedOriginalTurns,
      reviewed_turns: storedTurns,
      diarization_status: 'completed',
    })
    .select('*')
    .single();
  if (error || !data) throw new Error('The transcript could not be saved. Try again.');
  return data as VoiceTranscriptRecord;
}

/** Saves doctor-reviewed turns; the database trigger bumps the transcript revision. */
export async function saveReviewedTurns(transcriptId: string, turns: VoiceTurn[]): Promise<VoiceTranscriptRecord> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('visit_voice_transcripts')
    .update({ reviewed_turns: Array.isArray(turns) ? turns : [] })
    .eq('id', transcriptId)
    .select('*')
    .single();
  if (error || !data) throw new Error('The reviewed transcript could not be saved. Try again.');
  return data as VoiceTranscriptRecord;
}

/** Newest saved analysis for this transcript, or null when none exists yet. */
export async function loadLatestVoiceAnalysis(transcriptId: string): Promise<VoiceAnalysisRecord | null> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('visit_voice_analyses')
    .select('*')
    .eq('transcript_id', transcriptId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error('The saved case analysis could not be loaded.');
  return (data as VoiceAnalysisRecord | null) ?? null;
}

/** Inserts an immutable analysis row, then stores the selected rubric ids through the granted update column. */
export async function saveVoiceAnalysis({
  clinicId,
  patientId,
  visitId,
  transcriptId,
  transcriptRevision,
  transcriptHash,
  model,
  promptVersion,
  analysis,
  selectedRubricIds,
}: {
  clinicId: string;
  patientId: string;
  visitId: string;
  transcriptId: string;
  transcriptRevision: number;
  transcriptHash: string;
  model: string;
  promptVersion: string;
  analysis: VoiceAnalysisPayload;
  selectedRubricIds: number[];
}): Promise<VoiceAnalysisRecord> {
  const client = requireSupabase();
  const ids = cleanRubricIds(selectedRubricIds);
  // `analysis` is stored whole in the JSONB column, including optional rubricGroups/
  // unmatched/remedyComparison/repertoryUnavailable snapshots for later reload.
  const { data, error } = await client
    .from('visit_voice_analyses')
    .insert({
      clinic_id: clinicId,
      patient_id: patientId,
      visit_id: visitId,
      transcript_id: transcriptId,
      transcript_revision: transcriptRevision,
      transcript_hash: transcriptHash,
      analysis,
      model,
      prompt_version: promptVersion,
    })
    .select('*')
    .single();
  if (error || !data) throw new Error('The case analysis could not be saved. Try again.');
  const row = data as VoiceAnalysisRecord;
  if (ids.length === 0) return row;
  await updateAnalysisSelectedRubrics(row.id, ids);
  return { ...row, selected_rubric_ids: ids };
}

export async function updateAnalysisSelectedRubrics(analysisId: string, ids: number[]): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('visit_voice_analyses')
    .update({ selected_rubric_ids: cleanRubricIds(ids) })
    .eq('id', analysisId);
  if (error) throw new Error('The selected rubrics could not be saved.');
}

export async function markSynthesisApplied(analysisId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('visit_voice_analyses')
    .update({ synthesis_applied_at: new Date().toISOString() })
    .eq('id', analysisId);
  if (error) throw new Error('The case synthesis could not be marked as filled.');
}

export async function analyzeVoiceTranscript(transcriptId: string): Promise<VoiceAnalysisResponse> {
  let resp: Response;
  try {
    resp = await apiFetch('/api/ai-voice/analyze-case', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcriptId }),
    });
  } catch {
    throw new Error('Case analysis failed.');
  }
  const data = await readJsonObject(resp);
  if (!resp.ok || !data || (data as { success?: boolean }).success === false) {
    throw new Error(errorText(data, 'Case analysis failed.'));
  }
  return data as VoiceAnalysisResponse;
}

export async function compareVoiceRemedies(rubricIds: number[]): Promise<RemedyComparison> {
  let resp: Response;
  try {
    resp = await apiFetch('/api/ai-voice/compare-remedies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rubricIds }),
    });
  } catch {
    throw new Error('Remedy comparison failed.');
  }
  const data = (await readJsonObject(resp)) as {
    success?: boolean;
    comparison?: RemedyComparison;
  } | null;
  if (!resp.ok || !data || data.success === false) {
    throw new Error(errorText(data, 'Remedy comparison failed.'));
  }
  return data.comparison as RemedyComparison;
}
