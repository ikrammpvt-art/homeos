/**
 * Before the Sex / Thermals split, one case-paper box held both kinds of information. These are the
 * exact thermal tags that box offered. They can be moved to the new thermals box without guessing at
 * free text, so an older visit opens with its hot / chilly note in the right place.
 */
export const THERMAL_TAGS = [
  'Chilly (wants warmth & covers)',
  'Hot patient (cannot bear warm room/sun)',
  'Sensitive to both extreme heat & cold',
] as const;

export interface SplitSexThermals {
  sex: string;
  thermals: string;
}

/**
 * Splits only the known thermal tags out of an old combined Sex / Thermals value. Any other text,
 * including a doctor's own wording, stays in sex. Empty and the lone dash are dropped.
 */
export function splitLegacySexThermals(value: string): SplitSexThermals {
  const parts = String(value || '')
    .split(';')
    .map(part => part.trim())
    .filter(part => part && part !== '-');
  const thermals: string[] = [];
  const sex: string[] = [];
  for (const part of parts) {
    if ((THERMAL_TAGS as readonly string[]).includes(part)) thermals.push(part);
    else sex.push(part);
  }
  return { sex: sex.join('; '), thermals: thermals.join('; ') };
}

/**
 * The split should run only for a visit saved before the thermals key existed. A new visit always has
 * thermals: '', so typing a thermal tag into its new Sex box must never make the text jump boxes.
 */
export function legacySexThermalsFor(generals: { sex?: string; thermals?: string }): SplitSexThermals | null {
  const sex = String(generals.sex || '').trim();
  return typeof generals.thermals !== 'string' && sex && sex !== '-' ? splitLegacySexThermals(sex) : null;
}
