import type { RubricGroup } from '../services/voiceConsultationService';

/** Decide how a generated case synthesis may fill the existing Case Synthesis box. */
export type SynthesisFillMode = 'apply' | 'propose' | 'same' | 'empty';

export function synthesisFillMode(currentSummary: string, generated: string): SynthesisFillMode {
  const current = String(currentSummary ?? '').trim();
  const next = String(generated ?? '').trim();
  if (!next) return 'empty';
  if (!current) return 'apply';
  if (current === next) return 'same';
  return 'propose';
}

function cleanSelection(ids: number[]): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const raw of Array.isArray(ids) ? ids : []) {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw)) continue;
    if (seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
  }
  return out;
}

/** Add or remove one valid rubric id without mutating the input; output stays finite, integer and unique. */
export function toggleRubricSelection(selected: number[], id: number): number[] {
  const current = cleanSelection(selected);
  if (typeof id !== 'number' || !Number.isFinite(id) || !Number.isInteger(id)) return current;
  return current.includes(id) ? current.filter(item => item !== id) : [...current, id];
}

/** Select the first verified rubric match of every group, keeping first-seen order and no duplicates. */
export function defaultSelectedRubricIds(groups: RubricGroup[]): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const group of Array.isArray(groups) ? groups : []) {
    const matches = Array.isArray(group?.matches) ? group.matches : [];
    for (const match of matches) {
      const id = match?.id;
      if (typeof id !== 'number' || !Number.isFinite(id) || !Number.isInteger(id)) continue;
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
      break;
    }
  }
  return out;
}

/** Human label for the speaker role shown on a rubric group; unknown/mixed are never guessed. */
export function groupRubricRoleLabel(role: string): string {
  const normalized = String(role ?? '').trim().toLowerCase();
  if (normalized === 'doctor') return 'Doctor';
  if (normalized === 'patient') return 'Patient';
  if (normalized === 'caregiver') return 'Caregiver';
  if (normalized === 'other') return 'Other';
  return 'Unclear speaker';
}
