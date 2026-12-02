import { describe, expect, it } from 'vitest';
import {
  ADDICTION_TYPES,
  addictionSummary,
  emptyAddictions,
  setAddictionField,
  setNoAddiction,
} from './addictions';

describe('emptyAddictions', () => {
  it('starts with No Addiction unticked and every ODPF box empty', () => {
    const value = emptyAddictions();
    expect(value.noAddiction).toBe(false);
    for (const { key } of ADDICTION_TYPES) {
      expect(value[key]).toEqual({ onset: '', duration: '', progress: '', frequency: '' });
    }
  });
});

describe('addictionSummary', () => {
  it('shows nothing when the visit has no addiction data', () => {
    expect(addictionSummary(undefined)).toBe('');
    expect(addictionSummary(null)).toBe('');
  });

  it('shows No addiction even when older hidden details are still stored', () => {
    expect(addictionSummary({
      noAddiction: true,
      smoking: { onset: '2018', duration: '8 years', progress: 'increasing', frequency: 'daily' },
    })).toBe('No addiction');
  });

  it('writes each type once with its ODPF details', () => {
    expect(addictionSummary({
      smoking: { onset: '2018', duration: '8 years', progress: 'increasing', frequency: 'daily' },
    })).toBe('Smoking (O - Onset: 2018; D - Duration: 8 years; P - Progress: increasing; F - Frequency: daily)');
  });

  it('leaves out empty types and empty fields', () => {
    expect(addictionSummary({
      smoking: { onset: '', duration: '', progress: '', frequency: '' },
      alcohol: { onset: '2020', duration: '', progress: '', frequency: '' },
      otherSubstances: { onset: '', duration: '', progress: '', frequency: '' },
    })).toBe('Alcohol (O - Onset: 2020)');
  });

  it('keeps the screen order for more than one type', () => {
    expect(addictionSummary({
      otherSubstances: { onset: 'cannabis', duration: '', progress: '', frequency: '' },
      alcohol: { onset: 'beer', duration: '', progress: '', frequency: '' },
      smoking: { onset: 'cigarettes', duration: '', progress: '', frequency: '' },
    })).toBe([
      'Smoking (O - Onset: cigarettes)',
      'Alcohol (O - Onset: beer)',
      'Other Substances (O - Onset: cannabis)',
    ].join('\n'));
  });

  it('treats a lone dash as empty', () => {
    expect(addictionSummary({
      smoking: { onset: '-', duration: '', progress: '-', frequency: '' },
    })).toBe('');
  });
});

describe('setAddictionField', () => {
  it('writes one ODPF box and unsets No Addiction', () => {
    const value = setAddictionField({ noAddiction: true, alcohol: { onset: 'beer' } }, 'smoking', 'onset', '2018');
    expect(value.noAddiction).toBe(false);
    expect(value.smoking).toEqual({ onset: '2018', duration: '', progress: '', frequency: '' });
    expect(value.alcohol?.onset).toBe('beer');
  });

  it('creates all three empty types when the visit had no addictions', () => {
    const value = setAddictionField(undefined, 'otherSubstances', 'frequency', 'weekly');
    expect(value.otherSubstances).toEqual({ onset: '', duration: '', progress: '', frequency: 'weekly' });
    expect(value.smoking).toEqual({ onset: '', duration: '', progress: '', frequency: '' });
    expect(value.alcohol).toEqual({ onset: '', duration: '', progress: '', frequency: '' });
  });
});

describe('setNoAddiction', () => {
  it('keeps the hidden details when ticked', () => {
    const value = setNoAddiction({ smoking: { onset: '2018' } }, true);
    expect(value.noAddiction).toBe(true);
    expect(value.smoking?.onset).toBe('2018');
  });

  it('keeps the details when unticked', () => {
    const value = setNoAddiction({ noAddiction: true, alcohol: { onset: 'beer' } }, false);
    expect(value.noAddiction).toBe(false);
    expect(value.alcohol?.onset).toBe('beer');
  });

  it('starts from empty values when the visit had no addictions', () => {
    const value = setNoAddiction(undefined, true);
    expect(value.noAddiction).toBe(true);
    expect(value.smoking).toEqual({ onset: '', duration: '', progress: '', frequency: '' });
  });
});
