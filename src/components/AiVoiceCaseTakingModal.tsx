import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Mic, Minimize2, Pause, Play, RotateCcw, X } from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import { useVoiceSession } from '../context/VoiceSessionContext';
import { formatFullName } from '../utils/names';
import { VOICE_LANGUAGES } from '../utils/voiceLanguages';
import { formatClock, type Point } from '../utils/voicePill';
import { levelFromRms } from '../utils/voicePieces';
import { formatTranscriptText, sameTurns, synthesisFillMode, toggleRubricSelection } from '../utils/voiceTurns';
import {
  ChunkedVoiceRecorder,
  chunkedRecordingSupported,
  type RecordedPiece,
  type RecorderUpdate,
} from '../services/chunkedVoiceRecorder';
import { deleteSession, listSessions, type SavedSession } from '../services/voiceRecordingStore';
import {
  analyzeVoiceTranscript,
  compareVoiceRemedies,
  getAssemblyJobStatus,
  loadLatestVoiceAnalysis,
  loadVoiceTranscript,
  markSynthesisApplied,
  saveDiarizedTranscript,
  saveReviewedTurns,
  saveVoiceAnalysis,
  startAssemblyJob,
  updateAnalysisSelectedRubrics,
  uploadVoicePieces,
  type RemedyComparison,
  type RubricGroup,
  type UnmatchedItem,
  type VoiceAnalysisPayload,
  type VoiceAnalysisRecord,
  type VoiceJobStatus,
  type VoiceTranscriptRecord,
  type VoiceTurn,
} from '../services/voiceConsultationService';
import { VoiceRecordingPill, VoiceWave, type PillState } from './voice/VoiceRecordingPill';
import { VoiceTranscriptReview } from './voice/VoiceTranscriptReview';
import {
  CaseSynthesisPanel,
  RemedyComparisonPanel,
  SuggestedRubricsPanel,
  UnmatchedPanel,
  type SynthesisPanelState,
} from './voice/VoiceAnalysisPanels';
import type { OpdVisit } from '../types';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

type ActiveTab = 'transcript' | 'synthesis' | 'rubrics' | 'remedy' | 'unmatched';
type ProcessStep = 'preparing' | 'uploading' | 'starting' | 'transcribing' | 'saving';
type ProcessError = { step: ProcessStep; message: string };
type FooterTone = 'neutral' | 'progress' | 'success' | 'error';

const PROCESS_STAGES: Array<{ step: ProcessStep; label: string }> = [
  { step: 'uploading', label: 'Uploading recording' },
  { step: 'starting', label: 'Starting speaker detection' },
  { step: 'transcribing', label: 'Transcribing and detecting speakers' },
];

const TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'transcript', label: 'Transcript' },
  { id: 'synthesis', label: 'Case Synthesis' },
  { id: 'rubrics', label: 'Suggested Rubrics' },
  { id: 'remedy', label: 'Remedy Comparison' },
  { id: 'unmatched', label: 'Unmatched / Unclear' },
];

const NOT_SET_UP_MESSAGE = 'AssemblyAI is not set up on the server. Ask the clinic owner to add the ASSEMBLYAI_API_KEY secret.';
const FAST_POLL_MS = 1500;
const SLOW_POLL_MS = 3000;
const ERROR_POLL_MS = 2000;
const FAST_POLL_ATTEMPTS = 8;

function nextPollDelay(attempt: number): number {
  return attempt < FAST_POLL_ATTEMPTS ? FAST_POLL_MS : SLOW_POLL_MS;
}

function processStepLabel(step: ProcessStep): string {
  if (step === 'preparing') return 'Finishing recording';
  if (step === 'uploading') return 'Uploading recording';
  if (step === 'starting') return 'Starting speaker detection';
  if (step === 'transcribing') return 'Transcribing and detecting speakers';
  return 'Saving transcript';
}

function speechFailureMessage(code?: string): string {
  if (code === 'NOT_SET_UP') return NOT_SET_UP_MESSAGE;
  if (code === 'NO_SPEECH') return 'No speech was heard in the recording.';
  if (code === 'PROVIDER_ERROR') return 'AssemblyAI could not process this recording. Try again.';
  if (code === 'RESULT_TOO_LARGE') return 'The transcript is too large to save.';
  return 'The recording could not be processed. Try again.';
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message.trim() ? err.message.trim() : fallback;
}

function sameIdList(left: number[], right: number[]): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function formatTime(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

const primaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-teal-800 px-4 text-sm font-semibold text-white transition-colors hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 dark:bg-teal-700 dark:hover:bg-teal-600 dark:focus-visible:ring-teal-400 dark:focus-visible:ring-offset-slate-900';
const secondaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 text-sm font-semibold text-slate-800 dark:text-slate-200 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 dark:focus-visible:ring-teal-400 dark:focus-visible:ring-offset-slate-900';
const fieldClass = 'min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:focus-visible:ring-teal-400 disabled:cursor-not-allowed disabled:opacity-60';
const alertClass = 'rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-900 dark:text-rose-200';
const amberAlertClass = 'rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-sm text-amber-900 dark:text-amber-200';

export const AiVoiceCaseTakingModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const { currentVisit, currentVisitId, visits, patients, selectedPatient, updateVisit } = useClinic();
  const { focusToken, setBusy } = useVoiceSession();

  // The recording belongs to the visit that was open when this window opened. All writes target
  // that visit ID even if the doctor moves around the app while recording or processing.
  const shownVisitId = currentVisitId || currentVisit?.id || null;
  const [boundVisitId] = useState<string | null>(() => shownVisitId);
  const boundVisit = visits.find(visit => visit.id === boundVisitId);
  const boundPatient = patients.find(patient => patient.id === boundVisit?.patientId);
  const boundName = boundPatient ? formatFullName(boundPatient, { withTitle: false }) : 'this patient';
  const latestVisitRef = useRef<OpdVisit | undefined>(boundVisit);
  latestVisitRef.current = boundVisit;
  const clinicIdRef = useRef('');
  clinicIdRef.current = boundVisit?.clinicId || boundPatient?.clinicId || selectedPatient?.clinicId || '';

  const [language, setLanguage] = useState('en-IN');
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState('');
  const [loadNonce, setLoadNonce] = useState(0);

  const [transcript, setTranscript] = useState<VoiceTranscriptRecord | null>(null);
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [originalTurns, setOriginalTurns] = useState<VoiceTurn[]>([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('transcript');

  const [analysisRow, setAnalysisRow] = useState<VoiceAnalysisRecord | null>(null);
  const [selectedRubricIds, setSelectedRubricIds] = useState<number[]>([]);
  const [remedyComparison, setRemedyComparison] = useState<RemedyComparison | null>(null);
  const [synthesisState, setSynthesisState] = useState<SynthesisPanelState | null>(null);
  const [isAnalysing, setIsAnalysing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [recalculating, setRecalculating] = useState(false);
  const [recalcError, setRecalcError] = useState('');
  const [isSavingTranscript, setIsSavingTranscript] = useState(false);
  const [saveError, setSaveError] = useState('');

  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [micLost, setMicLost] = useState(false);
  const [soundDetected, setSoundDetected] = useState(false);
  const [micError, setMicError] = useState('');

  const [processStep, setProcessStep] = useState<ProcessStep | null>(null);
  const [processError, setProcessError] = useState<ProcessError | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [pieces, setPieces] = useState<RecordedPiece[] | null>(null);
  const [piecesSessionId, setPiecesSessionId] = useState<string | null>(null);
  const [piecesLanguage, setPiecesLanguage] = useState('en-IN');

  const [savedRecording, setSavedRecording] = useState<SavedSession | null>(null);
  const [pendingError, setPendingError] = useState('');
  const [pendingRefresh, setPendingRefresh] = useState(0);
  const [statusNotice, setStatusNotice] = useState('');

  const [isMinimized, setIsMinimized] = useState(false);
  const [pillFollow, setPillFollow] = useState<Point | null>(null);
  const [morphFrom, setMorphFrom] = useState<DOMRect | null>(null);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const runIdRef = useRef(0);
  const analysisRunIdRef = useRef(0);
  const recalcSeqRef = useRef(0);
  const recorderRef = useRef<ChunkedVoiceRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordingTimeRef = useRef(0);
  const levelRef = useRef(0);
  const soundRef = useRef(false);
  const isRecordingRef = useRef(false);
  const isPausedRef = useRef(false);
  const processStepRef = useRef<ProcessStep | null>(processStep);
  const isAnalysingRef = useRef(isAnalysing);
  const isSavingTranscriptRef = useRef(isSavingTranscript);
  processStepRef.current = processStep;
  isAnalysingRef.current = isAnalysing;
  isSavingTranscriptRef.current = isSavingTranscript;
  const resumeBusyRef = useRef(false);
  const stopBusyRef = useRef(false);
  const closeModalRef = useRef<() => void>(() => {});
  const stopRecordingRef = useRef<() => void>(() => {});
  const panelRef = useRef<HTMLDivElement>(null);
  const headerDrag = useRef<Point | null>(null);
  const expandFrom = useRef<DOMRect | null>(null);
  const getLevel = useRef(() => levelRef.current).current;

  const localDirty = Boolean(transcript) && !sameTurns(turns, transcript?.reviewed_turns ?? []);
  const revisionOutdated = transcript && analysisRow
    ? analysisRow.transcript_revision !== transcript.revision
    : Boolean(analysisRow);
  const analysisOutdated = Boolean(analysisRow) && (revisionOutdated || localDirty);
  const pillActive = isRecording || processStep !== null || isAnalysing;
  const busy = pillActive || isSavingTranscript;
  const isProcessing = processStep !== null;
  const recorderSupported = chunkedRecordingSupported();

  const currentSummary = boundVisit?.caseHistory?.summaryOfTheCase ?? '';
  const rubricGroups: RubricGroup[] = analysisRow && Array.isArray(analysisRow.analysis?.rubricGroups)
    ? analysisRow.analysis.rubricGroups
    : [];
  const unmatchedItems: UnmatchedItem[] = analysisRow && Array.isArray(analysisRow.analysis?.unmatched)
    ? analysisRow.analysis.unmatched
    : [];
  const repertoryUnavailable = Boolean(analysisRow?.analysis?.repertoryUnavailable);
  const legacyTranscript = !transcript ? String(boundVisit?.caseHistory?.audioTranscript ?? '').trim() : '';

  const clearRecordingTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const patchBoundCaseHistory = (patch: Partial<OpdVisit['caseHistory']>): boolean => {
    if (!boundVisitId) return false;
    const current = latestVisitRef.current;
    if (!current || current.id !== boundVisitId) return false;
    const nextHistory = { ...current.caseHistory, ...patch };
    latestVisitRef.current = { ...current, caseHistory: nextHistory };
    updateVisit(boundVisitId, { caseHistory: nextHistory });
    return true;
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      runIdRef.current += 1;
      analysisRunIdRef.current += 1;
      recalcSeqRef.current += 1;
      clearRecordingTimer();
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      const recorder = recorderRef.current;
      if (recorder && isRecordingRef.current) {
        try {
          recorder.hold();
        } catch {
          // Mic cleanup is best effort on unmount.
        }
      }
      recorderRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setBusy(busy);
  }, [busy, setBusy]);

  useEffect(() => () => setBusy(false), [setBusy]);

  useEffect(() => {
    if (focusToken) {
      setIsMinimized(false);
      setPillFollow(null);
    }
  }, [focusToken]);

  useEffect(() => {
    if (!isOpen) {
      setIsMinimized(false);
      setPillFollow(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isMinimized && !pillActive) {
      setIsMinimized(false);
      setPillFollow(null);
    }
  }, [isMinimized, pillActive]);

  useLayoutEffect(() => {
    const el = panelRef.current;
    const from = expandFrom.current;
    expandFrom.current = null;
    if (isMinimized || !el || !from || !el.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const to = el.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    el.animate(
      [
        {
          transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width}, ${from.height / to.height})`,
          borderRadius: '999px',
          opacity: 0.4,
        },
        { transform: 'none', borderRadius: '12px', opacity: 1 },
      ],
      { duration: 420, easing: 'cubic-bezier(.2,.9,.25,1.02)' },
    );
  }, [isMinimized]);

  // Load saved transcript and the latest analysis for the bound visit.
  useEffect(() => {
    if (!isOpen) return;
    if (recorderRef.current || isRecordingRef.current) return;
    const seq = ++loadSeqRef.current;
    setLoadError('');
    setSaveError('');
    setAnalysisError('');
    setProcessError(null);
    setRecalcError('');
    setRecalculating(false);
    setStatusNotice('');
    if (!boundVisitId) {
      setTranscript(null);
      setTurns([]);
      setOriginalTurns([]);
      setAnalysisRow(null);
      setSelectedRubricIds([]);
      setRemedyComparison(null);
      setSynthesisState(null);
      setLoadState('ready');
      return;
    }
    setLoadState('loading');
    const load = async () => {
      try {
        const row = await loadVoiceTranscript(boundVisitId);
        const latestAnalysis = row ? await loadLatestVoiceAnalysis(row.id) : null;
        if (!mountedRef.current || seq !== loadSeqRef.current) return;
        setTranscript(row);
        setTurns(Array.isArray(row?.reviewed_turns) ? row.reviewed_turns : []);
        setOriginalTurns(Array.isArray(row?.original_turns) ? row.original_turns : []);
        if (row && VOICE_LANGUAGES.some(item => item.value === row.language)) {
          setLanguage(row.language);
        }
        if (latestAnalysis) {
          const stored = latestAnalysis.analysis ?? null;
          const storedComparison = stored?.remedyComparison ?? null;
          const rawSelected = Array.isArray(latestAnalysis.selected_rubric_ids)
            ? latestAnalysis.selected_rubric_ids
            : (storedComparison?.selectedRubricIds ?? []);
          const selected = rawSelected.filter((id): id is number => typeof id === 'number' && Number.isInteger(id));
          const comparisonMatches = Boolean(
            storedComparison
            && Array.isArray(storedComparison.selectedRubricIds)
            && sameIdList(storedComparison.selectedRubricIds, selected),
          );
          setAnalysisRow(latestAnalysis);
          setSelectedRubricIds(selected);
          setRemedyComparison(comparisonMatches ? storedComparison : null);
          const generated = String(stored?.caseSynthesis ?? '');
          const current = latestVisitRef.current?.caseHistory?.summaryOfTheCase ?? '';
          const mode = synthesisFillMode(current, generated);
          setSynthesisState(mode === 'empty' ? 'empty' : mode === 'same' ? 'applied' : 'proposed');
        } else {
          setAnalysisRow(null);
          setSelectedRubricIds([]);
          setRemedyComparison(null);
          setSynthesisState(null);
        }
        recalcSeqRef.current += 1;
        setActiveTab('transcript');
        setLoadState('ready');
      } catch (err) {
        if (!mountedRef.current || seq !== loadSeqRef.current) return;
        setLoadError(errorMessage(err, 'The saved voice data could not be loaded. Try again.'));
        setLoadState('error');
      }
    };
    void load();
  }, [isOpen, boundVisitId, loadNonce]);

  // Pending recordings kept on this device for this visit.
  useEffect(() => {
    if (!isOpen || !boundVisitId) return;
    if (isRecordingRef.current || processStepRef.current !== null || isAnalysingRef.current || resumeBusyRef.current) {
      return;
    }
    let alive = true;
    listSessions().then(list => {
      if (!alive || !mountedRef.current) return;
      if (isRecordingRef.current || processStepRef.current !== null || isAnalysingRef.current || resumeBusyRef.current) {
        return;
      }
      setSavedRecording(list.find(session => session.visitId === boundVisitId) ?? null);
    }).catch(() => {
      // IndexedDB may be unavailable in private windows.
    });
    return () => {
      alive = false;
    };
  }, [isOpen, boundVisitId, pendingRefresh]);

  useEffect(() => {
    if (!isProcessing) return;
    const timer = setInterval(() => setElapsedSeconds(current => current + 1), 1000);
    return () => clearInterval(timer);
  }, [isProcessing]);

  const closeModal = async () => {
    if (isSavingTranscriptRef.current) return;
    if (isRecordingRef.current && recorderRef.current) {
      if (!window.confirm('Stop recording? The recording is kept on this device and can be processed next time you open voice.')) {
        return;
      }
      const recorder = recorderRef.current;
      recorderRef.current = null;
      clearRecordingTimer();
      isRecordingRef.current = false;
      isPausedRef.current = false;
      setIsRecording(false);
      setIsPaused(false);
      setSoundDetected(false);
      soundRef.current = false;
      levelRef.current = 0;
      try {
        await recorder.stopRecording();
      } catch {
        try {
          recorder.hold();
        } catch {
          // Best effort flush on close.
        }
      }
      onClose();
      return;
    }
    if (processStepRef.current !== null) {
      if (!window.confirm('Speech processing is still running. Close anyway? The recording stays saved on this device so you can process it later.')) {
        return;
      }
      runIdRef.current += 1;
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      setProcessStep(null);
      setProcessError(null);
      onClose();
      return;
    }
    if (isAnalysingRef.current) {
      if (!window.confirm('Case analysis is still running. The transcript is saved. Close anyway and discard this analysis?')) {
        return;
      }
      analysisRunIdRef.current += 1;
      setIsAnalysing(false);
      onClose();
      return;
    }
    onClose();
  };
  closeModalRef.current = () => {
    void closeModal();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModalRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const minimize = (from: Point | null = null) => {
    setMorphFrom(from ? null : panelRef.current?.getBoundingClientRect() || null);
    setPillFollow(from);
    setIsMinimized(true);
  };

  const expandWindow = (fromIsland: DOMRect | null) => {
    expandFrom.current = fromIsland;
    setPillFollow(null);
    setIsMinimized(false);
  };

  const onHeaderPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pillActive || (event.target as HTMLElement).closest('button')) return;
    headerDrag.current = { x: event.clientX, y: event.clientY };
  };

  const onHeaderPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = headerDrag.current;
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 10) return;
    headerDrag.current = null;
    minimize({ x: event.clientX, y: event.clientY });
  };

  const handleRmsLevel = (value: number) => {
    levelRef.current = isPausedRef.current ? 0 : levelFromRms(value);
    const next = !isPausedRef.current && value > 0.01;
    if (next !== soundRef.current) {
      soundRef.current = next;
      setSoundDetected(next);
    }
  };

  const handleRecorderUpdate = (update: RecorderUpdate) => {
    if (update.micLost && isRecordingRef.current && !isPausedRef.current) {
      setMicLost(true);
      setIsPaused(true);
      isPausedRef.current = true;
      clearRecordingTimer();
      levelRef.current = 0;
      soundRef.current = false;
      setSoundDetected(false);
    }
  };

  const startRecordingTimer = () => {
    clearRecordingTimer();
    timerRef.current = setInterval(() => {
      const next = recordingTimeRef.current + 1;
      recordingTimeRef.current = next;
      setRecordingTime(next);
      recorderRef.current?.setSeconds(next);
      if (next >= 3600) {
        clearRecordingTimer();
        stopRecordingRef.current();
      }
    }, 1000);
  };

  const beginRecordingState = () => {
    setIsRecording(true);
    setIsPaused(false);
    isRecordingRef.current = true;
    isPausedRef.current = false;
    setRecordingTime(0);
    recordingTimeRef.current = 0;
    startRecordingTimer();
  };

  const startRecording = async () => {
    if (!boundVisit || !boundVisitId) {
      setMicError('Open a patient visit before recording a consultation.');
      return;
    }
    if (isRecording || isProcessing || isAnalysing || isSavingTranscript) return;
    if (!chunkedRecordingSupported()) {
      setMicError('This browser cannot record consultation audio in pieces. Use a recent browser or device that supports the recorder.');
      return;
    }
    if (transcript || turns.length > 0 || legacyTranscript) {
      const ok = window.confirm(
        'A voice transcript already exists for this visit. A new recording will replace it when you save the new transcript, and the old analysis will be marked outdated. Continue?',
      );
      if (!ok) return;
    }
    setMicError('');
    setStatusNotice('');
    setProcessError(null);
    setSaveError('');
    setAnalysisError('');
    setPendingError('');
    setRecalcError('');
    recalcSeqRef.current += 1;
    setRecalculating(false);
    try {
      const recorder = new ChunkedVoiceRecorder({
        language,
        visitId: boundVisitId,
        onUpdate: handleRecorderUpdate,
        onLevel: handleRmsLevel,
      });
      await recorder.start();
      if (!mountedRef.current) {
        try {
          recorder.hold();
        } catch {
          // Best effort cleanup.
        }
        return;
      }
      recorderRef.current = recorder;
      setPieces(null);
      setPiecesSessionId(null);
      setMicLost(false);
      setSoundDetected(false);
      soundRef.current = false;
      levelRef.current = 0;
      beginRecordingState();
    } catch (err) {
      if (!mountedRef.current) return;
      const name = (err as { name?: string } | null)?.name;
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setMicError('Microphone access was denied. Allow microphone access in your browser or system settings, then try again.');
      } else if (name === 'NotFoundError' || name === 'NotReadableError') {
        setMicError('No working microphone was found. Connect one, close other apps using it, then try again.');
      } else {
        setMicError('The microphone could not be started. Check your browser permissions and try again.');
      }
    }
  };

  const pauseRecording = () => {
    if (!isRecordingRef.current || isPausedRef.current) return;
    setIsPaused(true);
    isPausedRef.current = true;
    recorderRef.current?.pause();
    clearRecordingTimer();
    levelRef.current = 0;
    soundRef.current = false;
    setSoundDetected(false);
  };

  const resumeRecording = async () => {
    const recorder = recorderRef.current;
    if (!recorder || !isRecordingRef.current || !isPausedRef.current) return;
    const ok = await recorder.resume();
    if (!mountedRef.current) return;
    if (!ok) {
      setMicError('The microphone is still not available. Connect it and press Resume recording again, or press Stop recording to keep what was recorded.');
      return;
    }
    setMicLost(false);
    setMicError('');
    setIsPaused(false);
    isPausedRef.current = false;
    startRecordingTimer();
  };

  const persistReviewedTurns = async (): Promise<VoiceTranscriptRecord | null> => {
    if (!transcript) {
      setSaveError('Save the transcript before analysing.');
      return null;
    }
    if (!boundVisit || !boundVisitId) {
      setSaveError('This visit is no longer available. Return to the case paper and try again.');
      return null;
    }
    setIsSavingTranscript(true);
    setSaveError('');
    setStatusNotice('');
    try {
      const saved = await saveReviewedTurns(transcript.id, turns);
      if (!mountedRef.current) return saved;
      const reviewed = Array.isArray(saved.reviewed_turns) ? saved.reviewed_turns : turns;
      const patched = patchBoundCaseHistory({ audioTranscript: formatTranscriptText(reviewed) });
      if (!patched) {
        throw new Error('The transcript was saved, but this visit is no longer available to update its Voice Audio Transcript.');
      }
      setTranscript(saved);
      setTurns(reviewed);
      if (Array.isArray(saved.original_turns)) setOriginalTurns(saved.original_turns);
      setAnalysisError('');
      setStatusNotice('Transcript saved');
      return saved;
    } catch (err) {
      if (mountedRef.current) {
        setSaveError(errorMessage(err, 'The reviewed transcript could not be saved. Try again.'));
      }
      return null;
    } finally {
      if (mountedRef.current) setIsSavingTranscript(false);
    }
  };

  const completeDiarization = async (
    completedTurns: VoiceTurn[],
    completedOriginalTurns: VoiceTurn[] | undefined,
    resultLanguage: string,
    isCurrent: () => boolean,
    sessionId: string,
  ) => {
    const visit = latestVisitRef.current;
    const clinicId = visit?.clinicId || clinicIdRef.current;
    if (!visit || visit.id !== boundVisitId || !clinicId) {
      setProcessStep(null);
      setProcessError({ step: 'saving', message: 'This visit is not available, so the transcript could not be saved.' });
      return;
    }
    if (!Array.isArray(completedTurns) || completedTurns.length === 0) {
      setProcessStep(null);
      setProcessError({ step: 'transcribing', message: 'No speech was heard in the recording.' });
      return;
    }
    setProcessStep('saving');
    try {
      const row = await saveDiarizedTranscript({
        clinicId,
        patientId: visit.patientId,
        visitId: visit.id,
        language: resultLanguage || language,
        turns: completedTurns,
        originalTurns: completedOriginalTurns,
      });
      if (!isCurrent()) return;
      const reviewed = Array.isArray(row.reviewed_turns) ? row.reviewed_turns : completedTurns;
      const original = Array.isArray(row.original_turns) ? row.original_turns : completedTurns;
      const patched = patchBoundCaseHistory({ audioTranscript: formatTranscriptText(reviewed) });
      if (!patched) {
        throw new Error('The visit is no longer available, so the transcript could not be attached to it. Try again.');
      }
      setTranscript(row);
      setTurns(reviewed);
      setOriginalTurns(original);
      setAnalysisRow(null);
      setSelectedRubricIds([]);
      setRemedyComparison(null);
      setSynthesisState(null);
      setAnalysisError('');
      setSaveError('');
      setRecalcError('');
      setRecalculating(false);
      recalcSeqRef.current += 1;
      setActiveTab('transcript');
      setProcessStep(null);
      setProcessError(null);
      setElapsedSeconds(0);
      setPieces(null);
      setPiecesSessionId(null);
      setRecordingTime(0);
      recordingTimeRef.current = 0;
      setStatusNotice('Transcript saved');
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder) {
        try {
          await recorder.discard();
        } catch {
          // Cleanup is best effort after the transcript is safely saved.
        }
      } else {
        try {
          await deleteSession(sessionId);
        } catch {
          // Cleanup is best effort after the transcript is safely saved.
        }
      }
      if (mountedRef.current) setPendingRefresh(current => current + 1);
    } catch (err) {
      if (!isCurrent()) return;
      setProcessStep(null);
      setProcessError({
        step: 'saving',
        message: errorMessage(err, 'The transcript could not be saved. Try again.'),
      });
    }
  };

  const beginProcessing = async (sessionId: string, recordedPieces: RecordedPiece[], lang: string) => {
    const runId = ++runIdRef.current;
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setProcessError(null);
    setMicError('');
    setStatusNotice('');
    setElapsedSeconds(0);
    setProcessStep('uploading');
    const isCurrent = () => mountedRef.current && runIdRef.current === runId;
    const visit = latestVisitRef.current;
    const clinicId = visit?.clinicId || clinicIdRef.current;
    if (!visit || visit.id !== boundVisitId || !clinicId) {
      setProcessStep(null);
      setProcessError({ step: 'uploading', message: 'This visit is not available for voice processing.' });
      return;
    }
    let currentStep: ProcessStep = 'uploading';
    try {
      await uploadVoicePieces({
        clinicId,
        visitId: visit.id,
        sessionId,
        pieces: recordedPieces,
      });
      if (!isCurrent()) return;
      currentStep = 'starting';
      setProcessStep('starting');
      const started = await startAssemblyJob({
        visitId: visit.id,
        sessionId,
        pieceCount: recordedPieces.length,
        language: lang,
      });
      if (!isCurrent()) return;
      currentStep = 'transcribing';
      setProcessStep('transcribing');
      let errorRetries = 0;
      let pollAttempt = 0;

      const poll = async () => {
        pollTimerRef.current = null;
        if (!isCurrent()) return;
        let status: VoiceJobStatus;
        try {
          status = await getAssemblyJobStatus(started.jobId);
        } catch {
          status = { status: 'error' as const, retry: true, message: 'The speech service could not be reached. Try again.' };
        }
        if (!isCurrent()) return;
        if (status.status === 'uploading' || status.status === 'queued' || status.status === 'processing') {
          errorRetries = 0;
          pollAttempt += 1;
          pollTimerRef.current = setTimeout(() => {
            void poll();
          }, nextPollDelay(pollAttempt));
          return;
        }
        if (status.status === 'error') {
          if (status.retry && errorRetries < 5) {
            errorRetries += 1;
            pollTimerRef.current = setTimeout(() => {
              void poll();
            }, ERROR_POLL_MS);
            return;
          }
          setProcessStep(null);
          setProcessError({
            step: 'transcribing',
            message: status.message || 'The speech service could not be reached. Try again.',
          });
          return;
        }
        if (status.status === 'failed') {
          setProcessStep(null);
          setProcessError({
            step: 'transcribing',
            message: speechFailureMessage(status.errorCode),
          });
          return;
        }
        if (status.status === 'completed') {
          currentStep = 'saving';
          const completedTurns = status.turns ?? [];
          await completeDiarization(
            completedTurns,
            status.originalTurns,
            status.language || lang,
            isCurrent,
            sessionId,
          );
        }
      };
      pollTimerRef.current = setTimeout(() => {
        void poll();
      }, nextPollDelay(0));
    } catch (err) {
      if (!isCurrent()) return;
      setProcessStep(null);
      let message = errorMessage(err, 'The recording could not be processed. Try again.');
      if (currentStep === 'starting') {
        if (/not set up|assemblyai_api_key/i.test(message)) message = NOT_SET_UP_MESSAGE;
      } else if (currentStep === 'uploading') {
        message = errorMessage(err, 'The recording could not be uploaded. Try again.');
      } else {
        message = errorMessage(err, 'The recording could not be processed. Try again.');
      }
      setProcessError({ step: currentStep, message });
    }
  };

  const finishRecorder = async (recorder: ChunkedVoiceRecorder, lang: string) => {
    let result: Awaited<ReturnType<ChunkedVoiceRecorder['stopRecording']>>;
    try {
      result = await recorder.stopRecording();
    } catch {
      if (mountedRef.current && recorderRef.current === recorder) {
        setProcessStep(null);
        setElapsedSeconds(0);
        setProcessError({
          step: 'preparing',
          message: 'The recording could not be finished. Your recording is still on this device. Press Retry processing.',
        });
      }
      return;
    }
    if (!mountedRef.current) return;
    if (recorderRef.current !== recorder) {
      setProcessStep(null);
      return;
    }
    if (!result.ok) {
      recorderRef.current = null;
      setPieces(null);
      setPiecesSessionId(null);
      setProcessStep(null);
      setElapsedSeconds(0);
      setRecordingTime(0);
      recordingTimeRef.current = 0;
      try {
        await recorder.discard();
      } catch {
        // Nothing was heard, so cleanup is best effort.
      }
      if (!mountedRef.current) return;
      setMicError('No speech was heard in the recording. Nothing was saved. Check the microphone and record again.');
      setPendingRefresh(current => current + 1);
      return;
    }
    setPieces(result.pieces);
    setPiecesSessionId(recorder.id);
    setPiecesLanguage(lang);
    void beginProcessing(recorder.id, result.pieces, lang);
  };

  const stopRecordingAndProcess = async () => {
    const recorder = recorderRef.current;
    if (!recorder || !isRecordingRef.current || stopBusyRef.current) return;
    stopBusyRef.current = true;
    isRecordingRef.current = false;
    clearRecordingTimer();
    setIsRecording(false);
    setIsPaused(false);
    isPausedRef.current = false;
    levelRef.current = 0;
    soundRef.current = false;
    setSoundDetected(false);
    setMicLost(false);
    setMicError('');
    setStatusNotice('');
    setProcessError(null);
    setElapsedSeconds(0);
    setProcessStep('preparing');
    try {
      await finishRecorder(recorder, language);
    } finally {
      stopBusyRef.current = false;
    }
  };
  stopRecordingRef.current = () => {
    void stopRecordingAndProcess();
  };

  const retryProcessing = () => {
    if (isRecording || isProcessing || isAnalysing || isSavingTranscript) return;
    setProcessError(null);
    setMicError('');
    setStatusNotice('');
    setElapsedSeconds(0);
    if (pieces && piecesSessionId) {
      void beginProcessing(piecesSessionId, pieces, piecesLanguage);
      return;
    }
    const recorder = recorderRef.current;
    if (recorder) {
      setProcessStep('preparing');
      void finishRecorder(recorder, language);
      return;
    }
    setProcessError({ step: 'uploading', message: 'No recorded pieces are available to retry. Record the consultation again.' });
  };

  const discardFailedRecording = async () => {
    if (isRecording || isProcessing || isAnalysing || isSavingTranscript) return;
    if (!window.confirm('Discard this recording? The recorded audio on this device will be deleted. Your saved transcript is not changed.')) {
      return;
    }
    runIdRef.current += 1;
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    const recorder = recorderRef.current;
    const sessionId = piecesSessionId;
    recorderRef.current = null;
    setPieces(null);
    setPiecesSessionId(null);
    setProcessError(null);
    setProcessStep(null);
    setElapsedSeconds(0);
    setRecordingTime(0);
    recordingTimeRef.current = 0;
    setMicError('');
    setStatusNotice('');
    try {
      if (recorder) await recorder.discard();
      else if (sessionId) await deleteSession(sessionId);
    } catch {
      // Cleanup is best effort.
    }
    if (mountedRef.current) setPendingRefresh(current => current + 1);
  };

  const processSavedRecording = async () => {
    const saved = savedRecording;
    if (!saved || isRecording || isProcessing || isAnalysing || isSavingTranscript || resumeBusyRef.current) return;
    resumeBusyRef.current = true;
    setPendingError('');
    setStatusNotice('');
    setProcessError(null);
    setMicError('');
    setElapsedSeconds(0);
    setProcessStep('preparing');
    const nextLanguage = VOICE_LANGUAGES.some(item => item.value === saved.language) ? saved.language : language;
    setLanguage(nextLanguage);
    try {
      const recorder = await ChunkedVoiceRecorder.resume(saved, {
        language: nextLanguage,
        visitId: boundVisitId,
        onUpdate: handleRecorderUpdate,
        onLevel: handleRmsLevel,
      });
      if (!mountedRef.current) {
        try {
          recorder.hold();
        } catch {
          // Best effort cleanup.
        }
        return;
      }
      if (recorderRef.current) {
        try {
          recorder.hold();
        } catch {
          // Best effort cleanup.
        }
        setProcessStep(null);
        return;
      }
      recorderRef.current = recorder;
      setSavedRecording(null);
      setPiecesSessionId(recorder.id);
      setPiecesLanguage(nextLanguage);
      setRecordingTime(saved.seconds);
      recordingTimeRef.current = saved.seconds;
      await finishRecorder(recorder, nextLanguage);
    } catch {
      if (!mountedRef.current) return;
      setProcessStep(null);
      setPendingError('The saved recording could not be opened. Try again.');
    } finally {
      resumeBusyRef.current = false;
    }
  };

  const deleteSavedRecording = async () => {
    const saved = savedRecording;
    if (!saved || isRecording || isProcessing || isAnalysing || isSavingTranscript) return;
    if (!window.confirm('Delete the saved recording? It cannot be processed after this.')) return;
    setPendingError('');
    try {
      await deleteSession(saved.id);
      if (!mountedRef.current) return;
      setSavedRecording(null);
      setPendingRefresh(current => current + 1);
    } catch {
      if (mountedRef.current) setPendingError('The saved recording could not be deleted. Try again.');
    }
  };

  const recalculateRemedies = async (ids: number[]) => {
    const seq = ++recalcSeqRef.current;
    setRecalcError('');
    if (ids.length === 0) {
      setRecalculating(false);
      setRemedyComparison({ selectedRubricIds: [], rows: [], totalSelected: 0 });
      return;
    }
    setRecalculating(true);
    try {
      const comparison = await compareVoiceRemedies(ids);
      if (!mountedRef.current || seq !== recalcSeqRef.current) return;
      setRemedyComparison(comparison);
    } catch {
      if (!mountedRef.current || seq !== recalcSeqRef.current) return;
      setRecalcError('Remedy comparison could not be recalculated. Try again.');
    } finally {
      if (mountedRef.current && seq === recalcSeqRef.current) setRecalculating(false);
    }
  };

  const handleToggleRubric = (id: number) => {
    if (!analysisRow || analysisOutdated || isAnalysing || isSavingTranscript) return;
    const next = toggleRubricSelection(selectedRubricIds, id);
    setSelectedRubricIds(next);
    setStatusNotice('');
    setRecalcError('');
    setRemedyComparison(null);
    void updateAnalysisSelectedRubrics(analysisRow.id, next).catch(() => {
      // The selection is still usable in this window; saving the ids is best effort.
    });
    void recalculateRemedies(next);
  };

  const retryRecalculate = () => {
    if (!analysisRow || analysisOutdated || recalculating || isAnalysing || isSavingTranscript) return;
    void recalculateRemedies(selectedRubricIds);
  };

  const handleTurnsChange = (next: VoiceTurn[]) => {
    setTurns(next);
    if (statusNotice) setStatusNotice('');
  };

  const analyseCase = async () => {
    if (!transcript || !boundVisit || !boundVisitId) return;
    if (isRecording || isProcessing || isAnalysing || isSavingTranscript || turns.length === 0) return;
    let row = transcript;
    if (localDirty) {
      const saved = await persistReviewedTurns();
      if (!saved) return;
      row = saved;
    }
    const visit = latestVisitRef.current;
    const clinicId = visit?.clinicId || clinicIdRef.current;
    if (!visit || visit.id !== boundVisitId) {
      setAnalysisError('This visit is no longer available for case analysis.');
      return;
    }
    if (!clinicId) {
      setAnalysisError('This visit is missing a clinic, so the case analysis could not be saved.');
      return;
    }
    const runId = ++analysisRunIdRef.current;
    setIsAnalysing(true);
    setAnalysisError('');
    setStatusNotice('');
    const isCurrent = () => mountedRef.current && analysisRunIdRef.current === runId;
    try {
      const response = await analyzeVoiceTranscript(row.id);
      if (!isCurrent()) return;
      const comparison: RemedyComparison = response.remedyComparison ?? {
        selectedRubricIds: [],
        rows: [],
        totalSelected: 0,
      };
      const groups = Array.isArray(response.rubricGroups) ? response.rubricGroups : [];
      const unmatched = Array.isArray(response.unmatched) ? response.unmatched : [];
      const storedAnalysis: VoiceAnalysisPayload = {
        ...response.analysis,
        rubricGroups: groups,
        unmatched,
        remedyComparison: comparison,
        repertoryUnavailable: response.repertoryUnavailable,
      };
      let savedRow: VoiceAnalysisRecord;
      try {
        savedRow = await saveVoiceAnalysis({
          clinicId,
          patientId: visit.patientId,
          visitId: visit.id,
          transcriptId: row.id,
          transcriptRevision: response.transcriptRevision,
          transcriptHash: response.transcriptHash,
          model: response.model,
          promptVersion: response.promptVersion,
          analysis: storedAnalysis,
          selectedRubricIds: comparison.selectedRubricIds,
        });
      } catch (err) {
        if (!isCurrent()) return;
        setAnalysisError(errorMessage(err, 'The case analysis could not be saved. Try again.'));
        return;
      }
      if (!isCurrent()) return;
      recalcSeqRef.current += 1;
      setAnalysisRow(savedRow);
      setSelectedRubricIds(Array.isArray(comparison.selectedRubricIds) ? comparison.selectedRubricIds : []);
      setRemedyComparison(comparison);
      setRecalcError('');
      setRecalculating(false);

      const latest = latestVisitRef.current || visit;
      const generated = String(response.analysis?.caseSynthesis ?? '');
      const mode = synthesisFillMode(latest.caseHistory?.summaryOfTheCase ?? '', generated);
      if (mode === 'empty') {
        setSynthesisState('empty');
        setStatusNotice('Case analysis saved. No Case Synthesis was returned.');
      } else if (mode === 'apply') {
        const patched = patchBoundCaseHistory({ summaryOfTheCase: generated });
        if (patched) {
          setSynthesisState('applied');
          setStatusNotice('Case analysis saved. Case Synthesis filled.');
          void markSynthesisApplied(savedRow.id).catch(() => {
            // Marking the applied timestamp is best effort.
          });
        } else {
          setSynthesisState('proposed');
          setAnalysisError('Case analysis saved, but this visit is no longer available to fill Case Synthesis.');
          setStatusNotice('');
        }
      } else if (mode === 'propose') {
        setSynthesisState('proposed');
        setStatusNotice('Case analysis saved. Review the proposed Case Synthesis.');
      } else {
        setSynthesisState('applied');
        setStatusNotice('Case analysis saved.');
      }
      setActiveTab('synthesis');
    } catch (err) {
      if (!isCurrent()) return;
      setAnalysisError(errorMessage(err, 'Case analysis failed. Try again.'));
    } finally {
      if (isCurrent()) setIsAnalysing(false);
    }
  };

  const replaceCaseSynthesis = () => {
    if (!analysisRow || analysisOutdated || synthesisState !== 'proposed' || isAnalysing || isSavingTranscript) return;
    if (!boundVisit || !boundVisitId) {
      setAnalysisError('This visit is no longer available, so Case Synthesis could not be updated.');
      return;
    }
    const generated = String(analysisRow.analysis?.caseSynthesis ?? '');
    if (!generated.trim()) return;
    const patched = patchBoundCaseHistory({ summaryOfTheCase: generated });
    if (!patched) {
      setAnalysisError('This visit is no longer available, so Case Synthesis could not be updated.');
      return;
    }
    setAnalysisError('');
    setSynthesisState('applied');
    setStatusNotice('Case Synthesis replaced.');
    void markSynthesisApplied(analysisRow.id).catch(() => {
      // Marking the applied timestamp is best effort.
    });
  };

  let footerStatus: { tone: FooterTone; text: string };
  if (loadError) {
    footerStatus = { tone: 'error', text: loadError };
  } else if (saveError) {
    footerStatus = { tone: 'error', text: saveError };
  } else if (analysisError) {
    footerStatus = { tone: 'error', text: analysisError };
  } else if (processError) {
    footerStatus = { tone: 'error', text: processError.message };
  } else if (pendingError) {
    footerStatus = { tone: 'error', text: pendingError };
  } else if (recalcError) {
    footerStatus = { tone: 'error', text: recalcError };
  } else if (micError) {
    footerStatus = { tone: 'error', text: micError };
  } else if (loadState === 'loading') {
    footerStatus = { tone: 'progress', text: 'Loading saved transcript...' };
  } else if (isRecording) {
    footerStatus = {
      tone: 'progress',
      text: micLost ? 'Recording paused. Microphone disconnected.' : isPaused ? 'Recording paused.' : 'Recording consultation...',
    };
  } else if (processStep) {
    footerStatus = { tone: 'progress', text: `${processStepLabel(processStep)}...` };
  } else if (isSavingTranscript) {
    footerStatus = { tone: 'progress', text: 'Saving transcript...' };
  } else if (isAnalysing) {
    footerStatus = { tone: 'progress', text: 'Analysing case...' };
  } else if (statusNotice) {
    footerStatus = { tone: 'success', text: statusNotice };
  } else {
    footerStatus = { tone: 'neutral', text: 'This workflow writes the transcript, Visit Audio Transcript and Case Synthesis only.' };
  }

  const footerTextClass = footerStatus.tone === 'error'
    ? 'text-rose-800 dark:text-rose-300'
    : footerStatus.tone === 'success' || footerStatus.tone === 'progress'
      ? 'text-teal-800 dark:text-teal-300'
      : 'text-slate-600 dark:text-slate-400';

  if (!isOpen) return null;

  if (isMinimized && pillActive) {
    const pillState: PillState = isRecording
      ? isPaused
        ? 'paused'
        : soundDetected
          ? 'speaking'
          : 'listening'
      : 'analyzing';
    return (
      <VoiceRecordingPill
        state={pillState}
        patientName={boundName}
        seconds={recordingTime}
        getLevel={getLevel}
        followFrom={pillFollow}
        onPause={isRecording ? pauseRecording : () => {}}
        onResume={isRecording ? () => { void resumeRecording(); } : () => {}}
        onStop={isRecording ? () => { void stopRecordingAndProcess(); } : () => {}}
        morphFrom={morphFrom}
        onExpand={expandWindow}
      />
    );
  }

  const headerSubtitle = isRecording
    ? `Recording for ${boundName}. Minimize or drag the header to keep working elsewhere.`
    : isProcessing
      ? `Processing the recording for ${boundName}.`
      : isAnalysing
        ? `Analysing the transcript for ${boundName}.`
        : `For ${boundName}. Record up to 1 hour, review the speaker-wise transcript, then analyse the case.`;

  const addDisabled = !boundVisit || loadState !== 'ready' || isAnalysing || isSavingTranscript || !recorderSupported;
  const addTitle = !boundVisit
    ? 'Open a patient visit first.'
    : !recorderSupported
      ? 'This browser cannot record consultation audio in pieces.'
      : isAnalysing
        ? 'Wait for the current case analysis to finish.'
        : isSavingTranscript
          ? 'Wait for the transcript to finish saving.'
          : undefined;

  const activeOrder = processStep ? ['preparing', 'uploading', 'starting', 'transcribing', 'saving'].indexOf(processStep) : -1;

  return (
    <div className="fixed inset-0 z-50 bg-white dark:bg-slate-900">
      <div
        ref={panelRef}
        className="bg-white dark:bg-slate-900 w-screen h-[100dvh] max-w-none max-h-none rounded-none border-0 shadow-none flex flex-col overflow-hidden animate-modal-dialog"
      >
        <div
          onPointerDown={onHeaderPointerDown}
          onPointerMove={onHeaderPointerMove}
          onPointerUp={() => { headerDrag.current = null; }}
          style={pillActive ? { touchAction: 'none' } : undefined}
          className={`bg-slate-900 text-white px-4 sm:px-6 py-4 flex items-start sm:items-center justify-between gap-3 border-b border-slate-800 ${pillActive ? 'cursor-grab active:cursor-grabbing select-none' : ''}`}
          title={pillActive ? 'Drag to shrink into a floating pill' : undefined}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-800 text-teal-100">
              <Mic className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold tracking-wide sm:text-base">
                Clinical Voice Consultation & Intake
              </h2>
              <p className="mt-0.5 break-words text-xs text-slate-300">{headerSubtitle}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {pillActive && (
              <button
                type="button"
                onClick={() => minimize()}
                className="flex h-11 items-center gap-2 rounded-full px-3 text-slate-200 transition-colors hover:bg-slate-800 hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
                aria-label="Minimize to a floating pill"
              >
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
                <span className="hidden text-xs font-medium sm:inline">Minimize</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => { void closeModal(); }}
              disabled={isSavingTranscript}
              aria-label={isRecording ? 'Close and stop recording' : 'Close'}
              title={isSavingTranscript ? 'Saving transcript. Wait a moment.' : isRecording ? 'Stop recording and close' : 'Close'}
              className="flex h-11 w-11 items-center justify-center rounded-full text-slate-300 transition-colors hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/90 px-4 sm:px-6 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {!isRecording && !isProcessing && (
              <button
                type="button"
                onClick={() => { void startRecording(); }}
                disabled={addDisabled}
                title={addTitle}
                className={primaryButton}
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
                <span>Add voice recording</span>
              </button>
            )}
            {isRecording && (
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isPaused ? 'Recording paused' : 'Recording in progress'}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="voice-language" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Language
            </label>
            <select
              id="voice-language"
              value={language}
              onChange={event => setLanguage(event.target.value)}
              disabled={isRecording || isProcessing || isAnalysing || isSavingTranscript}
              title="Pick the language the patient speaks. Hindi + English is the default."
              className={`${fieldClass} cursor-pointer`}
            >
              {VOICE_LANGUAGES.map(item => (
                <option key={item.value} value={item.value} className="bg-white dark:bg-slate-900">
                  {item.label}
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-600 dark:text-slate-400">Speech engine: AssemblyAI</span>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-4 overflow-y-auto bg-slate-50/50 dark:bg-slate-950 p-4 sm:p-6 lg:p-8">
          {loadState === 'loading' && (
            <div role="status" className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
              <div
                className="mx-auto h-9 w-9 rounded-full border-4 border-teal-200 dark:border-teal-900 border-t-teal-700 dark:border-t-teal-400 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">Loading saved transcript...</p>
            </div>
          )}

          {loadState === 'error' && (
            <div role="alert" className={`${alertClass} space-y-3 p-5`}>
              <h3 className="text-sm font-semibold">Saved voice data could not be loaded</h3>
              <p className="break-words">{loadError || 'The saved transcript could not be loaded.'}</p>
              <button
                type="button"
                onClick={() => setLoadNonce(current => current + 1)}
                className={secondaryButton}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Try again</span>
              </button>
            </div>
          )}

          {loadState === 'ready' && (
            <>
              {!boundVisit && !isRecording && !isProcessing && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-sm text-slate-700 dark:text-slate-300">
                  Open a patient visit in the case paper to record a consultation and save its transcript.
                </div>
              )}

              {!recorderSupported && (
                <div role="alert" className={amberAlertClass}>
                  This browser cannot record consultation audio in pieces. Use a recent browser or device that supports the recorder.
                </div>
              )}

              {savedRecording && !isRecording && !isProcessing && !processError && !isAnalysing && !pieces && (
                <section role="status" className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-3">
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-100">Saved recording waiting on this device</h3>
                    <p className="break-words text-sm text-amber-900 dark:text-amber-200">
                      A saved recording of {formatClock(savedRecording.seconds)} from{' '}
                      {new Date(savedRecording.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} was not processed.
                    </p>
                  </div>
                  {pendingError && (
                    <p role="alert" className="break-words text-sm text-rose-800 dark:text-rose-300">{pendingError}</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => { void processSavedRecording(); }}
                      disabled={isRecording || isProcessing || isAnalysing || isSavingTranscript}
                      className={primaryButton}
                    >
                      <span>Process saved recording</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => { void deleteSavedRecording(); }}
                      disabled={isRecording || isProcessing || isAnalysing || isSavingTranscript}
                      className={secondaryButton}
                    >
                      <span>Delete saved recording</span>
                    </button>
                  </div>
                </section>
              )}

              {micError && !isRecording && !isProcessing && !processError && (
                <div role="alert" className={alertClass}>{micError}</div>
              )}

              {isRecording && (
                <section aria-label="Recording consultation" className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-6 space-y-4 text-white">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`h-3 w-3 shrink-0 rounded-full ${isPaused ? 'bg-amber-400' : 'bg-emerald-400'}`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold" aria-live="polite">
                          {isPaused ? 'Recording paused' : 'Recording the consultation'}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-300">
                          Speak naturally in Hindi, Marathi or English. You can minimize this window and keep working.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => minimize()}
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-700 px-4 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                    >
                      <Minimize2 className="h-4 w-4" aria-hidden="true" />
                      <span>Minimize</span>
                    </button>
                  </div>

                  <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/80 p-4 sm:p-5">
                    <VoiceWave getLevel={getLevel} paused={isPaused} />
                    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm">
                      <span className="font-semibold tabular-nums text-teal-200">{formatTime(recordingTime)}</span>
                      <span className="text-slate-300">1 hour maximum</span>
                      <span className="text-slate-300">
                        {isPaused ? 'Paused' : soundDetected ? 'Voice detected' : 'Listening'}
                      </span>
                    </div>
                  </div>

                  {micLost && (
                    <p role="alert" className="rounded-lg border border-amber-700 bg-amber-900/50 px-3 py-2 text-sm text-amber-100">
                      The microphone was disconnected. What was recorded so far is saved. Connect it again and press Resume recording.
                    </p>
                  )}

                  {micError && (
                    <p role="alert" className="rounded-lg border border-amber-700 bg-amber-900/50 px-3 py-2 text-sm text-amber-100">
                      {micError}
                    </p>
                  )}

                  <p className="text-xs text-slate-300">
                    Audio is kept on this device while recording. After Stop it is uploaded for transcription.
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-2">
                      {!isPaused ? (
                        <button
                          type="button"
                          onClick={pauseRecording}
                          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 text-sm font-semibold text-slate-100 transition-colors hover:bg-slate-700 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                        >
                          <Pause className="h-4 w-4" aria-hidden="true" />
                          <span>Pause recording</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => { void resumeRecording(); }}
                          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-teal-600 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                        >
                          <Play className="h-4 w-4" aria-hidden="true" />
                          <span>Resume recording</span>
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => { void stopRecordingAndProcess(); }}
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-teal-600 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                    >
                      <span>Stop recording</span>
                    </button>
                  </div>
                </section>
              )}

              {isProcessing && (
                <section aria-label="Speech processing" className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100" role="status" aria-live="polite">
                        {processStep === 'saving' ? 'Saving transcript' : 'Processing the recording'}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{`Elapsed: ${elapsedSeconds}s`}</p>
                      <p className="text-xs text-slate-600 dark:text-slate-400">Speech engine: AssemblyAI</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => minimize()}
                      className={secondaryButton}
                    >
                      <Minimize2 className="h-4 w-4" aria-hidden="true" />
                      <span>Minimize</span>
                    </button>
                  </div>

                  <ol className="space-y-2">
                    {PROCESS_STAGES.map(stage => {
                      const stageOrder = ['preparing', 'uploading', 'starting', 'transcribing'].indexOf(stage.step);
                      const done = activeOrder > stageOrder;
                      const current = processStep === stage.step;
                      return (
                        <li
                          key={stage.step}
                          className={`flex items-start gap-3 rounded-lg border px-3 py-2 text-sm ${
                            current
                              ? 'border-teal-300 dark:border-teal-700 bg-teal-50 dark:bg-teal-950/30 text-slate-900 dark:text-slate-100'
                              : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden="true">
                            {done ? (
                              <Check className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                            ) : current ? (
                              <span className="h-4 w-4 rounded-full border-2 border-teal-700 dark:border-teal-400 border-t-transparent animate-spin motion-reduce:animate-none" />
                            ) : (
                              <span className="h-2 w-2 rounded-full bg-slate-300 dark:bg-slate-600" />
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="block font-medium">{stage.label}</span>
                            <span className="block text-xs text-slate-600 dark:text-slate-400">
                              {done ? 'Done' : current ? 'In progress' : 'Waiting'}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ol>

                  {processStep === 'preparing' && (
                    <p role="status" className="text-sm text-slate-700 dark:text-slate-300">
                      Finishing the recording on this device...
                    </p>
                  )}
                  {processStep === 'saving' && (
                    <p role="status" className="text-sm text-slate-700 dark:text-slate-300">
                      Saving transcript...
                    </p>
                  )}
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    The recording stays on this device until the transcript is saved.
                  </p>
                </section>
              )}

              {!isRecording && !isProcessing && processError && (
                <section role="alert" className={`${alertClass} space-y-4 p-4 sm:p-6`}>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm font-semibold">The recording could not be processed</h3>
                    <p className="text-xs font-medium">{`Failed step: ${processStepLabel(processError.step)}`}</p>
                    <p className="break-words text-sm">{processError.message}</p>
                  </div>
                  <p className="text-xs">
                    Your recording is kept on this device. Retry processing without recording again.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={retryProcessing} className={primaryButton}>
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span>Retry processing</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => { void discardFailedRecording(); }}
                      className={secondaryButton}
                    >
                      <span>Discard recording</span>
                    </button>
                  </div>
                </section>
              )}

              {!isRecording && !isProcessing && !processError && (
                transcript ? (
                  <>
                    {isAnalysing && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="flex items-center gap-3 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/30 px-4 py-3 text-sm text-teal-900 dark:text-teal-200"
                      >
                        <span
                          className="h-4 w-4 shrink-0 rounded-full border-2 border-teal-700 dark:border-teal-300 border-t-transparent animate-spin motion-reduce:animate-none"
                          aria-hidden="true"
                        />
                        <span>Analysing case... The transcript is saved. Results will appear when this finishes.</span>
                      </div>
                    )}

                    {analysisError && (
                      <div role="alert" className={`${alertClass} flex flex-wrap items-start justify-between gap-3`}>
                        <p className="min-w-0 break-words">{analysisError}</p>
                        <button
                          type="button"
                          onClick={() => { void analyseCase(); }}
                          disabled={isRecording || isProcessing || isAnalysing || isSavingTranscript || turns.length === 0 || !boundVisit}
                          className={secondaryButton}
                        >
                          <RotateCcw className="h-4 w-4" aria-hidden="true" />
                          <span>Try again</span>
                        </button>
                      </div>
                    )}

                    <div
                      role="tablist"
                      aria-label="Voice case analysis"
                      className="flex max-w-full gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800 pb-2"
                    >
                      {TABS.map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          id={`voice-tab-${tab.id}`}
                          aria-selected={activeTab === tab.id}
                          aria-controls={`voice-panel-${tab.id}`}
                          onClick={() => setActiveTab(tab.id)}
                          className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:focus-visible:ring-teal-400 ${
                            activeTab === tab.id
                              ? 'bg-teal-800 text-white dark:bg-teal-700'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {analysisOutdated && (
                      <div role="status" className={amberAlertClass}>
                        Transcript or speaker roles changed. Analyse Case again to update these results.
                      </div>
                    )}

                    <div
                      role="tabpanel"
                      id={`voice-panel-${activeTab}`}
                      aria-labelledby={`voice-tab-${activeTab}`}
                      className="min-w-0"
                    >
                      {activeTab === 'transcript' && (
                        <VoiceTranscriptReview
                          turns={turns}
                          originalTurns={originalTurns}
                          dirty={localDirty}
                          isSaving={isSavingTranscript}
                          isAnalysing={isAnalysing}
                          canSave={Boolean(transcript && boundVisit) && !isProcessing}
                          canAnalyse={Boolean(transcript && boundVisit) && turns.length > 0 && !isProcessing}
                          saveError={saveError}
                          onChange={handleTurnsChange}
                          onSave={() => { void persistReviewedTurns(); }}
                          onAnalyse={() => { void analyseCase(); }}
                        />
                      )}
                      {activeTab === 'synthesis' && (
                        <CaseSynthesisPanel
                          analysis={analysisRow}
                          synthesisState={synthesisState}
                          currentSummary={currentSummary}
                          outdated={analysisOutdated}
                          busy={isAnalysing || isSavingTranscript}
                          canReplace={Boolean(boundVisit)}
                          onReplace={replaceCaseSynthesis}
                        />
                      )}
                      {activeTab === 'rubrics' && (
                        <SuggestedRubricsPanel
                          hasAnalysis={Boolean(analysisRow)}
                          groups={rubricGroups}
                          selectedRubricIds={selectedRubricIds}
                          repertoryUnavailable={repertoryUnavailable}
                          outdated={analysisOutdated}
                          busy={isAnalysing || isSavingTranscript}
                          recalculating={recalculating}
                          recalcError={recalcError}
                          onToggleRubric={handleToggleRubric}
                          onRetryRecalc={retryRecalculate}
                        />
                      )}
                      {activeTab === 'remedy' && (
                        <RemedyComparisonPanel
                          hasAnalysis={Boolean(analysisRow)}
                          repertoryUnavailable={repertoryUnavailable}
                          selectedRubricIds={selectedRubricIds}
                          comparison={remedyComparison}
                          outdated={analysisOutdated}
                          busy={isAnalysing || isSavingTranscript}
                          recalculating={recalculating}
                          recalcError={recalcError}
                          onRetryRecalc={retryRecalculate}
                        />
                      )}
                      {activeTab === 'unmatched' && (
                        <UnmatchedPanel hasAnalysis={Boolean(analysisRow)} items={unmatchedItems} />
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    {legacyTranscript && (
                      <section
                        aria-labelledby="voice-legacy-transcript-heading"
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-2"
                      >
                        <h3 id="voice-legacy-transcript-heading" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Existing transcript (no speaker data)
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          Saved earlier in this visit's Voice Audio Transcript box. It has no speaker turns, so it cannot be analysed as a speaker-wise transcript.
                        </p>
                        <div className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                          {legacyTranscript}
                        </div>
                      </section>
                    )}
                    <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-6 sm:p-10 text-center space-y-3">
                      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-teal-50 dark:bg-teal-950/80 text-teal-800 dark:text-teal-400">
                        <Mic className="h-6 w-6" aria-hidden="true" />
                      </div>
                      <div className="mx-auto max-w-md space-y-1">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {boundVisit ? 'No voice transcript yet' : 'No patient visit is open'}
                        </h3>
                        <p className="text-sm text-slate-600 dark:text-slate-400">
                          {boundVisit
                            ? 'Press Add voice recording to record the consultation. After transcription, review the speaker-wise turns, assign roles, then press Analyse Case.'
                            : 'Open a patient visit in the case paper, then open voice to record the consultation.'}
                        </p>
                      </div>
                    </div>
                  </>
                )
              )}
            </>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p
            role={footerStatus.tone === 'error' ? 'alert' : 'status'}
            aria-live={footerStatus.tone === 'error' ? undefined : 'polite'}
            className={`flex min-w-0 items-center gap-2 text-sm font-medium ${footerTextClass}`}
          >
            {footerStatus.tone === 'success' && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
            {footerStatus.tone === 'progress' && (
              <span
                className="h-4 w-4 shrink-0 rounded-full border-2 border-teal-700 dark:border-teal-300 border-t-transparent animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            )}
            <span className="min-w-0 break-words">{footerStatus.text}</span>
          </p>
          <button
            type="button"
            onClick={() => { void closeModal(); }}
            disabled={isSavingTranscript}
            title={isSavingTranscript ? 'Saving transcript. Wait a moment.' : undefined}
            className={`${secondaryButton} shrink-0`}
          >
            <span>Close</span>
          </button>
        </div>
      </div>
    </div>
  );
};
