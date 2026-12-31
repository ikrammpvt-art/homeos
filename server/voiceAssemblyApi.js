/**
 * Server routes for the AssemblyAI consultation assembly pipeline:
 *   POST /api/ai-voice/assembly/start   join uploaded WAV pieces -> one STT-3.7 diarization job
 *   GET  /api/ai-voice/assembly/status  poll provider, cache completed turns, clean temp audio
 * Keys and provider details stay on the server; fixed codes/messages go to the browser.
 */
import crypto from 'node:crypto';
import { sbRequest, sbStorageDownload, sbStorageDelete } from './supabaseAdmin.js';
import {
  ASSEMBLY_MODEL,
  assemblyServicesSet,
  startAssemblyJob,
  fetchAssemblyJob,
  deleteAssemblyJob,
  combineWavPieces,
  turnsFromAssemblyResult,
} from './assemblySpeech.js';
import { romanizeTurns } from './transliterateTranscript.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 16 * 1024;
const STAGING_BUCKET = 'voice-staging';
const MAX_RESULT_BYTES = 4 * 1024 * 1024;
const NOT_SET_UP_MESSAGE = 'The speech service is not set up on the server.';
const START_RETRY_AFTER_SECONDS = 20;
const DOWNLOAD_CONCURRENCY = 6;
const OPEN_JOB_FILTER = '&status=in.(uploading,queued,processing)';
// One status poll per job at a time in this server process. DB writes are also guarded by status
// so a late failure can never overwrite a completed job from another process.
const activeStatusJobs = new Set();

const isUuid = value => typeof value === 'string' && UUID_RE.test(value);

function piecePaths({ clinicId, visitId, sessionId, pieceCount }) {
  const paths = [];
  for (let i = 0; i < pieceCount; i++) paths.push(`${clinicId}/${visitId}/${sessionId}/${i}.wav`);
  return paths;
}

function jobStagingPaths(job) {
  const clinicId = String(job?.clinic_id || '').trim();
  const visitId = String(job?.visit_id || '').trim();
  const sessionId = String(job?.session_id || '').trim();
  const pieceCount = Number(job?.piece_count);
  if (!isUuid(clinicId) || !isUuid(visitId) || !isUuid(sessionId)) return [];
  if (!Number.isInteger(pieceCount) || pieceCount < 1 || pieceCount > 500) return [];
  return piecePaths({ clinicId, visitId, sessionId, pieceCount });
}

async function deleteStagingPaths(paths) {
  try {
    if (Array.isArray(paths) && paths.length) await sbStorageDelete(STAGING_BUCKET, paths);
  } catch {
    // Cleanup is best effort; delete failures never change the response.
  }
}

/** Best-effort delete of the staging pieces belonging to a job row. */
export async function cleanupStaging(job) {
  try {
    await deleteStagingPaths(jobStagingPaths(job));
  } catch {
    // Cleanup is best effort.
  }
}

async function patchJob(jobId, fields, { onlyOpen = false } = {}) {
  try {
    const r = await sbRequest(
      `/rest/v1/voice_diarization_jobs?id=eq.${encodeURIComponent(jobId)}${onlyOpen ? OPEN_JOB_FILTER : ''}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: fields,
      },
    );
    return !!r?.ok;
  } catch {
    return false;
  }
}

async function markJobFailed(jobId, errorCode) {
  return patchJob(jobId, {
    status: 'failed',
    error_code: String(errorCode || 'PROVIDER_ERROR').slice(0, 80),
  }, { onlyOpen: true });
}

// Keeps the native-script text on the temporary job row so the saved transcript can hold both versions.
function storeTurnsWithOriginals(nativeTurns, convertedTurns) {
  if (!Array.isArray(convertedTurns) || convertedTurns.length !== nativeTurns.length) return nativeTurns;
  return convertedTurns.map((turn, index) => {
    const source = nativeTurns[index];
    if (source && source.text !== turn.text) return { ...turn, originalText: source.text };
    return turn;
  });
}

// Public response fields: `turns` is the English-letter version, `originalTurns` is included only when it differs.
function completedTurnsPayload(storedTurns) {
  const list = Array.isArray(storedTurns) ? storedTurns : [];
  const turns = [];
  const originalTurns = [];
  let hasOriginal = false;
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const { originalText, ...turn } = entry;
    if (typeof originalText === 'string' && originalText !== turn.text) {
      turns.push(turn);
      originalTurns.push({ ...turn, text: originalText });
      hasOriginal = true;
    } else {
      turns.push(turn);
      originalTurns.push(turn);
    }
  }
  return hasOriginal ? { turns, originalTurns } : { turns };
}

function startFailure(err) {
  const providerStatus = Number(err?.status);
  if (err?.code === 'NOT_SET_UP' || err?.keyRefused) {
    return {
      status: 503,
      code: 'NOT_SET_UP',
      body: { success: false, notSetUp: true, error: NOT_SET_UP_MESSAGE },
    };
  }
  if (providerStatus === 429) {
    return {
      status: 429,
      code: 'BUSY',
      retryAfter: START_RETRY_AFTER_SECONDS,
      body: {
        success: false,
        busy: true,
        retry: true,
        error: 'The speech service is busy. Try again in a moment.',
      },
    };
  }
  if (
    err?.code === 'TIMEOUT' ||
    err?.code === 'REQUEST_FAILED' ||
    (Number.isFinite(providerStatus) && (providerStatus >= 500 || providerStatus === 408))
  ) {
    return {
      status: 502,
      code: 'PROVIDER_ERROR',
      body: { success: false, retry: true, error: 'The speech service did not answer. Try again.' },
    };
  }
  if (Number.isFinite(providerStatus) && providerStatus >= 400 && providerStatus < 500) {
    return {
      status: 422,
      code: 'REJECTED',
      body: { success: false, rejected: true, error: 'The speech service could not read this recording.' },
    };
  }
  return {
    status: 502,
    code: 'PROVIDER_ERROR',
    body: { success: false, retry: true, error: 'The speech service did not answer. Try again.' },
  };
}

async function handleStart(req, res, sendJson, readJsonBody) {
  const started = Date.now();
  let body;
  try {
    body = await readJsonBody(req, MAX_BODY_BYTES);
  } catch (err) {
    if (err?.code === 'PAYLOAD_TOO_LARGE' || err?.status === 413) {
      sendJson(413, { success: false, error: 'PAYLOAD_TOO_LARGE' });
    } else {
      sendJson(400, { success: false, error: 'BAD_REQUEST' });
    }
    return true;
  }

  const visitIdRaw = typeof body?.visitId === 'string' ? body.visitId.trim() : '';
  const sessionIdRaw = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
  const pieceCount = body?.pieceCount;
  const languageInput = body?.language === undefined ? '' : body.language;
  if (
    !isUuid(visitIdRaw) ||
    !isUuid(sessionIdRaw) ||
    !Number.isInteger(pieceCount) ||
    pieceCount < 1 ||
    pieceCount > 500 ||
    typeof languageInput !== 'string'
  ) {
    sendJson(400, { success: false, error: 'BAD_REQUEST' });
    return true;
  }
  const language = languageInput.trim();
  if (language.length > 12) {
    sendJson(400, { success: false, error: 'BAD_REQUEST' });
    return true;
  }
  const visitId = visitIdRaw.toLowerCase();
  const sessionId = sessionIdRaw.toLowerCase();

  const clinicId = String(req.auth?.clinicId || '').trim();
  if (!clinicId) {
    sendJson(403, { success: false, error: 'NO_CLINIC', message: 'This feature needs a clinic.' });
    return true;
  }
  if (!assemblyServicesSet().assemblyai) {
    sendJson(503, { success: false, notSetUp: true, error: NOT_SET_UP_MESSAGE });
    return true;
  }

  let visitRes;
  try {
    visitRes = await sbRequest(
      `/rest/v1/visits?id=eq.${visitId}&clinic_id=eq.${encodeURIComponent(clinicId)}&select=id,clinic_id,patient_id`,
    );
  } catch {
    visitRes = { ok: false };
  }
  if (!visitRes?.ok) {
    sendJson(502, { success: false, error: 'LOOKUP_FAILED' });
    return true;
  }
  const visits = Array.isArray(visitRes.json) ? visitRes.json : [];
  const visit = visits[0];
  if (!visit || visit.clinic_id !== clinicId) {
    sendJson(404, { success: false, error: 'VISIT_NOT_FOUND', message: 'That visit was not found.' });
    return true;
  }

  const paths = piecePaths({ clinicId, visitId, sessionId, pieceCount });
  const buffers = new Array(paths.length);
  let nextDownload = 0;
  let missingPiece = false;
  const downloadWorker = async () => {
    while (!missingPiece) {
      const index = nextDownload;
      nextDownload += 1;
      if (index >= paths.length) return;
      let piece;
      try {
        piece = await sbStorageDownload(STAGING_BUCKET, paths[index]);
      } catch {
        piece = { ok: false, status: 0, buffer: null };
      }
      if (!piece?.ok || !Buffer.isBuffer(piece.buffer)) {
        missingPiece = true;
        return;
      }
      buffers[index] = piece.buffer;
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, paths.length) }, () => downloadWorker()),
  );
  const downloadMs = Date.now() - started;
  if (missingPiece) {
    // Leave every piece untouched so the browser can upload missing pieces and retry.
    sendJson(409, {
      success: false,
      error: 'AUDIO_PIECES_MISSING',
      message: 'Some recorded audio pieces are missing. Upload them again and retry.',
    });
    return true;
  }

  let wavBuffer;
  const joinStarted = Date.now();
  try {
    wavBuffer = combineWavPieces(buffers);
  } catch (err) {
    if (err?.code === 'BAD_WAV' || err?.code === 'WAV_MISMATCH') {
      await deleteStagingPaths(paths);
      sendJson(422, {
        success: false,
        error: 'BAD_AUDIO',
        message: 'The recorded audio could not be read. Record it again.',
      });
      return true;
    }
    throw err;
  }
  const joinMs = Date.now() - joinStarted;

  const jobId = crypto.randomUUID();
  let inserted;
  try {
    inserted = await sbRequest('/rest/v1/voice_diarization_jobs', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: {
        id: jobId,
        clinic_id: clinicId,
        patient_id: visit.patient_id,
        visit_id: visitId,
        created_by: req.auth.userId,
        session_id: sessionId,
        piece_count: pieceCount,
        language,
        status: 'uploading',
      },
    });
  } catch {
    inserted = { ok: false };
  }
  if (!inserted?.ok) {
    await deleteStagingPaths(paths);
    sendJson(502, { success: false, error: 'SAVE_FAILED' });
    return true;
  }

  const providerStarted = Date.now();
  let providerResult;
  try {
    providerResult = await startAssemblyJob(wavBuffer, { language });
  } catch (err) {
    const failure = startFailure(err);
    await patchJob(jobId, { status: 'failed', error_code: failure.code });
    await deleteStagingPaths(paths);
    console.error(`[AI Voice assembly] start failed code=${failure.code} elapsed=${Date.now() - started}ms`);
    if (failure.retryAfter) res.setHeader('Retry-After', String(failure.retryAfter));
    sendJson(failure.status, failure.body);
    return true;
  }
  const providerMs = Date.now() - providerStarted;

  const providerJobId = typeof providerResult?.providerJobId === 'string' ? providerResult.providerJobId : '';
  if (!providerJobId) {
    await patchJob(jobId, { status: 'failed', error_code: 'PROVIDER_ERROR' });
    await deleteStagingPaths(paths);
    sendJson(502, { success: false, retry: true, error: 'The speech service did not answer. Try again.' });
    return true;
  }
  const status = providerResult?.status === 'processing' ? 'processing' : 'queued';
  const saved = await patchJob(jobId, { provider_job_id: providerJobId, status });
  if (!saved) {
    await markJobFailed(jobId, 'SAVE_FAILED');
    await deleteStagingPaths(paths);
    await deleteAssemblyJob(providerJobId);
    sendJson(502, { success: false, error: 'SAVE_FAILED' });
    return true;
  }
  const totalMs = Date.now() - started;
  console.log(
    `[AI Voice assembly] started status=${status} pieces=${pieceCount} downloadMs=${downloadMs} joinMs=${joinMs} providerMs=${providerMs} totalMs=${totalMs}`,
  );
  sendJson(202, { success: true, jobId, status });
  return true;
}

async function handleStatus(req, res, sendJson) {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    sendJson(400, { success: false, error: 'BAD_JOB_ID' });
    return true;
  }
  const jobIdRaw = String(url.searchParams.get('jobId') || '').trim();
  if (!isUuid(jobIdRaw)) {
    sendJson(400, { success: false, error: 'BAD_JOB_ID' });
    return true;
  }
  const jobId = jobIdRaw.toLowerCase();
  const clinicId = String(req.auth?.clinicId || '').trim();
  if (!clinicId) {
    sendJson(403, { success: false, error: 'NO_CLINIC', message: 'This feature needs a clinic.' });
    return true;
  }

  let rowRes;
  try {
    rowRes = await sbRequest(
      `/rest/v1/voice_diarization_jobs?id=eq.${jobId}&clinic_id=eq.${encodeURIComponent(clinicId)}&select=*`,
    );
  } catch {
    rowRes = { ok: false };
  }
  if (!rowRes?.ok) {
    sendJson(502, { success: false, error: 'LOOKUP_FAILED' });
    return true;
  }
  const rows = Array.isArray(rowRes.json) ? rowRes.json : [];
  const job = rows[0];
  if (!job || job.clinic_id !== clinicId) {
    sendJson(404, { success: false, error: 'JOB_NOT_FOUND', message: 'That processing job was not found.' });
    return true;
  }
  const rowId = job.id || jobId;
  const currentStatus = String(job.status || '').trim();

  if (currentStatus === 'uploading') {
    sendJson(200, { success: true, status: 'uploading' });
    return true;
  }
  if (currentStatus === 'completed') {
    sendJson(200, {
      success: true,
      status: 'completed',
      ...completedTurnsPayload(job.result_turns),
      language: job.result_language || job.language || '',
      model: ASSEMBLY_MODEL,
    });
    return true;
  }
  if (currentStatus === 'failed') {
    sendJson(200, {
      success: true,
      status: 'failed',
      errorCode: job.error_code || 'PROVIDER_ERROR',
    });
    return true;
  }
  if (currentStatus !== 'queued' && currentStatus !== 'processing') {
    sendJson(200, { success: true, status: 'failed', errorCode: 'PROVIDER_ERROR' });
    return true;
  }

  const lockKey = `${clinicId}:${rowId}`;
  if (activeStatusJobs.has(lockKey)) {
    sendJson(200, { success: true, status: 'processing' });
    return true;
  }
  activeStatusJobs.add(lockKey);
  try {
    return await pollPendingJob({ job, rowId, currentStatus, sendJson });
  } finally {
    activeStatusJobs.delete(lockKey);
  }
}

async function pollPendingJob({ job, rowId, currentStatus, sendJson }) {
  const providerJobId = typeof job.provider_job_id === 'string' ? job.provider_job_id.trim() : '';
  if (!providerJobId) {
    await markJobFailed(rowId, 'PROVIDER_ERROR');
    await cleanupStaging(job);
    sendJson(200, { success: true, status: 'failed', errorCode: 'PROVIDER_ERROR' });
    return true;
  }

  let result;
  try {
    result = await fetchAssemblyJob(providerJobId);
  } catch (err) {
    const providerStatus = Number(err?.status);
    if (err?.code === 'NOT_SET_UP' || err?.keyRefused) {
      await markJobFailed(rowId, 'NOT_SET_UP');
      await cleanupStaging(job);
      sendJson(200, { success: true, status: 'failed', errorCode: 'NOT_SET_UP' });
      return true;
    }
    const retryable =
      err?.code === 'REQUEST_FAILED' ||
      err?.code === 'TIMEOUT' ||
      !Number.isFinite(providerStatus) ||
      providerStatus >= 500 ||
      providerStatus === 408 ||
      providerStatus === 429;
    if (retryable) {
      // Leave the job untouched so the next poll can try again.
      sendJson(502, {
        success: false,
        retry: true,
        error: 'The speech service could not be reached. Try again.',
      });
      return true;
    }
    // Other provider 4xx: terminal provider failure with a fixed code.
    await markJobFailed(rowId, 'PROVIDER_ERROR');
    await cleanupStaging(job);
    await deleteAssemblyJob(providerJobId);
    sendJson(200, { success: true, status: 'failed', errorCode: 'PROVIDER_ERROR' });
    return true;
  }

  const providerStatus = String(result?.status || '').trim().toLowerCase();
  if (providerStatus === 'error') {
    await markJobFailed(rowId, 'PROVIDER_ERROR');
    await cleanupStaging(job);
    await deleteAssemblyJob(providerJobId);
    sendJson(200, { success: true, status: 'failed', errorCode: 'PROVIDER_ERROR' });
    return true;
  }

  if (providerStatus === 'completed') {
    const turns = turnsFromAssemblyResult(result);
    if (!Array.isArray(turns) || turns.length === 0) {
      await markJobFailed(rowId, 'NO_SPEECH');
      await cleanupStaging(job);
      await deleteAssemblyJob(providerJobId);
      sendJson(200, { success: true, status: 'failed', errorCode: 'NO_SPEECH' });
      return true;
    }
    const romanizeStarted = Date.now();
    let convertedTurns = turns;
    try {
      const romanized = await romanizeTurns(turns);
      if (romanized && Array.isArray(romanized.turns)) convertedTurns = romanized.turns;
      if (romanized?.converted > 0 || romanized?.reason) {
        const reasonPart = romanized?.reason ? ` reason=${romanized.reason}` : '';
        console.log(
          `[AI Voice romanize] converted=${romanized.converted}/${turns.length}${reasonPart} ms=${Date.now() - romanizeStarted}`,
        );
      }
    } catch {
      convertedTurns = turns;
    }
    let storedTurns = storeTurnsWithOriginals(turns, convertedTurns);
    if (Buffer.byteLength(JSON.stringify(storedTurns), 'utf8') > MAX_RESULT_BYTES) {
      const hasOriginals = storedTurns.some(turn => turn && typeof turn.originalText === 'string');
      if (hasOriginals) storedTurns = turns;
    }
    const resultLanguage = String(result.language_code || result.language || job.language || '').slice(0, 32);
    const bytes = Buffer.byteLength(JSON.stringify(storedTurns), 'utf8');
    if (bytes > MAX_RESULT_BYTES) {
      await markJobFailed(rowId, 'RESULT_TOO_LARGE');
      await cleanupStaging(job);
      await deleteAssemblyJob(providerJobId);
      sendJson(200, { success: true, status: 'failed', errorCode: 'RESULT_TOO_LARGE' });
      return true;
    }
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const saved = await patchJob(rowId, {
      status: 'completed',
      result_turns: storedTurns,
      result_language: resultLanguage,
      error_code: null,
      expires_at: expiresAt,
    }, { onlyOpen: true });
    if (!saved) {
      // Keep provider/staging audio until the result is safely stored; next poll can retry.
      sendJson(502, { success: false, retry: true, error: 'The result could not be saved. Try again.' });
      return true;
    }
    await cleanupStaging(job);
    await deleteAssemblyJob(providerJobId);
    const createdAtMs = job.created_at !== undefined && job.created_at !== null
      ? new Date(job.created_at).getTime()
      : NaN;
    const totalPart = Number.isFinite(createdAtMs) ? ` totalMs=${Date.now() - createdAtMs}` : '';
    console.log(`[AI Voice assembly] completed turns=${turns.length}${totalPart}`);
    sendJson(200, {
      success: true,
      status: 'completed',
      ...completedTurnsPayload(storedTurns),
      language: resultLanguage,
      model: ASSEMBLY_MODEL,
    });
    return true;
  }

  // queued, processing, or any unknown provider status -> processing.
  const nextStatus = providerStatus === 'queued' ? 'queued' : 'processing';
  if (currentStatus !== nextStatus) await patchJob(rowId, { status: nextStatus });
  sendJson(200, { success: true, status: nextStatus });
  return true;
}

/**
 * Handles /api/ai-voice/assembly/* routes. Returns true when the route was handled. Never lets a
 * provider/body error escape unsanitised.
 */
export async function handleVoiceAssemblyApi(req, res, pathname, sendJson, readJsonBody) {
  if (pathname === '/api/ai-voice/assembly/start') {
    if (req.method !== 'POST') {
      sendJson(405, { success: false, error: 'METHOD_NOT_ALLOWED' });
      return true;
    }
    return handleStart(req, res, sendJson, readJsonBody);
  }
  if (pathname === '/api/ai-voice/assembly/status') {
    if (req.method !== 'GET') {
      sendJson(405, { success: false, error: 'METHOD_NOT_ALLOWED' });
      return true;
    }
    return handleStatus(req, res, sendJson);
  }
  sendJson(404, { success: false, error: 'NOT_FOUND' });
  return true;
}
