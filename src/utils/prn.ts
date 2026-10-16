/**
 * PRN helpers. A PRN is short (0001, 0002, ...) and unique inside one clinic.
 * Across clinics the pair "CLINIC-PRN" (for example PEACE-0042) is unique.
 */

/** "0042" -> "42". Non-numeric PRNs are only trimmed and lower-cased. */
export function normalizePrn(prn: string): string {
  const s = String(prn || '').trim().toLowerCase();
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
}

/** Accepts "PEACE-0042" and returns "0042"; anything else comes back unchanged. */
function stripClinicPrefix(q: string): string {
  const m = q.trim().toLowerCase().match(/^[a-z][a-z0-9_]*-(\d+)$/);
  return m ? m[1] : q.trim().toLowerCase();
}

/** True when the typed text points at this PRN: "42", "042", "0042" and "PEACE-0042" all find 0042. */
export function prnMatches(prn: string, query: string): boolean {
  const q = stripClinicPrefix(query);
  if (!q) return false;
  const p = String(prn || '').toLowerCase();
  if (p.includes(q)) return true;
  return /^\d+$/.test(q) && normalizePrn(p).startsWith(normalizePrn(q));
}

/** True only for an exact PRN hit; use it to put the exact patient first in a result list. */
export function prnIsExact(prn: string, query: string): boolean {
  const q = stripClinicPrefix(query);
  return Boolean(q) && normalizePrn(prn) === normalizePrn(q);
}

/** The whole-system unique form shown to admins, e.g. PEACE-0042. */
export function fullPrn(clinicCode: string, prn: string): string {
  return `${String(clinicCode || '').toUpperCase()}-${prn}`;
}
