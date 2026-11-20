/**
 * Apply Fill (voice window): exactly two case-paper boxes change, Voice Audio Transcript and
 * Case Synthesis & Miasmatic Totality, plus the visit's own voice record (raw / corrected / approved
 * transcript, synthesis, rubrics) that no screen edits. Every other field is copied through untouched.
 * The rules live here, away from the screen, so they can be tested.
 */
import type { CaseHistoryNotes, VoiceCaseRecord } from '../types';

export interface ApplyFillPlan {
  /** True when a box already holds different text that the doctor typed or filled earlier. */
  needsConfirm: boolean;
  /** Names of the boxes whose existing text would be replaced. */
  replaces: string[];
  /** The visit's case history with only the two boxes and the voice record changed. */
  caseHistory: CaseHistoryNotes;
}

export const TRANSCRIPT_BOX = 'Voice Audio Transcript';
export const SYNTHESIS_BOX = 'Case Synthesis & Miasmatic Totality';

const clean = (value: unknown) => String(value ?? '').trim();

/** What Apply Fill would write, and whether it must ask first. Nothing is saved here. */
export function planApplyFill(
  caseHistory: CaseHistoryNotes,
  approvedTranscript: string,
  synthesis: string,
  record: VoiceCaseRecord,
): ApplyFillPlan {
  const transcript = clean(approvedTranscript);
  const summary = clean(synthesis);
  const replaces: string[] = [];
  const oldTranscript = clean(caseHistory.audioTranscript);
  const oldSummary = clean(caseHistory.summaryOfTheCase);
  if (transcript && oldTranscript && oldTranscript !== transcript) replaces.push(TRANSCRIPT_BOX);
  if (summary && oldSummary && oldSummary !== summary) replaces.push(SYNTHESIS_BOX);
  return {
    needsConfirm: replaces.length > 0,
    replaces,
    caseHistory: {
      ...caseHistory,
      ...(transcript ? { audioTranscript: transcript } : {}),
      ...(summary ? { summaryOfTheCase: summary } : {}),
      voiceCase: record,
    },
  };
}

/**
 * Save a doctor-reviewed transcript without any AI analysis. Only the transcript and its voice record
 * change; the doctor's existing case synthesis and every other case-paper field stay untouched.
 */
export function planSaveTranscript(
  caseHistory: CaseHistoryNotes,
  approvedTranscript: string,
  record: VoiceCaseRecord,
): ApplyFillPlan {
  const transcript = clean(approvedTranscript);
  const oldTranscript = clean(caseHistory.audioTranscript);
  const replaces = transcript && oldTranscript && oldTranscript !== transcript ? [TRANSCRIPT_BOX] : [];
  return {
    needsConfirm: replaces.length > 0,
    replaces,
    caseHistory: {
      ...caseHistory,
      ...(transcript ? { audioTranscript: transcript } : {}),
      voiceCase: record,
    },
  };
}

/** Save the editable raw transcript and the separately editable, doctor-reviewed refined draft. */
export function planSaveVoiceDraft(
  caseHistory: CaseHistoryNotes,
  approvedTranscript: string,
  draft: string,
  record: VoiceCaseRecord,
): ApplyFillPlan {
  const transcript = clean(approvedTranscript);
  const summary = clean(draft);
  const replaces: string[] = [];
  if (transcript && clean(caseHistory.audioTranscript) && clean(caseHistory.audioTranscript) !== transcript) replaces.push(TRANSCRIPT_BOX);
  if (summary && clean(caseHistory.summaryOfTheCase) && clean(caseHistory.summaryOfTheCase) !== summary) replaces.push(SYNTHESIS_BOX);
  return {
    needsConfirm: replaces.length > 0,
    replaces,
    caseHistory: {
      ...caseHistory,
      ...(transcript ? { audioTranscript: transcript } : {}),
      ...(summary ? { summaryOfTheCase: summary } : {}),
      voiceCase: record,
    },
  };
}

export interface ReviewedTranscript {
  raw: string;
  corrected: string;
  approved: string;
}

/** The visit's voice record: everything the consultation produced, kept with the visit for later reading. */
export function buildVoiceCaseRecord(
  reviewed: ReviewedTranscript,
  analysis: { caseSynthesis?: string; extractedRubrics?: { full_path: string; chapter: string; evidence?: string }[]; aiModelUsed?: string },
  language: string,
  now: Date = new Date(),
): VoiceCaseRecord {
  return {
    rawTranscript: clean(reviewed.raw),
    correctedTranscript: clean(reviewed.corrected),
    approvedTranscript: clean(reviewed.approved),
    caseSynthesis: clean(analysis.caseSynthesis),
    rubrics: (analysis.extractedRubrics || []).map(r => ({
      full_path: r.full_path, chapter: r.chapter, ...(r.evidence ? { evidence: r.evidence } : {}),
    })),
    language,
    analysedAt: now.toISOString(),
    ...(analysis.aiModelUsed ? { aiModelUsed: analysis.aiModelUsed } : {}),
  };
}
