/**
 * Speech to text with AssemblyAI pre-recorded STT-3.7 + speaker diarization.
 * - Keeps ASSEMBLYAI_API_KEY on the server and never logs or returns provider error bodies or keys.
 * - Uploads one joined WAV, submits a fixed STT-3.7 job with diarization and maps completed
 *   utterances/words to ordered, unknown-role turns (speaker labels mapped to stable ids).
 * - Missing key fails with code NOT_SET_UP before any network request. Provider errors carry a plain
 *   message, HTTP status, keyRefused for 401/403 and timedOut for timeouts.
 */
import { optionalEnv } from './env.js';

export const ASSEMBLY_MODEL = 'assemblyai-stt-3-7';
export const DEFAULT_ASSEMBLY_BASE_URL = 'https://api.assemblyai.com';

const KEY_NAME = 'ASSEMBLYAI_API_KEY';
const BASE_URL_NAME = 'ASSEMBLYAI_BASE_URL';
const UPLOAD_TIMEOUT_MS = 180000;
const REQUEST_TIMEOUT_MS = 60000;

const apiKey = () => optionalEnv(KEY_NAME).trim();

/** Whether AssemblyAI has a key: { assemblyai } as yes/no, never the key. */
export function assemblyServicesSet() {
  return { assemblyai: !!apiKey() };
}

/** Configured AssemblyAI base URL (no trailing slash), defaulting to the public API host. */
export function assemblyBaseUrl() {
  const configured = optionalEnv(BASE_URL_NAME).trim();
  return (configured || DEFAULT_ASSEMBLY_BASE_URL).replace(/\/+$/, '');
}

/**
 * UI language choice -> AssemblyAI request fields. Send either `language_codes` or `language_detection`,
 * never `language_code` and never both fields. `en-IN` is the app's Hindi + English mixed option.
 */
export function assemblyLanguageFields(language) {
  const normalized = String(language || '').trim().toLowerCase();
  if (normalized === 'en-in' || normalized === 'hi-in' || normalized === 'hi') {
    return { language_codes: ['hi', 'en'] };
  }
  if (normalized === 'mr-in' || normalized === 'mr') {
    return { language_codes: ['mr', 'en'] };
  }
  if (normalized === 'ur-in' || normalized === 'ur') {
    return { language_codes: ['ur', 'en'] };
  }
  if (normalized === 'en') {
    return { language_codes: ['en'] };
  }
  return { language_detection: true };
}
export const assemblyRequestFields = assemblyLanguageFields;

function wavError(message, code) {
  return Object.assign(new Error(message), { code });
}

function parseWavPiece(piece, index) {
  if (!(piece instanceof Uint8Array) || piece.length < 12) {
    throw wavError(`Audio piece ${index + 1} is not a valid WAV file`, 'BAD_WAV');
  }
  const buffer = Buffer.isBuffer(piece)
    ? piece
    : Buffer.from(piece.buffer, piece.byteOffset, piece.byteLength);
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw wavError(`Audio piece ${index + 1} is not a valid WAV file`, 'BAD_WAV');
  }

  let format = null;
  let data = null;
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkSize;
    if (chunkEnd > buffer.length) {
      throw wavError(`Audio piece ${index + 1} has an incomplete WAV chunk`, 'BAD_WAV');
    }
    if (chunkId === 'fmt ' && !format) {
      if (chunkSize < 16) {
        throw wavError(`Audio piece ${index + 1} has an invalid WAV format chunk`, 'BAD_WAV');
      }
      const audioFormat = buffer.readUInt16LE(chunkStart);
      const channels = buffer.readUInt16LE(chunkStart + 2);
      const sampleRate = buffer.readUInt32LE(chunkStart + 4);
      const bitsPerSample = buffer.readUInt16LE(chunkStart + 14);
      if (audioFormat !== 1 || channels < 1 || sampleRate < 1 || bitsPerSample < 1 || bitsPerSample % 8 !== 0) {
        throw wavError(`Audio piece ${index + 1} is not supported PCM WAV audio`, 'BAD_WAV');
      }
      format = { channels, sampleRate, bitsPerSample };
    } else if (chunkId === 'data' && !data) {
      data = buffer.subarray(chunkStart, chunkEnd);
    }
    // Chunks are word-aligned: an odd-sized chunk has one padding byte.
    offset = chunkEnd + (chunkSize % 2);
  }

  if (!format) throw wavError(`Audio piece ${index + 1} has no WAV format chunk`, 'BAD_WAV');
  if (!data) throw wavError(`Audio piece ${index + 1} has no WAV data chunk`, 'BAD_WAV');
  return { format, data };
}

/**
 * Join standard RIFF/WAVE PCM pieces into one canonical 44-byte-header WAV. Reads chunk sizes
 * (ignores extra metadata chunks and padding) and rejects malformed pieces or format mismatches.
 */
export function combineWavPieces(buffers) {
  if (!Array.isArray(buffers) || buffers.length === 0) {
    throw wavError('At least one WAV piece is required', 'BAD_WAV');
  }
  const pieces = buffers.map(parseWavPiece);
  const base = pieces[0].format;
  let totalBytes = 0;
  for (const piece of pieces) {
    const { channels, sampleRate, bitsPerSample } = piece.format;
    if (channels !== base.channels || sampleRate !== base.sampleRate || bitsPerSample !== base.bitsPerSample) {
      throw wavError('WAV pieces have different audio formats', 'WAV_MISMATCH');
    }
    totalBytes += piece.data.length;
  }
  if (totalBytes === 0) throw wavError('WAV pieces contain no audio data', 'BAD_WAV');
  if (totalBytes > 0xffffffff - 36) throw wavError('Combined WAV is too large', 'BAD_WAV');

  const blockAlign = base.channels * (base.bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 4, 'ascii');
  header.writeUInt32LE(36 + totalBytes, 4);
  header.write('WAVE', 8, 4, 'ascii');
  header.write('fmt ', 12, 4, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(base.channels, 22);
  header.writeUInt32LE(base.sampleRate, 24);
  header.writeUInt32LE(base.sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(base.bitsPerSample, 34);
  header.write('data', 36, 4, 'ascii');
  header.writeUInt32LE(totalBytes, 40);
  return Buffer.concat([header, ...pieces.map(piece => piece.data)], 44 + totalBytes);
}

function notSetUpError() {
  return Object.assign(new Error('AssemblyAI is not set up'), { code: 'NOT_SET_UP' });
}

function timeoutError() {
  return Object.assign(new Error('AssemblyAI did not answer in time'), { code: 'TIMEOUT', timedOut: true });
}

function badResponseError() {
  return Object.assign(new Error('AssemblyAI returned an unreadable response'), { code: 'BAD_RESPONSE' });
}

function isAbortError(err, signal) {
  return signal.aborted || err?.name === 'AbortError' || err?.name === 'TimeoutError';
}

async function assemblyRequest(path, {
  method = 'GET',
  headers = {},
  body,
  fetchImpl = fetch,
  timeoutMs,
  defaultTimeoutMs = REQUEST_TIMEOUT_MS,
} = {}) {
  const key = apiKey();
  if (!key) throw notSetUpError();
  const limitMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : defaultTimeoutMs;
  const signal = AbortSignal.timeout(limitMs);
  let response;
  try {
    response = await fetchImpl(`${assemblyBaseUrl()}${path}`, {
      method,
      headers: { authorization: key, ...headers },
      ...(body === undefined ? {} : { body }),
      signal,
    });
  } catch (err) {
    if (isAbortError(err, signal)) throw timeoutError();
    throw Object.assign(new Error('AssemblyAI request failed'), { code: 'REQUEST_FAILED' });
  }
  if (!response || !response.ok) {
    const status = response?.status;
    const error = Object.assign(new Error(`AssemblyAI request failed (HTTP ${status ?? 'error'})`), {
      code: 'PROVIDER_ERROR',
    });
    if (Number.isFinite(status)) error.status = status;
    if (status === 401 || status === 403) error.keyRefused = true;
    // Drain/cancel the reply without using or logging provider text.
    try { await response?.text?.(); } catch { /* ignore provider body */ }
    throw error;
  }
  return response;
}

async function readJson(response) {
  let data;
  try {
    data = await response.json();
  } catch {
    throw badResponseError();
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw badResponseError();
  return data;
}

/** Upload one WAV buffer to AssemblyAI's upload endpoint and return the temporary audio URL. */
export async function uploadAssemblyAudio(wavBuffer, { fetchImpl = fetch, timeoutMs } = {}) {
  const response = await assemblyRequest('/v2/upload', {
    method: 'POST',
    headers: { 'content-type': 'audio/wav' },
    body: wavBuffer,
    fetchImpl,
    timeoutMs,
    defaultTimeoutMs: UPLOAD_TIMEOUT_MS,
  });
  const data = await readJson(response);
  const uploadUrl = typeof data.upload_url === 'string' ? data.upload_url.trim() : '';
  if (!uploadUrl) throw badResponseError();
  return uploadUrl;
}

/** Upload the WAV and submit one fixed STT-3.7 job with speaker diarization and language hints. */
export async function startAssemblyJob(wavBuffer, { language = '', fetchImpl = fetch, timeoutMs } = {}) {
  const audioUrl = await uploadAssemblyAudio(wavBuffer, { fetchImpl, timeoutMs });
  const payload = {
    audio_url: audioUrl,
    speech_models: [ASSEMBLY_MODEL],
    speaker_labels: true,
    speaker_options: { include_speaker_confidence: true },
    ...assemblyLanguageFields(language),
  };
  const response = await assemblyRequest('/v2/transcript', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    fetchImpl,
    timeoutMs,
  });
  const data = await readJson(response);
  const providerJobId = typeof data.id === 'string' ? data.id.trim() : '';
  if (!providerJobId) throw badResponseError();
  return { providerJobId, status: String(data.status || 'queued') };
}

/** Fetch a transcript job's current JSON (status, utterances/words once completed). */
export async function fetchAssemblyJob(providerJobId, { fetchImpl = fetch, timeoutMs } = {}) {
  const id = encodeURIComponent(String(providerJobId ?? ''));
  const response = await assemblyRequest(`/v2/transcript/${id}`, { fetchImpl, timeoutMs });
  return readJson(response);
}

/** Delete the provider transcript, best effort: never throws and never calls fetch without a key. */
export async function deleteAssemblyJob(providerJobId, { fetchImpl = fetch, timeoutMs } = {}) {
  try {
    const id = encodeURIComponent(String(providerJobId ?? ''));
    const response = await assemblyRequest(`/v2/transcript/${id}`, {
      method: 'DELETE',
      fetchImpl,
      timeoutMs,
    });
    try { await response.text?.(); } catch { /* ignore cleanup reply */ }
  } catch {
    // Cleanup is best effort; provider/setup/network failures must not fail the workflow.
  }
}

/** Provider speaker labels: letters A-Z become 1-26, numeric ids stay trimmed, blank becomes unknown. */
function stableSpeakerId(raw) {
  if (raw === undefined || raw === null) return 'unknown';
  const text = String(raw).trim();
  if (!text) return 'unknown';
  if (/^[a-z]$/i.test(text)) return String(text.toUpperCase().charCodeAt(0) - 64);
  return text;
}

function timestampMs(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

function confidenceValue(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}

function utteranceTurns(utterances) {
  const turns = [];
  for (const utterance of utterances) {
    if (!utterance || typeof utterance !== 'object') continue;
    const text = typeof utterance.text === 'string' ? utterance.text.trim() : '';
    if (!text) continue;
    const turn = {
      id: `turn-${turns.length + 1}`,
      speakerId: stableSpeakerId(utterance.speaker),
      role: 'unknown',
      text,
    };
    const startMs = timestampMs(utterance.start);
    if (startMs !== null) turn.startMs = startMs;
    const endMs = timestampMs(utterance.end);
    if (endMs !== null) turn.endMs = endMs;
    const confidence = confidenceValue(utterance.speaker_confidence ?? utterance.speakerConfidence);
    if (confidence !== null) turn.speakerConfidence = confidence;
    turns.push(turn);
  }
  return turns;
}

function wordTurns(words) {
  const runs = [];
  let current = null;
  for (const word of words) {
    if (!word || typeof word !== 'object') continue;
    const text = typeof word.text === 'string' ? word.text.trim() : '';
    if (!text) continue;
    const speakerId = stableSpeakerId(word.speaker);
    const startMs = timestampMs(word.start);
    const endMs = timestampMs(word.end);
    if (!current || current.speakerId !== speakerId) {
      current = { speakerId, parts: [text], startMs, endMs };
      runs.push(current);
    } else {
      current.parts.push(text);
      if (current.startMs === null && startMs !== null) current.startMs = startMs;
      if (endMs !== null) current.endMs = endMs;
    }
  }
  return runs.map((run, index) => {
    const turn = {
      id: `turn-${index + 1}`,
      speakerId: run.speakerId,
      role: 'unknown',
      text: run.parts.join(' '),
    };
    if (run.startMs !== null) turn.startMs = run.startMs;
    if (run.endMs !== null) turn.endMs = run.endMs;
    return turn;
  });
}

/**
 * Completed AssemblyAI result -> ordered turns with role unknown. Uses `utterances` when they yield
 * text, otherwise groups consecutive same-speaker `words` runs joined with spaces. Never reorders,
 * merges different speakers or changes provider text/facts.
 */
export function turnsFromAssemblyResult(result) {
  if (!result || typeof result !== 'object') return [];
  if (Array.isArray(result.utterances) && result.utterances.length > 0) {
    const turns = utteranceTurns(result.utterances);
    if (turns.length > 0) return turns;
  }
  if (Array.isArray(result.words)) return wordTurns(result.words);
  return [];
}
