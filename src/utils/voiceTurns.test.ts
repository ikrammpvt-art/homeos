import { describe, it, expect } from 'vitest';
import {
  VOICE_ROLE_OPTIONS,
  speakerIdentityLabel,
  speakerLabel,
  formatTranscriptText,
  uniqueSpeakerIds,
  applySpeakerRole,
  updateTurnText,
  updateTurnRole,
  sameTurns,
  formatTurnTime,
} from './voiceTurns';
import type { VoiceTurn } from '../services/voiceConsultationService';

const sample = (): VoiceTurn[] => [
  { id: 't1', speakerId: '1', role: 'unknown', text: '  Namaste, where is the pain?  ', startMs: 0, endMs: 1500, speakerConfidence: 0.91 },
  { id: 't2', speakerId: '2', role: 'unknown', text: 'Headache since two days', startMs: 1500, endMs: 4200 },
  { id: 't3', speakerId: '1', role: 'unknown', text: 'Anything worse at night?', startMs: 4200, endMs: 6000 },
  { id: 't4', speakerId: 'unknown', role: 'unknown', text: '   ', startMs: 6000, endMs: 6100 },
  { id: 't5', speakerId: '3', role: 'caregiver', text: 'He cannot sleep', startMs: 6100, endMs: 7000 },
];

describe('voice role options and speaker labels', () => {
  it('exposes the exact role options for the review screen', () => {
    expect(VOICE_ROLE_OPTIONS).toEqual([
      { value: 'doctor', label: 'Doctor' },
      { value: 'patient', label: 'Patient' },
      { value: 'caregiver', label: 'Caregiver' },
      { value: 'other', label: 'Other' },
      { value: 'unknown', label: 'Unknown' },
    ]);
  });

  it('labels speaker identities without guessing a role', () => {
    expect(speakerIdentityLabel('1')).toBe('Speaker 1');
    expect(speakerIdentityLabel(' 12 ')).toBe('Speaker 12');
    expect(speakerIdentityLabel('unknown')).toBe('Unknown speaker');
    expect(speakerIdentityLabel('')).toBe('Unknown speaker');
    expect(speakerIdentityLabel('   ')).toBe('Unknown speaker');
    expect(speakerIdentityLabel('A')).toBe('Speaker A');
  });

  it('uses the assigned role label, else the speaker identity', () => {
    const base = { id: 't', speakerId: '2', text: 'hello' };
    expect(speakerLabel({ ...base, role: 'doctor' })).toBe('Doctor');
    expect(speakerLabel({ ...base, role: 'patient' })).toBe('Patient');
    expect(speakerLabel({ ...base, role: 'caregiver' })).toBe('Caregiver');
    expect(speakerLabel({ ...base, role: 'other' })).toBe('Other');
    expect(speakerLabel({ ...base, role: 'unknown' })).toBe('Speaker 2');
    expect(speakerLabel({ ...base, speakerId: 'unknown', role: 'unknown' })).toBe('Unknown speaker');
    expect(speakerLabel({ ...base, speakerId: ' ', role: 'patient' })).toBe('Patient');
  });
});

describe('transcript turn helpers', () => {
  it('formats the reviewed transcript in turn order with role/speaker labels and skips blanks', () => {
    let turns = sample();
    turns = applySpeakerRole(turns, '1', 'doctor');
    turns = applySpeakerRole(turns, '2', 'patient');
    expect(formatTranscriptText(turns)).toBe([
      'Doctor: Namaste, where is the pain?',
      'Patient: Headache since two days',
      'Doctor: Anything worse at night?',
      'Caregiver: He cannot sleep',
    ].join('\n'));
  });

  it('lists unique speaker ids in first appearance order', () => {
    expect(uniqueSpeakerIds(sample())).toEqual(['1', '2', 'unknown', '3']);
    expect(uniqueSpeakerIds([])).toEqual([]);
  });

  it('applies a role to every turn of one speaker without changing others or mutating', () => {
    const before = sample();
    const snapshot = structuredClone(before);
    const updated = applySpeakerRole(before, '1', 'doctor');
    expect(updated.map(t => t.role)).toEqual(['doctor', 'unknown', 'doctor', 'unknown', 'caregiver']);
    expect(before).toEqual(snapshot);
    expect(updated).not.toBe(before);
  });

  it('updates text or role for one turn id only, without mutating', () => {
    const before = sample();
    const snapshot = structuredClone(before);
    const textUpdated = updateTurnText(before, 't2', '  Headache for two days  ');
    expect(textUpdated.find(t => t.id === 't2')?.text).toBe('  Headache for two days  ');
    expect(textUpdated.filter(t => t.id !== 't2')).toEqual(before.filter(t => t.id !== 't2'));
    expect(before).toEqual(snapshot);

    const roleUpdated = updateTurnRole(before, 't3', 'other');
    expect(roleUpdated.find(t => t.id === 't3')?.role).toBe('other');
    expect(roleUpdated.filter(t => t.id !== 't3')).toEqual(before.filter(t => t.id !== 't3'));
    expect(before).toEqual(snapshot);
  });

  it('compares canonical turn fields regardless of key order or confidence', () => {
    const a: VoiceTurn[] = [{ id: 't1', speakerId: '1', role: 'doctor', text: 'Hi', startMs: 0, endMs: 900, speakerConfidence: 0.4 }];
    const b: VoiceTurn[] = [{ endMs: 900, text: 'Hi', role: 'doctor', speakerId: '1', startMs: 0, id: 't1', speakerConfidence: 0.9 }];
    expect(sameTurns(a, b)).toBe(true);
    expect(sameTurns([{ id: 't1', speakerId: '1', role: 'unknown', text: 'Hi' }], [{ id: 't1', speakerId: '1', role: 'unknown', text: 'Hi' }])).toBe(true);

    expect(sameTurns(a, [{ ...a[0], text: 'Hello' }])).toBe(false);
    expect(sameTurns(a, [{ ...a[0], role: 'patient' }])).toBe(false);
    expect(sameTurns(a, [{ ...a[0], speakerId: '2' }])).toBe(false);
    expect(sameTurns(a, [{ ...a[0], id: 't2' }])).toBe(false);
    expect(sameTurns(a, [{ ...a[0], startMs: 1 }])).toBe(false);
    expect(sameTurns(a, [{ ...a[0], endMs: 901 }])).toBe(false);
    expect(sameTurns(a, [])).toBe(false);
    expect(sameTurns(a, [...a, { ...a[0], id: 't2' }])).toBe(false);
  });

  it('formats audio timestamps and never invents time for invalid values', () => {
    expect(formatTurnTime(0)).toBe('00:00');
    expect(formatTurnTime(1500)).toBe('00:01');
    expect(formatTurnTime(61000)).toBe('01:01');
    expect(formatTurnTime(3599999)).toBe('59:59');
    expect(formatTurnTime(3600000)).toBe('1:00:00');
    expect(formatTurnTime(3723000)).toBe('1:02:03');
    expect(formatTurnTime(undefined)).toBe('');
    expect(formatTurnTime(-1)).toBe('');
    expect(formatTurnTime(Number.NaN)).toBe('');
    expect(formatTurnTime(Number.POSITIVE_INFINITY)).toBe('');
  });
});
