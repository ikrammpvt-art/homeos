import type { AddictionEntry, AddictionHistory } from '../types';
import { recordedText } from './visitHistory';

/** The three addiction cards, in the order the case paper shows them. */
export const ADDICTION_TYPES = [
  { key: 'smoking', label: 'Smoking' },
  { key: 'alcohol', label: 'Alcohol' },
  { key: 'otherSubstances', label: 'Other Substances' },
] as const;

export type AddictionType = (typeof ADDICTION_TYPES)[number]['key'];

/** The four ODPF inputs, in reading order. */
export const ODPF_FIELDS = [
  { key: 'onset', label: 'O - Onset' },
  { key: 'duration', label: 'D - Duration' },
  { key: 'progress', label: 'P - Progress' },
  { key: 'frequency', label: 'F - Frequency' },
] as const;

export type AddictionField = (typeof ODPF_FIELDS)[number]['key'];

export function emptyAddictionEntry(): AddictionEntry {
  return { onset: '', duration: '', progress: '', frequency: '' };
}

/** Empty values for a new visit. No addiction is unticked, and every ODPF box starts blank. */
export function emptyAddictions(): AddictionHistory {
  return {
    noAddiction: false,
    smoking: emptyAddictionEntry(),
    alcohol: emptyAddictionEntry(),
    otherSubstances: emptyAddictionEntry(),
  };
}

/** One ODPF keystroke: keep the other types, and typing always means this is not a No Addiction visit. */
export function setAddictionField(
  value: AddictionHistory | undefined,
  type: AddictionType,
  field: AddictionField,
  text: string,
): AddictionHistory {
  const current = value || emptyAddictions();
  const entry = { ...emptyAddictionEntry(), ...(current[type] || {}) };
  return { ...current, noAddiction: false, [type]: { ...entry, [field]: text } };
}

/** Ticking or unticking No Addiction keeps any earlier details, exactly like Menstrual Not applicable. */
export function setNoAddiction(value: AddictionHistory | undefined, checked: boolean): AddictionHistory {
  return { ...(value || emptyAddictions()), noAddiction: checked };
}

/**
 * One readable line per addiction type, for the read-only Case Before Treatment card.
 * No Addiction wins over any hidden older details. Empty types and empty fields are left out.
 */
export function addictionSummary(value: AddictionHistory | null | undefined): string {
  if (!value) return '';
  if (value.noAddiction) return 'No addiction';
  return ADDICTION_TYPES.map(({ key, label }) => {
    const entry = value[key];
    if (!entry) return '';
    const parts = ODPF_FIELDS.map(({ key: field, label: fieldLabel }) => {
      const text = recordedText(entry[field]);
      return text ? `${fieldLabel}: ${text}` : '';
    }).filter(Boolean);
    return parts.length ? `${label} (${parts.join('; ')})` : '';
  })
    .filter(Boolean)
    .join('\n');
}
