import test from 'node:test';
import assert from 'node:assert/strict';
import { formatMenstrual } from '../server/sheetsMirror.js';

test('empty or missing history writes nothing', () => {
  assert.equal(formatMenstrual(undefined), '');
  assert.equal(formatMenstrual({}), '');
  assert.equal(formatMenstrual({ cycleLength: '', flow: '' }), '');
});

test('not applicable wins over kept values', () => {
  assert.equal(formatMenstrual({ notApplicable: true, flow: 'Heavy', gravida: '2' }), 'Not applicable');
});

test('writes what was entered, in a fixed order', () => {
  assert.equal(
    formatMenstrual({ lmp: '2026-10-05', cycleLength: 'Irregular', bleedingDuration: '5 days', flow: 'Normal', gravida: '2', para: '1', abortions: '0', living: '1' }),
    'LMP 2026-10-05, cycle Irregular, bleeding 5 days, flow Normal, G2 P1 A0 L1',
  );
});

test('Other shows the typed text, or Other when none was typed', () => {
  assert.equal(formatMenstrual({ cycleLength: 'Other', cycleLengthOther: '45 days' }), 'cycle 45 days');
  assert.equal(formatMenstrual({ bleedingDuration: 'Other' }), 'bleeding Other');
  assert.equal(formatMenstrual({ cycleLength: '30 days', cycleLengthOther: 'stale' }), 'cycle 30 days');
});

test('optional notes follow LMP and flow', () => {
  assert.equal(
    formatMenstrual({ lmp: '2026-10-05', lmpNotes: ' late by a week ', flow: 'Heavy', flowNotes: 'clots' }),
    'LMP 2026-10-05, LMP details late by a week, flow Heavy, flow details clots',
  );
  assert.equal(formatMenstrual({ lmpNotes: ' ', flowNotes: '' }), '');
});
