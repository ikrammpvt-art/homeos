import type { VoiceTurn, VoiceTurnRole } from '../services/voiceConsultationService';

export { synthesisFillMode, toggleRubricSelection, defaultSelectedRubricIds, groupRubricRoleLabel } from './voiceAnalysis';
export type { SynthesisFillMode } from './voiceAnalysis';

export const VOICE_ROLE_OPTIONS: Array<{ value: VoiceTurnRole; label: string }> = [
  { value: 'doctor', label: 'Doctor' },
  { value: 'patient', label: 'Patient' },
  { value: 'caregiver', label: 'Caregiver' },
  { value: 'other', label: 'Other' },
  { value: 'unknown', label: 'Unknown' },
];

const ROLE_LABELS: Record<'doctor' | 'patient' | 'caregiver' | 'other', string> = {
  doctor: 'Doctor',
  patient: 'Patient',
  caregiver: 'Caregiver',
  other: 'Other',
};

/** Fallback name for a diarization speaker before (or without) an assigned role. */
export function speakerIdentityLabel(speakerId: string): string {
  const id = String(speakerId ?? '').trim();
  if (!id || id.toLowerCase() === 'unknown') return 'Unknown speaker';
  if (/^\d+$/.test(id)) return `Speaker ${Number(id)}`;
  return `Speaker ${id}`;
}

/** Role-based label when the doctor assigned one; otherwise the neutral speaker name. */
export function speakerLabel(turn: VoiceTurn): string {
  const role = turn?.role;
  if (role === 'doctor' || role === 'patient' || role === 'caregiver' || role === 'other') {
    return ROLE_LABELS[role];
  }
  return speakerIdentityLabel(turn?.speakerId ?? '');
}

/** Speaker-labelled transcript in turn order, skipping blank text. */
export function formatTranscriptText(turns: VoiceTurn[]): string {
  const lines: string[] = [];
  for (const turn of Array.isArray(turns) ? turns : []) {
    if (!turn) continue;
    const text = String(turn.text ?? '').trim();
    if (!text) continue;
    lines.push(`${speakerLabel(turn)}: ${text}`);
  }
  return lines.join('\n');
}

/** Distinct speaker ids in first appearance order. */
export function uniqueSpeakerIds(turns: VoiceTurn[]): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const turn of Array.isArray(turns) ? turns : []) {
    if (!turn) continue;
    const id = String(turn.speakerId ?? '').trim();
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

/** Assign a role to every turn of one speaker without mutating the input. */
export function applySpeakerRole(turns: VoiceTurn[], speakerId: string, role: VoiceTurnRole): VoiceTurn[] {
  const target = String(speakerId ?? '').trim();
  return (Array.isArray(turns) ? turns : []).map(turn => (
    turn && String(turn.speakerId ?? '').trim() === target ? { ...turn, role } : turn
  ));
}

export function updateTurnText(turns: VoiceTurn[], id: string, text: string): VoiceTurn[] {
  return (Array.isArray(turns) ? turns : []).map(turn => (turn && turn.id === id ? { ...turn, text } : turn));
}

export function updateTurnRole(turns: VoiceTurn[], id: string, role: VoiceTurnRole): VoiceTurn[] {
  return (Array.isArray(turns) ? turns : []).map(turn => (turn && turn.id === id ? { ...turn, role } : turn));
}

/** Compare the fields saved on the transcript, ignoring object key order and display-only confidence. */
export function sameTurns(a: VoiceTurn[], b: VoiceTurn[]): boolean {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i];
    const right = b[i];
    if (!left || !right) return false;
    if (left.id !== right.id) return false;
    if (left.speakerId !== right.speakerId) return false;
    if (left.role !== right.role) return false;
    if (left.text !== right.text) return false;
    if (left.startMs !== right.startMs) return false;
    if (left.endMs !== right.endMs) return false;
  }
  return true;
}

/** Audio timestamp as mm:ss (or h:mm:ss after an hour); invalid values show nothing. */
export function formatTurnTime(ms?: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
  const totalSeconds = Math.floor(ms / 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  const seconds = totalSeconds % 60;
  const hours = Math.floor(totalSeconds / 3600);
  if (hours > 0) {
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(Math.floor(totalSeconds / 60))}:${pad(seconds)}`;
}
