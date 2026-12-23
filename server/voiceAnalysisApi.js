/**
 * Server routes for reviewed-transcript case analysis and remedy comparison:
 *   POST /api/ai-voice/analyze-case       transcript -> Gemini synthesis/observations -> verified rubrics
 *   POST /api/ai-voice/compare-remedies   verified grades for selected rubrics
 *
 * Clinic identity comes only from req.auth.clinicId. Gemini/provider details and patient text
 * are never logged or returned; fixed messages/codes only. Repertory failure is an honest
 * partial result for analysis and a 503 for direct comparison.
 */
import { sbRequest } from './supabaseAdmin.js';
import { geminiApiKey } from './geminiModels.js';
import {
  analyzeReviewedTurns,
  normalizeReviewedTurns,
  transcriptHash,
} from './voiceCaseAnalysis.js';
import { buildRubricSuggestions, compareRemedies } from './repertorySuggestions.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 64 * 1024;
const NOT_SET_UP_MESSAGE = 'The analysis service is not set up on the server.';
const RETRY_MESSAGE = 'The analysis service could not complete this case. Try again.';
const REPERTORY_UNAVAILABLE_MESSAGE = 'Rubric matching is unavailable.';

const isUuid = value => typeof value === 'string' && UUID_RE.test(value);

function emptyComparison() {
  return { selectedRubricIds: [], rows: [], totalSelected: 0 };
}

function unavailableSuggestions() {
  return { repertoryUnavailable: true, groups: [], unmatched: [], selectedRubricIds: [] };
}

async function readBody(req, sendJson, readJsonBody) {
  try {
    const body = await readJsonBody(req, MAX_BODY_BYTES);
    return { ok: true, body };
  } catch (err) {
    if (err?.code === 'PAYLOAD_TOO_LARGE' || err?.status === 413) {
      sendJson(413, { success: false, error: 'PAYLOAD_TOO_LARGE' });
    } else {
      sendJson(400, { success: false, error: 'BAD_REQUEST' });
    }
    return { ok: false };
  }
}

async function handleAnalyzeCase(req, res, sendJson, readJsonBody, database) {
  const started = Date.now();
  if (req.method !== 'POST') {
    sendJson(405, { success: false, error: 'METHOD_NOT_ALLOWED' });
    return true;
  }
  const parsed = await readBody(req, sendJson, readJsonBody);
  if (!parsed.ok) return true;
  const body = parsed.body;

  const transcriptIdRaw = typeof body?.transcriptId === 'string' ? body.transcriptId.trim() : '';
  if (!isUuid(transcriptIdRaw)) {
    sendJson(400, { success: false, error: 'BAD_TRANSCRIPT_ID' });
    return true;
  }
  const transcriptId = transcriptIdRaw.toLowerCase();
  const clinicId = String(req.auth?.clinicId || '').trim();
  if (!clinicId) {
    sendJson(403, { success: false, error: 'NO_CLINIC', message: 'This feature needs a clinic.' });
    return true;
  }
  const apiKey = geminiApiKey().trim();
  if (!apiKey || apiKey === 'OFFLINE') {
    sendJson(503, { success: false, notSetUp: true, error: NOT_SET_UP_MESSAGE });
    return true;
  }

  let lookup;
  try {
    lookup = await sbRequest(
      `/rest/v1/visit_voice_transcripts?id=eq.${transcriptId}&clinic_id=eq.${encodeURIComponent(clinicId)}&select=*`,
    );
  } catch {
    lookup = { ok: false };
  }
  if (!lookup?.ok) {
    sendJson(502, { success: false, error: 'LOOKUP_FAILED' });
    return true;
  }
  const rows = Array.isArray(lookup.json) ? lookup.json : [];
  const row = rows[0];
  if (!row || row.clinic_id !== clinicId) {
    sendJson(404, {
      success: false,
      error: 'TRANSCRIPT_NOT_FOUND',
      message: 'That transcript was not found.',
    });
    return true;
  }

  const turns = normalizeReviewedTurns(row.reviewed_turns);
  if (turns.length === 0) {
    sendJson(400, {
      success: false,
      error: 'NO_TRANSCRIPT',
      message: 'There are no reviewed transcript turns to analyse.',
    });
    return true;
  }
  const hash = transcriptHash(turns);

  let result;
  const geminiStarted = Date.now();
  try {
    result = await analyzeReviewedTurns(turns, { apiKey });
  } catch (err) {
    if (err?.code === 'NOT_SET_UP') {
      sendJson(503, { success: false, notSetUp: true, error: NOT_SET_UP_MESSAGE });
      return true;
    }
    console.error(`[AI Voice analysis] failed code=${err?.code || 'ERROR'} elapsed=${Date.now() - started}ms`);
    sendJson(502, { success: false, retry: true, error: RETRY_MESSAGE });
    return true;
  }
  const geminiMs = Date.now() - geminiStarted;

  const { caseSynthesis, observations, searchTerms, unclear } = result.analysis;
  const searchStarted = Date.now();
  let suggestionResult;
  try {
    suggestionResult = buildRubricSuggestions(database, observations, searchTerms, unclear);
  } catch {
    suggestionResult = unavailableSuggestions();
  }
  let repertoryUnavailable = Boolean(suggestionResult?.repertoryUnavailable);
  let groups = repertoryUnavailable ? [] : (Array.isArray(suggestionResult.groups) ? suggestionResult.groups : []);
  let unmatched = repertoryUnavailable ? [] : (Array.isArray(suggestionResult.unmatched) ? suggestionResult.unmatched : []);
  const selectedRubricIds = repertoryUnavailable || !Array.isArray(suggestionResult.selectedRubricIds)
    ? []
    : suggestionResult.selectedRubricIds;
  let remedyComparison = emptyComparison();

  if (!repertoryUnavailable && selectedRubricIds.length > 0) {
    try {
      remedyComparison = compareRemedies(database, selectedRubricIds);
    } catch {
      repertoryUnavailable = true;
      groups = [];
      unmatched = [];
      remedyComparison = emptyComparison();
    }
  }
  const searchMs = Date.now() - searchStarted;
  const totalMs = Date.now() - started;

  console.log(
    `[AI Voice analysis] completed observations=${observations.length} groups=${groups.length} unmatched=${unmatched.length} unavailable=${repertoryUnavailable} geminiMs=${geminiMs} searchMs=${searchMs} totalMs=${totalMs}`,
  );
  sendJson(200, {
    success: true,
    model: result.model,
    promptVersion: result.promptVersion,
    transcriptRevision: row.revision,
    transcriptHash: hash,
    analysis: { caseSynthesis, observations, unclear },
    rubricGroups: groups,
    unmatched,
    remedyComparison,
    ...(repertoryUnavailable ? { repertoryUnavailable: true } : {}),
  });
  return true;
}

async function handleCompareRemedies(req, res, sendJson, readJsonBody, database) {
  if (req.method !== 'POST') {
    sendJson(405, { success: false, error: 'METHOD_NOT_ALLOWED' });
    return true;
  }
  const parsed = await readBody(req, sendJson, readJsonBody);
  if (!parsed.ok) return true;
  const body = parsed.body;

  const clinicId = String(req.auth?.clinicId || '').trim();
  if (!clinicId) {
    sendJson(403, { success: false, error: 'NO_CLINIC', message: 'This feature needs a clinic.' });
    return true;
  }
  if (!Array.isArray(body?.rubricIds)) {
    sendJson(400, { success: false, error: 'INVALID_RUBRIC_IDS' });
    return true;
  }

  let comparison;
  try {
    comparison = compareRemedies(database, body.rubricIds);
  } catch (err) {
    if (err?.code === 'INVALID_RUBRIC_IDS') {
      sendJson(400, { success: false, error: 'INVALID_RUBRIC_IDS' });
      return true;
    }
    if (err?.code === 'REPERTORY_UNAVAILABLE') {
      sendJson(503, {
        success: false,
        error: 'REPERTORY_UNAVAILABLE',
        message: REPERTORY_UNAVAILABLE_MESSAGE,
      });
      return true;
    }
    throw err;
  }
  sendJson(200, { success: true, comparison });
  return true;
}

/**
 * Handles /api/ai-voice/analyze-case and /api/ai-voice/compare-remedies. Returns true when the
 * route was handled. Generic failures become 500 SERVER_ERROR with no provider details.
 */
export async function handleVoiceAnalysisApi(req, res, pathname, sendJson, readJsonBody, database) {
  const started = Date.now();
  try {
    if (pathname === '/api/ai-voice/analyze-case') {
      return await handleAnalyzeCase(req, res, sendJson, readJsonBody, database);
    }
    if (pathname === '/api/ai-voice/compare-remedies') {
      return await handleCompareRemedies(req, res, sendJson, readJsonBody, database);
    }
    sendJson(404, { success: false, error: 'NOT_FOUND' });
    return true;
  } catch (err) {
    console.error(`[AI Voice analysis] request failed code=${err?.code || err?.name || 'error'} elapsed=${Date.now() - started}ms`);
    if (!res.headersSent) sendJson(500, { success: false, error: 'SERVER_ERROR' });
    return true;
  }
}
