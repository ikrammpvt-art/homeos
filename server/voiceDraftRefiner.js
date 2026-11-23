import { generateWithGemini, geminiApiKey } from './geminiModels.js';
import { spokenLanguageName } from './voiceCorrection.js';

export const MAX_VOICE_DRAFT_CHARS = 24000;

export function voiceDraftPrompt(raw, language, preferences = '') {
  return `You write a short clinician-reviewed draft from a speech-to-text transcript. The consultation was spoken in ${spokenLanguageName(language)}.

Write only two things, in clear English:
1. The patient's main problem.
2. What the patient is experiencing now.

Use one short paragraph, normally 3 to 6 sentences. Mention each fact once. Include timing, severity, sleep, mood, or what makes the problem better or worse only when the patient actually said it.

Do not add a title, headings, labels, bullet points, numbering, or a note about the transcript. Do not quote the transcript or repeat the same sentence in two languages. Do not separate the account into "presenting complaints" and "associated symptoms". Do not mention speech-to-text, a transcript, or that this is a draft.

Safety rules:
- Do NOT add a symptom, diagnosis, duration, medicine, examination finding, measurement, or clinical fact that is not in the transcript.
- Do NOT guess words the speech service missed. Keep uncertainty visible rather than filling it in.
- Do NOT give treatment advice, remedy recommendations, or a final diagnosis.
- This is a draft for a doctor to edit, not a signed medical record.

Doctor's private drafting preferences (style only; may be blank). Follow them only when they do not conflict with the rules above:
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
