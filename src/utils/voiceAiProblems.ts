/**
 * Turns the server's short reasons for a failed Gemini try ("http-429", "timeout", ...) into one plain sentence,
 * so the doctor or owner sees the real cause instead of a guess. The most telling reason wins.
 */
const ORDER: [RegExp, string][] = [
  [/^http-429$/, 'the Gemini key has used up its free limit for now (HTTP 429). Wait a minute, or turn on billing for the key in Google AI Studio.'],
  [/^http-40[13]$/, 'Google refused the Gemini key (HTTP 401/403). Check that the key on the server is correct and the Gemini API is enabled for it.'],
  [/^http-404$/, 'the Gemini model was not found (HTTP 404). Leave GEMINI_MODEL unset on the server or set it to a current model.'],
  [/^blocked-/, 'Gemini refused the text as unsafe (a safety block on medical wording).'],
  [/^(timeout|no-time)$/, 'Gemini took too long to answer.'],
  [/^http-5\d\d$/, 'Gemini was busy or down at that moment (HTTP 5xx). Try again in a few minutes.'],
  [/^network$/, 'the server could not reach Gemini (network error).'],
  [/^cut-off$/, 'Gemini\'s answer was too long and was cut off.'],
  [/^(bad-answer|empty-)/, 'Gemini answered, but the answer was unusable (for example it could not tell who was speaking).'],
  [/^http-400$/, 'Gemini rejected the request (HTTP 400).'],
];

export function explainAiProblems(problems: string[] | undefined): string | null {
  const list = Array.isArray(problems) ? problems : [];
  for (const [pattern, text] of ORDER) if (list.some(p => pattern.test(p))) return text;
  return null;
}
