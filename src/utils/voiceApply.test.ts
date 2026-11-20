import { describe, it, expect } from 'vitest';
import { planApplyFill, planSaveTranscript, planSaveVoiceDraft, buildVoiceCaseRecord, TRANSCRIPT_BOX, SYNTHESIS_BOX } from './voiceApply';
import type { CaseHistoryNotes } from '../types';

const history = (extra: Partial<CaseHistoryNotes> = {}): CaseHistoryNotes => ({
  caseTakingMode: 'R',
  chiefComplaints: 'typed by the doctor',
  associatedComplaints: 'also typed',
  ongoingMedicine: 'Nux 30',
  familyHistory: '',
  sexualAndSurgicalHistory: '',
  diseaseHistoryAndPattern: '',
  turningAndTriggeringPoints: '',
  investigationDietAdvised: '',
  medicinePrescribedNotes: '',
  rubricAndGesture: 'Mind - Anger',
  remediesAndReviewCase: '',
  summaryOfTheCase: '',
  feesSpecialInstructionSos: '',
  ...extra,
});

const record = buildVoiceCaseRecord(
  { raw: 'mere sir mein tendars ke paiches', corrected: 'Mere sir mein tenderness ke patches.', approved: 'Mere sir mein tenderness ke patches aa rahe hain.' },
  { caseSynthesis: 'Chief complaints\n- Headache', extractedRubrics: [{ full_path: 'Head - Pain', chapter: 'Head', evidence: 'sir mein dard' }], aiModelUsed: 'Google Gemini (x)' },
  'en-IN',
  new Date('2026-11-17T10:00:00Z'),
);

describe('planApplyFill', () => {
  it('changes only the two boxes and the voice record; every other field is untouched', () => {
    const before = history();
    const plan = planApplyFill(before, 'Mere sir mein tenderness ke patches aa rahe hain.', 'Chief complaints\n- Headache', record);
    expect(plan.needsConfirm).toBe(false);
    expect(plan.caseHistory.audioTranscript).toBe('Mere sir mein tenderness ke patches aa rahe hain.');
    expect(plan.caseHistory.summaryOfTheCase).toBe('Chief complaints\n- Headache');
    expect(plan.caseHistory.voiceCase).toBe(record);
    const { audioTranscript, summaryOfTheCase, voiceCase, ...rest } = plan.caseHistory;
    const { audioTranscript: _a, summaryOfTheCase: _s, voiceCase: _v, ...restBefore } = before;
    expect(rest).toEqual(restBefore);
    expect(before.audioTranscript).toBeUndefined();
  });

  it('asks first when a box already holds different text, and names the box', () => {
    const typed = history({ summaryOfTheCase: 'My own notes', audioTranscript: 'old transcript' });
    const plan = planApplyFill(typed, 'new transcript', 'new synthesis', record);
    expect(plan.needsConfirm).toBe(true);
    expect(plan.replaces).toEqual([TRANSCRIPT_BOX, SYNTHESIS_BOX]);
    const onlyOne = planApplyFill(history({ summaryOfTheCase: 'My own notes' }), 'new transcript', 'new synthesis', record);
    expect(onlyOne.replaces).toEqual([SYNTHESIS_BOX]);
  });

  it('does not ask when the box already holds the same text, and keeps a box when there is nothing to put in it', () => {
    const same = history({ summaryOfTheCase: 'new synthesis', audioTranscript: 'new transcript' });
    expect(planApplyFill(same, ' new transcript ', 'new synthesis', record).needsConfirm).toBe(false);
    const empty = planApplyFill(history({ summaryOfTheCase: 'My own notes' }), 'new transcript', '', record);
    expect(empty.needsConfirm).toBe(false);
    expect(empty.caseHistory.summaryOfTheCase).toBe('My own notes');
  });
});

describe('planSaveTranscript', () => {
  it('saves only the reviewed transcript and voice record, never a synthesis', () => {
    const before = history({ summaryOfTheCase: 'Doctor\'s own summary' });
    const plan = planSaveTranscript(before, 'Mera sar dard kar raha hai.', record);
    expect(plan.needsConfirm).toBe(false);
    expect(plan.caseHistory.audioTranscript).toBe('Mera sar dard kar raha hai.');
    expect(plan.caseHistory.summaryOfTheCase).toBe("Doctor's own summary");
    expect(plan.caseHistory.voiceCase).toBe(record);
  });

  it('asks before replacing a different saved transcript, but names only that field', () => {
    const plan = planSaveTranscript(history({ audioTranscript: 'old words', summaryOfTheCase: 'keep this' }), 'new words', record);
    expect(plan.needsConfirm).toBe(true);
    expect(plan.replaces).toEqual([TRANSCRIPT_BOX]);
    expect(plan.caseHistory.summaryOfTheCase).toBe('keep this');
  });
});

describe('planSaveVoiceDraft', () => {
  it('saves the raw transcript and refined draft, without touching other case-paper fields', () => {
    const before = history({ chiefComplaints: 'Doctor-entered complaint', summaryOfTheCase: 'Older draft' });
    const plan = planSaveVoiceDraft(before, 'Words checked by doctor', 'Refined draft checked by doctor', record);
    expect(plan.replaces).toEqual([SYNTHESIS_BOX]);
    expect(plan.caseHistory.audioTranscript).toBe('Words checked by doctor');
    expect(plan.caseHistory.summaryOfTheCase).toBe('Refined draft checked by doctor');
    expect(plan.caseHistory.chiefComplaints).toBe('Doctor-entered complaint');
  });
});

describe('buildVoiceCaseRecord', () => {
  it('keeps raw, corrected and approved apart, with the rubrics and their evidence', () => {
    expect(record.rawTranscript).toBe('mere sir mein tendars ke paiches');
    expect(record.correctedTranscript).toBe('Mere sir mein tenderness ke patches.');
    expect(record.approvedTranscript).toBe('Mere sir mein tenderness ke patches aa rahe hain.');
    expect(record.rubrics).toEqual([{ full_path: 'Head - Pain', chapter: 'Head', evidence: 'sir mein dard' }]);
    expect(record.analysedAt).toBe('2026-11-17T10:00:00.000Z');
    expect(record.language).toBe('en-IN');
  });
});
