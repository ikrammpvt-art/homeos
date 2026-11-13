/**
 * Turns the server's short reasons for a failed Gemini try ("http-429", "http-403:SERVICE_DISABLED", "timeout")
 * into one plain sentence with what to do, so the owner sees the real cause instead of a guess.
 * The most telling reason wins.
 */
const ORDER: [RegExp, string][] = [
  [/KEY_LEAKED/, 'Google switched the Gemini key off because it was found in public (leaked). Make a new key in Google AI Studio and replace GEMINI_API_KEY on the server.'],
  [/API_KEY_INVALID|NO_KEY/, 'the Gemini key on the server is not a valid key. Copy the key again from Google AI Studio (no spaces) and replace GEMINI_API_KEY on the server.'],
  [/SERVICE_DISABLED|ACCESS_TOKEN_SCOPE|API_KEY_SERVICE_BLOCKED/, 'the Gemini API is not switched on for this key. In Google Cloud console open the key\'s project, enable "Generative Language API", and under the key\'s API restrictions allow that API (or make the key in Google AI Studio).'],
  [/API_KEY_HTTP_REFERRER_BLOCKED|API_KEY_IP_ADDRESS_BLOCKED|API_KEY_ANDROID|API_KEY_IOS/, 'the Gemini key is limited to certain websites or addresses, and the server is not one of them. In Google Cloud console set the key\'s "Application restrictions" to None.'],
  [/^http-429/, 'the Gemini key has used up its free limit for now (HTTP 429). Wait a minute, or turn on billing for the key in Google AI Studio.'],
  [/^http-40[13]/, 'Google refused the Gemini key (HTTP 401/403). Check that the key on the server is correct and the Gemini API is enabled for it.'],
  [/^http-404/, 'the Gemini model was not found (HTTP 404). Leave GEMINI_MODEL unset on the server or set it to a current model.'],
  [/FAILED_PRECONDITION|BILLING/, 'Google needs billing or a supported country for this Gemini key. Turn on billing for the key in Google AI Studio.'],
  [/^blocked-/, 'Gemini refused the text as unsafe (a safety block on medical wording).'],
  [/^(timeout|no-time)$|^TIMEOUT$/, 'Gemini took too long to answer.'],
  [/^http-5\d\d/, 'Gemini was busy or down at that moment (HTTP 5xx). Try again in a few minutes.'],
  [/^network$|^NETWORK$/, 'the server could not reach Gemini (network error).'],
  [/^cut-off$/, 'Gemini\'s answer was too long and was cut off.'],
  [/^(bad-answer|empty-)/, 'Gemini answered, but the answer was unusable (for example it could not tell who was speaking).'],
  [/^http-400/, 'Gemini rejected the request (HTTP 400).'],
];

export function explainAiProblems(problems: string[] | undefined): string | null {
  const list = Array.isArray(problems) ? problems : [];
  for (const [pattern, text] of ORDER) if (list.some(p => pattern.test(p))) return text;
  return null;
}

/** The server's key test (`/api/ai-voice/status?check=1`) as a sentence. */
export function explainKeyCheck(check: { ok: boolean; status: number; reason: string } | undefined): string {
  if (!check) return 'The server did not run the key test. It may be running older code: redeploy the API.';
  if (check.ok) return 'Google accepts the Gemini key. The AI should work on the next recording.';
  const code = check.status ? `http-${check.status}${check.reason ? `:${check.reason}` : ''}` : check.reason;
  return `Google does not accept the key: ${explainAiProblems([code, check.reason]) || `HTTP ${check.status} ${check.reason}`.trim()}`;
}
