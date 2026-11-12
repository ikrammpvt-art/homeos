/**
 * One place that decides which Gemini models to call and how.
 *
 * Google retires and renames models often, so the list is read from the key's own
 * `models` endpoint (cached for 6 hours) instead of being guessed. The key travels in
 * the `x-goog-api-key` header, never in the URL, so it cannot end up in request logs.
 */

const API = 'https://generativelanguage.googleapis.com/v1beta';
const LIST_TTL_MS = 6 * 60 * 60 * 1000;
const WANTED_OUTPUT_TOKENS = 32768;

// Used when the model list cannot be read. Both accept 65k output tokens.
export const FALLBACK_MODELS = [
  { name: 'gemini-flash-latest', outputTokenLimit: 65536 },
  { name: 'gemini-2.5-flash', outputTokenLimit: 65536 },
];

let cache = { key: '', at: 0, models: null };
export function resetGeminiModelCache() { cache = { key: '', at: 0, models: null }; }

const versionOf = name => {
  const m = String(name).match(/gemini-(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : 0;
};

/**
 * From the API's model list, the text Flash models best first: the configured one,
 * then `gemini-flash-latest`, then newest version; stable before preview, Lite last.
 * Image, audio, live, TTS, embedding and "thinking-exp" variants are left out.
 */
export function pickFlashModels(list, configured = '') {
  const usable = (Array.isArray(list) ? list : [])
    .filter(m => Array.isArray(m?.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
    .map(m => ({ name: String(m.name || '').replace(/^models\//, ''), outputTokenLimit: Number(m.outputTokenLimit) || 8192 }))
    .filter(m => /flash/.test(m.name) && !/image|audio|live|tts|embedding|thinking|vision|8b/.test(m.name));

  const rank = m => {
    if (configured && m.name === configured) return -1e6;
    if (m.name === 'gemini-flash-latest') return -1e5;
    const lite = /lite/.test(m.name) ? 1e4 : 0;
    const preview = /preview|exp/.test(m.name) ? 100 : 0;
    return lite + preview - versionOf(m.name) * 10;
  };
  const picked = usable.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)).slice(0, 3);
  // Make sure at least one Lite model is there as the last resort (cheaper, rarely overloaded).
  const lite = usable.find(m => /lite/.test(m.name));
  if (lite && !picked.some(m => m.name === lite.name)) picked.push(lite);
  return picked;
}

export async function geminiModels({ apiKey, fetchImpl = fetch, configured = (process.env.GEMINI_MODEL || '').trim(), now = Date.now() } = {}) {
  if (cache.models && cache.key === apiKey && now - cache.at < LIST_TTL_MS) return cache.models;
  let models = null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetchImpl(`${API}/models?pageSize=1000`, { headers: { 'x-goog-api-key': apiKey }, signal: controller.signal });
    if (res.ok) {
      const data = await res.json();
      const picked = pickFlashModels(data?.models, configured);
      if (picked.length) models = picked;
    } else {
      console.warn(`[Gemini]: could not read the model list (HTTP ${res.status}); using the built-in list`);
    }
  } catch (err) {
    console.warn(`[Gemini]: could not read the model list (${err.message}); using the built-in list`);
  } finally {
    clearTimeout(timer);
  }
  if (!models) {
    const extra = configured ? [{ name: configured, outputTokenLimit: 65536 }] : [];
    models = [...extra, ...FALLBACK_MODELS].filter((m, i, a) => a.findIndex(x => x.name === m.name) === i);
    // A failed lookup is retried after 5 minutes, not 6 hours.
    cache = { key: apiKey, at: now - LIST_TTL_MS + 5 * 60 * 1000, models };
    return models;
  }
  cache = { key: apiKey, at: now, models };
  return models;
}

/**
 * Calls the models in turn until one gives a complete answer that `accept` likes.
 * An answer cut off by the token limit (finishReason MAX_TOKENS) counts as a failure.
 * `thinkingBudget` (a number) limits the model's thinking tokens for simple jobs; a model that refuses
 * the setting (HTTP 400) is asked once more without it.
 * Returns { text, model, finishReason } or null. Logs never contain patient text.
 * `problems` (an array) collects one short reason per failed try ("timeout", "http-429", "blocked-SAFETY",
 * "cut-off", "empty-STOP", "bad-answer", "network", "no-time"), so the screen can say why the AI did not help.
 */
export async function generateWithGemini({
  apiKey, prompt, json = false, temperature = 0, timeoutMs = 45000, deadlineAt = Infinity,
  accept = () => true, label = 'Gemini', fetchImpl = fetch, models = null, thinkingBudget = null, problems = null,
}) {
  const note = reason => { if (Array.isArray(problems)) problems.push(reason); };
  const list = models || await geminiModels({ apiKey, fetchImpl });
  const attempts = list.map(model => ({ model, thinking: thinkingBudget }));
  for (let i = 0; i < attempts.length; i++) {
    const { model, thinking } = attempts[i];
    const remaining = deadlineAt - Date.now();
    if (remaining <= 1000) { console.warn(`[${label}]: time limit reached`); note('no-time'); break; }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, remaining));
    const started = Date.now();
    try {
      const res = await fetchImpl(`${API}/models/${model.name}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature,
            maxOutputTokens: Math.min(WANTED_OUTPUT_TOKENS, model.outputTokenLimit || 8192),
            ...(json ? { responseMimeType: 'application/json' } : {}),
            ...(Number.isFinite(thinking) ? { thinkingConfig: { thinkingBudget: thinking } } : {}),
          },
        }),
      });
      if (!res.ok && res.status === 400 && Number.isFinite(thinking)) {
        console.warn(`[${label}]: ${model.name} refused the thinking setting; asking again without it`);
        attempts.splice(i + 1, 0, { model, thinking: null });
        continue;
      }
      if (!res.ok) {
        console.warn(`[${label}]: ${model.name} answered HTTP ${res.status}; trying the next model`);
        note(`http-${res.status}`);
        continue;
      }
      const data = await res.json();
      const blockReason = data?.promptFeedback?.blockReason;
      if (blockReason) {
        console.warn(`[${label}]: ${model.name} blocked the request (${blockReason}); trying the next model`);
        note(`blocked-${blockReason}`);
        continue;
      }
      const candidate = data?.candidates?.[0];
      const finishReason = candidate?.finishReason || 'UNKNOWN';
      const text = (candidate?.content?.parts || []).filter(p => !p?.thought).map(p => p?.text || '').join('');
      if (finishReason === 'MAX_TOKENS') {
        console.warn(`[${label}]: ${model.name} was cut off by the token limit; trying the next model`);
        note('cut-off');
        continue;
      }
      if (!text.trim()) {
        console.warn(`[${label}]: ${model.name} gave an empty answer (${finishReason}); trying the next model`);
        note(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'RECITATION'].includes(finishReason) ? `blocked-${finishReason}` : `empty-${finishReason}`);
        continue;
      }
      if (!accept(text)) {
        console.warn(`[${label}]: ${model.name} answer failed the check; trying the next model`);
        note('bad-answer');
        continue;
      }
      console.log(`[${label}]: ${model.name} answered in ${Date.now() - started} ms (${finishReason})`);
      return { text, model: model.name, finishReason };
    } catch (err) {
      console.warn(`[${label}]: ${model.name} failed: ${controller.signal.aborted ? 'timed out' : err.message}`);
      note(controller.signal.aborted ? 'timeout' : 'network');
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
