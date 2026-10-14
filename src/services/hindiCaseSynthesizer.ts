import { apiFetch } from './apiClient';
import type { PatientConsent } from '../types';
export interface ExtractedRubricItem {
  id: number;
  chapter: string;
  rubric_name: string;
  full_path: string;
  remedy_count: number;
  source?: string;
}

export interface HindiCaseAnalysisResult {
  warning?: string;
  speakerSegments?: Array<{ speaker: string; role: 'Doctor' | 'Patient' | 'Unknown'; text: string }>;
  rawTranscript: string;
  reconstructedTranscript?: string;
  hindiSummary: string;
  englishSummary: string;
  chiefComplaints: {
    location: string;
    sensation: string;
    modalities: string;
    concomitant: string;
  };
  physicalGenerals: {
    appetite: string;
    thirst: string;
    craving: string;
    aversion: string;
    urine: string;
    stool: string;
    perspiration: string;
    sleep: string;
    dream: string;
    sex: string; // Thermals
  };
  mindLanguages: {
    howAndWhy: string;
    listening: string;
    speaking: string;
    understanding: string;
    watching: string;
    analysis: string;
    smell: string;
    taste: string;
    feeling: string;
  };
  caseHistory: {
    ongoingMedicine: string;
    familyHistory: string;
    sexualAndSurgicalHistory: string;
    diseaseHistoryAndPattern: string;
    turningAndTriggeringPoints: string;
    investigationDietAdvised: string;
    medicinePrescribedNotes: string;
    rubricAndGesture: string;
    remediesAndReviewCase: string;
    summaryOfTheCase: string;
    feesSpecialInstructionSos: string;
  };
  topRemedies: Array<{
    name: string;
    potency: string;
    matchScore: number;
    hindiRationale: string;
    englishRationale: string;
    rubricsMatched: string[];
    aiHighlight?: string;
  }>;
  extractedRubrics?: ExtractedRubricItem[];
  aiModelUsed?: string;
}

export interface VoiceAnalysisPayload {
  audioBase64?: string;
  transcript?: string;
  mimeType?: string;
  language?: string;
}

async function voiceResponse(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    throw new Error(data.message || data.error || 'Voice processing failed. Please retry.');
  }
  return data;
}

export async function checkVoiceReadiness(patientId: string) {
  await voiceResponse(await apiFetch(`/api/ai-voice-analyze?patientId=${encodeURIComponent(patientId)}`, { signal: AbortSignal.timeout(15000) }));
}

export async function recordVoiceConsent(patientId: string, consent: PatientConsent): Promise<PatientConsent> {
  const data = await voiceResponse(await apiFetch('/api/ai-voice-analyze', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ patientId, consent }),
  }));
  return data.consent;
}

export async function analyzeVoiceRecording(payload: VoiceAnalysisPayload, patientId: string, signal: AbortSignal): Promise<HindiCaseAnalysisResult> {
  const data = await voiceResponse(await apiFetch('/api/ai-voice-analyze', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ ...payload, patientId }),
  }));
  if (!data.result || typeof data.result.rawTranscript !== 'string' || !data.result.rawTranscript.trim()) {
    throw new Error('No speech was captured. Check the microphone and record again.');
  }
  return data.result as HindiCaseAnalysisResult;
}

export function analyzeHindiConsultation(transcript: string): HindiCaseAnalysisResult {
  return {
    rawTranscript: transcript,
    aiModelUsed: 'Transcript retained for doctor review',
    hindiSummary: '', englishSummary: '',
    chiefComplaints: { location: '', sensation: '', modalities: '', concomitant: '' },
    physicalGenerals: { appetite: '', thirst: '', craving: '', aversion: '', urine: '', stool: '', perspiration: '', sleep: '', dream: '', sex: '' },
    mindLanguages: { howAndWhy: '', listening: '', speaking: '', understanding: '', watching: '', analysis: '', smell: '', taste: '', feeling: '' },
    caseHistory: { ongoingMedicine: '', familyHistory: '', sexualAndSurgicalHistory: '', diseaseHistoryAndPattern: '', turningAndTriggeringPoints: '', investigationDietAdvised: '', medicinePrescribedNotes: '', rubricAndGesture: '', remediesAndReviewCase: '', summaryOfTheCase: '', feesSpecialInstructionSos: '' },
    topRemedies: [], extractedRubrics: [],
  };
}

export async function analyzeHindiConsultationAsync(
  transcript: string,
  language: string = 'hi-IN',
  timeoutMs: number = 5000,
  patientId?: string,
): Promise<HindiCaseAnalysisResult> {
  if (!transcript.trim() || !patientId) return analyzeHindiConsultation(transcript);
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), timeoutMs);
  try {
    const response = await apiFetch('/api/ai-voice-analyze', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: abortController.signal, body: JSON.stringify({ transcript, language, patientId }),
    });
    if (response.ok) {
      const data = await response.json();
      if (data.success && data.result) return data.result as HindiCaseAnalysisResult;
    }
  } catch {
    return analyzeHindiConsultation(transcript);
  } finally {
    clearTimeout(timer);
  }
  return analyzeHindiConsultation(transcript);
}
