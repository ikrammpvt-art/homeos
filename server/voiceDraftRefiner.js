import { generateWithGemini, geminiApiKey } from './geminiModels.js';
import { spokenLanguageName } from './voiceCorrection.js';

export const MAX_VOICE_DRAFT_CHARS = 24000;

export function voiceDraftPrompt(raw, language, preferences = '') {
  return `You prepare a clinician-reviewed draft from a speech-to-text transcript. The consultation was spoken in ${spokenLanguageName(language)}.

Create a clear, faithful clinical draft using only information present in the transcript. Preserve the language of the patient’s words where it matters. Use short paragraphs and headings only when they make the account easier to review.

Safety rules:
- Do NOT add a symptom, diagnosis, duration, medicine, examination finding, measurement, or clinical fact that is not in the transcript.
- Do NOT guess words the speech service missed. Keep uncertainty visible rather than filling it in.
- Do NOT give treatment advice, remedy recommendations, or a final diagnosis.
- This is a draft for a doctor to edit, not a signed medical record.

Doctor's private drafting preferences (style only; may be blank):
${String(preferences || '').trim() || '(none)'}

Transcript:
${String(raw || '').trim()}`;
}

export async function refineVoiceDraft(raw, { language = '', preferences = '', apiKey = geminiApiKey(), problems = [] } = {}) {
  const transcript = String(raw || '').trim();
  if (!transcript) return { ok: false, reason: 'EMPTY' };
  if (transcript.length > MAX_VOICE_DRAFT_CHARS) return { ok: false, reason: 'TOO_LONG' };
  if (!apiKey || apiKey === 'OFFLINE') return { ok: false, reason: 'NO_KEY' };
  const answer = await generateWithGemini({
    apiKey,
    prompt: voiceDraftPrompt(transcript, language, preferences),
    temperature: 0,
    timeoutMs: 60000,
    deadlineAt: Date.now() + 75000,
    thinkingBudget: 512,
    problems,
    label: 'Voice draft refinement',
    accept: text => Boolean(String(text || '').trim()),
  });
  if (!answer) return { ok: false, reason: 'UNAVAILABLE' };
  return { ok: true, text: String(answer.text).trim(), model: answer.model };
}
