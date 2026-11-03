/**
 * HomeOS Patient ID: one system-wide unique ID per patient, e.g. HP-7K4M9-QXRT2-3.
 * The database makes it (migration 0021); this file only reads, checks and tidies what people type.
 *
 * 10 random characters + 1 check character from an alphabet with no 0, 1, O, I, L or U. The check
 * character (ISO 7064 hybrid mod 31,30) catches any single wrong character and any two swapped
 * neighbours. The SAME rule is in SQL (hp_id_check_char); both are tested against the same vectors.
 */
export const HP_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const RADIX = HP_ALPHABET.length; // 30

/** The check character for the 10-character body, or '' if the body has a character outside the alphabet. */
export function hpCheckChar(body: string): string {
  let p = RADIX;
  for (const ch of body) {
    const v = HP_ALPHABET.indexOf(ch);
    if (v < 0) return '';
    let s = (p + v) % RADIX;
    if (s === 0) s = RADIX;
    p = (s * 2) % (RADIX + 1);
  }
  let c = RADIX + 1 - p;
  if (c === RADIX) c = 0;
  return HP_ALPHABET[c];
}

const COMPACT = /^HP[2-9A-HJKMNP-TV-Z]{11}$/;

/** What was typed, tidied (capitals, dashes and spaces removed): "hp 7k4m9 qxrt2 3" -> "HP7K4M9QXRT23". */
export const compactHpId = (input: string): string => String(input ?? '').toUpperCase().replace(/[\s-]/g, '');

/** True when the text has the shape of a Patient ID (checksum not looked at). */
export const looksLikeHpId = (input: string): boolean => COMPACT.test(compactHpId(input));

/** True only for a well-formed ID whose check character is right. */
export function isValidHpId(input: string): boolean {
  const c = compactHpId(input);
  return COMPACT.test(c) && hpCheckChar(c.slice(2, 12)) === c[12];
}

/** The standard written form HP-XXXXX-XXXXX-C, or '' if it is not a valid ID. */
export function formatHpId(input: string): string {
  if (!isValidHpId(input)) return '';
  const c = compactHpId(input);
  return `HP-${c.slice(2, 7)}-${c.slice(7, 12)}-${c[12]}`;
}

/**
 * True when what someone typed in a search box points at this patient's ID. Needs at least 4 letters or
 * digits so a short fragment like "HP" does not match everybody. Partial pieces (for example the middle
 * group) are enough; the full ID is the exact way.
 */
export function hpIdMatches(hpId: string | undefined, query: string): boolean {
  if (!hpId) return false;
  const q = compactHpId(query);
  if (q.length < 4) return false;
  return compactHpId(hpId).includes(q);
}
