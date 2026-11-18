// Shapes of the AI case analysis. The analysis itself runs on the server (/api/ai-voice-analyze).
// There is deliberately no local fallback: made-up case notes must never reach a patient's record.

export interface ExtractedRubricItem {
  id: number;
  chapter: string;
  rubric_name: string;
  full_path: string;
  remedy_count: number;
  source?: string;
  /** The patient's own words from the transcript that the AI gave as support for this rubric. */
  evidence?: string;
}

export interface HindiCaseAnalysisResult {
  rawTranscript: string;
  reconstructedTranscript?: string;
  /** Detailed clinical synthesis from the whole consultation; empty when the AI could not write one. */
  caseSynthesis?: string;
  /** One line for the banner: the patient's main problem, severity and main modalities. */
  highlightedProblem?: string;
  /** Whether the Full Transcript has Doctor / Patient labels on every line, some lines, or none. */
  speakerLabels?: 'all' | 'some' | 'none' | 'off';
  /** Why the AI part did or did not help: ok, the server has no AI key, or the AI call failed. */
  aiStatus?: 'ok' | 'no-key' | 'failed';
  /** Short reasons the AI tries failed ("http-429", "timeout", ...); see utils/voiceAiProblems.ts. */
  aiProblems?: string[];
  /** Language the speech service reported, and whether the audio was sent a second time as Hindi. */
  whisperLanguage?: string;
  hindiSecondPass?: boolean;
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
