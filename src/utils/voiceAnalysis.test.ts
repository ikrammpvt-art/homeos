import { describe, it, expect } from 'vitest';
import {
  synthesisFillMode,
  toggleRubricSelection,
  defaultSelectedRubricIds,
  groupRubricRoleLabel,
} from './voiceAnalysis';
import type { RubricGroup, RubricMatch } from '../services/voiceConsultationService';

function match(id: number, name = `Rubric ${id}`): RubricMatch {
  return {
    id,
    chapter: 'Mind',
    rubric_name: name,
    full_path: `Mind - ${name}`,
    source: 'db',
    remedy_count: 12,
  };
}

function group(observationId: string, matches: RubricMatch[]): RubricGroup {
  return {
    observationId,
    symptom: 'Symptom',
    quote: 'Quote',
    role: 'patient',
    turnIds: ['t1'],
    uncertain: false,
    matches,
  };
}

describe('synthesisFillMode', () => {
  it('reports empty when there is nothing generated', () => {
    expect(synthesisFillMode('', '')).toBe('empty');
    expect(synthesisFillMode('Doctor notes', '   ')).toBe('empty');
  });

  it('applies only when the existing box is empty', () => {
    expect(synthesisFillMode('', 'Generated synthesis')).toBe('apply');
    expect(synthesisFillMode('   ', 'Generated synthesis')).toBe('apply');
  });

  it('reports same when the trimmed texts match', () => {
    expect(synthesisFillMode('Generated synthesis', '  Generated synthesis  ')).toBe('same');
  });

  it('proposes replace when a different existing text is present', () => {
    expect(synthesisFillMode('Doctor notes', 'Generated synthesis')).toBe('propose');
  });
});

describe('toggleRubricSelection', () => {
  it('adds and removes ids without mutating the input', () => {
    const before = [4, 9];
    expect(toggleRubricSelection(before, 12)).toEqual([4, 9, 12]);
    expect(toggleRubricSelection(before, 9)).toEqual([4]);
    expect(before).toEqual([4, 9]);
  });

  it('keeps ids finite, integer and unique', () => {
    expect(toggleRubricSelection([4, 4, 9, 1.5, Number.NaN, Number.POSITIVE_INFINITY], 12)).toEqual([4, 9, 12]);
    expect(toggleRubricSelection([4, 9], 1.5)).toEqual([4, 9]);
    expect(toggleRubricSelection([4, 9], Number.NaN)).toEqual([4, 9]);
    expect(toggleRubricSelection([4, 9], Number.POSITIVE_INFINITY)).toEqual([4, 9]);
    expect(toggleRubricSelection([], 7)).toEqual([7]);
  });
});

describe('defaultSelectedRubricIds', () => {
  it('picks the first match of each group in order without duplicates', () => {
    const groups = [
      group('obs-1', [match(5), match(6)]),
      group('obs-2', []),
      group('obs-3', [match(5), match(8)]),
      group('obs-4', [match(2), match(3)]),
    ];
    expect(defaultSelectedRubricIds(groups)).toEqual([5, 2]);
    expect(defaultSelectedRubricIds([])).toEqual([]);
  });

  it('returns unique valid integer ids only', () => {
    const groups = [
      group('obs-1', [match(Number.NaN), match(4), match(6)]),
      group('obs-2', [match(4)]),
    ];
    expect(defaultSelectedRubricIds(groups)).toEqual([4]);
  });
});

describe('groupRubricRoleLabel', () => {
  it('labels known roles and keeps unknown/mixed unclear', () => {
    expect(groupRubricRoleLabel('doctor')).toBe('Doctor');
    expect(groupRubricRoleLabel('patient')).toBe('Patient');
    expect(groupRubricRoleLabel('caregiver')).toBe('Caregiver');
    expect(groupRubricRoleLabel('other')).toBe('Other');
    expect(groupRubricRoleLabel('unknown')).toBe('Unclear speaker');
    expect(groupRubricRoleLabel('mixed')).toBe('Unclear speaker');
    expect(groupRubricRoleLabel('')).toBe('Unclear speaker');
  });
});
