import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { useClinic } from '../context/ClinicContext';
import { 
  HindiCaseAnalysisResult,
  ExtractedRubricItem
} from '../services/hindiCaseSynthesizer';
import { devanagariToEnglishAlphabet, containsDevanagari } from '../services/transliteration';
import { 
  Mic, 
  MicOff, 
  Play, 
  Pause, 
  RotateCcw, 
  Sparkles, 
  FileText, 
  Check, 
  X, 
  Globe, 
  Volume2, 
  Clock, 
  Layers, 
  Award,
  ArrowRight,
  ShieldAlert,
  BookOpen,
  Database,
  Languages,
  Minimize2
} from 'lucide-react';
import { VoiceRecordingPill, VoiceWave, type PillState } from './voice/VoiceRecordingPill';
import { levelFromAverage, type Point } from '../utils/voicePill';
import { useVoiceSession } from '../context/VoiceSessionContext';
import { formatFullName } from '../utils/names';
import { apiFetch } from '../services/apiClient';
import { hasArabicScript, MAX_UPLOAD_AUDIO_BYTES } from '../utils/voiceScript';
import { explainAiProblems } from '../utils/voiceAiProblems';
import { addRubricsToClipboard, rubricClipboardKey } from '../utils/rubricClipboard';
import { ChunkedVoiceRecorder, chunkedRecordingSupported, type FinishResult, type RecorderUpdate } from '../services/chunkedVoiceRecorder';
import { deleteSession, listSessions, type SavedSession } from '../services/voiceRecordingStore';
import { levelFromRms } from '../utils/voicePieces';
import { VOICE_LANGUAGES } from '../utils/voiceLanguages';
import { buildVoiceCaseRecord, planApplyFill, planSaveTranscript, planSaveVoiceDraft, SYNTHESIS_BOX, TRANSCRIPT_BOX, type ReviewedTranscript } from '../utils/voiceApply';

/** The review stage: the raw words beside the doctor's editable transcript, before saving. */
interface ReviewState {
  raw: string;
  corrected: string;
  /** The editable words that will be saved as the transcript. */
  edited: string;
  /** A separately editable, doctor-triggered AI draft. */
  refined: string;
  refinedModel?: string;
  changedLines: number;
  unsureLines: number;
  aiStatus: 'ok' | 'no-key' | 'failed' | 'partial';
  aiProblems: string[];
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export const AiVoiceCaseTakingModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const { 
    currentVisit, 
    currentVisitId,
    visits,
    patients,
    setCurrentVisitId,
    setSelectedPatientId,
    setActiveTab: setAppTab,
    selectedPatient,
    updateVisit,
    addSymptom,
    savedTick,
    isVisitSaved,
    syncStatus,
  } = useClinic();

  const [language, setLanguage] = useState<string>('en-IN');
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0); // in seconds, up to 3600 (1 hr)
  const [transcript, setTranscript] = useState(() => currentVisit?.caseHistory?.audioTranscript || '');
  const [analysisResult, setAnalysisResult] = useState<HindiCaseAnalysisResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [activeTab, setActiveTab] = useState<'analysis' | 'rubrics' | 'transcript' | 'summary'>('analysis');
  // Apply Fill: filling the two boxes, then waiting for the database to confirm the save.
  const [applyPhase, setApplyPhase] = useState<null | 'saving' | 'saved' | 'not-saved'>(null);
  const [rubricsAppliedToast, setRubricsAppliedToast] = useState(false);
  const [soundDetected, setSoundDetected] = useState(false);
  // Minimised: the window shrinks to a floating pill so the doctor can keep using the case paper while recording.
  const [isMinimized, setIsMinimized] = useState(false);
  // Between Stop and the transcript appearing, the audio is still being packed; the pill stays busy.
  const [isFinishing, setIsFinishing] = useState(false);
  const [pillFollow, setPillFollow] = useState<Point | null>(null);
  const levelRef = useRef(0);
  const getLevel = useRef(() => levelRef.current).current;
  const headerDrag = useRef<Point | null>(null);

  // A recording belongs to the visit that was open when this window was opened. The doctor may move
  // around the app while it records, so results are written only once that same visit is open again.
  // The case paper can show the newest visit without one being formally picked, so bind to the visit on screen.
  const shownVisitId = currentVisitId || currentVisit?.id || null;
  const [boundVisitId] = useState<string | null>(() => shownVisitId);
  const boundVisit = visits.find(v => v.id === boundVisitId);
  const boundPatient = patients.find(p => p.id === boundVisit?.patientId);
  const boundName = boundPatient ? formatFullName(boundPatient, { withTitle: false }) : 'this patient';
  const onBoundVisit = Boolean(boundVisitId) && shownVisitId === boundVisitId;
  const [pendingApply, setPendingApply] = useState<null | 'synthesis' | 'rubrics'>(null);
  const goToBoundVisit = () => {
    if (!boundVisit) return;
    setSelectedPatientId(boundVisit.patientId);
    setCurrentVisitId(boundVisit.id);
    setAppTab('casepaper');
  };
  const { focusToken, setBusy } = useVoiceSession();

  // One-file recorder (MediaRecorder, up to 1 hour), used where the piece recorder cannot run
  const accumulatedTranscriptRef = useRef<string>(currentVisit?.caseHistory?.audioTranscript || '');
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  // The last recording that could not be written out, kept so it can be sent again without recording again.
  const retryAudioRef = useRef<{ blob: Blob; mimeType: string; language: string } | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [keyCheck, setKeyCheck] = useState<{ running: boolean; text: string } | null>(null);
  const supportedMimeTypeRef = useRef<string>('audio/webm');
  const audioContextRef = useRef<AudioContext | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const timerRef = useRef<any>(null);
  const isRecordingRef = useRef(false);
  const isPausedRef = useRef(false);
  const recordingTimeRef = useRef(0);
  // The piece recorder (see chunkedVoiceRecorder.ts). Null while the older one-file recorder is in use.
  const chunkedRef = useRef<ChunkedVoiceRecorder | null>(null);
  const [pieces, setPieces] = useState<RecorderUpdate | null>(null);
  const [micLost, setMicLost] = useState(false);
  const [savedRecording, setSavedRecording] = useState<SavedSession | null>(null);
  const [heardNote, setHeardNote] = useState<{ unsure: number; dropped: number } | null>(null);
  // The transcript review stage. Gemini is deliberately not used here.
  const [review, setReview] = useState<ReviewState | null>(null);
  const [isCorrecting, setIsCorrecting] = useState(false);
  const [refineError, setRefineError] = useState('');
  const refineRequestRef = useRef(0);
  // What the doctor approved, kept for the visit's voice record when Apply Fill saves.
  const approvedRef = useRef<ReviewedTranscript | null>(null);

  // Helper to release hardware microphone stream and audio context cleanly
  const stopMediaStream = () => {
    // Closing the window mid-recording keeps the pieces on this device; reopening offers to finish them.
    if (chunkedRef.current) {
      chunkedRef.current.hold();
      chunkedRef.current = null;
      setPieces(null);
    }
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (audioContextRef.current) {
      try {
        audioContextRef.current.close().catch(() => {});
      } catch (e) {}
      audioContextRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch (e) {}
      mediaRecorderRef.current = null;
    }
    if (mediaStreamRef.current) {
      try {
        mediaStreamRef.current.getTracks().forEach(track => track.stop());
      } catch (e) {}
      mediaStreamRef.current = null;
    }
  };

  // Format seconds to HH:MM:SS
  const formatTime = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Clean up all streams and timers when modal is closed
  useEffect(() => {
    if (!isOpen) {
      isRecordingRef.current = false;
      setIsRecording(false);
      isPausedRef.current = false;
      setIsPaused(false);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      stopMediaStream();
    } else {
      if (currentVisit?.caseHistory?.audioTranscript && !accumulatedTranscriptRef.current) {
        accumulatedTranscriptRef.current = currentVisit.caseHistory.audioTranscript;
        setTranscript(currentVisit.caseHistory.audioTranscript);
      }
    }
  }, [isOpen, currentVisit]);

  useEffect(() => { if (!isOpen) { setIsMinimized(false); setPillFollow(null); } }, [isOpen]);

  // Leaving the case paper while recording must switch the microphone off, not leave it running unseen.
  useEffect(() => () => {
    isRecordingRef.current = false;
    if (timerRef.current) clearInterval(timerRef.current);
    stopMediaStream();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When writing finishes (or nothing is recording any more), bring the full window back to show the result.
  useEffect(() => {
    if (isMinimized && !isRecording && !isAnalyzing && !isFinishing) { setIsMinimized(false); setPillFollow(null); }
  }, [isMinimized, isRecording, isAnalyzing, isFinishing]);

  // Minimize from a button: the island grows out of the window's box. From a header drag: it follows the pointer.
  const panelRef = useRef<HTMLDivElement>(null);
  const [morphFrom, setMorphFrom] = useState<DOMRect | null>(null);
  const expandFrom = useRef<DOMRect | null>(null);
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
  // Opening from the island: the window grows out of it (skipped when motion is turned off).
  useLayoutEffect(() => {
    const el = panelRef.current, from = expandFrom.current;
    expandFrom.current = null;
    if (isMinimized || !el || !from || !el.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = el.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width}, ${from.height / to.height})`, borderRadius: '999px', opacity: 0.4 },
        { transform: 'none', borderRadius: '12px', opacity: 1 },
      ],
      { duration: 420, easing: 'cubic-bezier(.2,.9,.25,1.02)' },
    );
  }, [isMinimized]);

  // "Voice Case Taking" pressed again while a session runs: show the window instead of the pill.
  useEffect(() => { if (focusToken) { setIsMinimized(false); setPillFollow(null); } }, [focusToken]);

  // Recording or analysing: leaving the page (Home, reload, sign out) would lose it, so the app asks first.
  useEffect(() => { setBusy(isRecording || isFinishing || isAnalyzing); }, [isRecording, isFinishing, isAnalyzing, setBusy]);
  useEffect(() => () => setBusy(false), [setBusy]);

  // Write results only into the visit this recording belongs to. Runs after a render, so it always
  // uses that visit's latest data rather than what was on screen when the analysis started.
  // Apply Fill (the transcript and the case synthesis) goes straight into that visit from any screen;
  // rubrics go to the open case paper, so they wait until that visit is on screen.
  useEffect(() => {
    if (!pendingApply || !analysisResult) return;
    if (pendingApply === 'synthesis') {
      if (!boundVisit) return;
      applyCaseSynthesis(analysisResult, boundVisit);
      setPendingApply(null);
      return;
    }
    if (!onBoundVisit) return;
    // Saving needs the visit formally picked; the case paper may only be showing it as the newest one.
    if (!currentVisitId && boundVisitId) { setCurrentVisitId(boundVisitId); return; }
    applyRubricsToCase(analysisResult);
    setPendingApply(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingApply, analysisResult, onBoundVisit, currentVisitId, boundVisit]);

  // After Apply Fill: "saved" only once the database holds the visit exactly as shown (isVisitSaved);
  // while the connection is down, say so instead of pretending.
  useEffect(() => {
    if ((applyPhase !== 'saving' && applyPhase !== 'not-saved') || !boundVisitId) return;
    if (isVisitSaved(boundVisitId)) { setApplyPhase('saved'); return; }
    if (syncStatus === 'error') setApplyPhase('not-saved');
    else if (applyPhase === 'not-saved') setApplyPhase('saving');
  }, [applyPhase, savedTick, syncStatus, boundVisitId, isVisitSaved]);
  useEffect(() => {
    if (applyPhase !== 'saved') return;
    const t = setTimeout(() => setApplyPhase(null), 8000);
    return () => clearTimeout(t);
  }, [applyPhase]);

  // Hold the dark header and drag: the window turns into the pill under the pointer.
  const onHeaderPointerDown = (e: React.PointerEvent) => {
    if (!isRecording || (e.target as HTMLElement).closest('button')) return;
    headerDrag.current = { x: e.clientX, y: e.clientY };
  };
  const onHeaderPointerMove = (e: React.PointerEvent) => {
    const start = headerDrag.current;
    if (!start) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 10) return;
    headerDrag.current = null;
    minimize({ x: e.clientX, y: e.clientY });
  };

  // One second of recording. The 1-hour stop is called here, not inside a state updater, because React may run
  // an updater twice and the stop must happen exactly once.
  const tickSecond = () => {
    const next = recordingTimeRef.current + 1;
    recordingTimeRef.current = next;
    setRecordingTime(next);
    chunkedRef.current?.setSeconds(next);
    if (next >= 3600) stopRecordingAndAnalyze();
  };

  const beginRecordingState = () => {
    setIsRecording(true);
    setIsPaused(false);
    setMicLost(false);
    setHeardNote(null);
    isRecordingRef.current = true;
    isPausedRef.current = false;
    setRecordingTime(0);
    recordingTimeRef.current = 0;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(tickSecond, 1000);
  };

  const onPiecesUpdate = (update: RecorderUpdate) => {
    setPieces(update);
    if (update.micLost && isRecordingRef.current && !isPausedRef.current) {
      setMicLost(true);
      setIsPaused(true);
      isPausedRef.current = true;
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      setSoundDetected(false);
      levelRef.current = 0;
    }
  };

  const onRmsLevel = (value: number) => {
    levelRef.current = isPausedRef.current ? 0 : levelFromRms(value);
    setSoundDetected(!isPausedRef.current && value > 0.01);
  };

  // Records in pieces that are written out after Stop; the one-file recorder is the fallback.
  const startRecording = async () => {
    if (chunkedRef.current) {
      // This only happens while a recording is genuinely still being written out. Once its text is ready,
      // finishChunked releases the recorder so the doctor can add another recording to the same draft.
      return;
    }
    if (chunkedRecordingSupported()) {
      const recorder = new ChunkedVoiceRecorder({ language, visitId: boundVisitId, onUpdate: onPiecesUpdate, onLevel: onRmsLevel });
      try {
        await recorder.start();
        chunkedRef.current = recorder;
        setPieces(null);
        setSavedRecording(null);
        beginRecordingState();
        return;
      } catch (err: any) {
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          alert('Microphone access was denied. Please allow microphone permissions in your browser or system settings to record consultations.');
          return;
        }
        if (err?.name === 'NotFoundError' || err?.name === 'NotReadableError') {
          alert('No working microphone was found. Connect one (or close other apps using it) and try again.');
          return;
        }
        console.warn('[Voice Engine] piece recorder could not start, using the one-file recorder:', err);
      }
    }
    await startMediaRecorder();
  };

  // Older recorder: one compressed file, sent after Stop. Used only where the piece recorder cannot run.
  const startMediaRecorder = async () => {
    try {
      if (!navigator?.mediaDevices?.getUserMedia) {
        alert('Microphone recording is not supported in this browser.');
        return;
      }

      // Call-style filters cut the quieter speaker in a consulting room, so they stay off.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });
      mediaStreamRef.current = stream;

      // Determine best supported container format
      let mimeType = 'audio/webm;codecs=opus';
      if (typeof MediaRecorder !== 'undefined') {
        if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
          mimeType = 'audio/webm;codecs=opus';
        } else if (MediaRecorder.isTypeSupported('audio/webm')) {
          mimeType = 'audio/webm';
        } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
          mimeType = 'audio/mp4';
        } else if (MediaRecorder.isTypeSupported('audio/ogg')) {
          mimeType = 'audio/ogg';
        } else {
          mimeType = '';
        }
      }
      supportedMimeTypeRef.current = mimeType || 'audio/webm';

      audioChunksRef.current = [];
      // 24 kbit/s is clear for speech and keeps an hour near 11 MB (the speech service takes up to 25 MB).
      const options: MediaRecorderOptions = { audioBitsPerSecond: 24000, ...(mimeType ? { mimeType } : {}) };
      const mediaRecorder = new MediaRecorder(stream, options);

      mediaRecorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      // Push audio chunks every 1,000ms
      mediaRecorder.start(1000);
      mediaRecorderRef.current = mediaRecorder;

      // Lightweight AudioContext volume analyser for pulsing green audio wave
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const audioCtx = new AudioCtx();
          if (audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => {});
          }
          audioContextRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);

          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          const checkVolume = () => {
            if (!isRecordingRef.current) return;
            analyser.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 0; i < dataArray.length; i++) {
              sum += dataArray[i];
            }
            const avg = sum / dataArray.length;
            levelRef.current = isPausedRef.current ? 0 : levelFromAverage(avg);
            setSoundDetected(avg > 10);
            animationFrameRef.current = requestAnimationFrame(checkVolume);
          };
          animationFrameRef.current = requestAnimationFrame(checkVolume);
        }
      } catch (audioErr) {
        console.warn('[Voice Engine] AudioContext analyser note:', audioErr);
      }

      beginRecordingState();
    } catch (err: any) {
      console.error('[Voice Engine] Microphone hardware access failed:', err);
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        alert('Microphone access was denied. Please allow microphone permissions in your browser or system settings to record consultations.');
      }
    }
  };

  const pauseRecording = () => {
    setIsPaused(true);
    isPausedRef.current = true;
    chunkedRef.current?.pause();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      try {
        mediaRecorderRef.current.pause();
      } catch (e) {}
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setSoundDetected(false);
    levelRef.current = 0;
  };

  const resumeRecording = async () => {
    if (chunkedRef.current) {
      const ok = await chunkedRef.current.resume();
      if (!ok) {
        alert('The microphone is still not available. Connect it and press Resume again, or press Stop to write out what was recorded.');
        return;
      }
      setMicLost(false);
    }
    setIsPaused(false);
    isPausedRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'paused') {
      try {
        mediaRecorderRef.current.resume();
      } catch (e) {}
    }
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(tickSecond, 1000);
  };

  const stopRecordingAndAnalyze = () => {
    setIsFinishing(true);
    setIsRecording(false);
    setIsPaused(false);
    isRecordingRef.current = false;
    isPausedRef.current = false;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setSoundDetected(false);
    setMicLost(false);

    const chunked = chunkedRef.current;
    if (chunked) {
      void finishChunked(chunked, () => chunked.stop());
      return;
    }

    const finishAndAnalyze = () => {
      stopMediaStream();
      mediaRecorderRef.current = null;

      const mimeType = supportedMimeTypeRef.current || 'audio/webm';
      const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });

      if (audioBlob.size === 0) {
        const existing = (transcript || accumulatedTranscriptRef.current || '').trim();
        if (existing) {
          void startReview(existing);
        } else {
          setIsFinishing(false);
          alert('No audio was captured. Please ensure your microphone is connected and allowed.');
        }
        return;
      }

      // The server takes the audio as base64 (a third bigger) and Cloud Run refuses requests over 32 MiB, so
      // the limit is checked here with a clear message instead of failing after a long upload.
      if (audioBlob.size > MAX_UPLOAD_AUDIO_BYTES) {
        setIsFinishing(false);
        const keep = window.confirm(`This recording is ${(audioBlob.size / 1048576).toFixed(1)} MB, over the ${MAX_UPLOAD_AUDIO_BYTES / 1048576} MB that can be sent to be written out. Download the audio file to keep it?`);
        if (keep) {
          const url = URL.createObjectURL(audioBlob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `consultation-${new Date().toISOString().slice(0, 16).replace(':', '')}.${mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'webm'}`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
        }
        return;
      }

      sendAudio(audioBlob, mimeType, language);
    };

    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = () => {
        finishAndAnalyze();
      };
      try {
        recorder.requestData();
      } catch (e) {}
      try {
        recorder.stop();
      } catch (e) {}
    } else {
      finishAndAnalyze();
    }
  };

  // Reads the recording and sends it. The recording is kept until it has been written out, so a failed try can be repeated.
  const sendAudio = (audioBlob: Blob, mimeType: string, lang: string) => {
    retryAudioRef.current = { blob: audioBlob, mimeType, language: lang };
    setCanRetry(false);
    const reader = new FileReader();
    reader.readAsDataURL(audioBlob);
    reader.onloadend = () => {
      void transcribeWholeFile({
        audioBase64: reader.result as string,
        mimeType: mimeType.split(';')[0] || 'audio/webm',
        language: lang,
      });
    };
  };

  // One-file recorder: the server writes out the words only; the editable review comes next.
  const transcribeWholeFile = async (payload: { audioBase64: string; mimeType: string; language: string }) => {
    setIsFinishing(true);
    try {
      const resp = await apiFetch('/api/ai-voice-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, transcribeOnly: true }),
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.noSpeech) {
        setIsFinishing(false);
        retryAudioRef.current = null;
        alert('No speech was heard in the recording. Nothing was saved. Check the microphone and record again.');
        return;
      }
      if (resp.ok && data?.success && typeof data.transcript === 'string') {
        await startReview(data.transcript);
        return;
      }
      if (data?.tooLarge) {
        setIsFinishing(false);
        retryAudioRef.current = null;
        alert(`${data.error} Nothing was saved. Please record shorter parts (under about 2 hours each).`);
        return;
      }
    } catch {
      // handled below: the recording is kept for another try
    }
    setIsFinishing(false);
    setCanRetry(true);
    alert('The recording could not be written out. Your recording is still here: press "Try again with the same recording".');
  };

  // Add each new recording to the same editable consultation. A doctor can keep recording when another detail
  // comes to mind; the raw speech history is preserved and the fresh draft replaces only the unsaved draft.
  const startReview = async (heard: string) => {
    // The words are put into English letters first (Hindi may come back in Devanagari); the raw copy is kept as is.
    const heardNow = containsDevanagari(heard) ? devanagariToEnglishAlphabet(heard) : heard;
    const raw = [review?.raw.trim(), heardNow.trim()].filter(Boolean).join('\n');
    const edited = [review?.edited.trim(), heardNow.trim()].filter(Boolean).join('\n');
    setIsFinishing(false);
    setRefineError('');
    setReview({ raw, corrected: raw, edited, refined: '', changedLines: 0, unsureLines: 0, aiStatus: 'failed', aiProblems: [] });
    // The initial draft is automatic after speech-to-text; the button is only for a later re-improvement.
    void refineDraft(edited);
  };

  // Gemini can clarify captured text; it cannot recover words that the recording missed.
  const refineDraft = async (sourceOverride?: string) => {
    const source = String(sourceOverride ?? review?.edited ?? '').trim();
    if (!source) {
      setRefineError('Add the captured words before creating a refined draft.');
      return;
    }
    setIsCorrecting(true);
    setRefineError('');
    const requestId = ++refineRequestRef.current;
    try {
      const resp = await apiFetch('/api/ai-voice/refine', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: source, language }),
      });
      const data = await resp.json().catch(() => null);
      if (requestId !== refineRequestRef.current) return;
      if (resp.ok && data?.success && typeof data.draft === 'string') {
        setReview(current => current ? { ...current, refined: data.draft, refinedModel: String(data.model || '') } : current);
      } else {
        setRefineError(data?.error === 'NO_KEY'
          ? 'The AI drafting key is not available on the server.'
          : 'The refined draft could not be created. Your editable transcript is unchanged; try again.');
      }
    } catch {
      if (requestId !== refineRequestRef.current) return;
      setRefineError('The refined draft could not be created. Your editable transcript is unchanged; try again.');
    } finally {
      if (requestId === refineRequestRef.current) setIsCorrecting(false);
    }
  };

  // The doctor saves the reviewed words directly. No analysis, rubric extraction or Gemini request occurs.
  const saveTranscript = async () => {
    if (!review) return;
    const approved = review.edited.trim();
    if (!approved) {
      alert('The transcript is empty. Put the words back, or press Clear and record again.');
      return;
    }
    if (!boundVisit) {
      alert('This visit is no longer open. Return to the patient case paper and save the transcript there.');
      return;
    }
    const reviewed = { raw: review.raw, corrected: review.raw, approved };
    const draft = review.refined.trim();
    const record = buildVoiceCaseRecord(reviewed, draft ? { caseSynthesis: draft, aiModelUsed: review.refinedModel } : {}, language);
    const plan = draft
      ? planSaveVoiceDraft(boundVisit.caseHistory, approved, draft, record)
      : planSaveTranscript(boundVisit.caseHistory, approved, record);
    if (plan.needsConfirm && !window.confirm(
      `${plan.replaces.join(' and ')} already ${plan.replaces.length === 1 ? 'has' : 'have'} text on this case paper. Replace ${plan.replaces.length === 1 ? 'it' : 'them'} with this doctor-reviewed voice draft? No other field changes.`,
    )) return;
    approvedRef.current = reviewed;
    updateVisit(boundVisit.id, { caseHistory: plan.caseHistory });
    setTranscript(approved);
    accumulatedTranscriptRef.current = approved;
    setApplyPhase('saving');
    setReview(null);
    // The recording is kept until the transcript has been handed to the database.
    const recorder = chunkedRef.current;
    if (recorder) {
      await recorder.discard();
      chunkedRef.current = null;
      setPieces(null);
    }
    retryAudioRef.current = null;
  };

  const retryLastRecording = () => {
    if (review && !analysisResult) {
      setCanRetry(false);
      void saveTranscript();
      return;
    }
    const chunked = chunkedRef.current;
    if (chunked) {
      setCanRetry(false);
      void finishChunked(chunked, () => chunked.retryFailed());
      return;
    }
    const kept = retryAudioRef.current;
    if (!kept) return;
    setIsFinishing(true);
    sendAudio(kept.blob, kept.mimeType, language);
  };

  // Waits for the pieces to be written out, then opens the editable review. The pieces stay
  // saved on this device until the doctor saves the transcript.
  const finishChunked = async (recorder: ChunkedVoiceRecorder, run: () => Promise<FinishResult>) => {
    setIsFinishing(true);
    const r = await run();
    if (chunkedRef.current !== recorder) return;
    if (r.ok) {
      setHeardNote({ unsure: r.unsure, dropped: r.dropped });
      await recorder.discard();
      if (chunkedRef.current === recorder) {
        chunkedRef.current = null;
        setPieces(null);
      }
      await startReview(r.text);
      return;
    }
    setIsFinishing(false);
    if (r.reason === 'nothing-heard') {
      await recorder.discard();
      chunkedRef.current = null;
      setPieces(null);
      alert('No speech was heard in the recording. Nothing was saved. Check the microphone and record again.');
      return;
    }
    setCanRetry(true);
    if (r.reason === 'held') return;
    alert(r.reason === 'not-set-up'
      ? 'The speech service is not set up on the server, so nothing could be written out. The recording is saved on this computer for 3 days. Ask the clinic owner to set it up, then press "Try again with the same recording".'
      : `${r.failed} of ${r.total} parts of the recording could not be written out. The recording is saved on this computer: press "Try again with the same recording".`);
  };

  // "Finish later" while waiting for the internet: stop sending, keep the pieces for the next time.
  const finishLater = () => {
    chunkedRef.current?.hold();
    setIsFinishing(false);
    setCanRetry(true);
  };

  // A recording for this visit that was saved on this device but never finished (closed window, reload, crash).
  useEffect(() => {
    if (!isOpen || chunkedRef.current || !boundVisitId) return;
    let alive = true;
    listSessions().then(list => {
      if (alive && !chunkedRef.current) setSavedRecording(list.find(sess => sess.visitId === boundVisitId) || null);
    });
    return () => { alive = false; };
  }, [isOpen, boundVisitId]);

  const finishSavedRecording = async () => {
    const saved = savedRecording;
    if (!saved || chunkedRef.current) return;
    setSavedRecording(null);
    setLanguage(saved.language);
    const recorder = await ChunkedVoiceRecorder.resume(saved, { language: saved.language, visitId: boundVisitId, onUpdate: onPiecesUpdate });
    chunkedRef.current = recorder;
    void finishChunked(recorder, () => recorder.retryFailed());
  };

  const deleteSavedRecording = async () => {
    const saved = savedRecording;
    if (!saved || !window.confirm('Delete the saved recording? It cannot be written out afterwards.')) return;
    await deleteSession(saved.id);
    setSavedRecording(null);
  };

  // This legacy analysis panel remains hidden in transcription-only mode. It can never test or call Gemini.
  const testAiKey = () => setKeyCheck({ running: false, text: 'AI analysis is disabled for voice consultations.' });

  // Sends the transcript (or, from the one-file recorder, the audio) for the case analysis.
  const handleAnalyzePayload = async (payload: { audioBase64?: string; transcript?: string; mimeType?: string; language?: string }): Promise<'ok' | 'no-speech' | 'failed'> => {
    setIsAnalyzing(true);
    setIsFinishing(false);
    let finalResult: HindiCaseAnalysisResult | null = null;
    let finalTranscript = payload.transcript || '';

    try {
      const resp = await apiFetch('/api/ai-voice-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (resp.ok) {
        const data = await resp.json();
        if (data.noSpeech) {
          setIsAnalyzing(false);
          retryAudioRef.current = null;
          alert('No speech was heard in the recording. Nothing was saved. Check the microphone and record again.');
          return 'no-speech';
        }
        if (data.success && data.result) {
          finalResult = data.result;
          finalTranscript = data.transcript || data.result.rawTranscript || finalTranscript;
        }
      } else {
        const data = await resp.json().catch(() => null);
        if (data?.tooLarge) {
          setIsAnalyzing(false);
          retryAudioRef.current = null;
          alert(`${data.error} Nothing was saved. Please record shorter parts (under about 2 hours each).`);
          return 'failed';
        }
        console.warn('AI voice analysis failed with HTTP', resp.status);
      }
    } catch (err) {
      console.warn('Backend AI analysis endpoint unavailable, using local synthesizer fallback', err);
    }

    // No made-up fallback: if the server could not analyse the consultation, say so and stop.
    if (!finalResult) {
      setIsAnalyzing(false);
      const kept = !!retryAudioRef.current || !!chunkedRef.current || !!review;
      setCanRetry(kept);
      alert(`The AI analysis could not be completed. Nothing was added to the case paper.${kept ? ' Your recording is still here: press "Try again with the same recording".' : ' Check your connection and try again.'}`);
      return 'failed';
    }
    retryAudioRef.current = null;
    setCanRetry(false);

    // The Full Transcript is kept in English letters: any Devanagari left (AI step unavailable) is transliterated.
    if (containsDevanagari(finalTranscript)) finalTranscript = devanagariToEnglishAlphabet(finalTranscript);
    finalResult.reconstructedTranscript = finalTranscript;
    finalResult.rawTranscript = finalTranscript;

    setTranscript(finalTranscript);
    accumulatedTranscriptRef.current = finalTranscript;
    setAnalysisResult(finalResult);
    setIsAnalyzing(false);
    setActiveTab('transcript');
    // Nothing on the case paper changes until the doctor presses Apply Fill.
    return 'ok';
  };

  // Apply Fill writes only two boxes, Voice Audio Transcript and Case Synthesis & Miasmatic Totality, plus the
  // visit's own voice record (raw / corrected / approved transcript, synthesis, rubrics). Every other field
  // stays as the doctor left it (see utils/voiceApply.ts). A box that already holds other text is asked about first.
  const applyCaseSynthesis = (result: HindiCaseAnalysisResult, visit: NonNullable<typeof boundVisit>) => {
    const synthesis = (result.caseSynthesis || '').trim();
    if (!synthesis) return;
    const approvedText = (result.rawTranscript || '').trim();
    const reviewed = approvedRef.current || { raw: approvedText, corrected: approvedText, approved: approvedText };
    const record = buildVoiceCaseRecord({ ...reviewed, approved: approvedText || reviewed.approved }, result, language);
    const plan = planApplyFill(visit.caseHistory, record.approvedTranscript, synthesis, record);
    if (plan.needsConfirm && !window.confirm(
      `${plan.replaces.join(' and ')} already ${plan.replaces.length === 1 ? 'has' : 'have'} text on this case paper. Replace it with the reviewed transcript and the AI synthesis? No other field changes.`,
    )) {
      return;
    }
    updateVisit(visit.id, { caseHistory: plan.caseHistory });
    setApplyPhase('saving');
  };

  // Manual trigger button to apply rubrics to Repertory Desk
  const handleApplyAllRubricsToRepertoryAndCase = () => {
    if (!analysisResult || !(analysisResult.extractedRubrics || []).length) return;
    setPendingApply('rubrics');
  };

  const applyRubricsToCase = (result: HindiCaseAnalysisResult) => {
    const analysisResult = result;
    const rubrics = analysisResult.extractedRubrics || [];
    if (rubrics.length === 0) return;

    addRubricsToClipboard(rubricClipboardKey(selectedPatient?.clinicId, selectedPatient?.id), rubrics);

    rubrics.slice(0, 8).forEach(rubric => {
      addSymptom({
        location: rubric.chapter || 'Constitutional',
        sensation: rubric.rubric_name || rubric.full_path,
        modalities: analysisResult.chiefComplaints.modalities || '',
        concomitant: analysisResult.chiefComplaints.concomitant || '',
        rubricName: rubric.full_path || rubric.rubric_name,
        symptom: rubric.rubric_name || rubric.full_path,
      });
    });

    setRubricsAppliedToast(true);
    setTimeout(() => setRubricsAppliedToast(false), 3000);
  };

  const handleApplyFill = () => {
    if (!analysisResult) return;
    if (!(analysisResult.caseSynthesis || '').trim()) {
      alert('The AI could not write a case synthesis for this consultation (the AI service was not reachable). Nothing was changed. Try Clear and record again, or write the synthesis yourself.');
      return;
    }
    setPendingApply('synthesis');
  };

  if (!isOpen) return null;

  if (isMinimized && (isRecording || isAnalyzing || isFinishing)) {
    const pillState: PillState = isAnalyzing || isFinishing ? 'analyzing' : isPaused ? 'paused' : soundDetected ? 'speaking' : 'listening';
    return (
      <VoiceRecordingPill
        state={pillState}
        patientName={boundName}
        seconds={recordingTime}
        getLevel={getLevel}
        followFrom={pillFollow}
        onPause={pauseRecording}
        onResume={resumeRecording}
        onStop={stopRecordingAndAnalyze}
        morphFrom={morphFrom}
        onExpand={expandWindow}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto animate-modal-backdrop">
      <div ref={panelRef} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden animate-modal-dialog">
        {/* Header Ribbon */}
        <div
          onPointerDown={onHeaderPointerDown}
          onPointerMove={onHeaderPointerMove}
          onPointerUp={() => { headerDrag.current = null; }}
          style={isRecording ? { touchAction: 'none' } : undefined}
          className={`bg-slate-900 text-white px-6 py-4 flex items-center justify-between border-b border-slate-800 ${isRecording ? 'cursor-grab active:cursor-grabbing select-none' : ''}`}
          title={isRecording ? 'Drag to shrink into a floating pill' : undefined}
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-teal-800 flex items-center justify-center text-teal-100 font-bold shadow-xs">
              <Mic className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold tracking-wide">
                  Clinical Voice Consultation & Intake
                </h2>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {`For ${boundName}. `}{isRecording ? 'Press Minimize, or drag this bar, to shrink it into the island and keep working anywhere.' : 'Record up to 1 hour. After Stop the words are written out as spoken. Review them, then save the transcript to this visit.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {(isRecording || isAnalyzing || isFinishing) && (
              <button
                type="button"
                onClick={() => minimize()}
                className="h-10 px-3 flex items-center gap-2 rounded-full text-slate-200 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer text-xs font-medium"
                aria-label="Minimize to a floating pill"
              >
                <Minimize2 className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Minimize</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={isRecording ? 'Close and stop recording' : 'Close'}
              className="w-10 h-10 flex items-center justify-center rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Action & Control Bar */}
        <div className="bg-slate-50 dark:bg-slate-950/90 px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          {/* Audio Controls */}
          <div className="flex items-center gap-2.5">
            {!isRecording ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={startRecording}
                  disabled={isFinishing}
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 flex items-center gap-2 transition-colors"
                >
                  <Mic className="w-4 h-4 text-teal-200" />
                    <span>{isFinishing ? 'Writing previous recording…' : 'Add voice recording'}</span>
                </button>
                {canRetry && !isAnalyzing && (
                  <button
                    type="button"
                    onClick={retryLastRecording}
                    className="px-3 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-teal-700 text-teal-800 dark:text-teal-300 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-colors"
                    title="Send the recording that could not be written out again"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Try again with the same recording</span>
                  </button>
                )}
                {Boolean(transcript || accumulatedTranscriptRef.current || canRetry) && (
                  <button
                    type="button"
                    onClick={() => {
                      accumulatedTranscriptRef.current = '';
                      setTranscript('');
                      setAnalysisResult(null);
                      setReview(null);
                      setIsCorrecting(false);
                      approvedRef.current = null;
                      setApplyPhase(null);
                      retryAudioRef.current = null;
                      setCanRetry(false);
                      setHeardNote(null);
                      const chunked = chunkedRef.current;
                      chunkedRef.current = null;
                      setPieces(null);
                      void chunked?.discard();
                    }}
                    className="px-3 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-lg text-xs font-medium cursor-pointer flex items-center gap-1.5 transition-colors"
                    title="Clear transcript for fresh consultation"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            ) : (
              <span className="text-xs text-slate-600 dark:text-slate-400">Language the patient speaks</span>
            )}
          </div>

          {/* Language Selector & Enhanced Microphone Status */}
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
              <Languages className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <select
                value={language}
                onChange={e => setLanguage(e.target.value)}
                disabled={isRecording || isFinishing || isAnalyzing}
                aria-label="Language the patient speaks"
                title="Pick the language the patient speaks. Hindi + English is the default and never translates; pick Marathi or another language if the room speaks it. Auto-detect lets the service guess. The words stay as spoken, in English letters."
                className="bg-transparent font-medium text-slate-800 dark:text-slate-200 outline-hidden cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              >
                {VOICE_LANGUAGES.map(l => (
                  <option key={l.value} value={l.value} className="bg-white dark:bg-slate-900">{l.label}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Main Content Area */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6 bg-slate-50/50 dark:bg-slate-950">
          {savedRecording && !isRecording && !isFinishing && !isAnalyzing && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3">
              <p className="text-sm text-amber-900 dark:text-amber-200">
                A recording of {formatTime(savedRecording.seconds)} from {new Date(savedRecording.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} was not finished. It is saved on this computer.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void finishSavedRecording()}
                  className="min-h-11 px-4 bg-teal-800 text-white text-sm font-medium cursor-pointer"
                >
                  Write it out now
                </button>
                <button
                  type="button"
                  onClick={() => void deleteSavedRecording()}
                  className="min-h-11 px-4 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium cursor-pointer"
                >
                  Delete it
                </button>
              </div>
            </div>
          )}
          {pendingApply && (pendingApply === 'rubrics' ? !onBoundVisit : !boundVisit) && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3">
              <p className="text-sm text-amber-900 dark:text-amber-200">
                This recording is for <strong>{boundName}</strong>. Nothing has been added yet; it goes only into their case paper.
              </p>
              <button
                type="button"
                onClick={goToBoundVisit}
                disabled={!boundVisit}
                className="min-h-11 px-4 bg-teal-800 text-white text-sm font-medium cursor-pointer disabled:opacity-50"
              >
                Open their case paper and add it
              </button>
            </div>
          )}
          {/* Clean Recording State UI */}
          {isRecording && (
            <div className="p-6 bg-slate-900 text-white rounded-2xl border border-teal-800/60 shadow-lg space-y-5 animate-in fade-in duration-200">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <span className="relative flex h-3.5 w-3.5" aria-hidden="true">
                    {!isPaused && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60"></span>}
                    <span className={`relative inline-flex rounded-full h-3.5 w-3.5 ${isPaused ? 'bg-amber-400' : 'bg-emerald-500'}`}></span>
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-white" aria-live="polite">
                      {isPaused ? 'Recording paused' : 'Recording the consultation'}
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Speak naturally in Hindi, Marathi or English. Minimize to keep working on the case paper.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => minimize()}
                  className="h-10 px-4 flex items-center gap-2 rounded-full border border-slate-700 text-slate-200 hover:bg-slate-800 text-xs font-medium cursor-pointer transition-colors"
                >
                  <Minimize2 className="w-4 h-4" aria-hidden="true" />
                  <span>Minimize</span>
                </button>
              </div>

              {/* Pulsing Audio Waveform Animation & Sound Meter */}
              <div className="bg-slate-950/80 p-5 rounded-xl border border-slate-800 flex flex-col items-center justify-center space-y-4">
                <VoiceWave getLevel={getLevel} paused={isPaused} />

                <div className="flex items-center gap-4 text-xs">
                  <div className="flex items-center gap-1.5 font-mono text-slate-300">
                    <Clock className="w-4 h-4 text-teal-400" />
                    <span className="font-bold text-sm tracking-wider text-teal-200">
                      {formatTime(recordingTime)}
                    </span>
                    <span className="text-slate-400">/ 1 hour max</span>
                  </div>
                  <span className="text-slate-600">•</span>
                  <span className="text-slate-400 text-xs">
                    {isPaused ? 'Paused' : soundDetected ? 'Voice heard' : 'Listening for the doctor and patient'}
                  </span>
                </div>
              </div>

              {micLost && (
                <p role="alert" className="text-sm text-amber-100 bg-amber-900/50 border border-amber-700 rounded-lg px-3 py-2">
                  The microphone was disconnected. What was recorded so far is saved. Connect it again and press Resume Consultation.
                </p>
              )}

              {chunkedRef.current && (
                <p className="text-xs text-slate-400">
                  Only recording now. Nothing is sent while you talk; after you press Stop the consultation is written out, then shown to you for editing and saving.
                </p>
              )}

              {/* Action Buttons inside Recording Console */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  {!isPaused ? (
                    <button
                      type="button"
                      onClick={pauseRecording}
                      className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-2 transition-colors"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause Consultation</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={resumeRecording}
                      className="px-4 py-2 bg-teal-700 hover:bg-teal-600 text-white rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-2 transition-colors"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Resume Consultation</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={stopRecordingAndAnalyze}
                  className="px-5 py-2.5 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center gap-2 transition-all"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>Stop & Write Transcript</span>
                </button>
              </div>
            </div>
          )}

          {/* Writing indicator */}
          {isFinishing && !isRecording && (
            <div role="status" aria-live="polite" className="p-8 text-center bg-teal-50/50 dark:bg-slate-900 rounded-2xl border border-teal-200 dark:border-teal-800/60 space-y-3">
              <div className="mx-auto w-10 h-10 rounded-full border-4 border-teal-200 dark:border-teal-900 border-t-teal-700 dark:border-t-teal-400 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <h3 className="text-base font-semibold text-teal-950 dark:text-teal-200">
                {pieces && pieces.total > 0
                  ? `Writing it out: ${pieces.done} of ${pieces.total} parts done`
                  : 'Preparing the recording'}
              </h3>
              <p className="text-xs text-teal-800 dark:text-teal-300 max-w-lg mx-auto">
                {pieces?.heldBy === 'network'
                    ? 'No internet right now. The recording is saved on this computer and is sent as soon as the connection is back.'
                    : pieces?.heldBy === 'busy'
                      ? 'The speech service is busy. The parts are kept and sent again in a moment.'
                      : 'Several parts are written out at the same time.'}
              </p>
              {isFinishing && chunkedRef.current && pieces?.heldBy === 'network' && (
                <button
                  type="button"
                  onClick={finishLater}
                  className="min-h-11 px-4 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-sm font-medium cursor-pointer"
                >
                  Finish later
                </button>
              )}
            </div>
          )}

          {/* Review stage: raw and refined drafts are independently editable and saved only on doctor action. */}
          {review && !analysisResult && !isAnalyzing && !isFinishing && (
            <div className="space-y-3 rounded-2xl border border-teal-200 dark:border-teal-800/60 bg-white dark:bg-slate-900 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 max-w-2xl">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Review the captured words and clinical draft</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                    Add another recording whenever you remember more. Each finished recording is appended here and the refined draft is rebuilt automatically; review both before saving.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void saveTranscript()}
                    className="min-h-11 px-4 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save transcript</span>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="voice-raw-transcript" className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">Words captured (edit if needed)</label>
                  <textarea
                    id="voice-raw-transcript"
                    value={review.edited}
                    onChange={e => setReview({ ...review, edited: e.target.value })}
                    rows={14}
                    spellCheck={false}
                    className="w-full text-xs leading-relaxed bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 max-h-80 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="voice-refined-draft" className="block text-[11px] font-bold uppercase tracking-wider text-teal-800 dark:text-teal-300">Refined clinical draft (edit if needed)</label>
                    <button
                      type="button"
                      onClick={() => void refineDraft()}
                      disabled={isCorrecting}
                      className="min-h-8 px-2.5 rounded-md border border-teal-300 dark:border-teal-700 text-teal-800 dark:text-teal-200 text-[11px] font-semibold hover:bg-teal-50 dark:hover:bg-teal-950 disabled:opacity-60 cursor-pointer inline-flex items-center gap-1"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {isCorrecting ? 'Creating draft…' : review.refined ? 'Re-improve draft' : 'Try draft again'}
                    </button>
                  </div>
                  <textarea
                    id="voice-refined-draft"
                    value={review.refined}
                    onChange={e => setReview({ ...review, refined: e.target.value })}
                    rows={14}
                    spellCheck={false}
                    placeholder={isCorrecting ? 'Creating the refined draft…' : 'The refined draft will appear here automatically. You can edit it before saving.'}
                    className="w-full text-xs leading-relaxed bg-white dark:bg-slate-950 border border-teal-200 dark:border-teal-800 rounded-lg p-3 max-h-80 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  {refineError && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{refineError}</p>}
                </div>
              </div>
            </div>
          )}

          {/* Analysis View Tabs */}
          {analysisResult && !isAnalyzing && (
            <div className="space-y-4">
              {analysisResult.aiModelUsed && /offline/i.test(analysisResult.aiModelUsed) && (
                <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-xl px-4 py-2 text-xs text-amber-900 dark:text-amber-200">
                  <span className="font-bold">The AI analysis did not run.</span>{' '}
                  The rubrics and remedies below come from simple keyword matching, not from the AI.{' '}
                  {analysisResult.aiStatus === 'no-key'
                    ? 'The AI key is not set on the server.'
                    : `Reason: ${explainAiProblems(analysisResult.aiProblems) || 'the AI did not give a usable answer.'}`}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={testAiKey}
                      disabled={keyCheck?.running}
                      className="px-2.5 py-1 rounded-md border border-amber-300 dark:border-amber-800 bg-white dark:bg-amber-950 font-medium hover:bg-amber-100 dark:hover:bg-amber-900 disabled:opacity-60 cursor-pointer"
                    >
                      Test the AI key
                    </button>
                    {keyCheck && <span role="status">{keyCheck.text}</span>}
                  </div>
                </div>
              )}
              {analysisResult.aiModelUsed && !/offline/i.test(analysisResult.aiModelUsed) && (
                <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl px-4 py-2 flex flex-wrap items-center justify-between text-xs text-emerald-950 dark:text-emerald-200 gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-bold">Synthesized via {analysisResult.aiModelUsed}</span>
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400 hidden sm:inline">• 178,000 Kent & Boericke Rubric Database Integrated</span>
                  </div>
                  <span className="text-[10px] font-mono bg-emerald-100 dark:bg-emerald-900/60 px-2 py-0.5 rounded text-emerald-800 dark:text-emerald-300 font-medium">
                    1-Hour Full Consultation Ready
                  </span>
                </div>
              )}

              {/* The one line the doctor should read first; shown above every tab. */}
              {analysisResult.highlightedProblem && (
                <div className="bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900/60 rounded-xl px-4 py-2.5 text-sm text-sky-950 dark:text-sky-100">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-sky-700 dark:text-sky-300">
                    Highlighted problem
                  </div>
                  <p className="mt-0.5 font-semibold leading-snug">{analysisResult.highlightedProblem}</p>
                </div>
              )}

              {/* Tab Selector & Quick Action Bar */}
              <div className="flex flex-wrap items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2 gap-2">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <button
                    onClick={() => setActiveTab('analysis')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      activeTab === 'analysis'
                        ? 'bg-teal-800 hover:bg-teal-900 text-white shadow-xs font-semibold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    Totality & Remedies
                  </button>
                  <button
                    onClick={() => setActiveTab('rubrics')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                      activeTab === 'rubrics'
                        ? 'bg-teal-800 hover:bg-teal-900 text-white shadow-xs font-semibold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Extracted Rubrics</span>
                    {analysisResult.extractedRubrics && analysisResult.extractedRubrics.length > 0 && (
                      <span className="bg-teal-700 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                        {analysisResult.extractedRubrics.length}
                      </span>
                    )}
                  </button>
                  <button
                    onClick={() => setActiveTab('summary')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      activeTab === 'summary'
                        ? 'bg-teal-800 hover:bg-teal-900 text-white shadow-xs font-semibold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    Case Synthesis
                  </button>
                  <button
                    onClick={() => setActiveTab('transcript')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      activeTab === 'transcript'
                        ? 'bg-teal-800 hover:bg-teal-900 text-white shadow-xs font-semibold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    Full Transcript
                  </button>
                </div>

                {/* Primary Action Buttons */}
                <div className="flex items-center gap-2">
                  {analysisResult.extractedRubrics && analysisResult.extractedRubrics.length > 0 && (
                    <button
                      onClick={handleApplyAllRubricsToRepertoryAndCase}
                      className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-teal-600 dark:border-teal-500 text-teal-800 dark:text-teal-300 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-colors shadow-2xs"
                    >
                      <Layers className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      <span>Apply Rubrics ({analysisResult.extractedRubrics.length})</span>
                    </button>
                  )}
                  <button
                    onClick={handleApplyFill}
                    title="Fills only Voice Audio Transcript and Case Synthesis & Miasmatic Totality. Other fields are not changed."
                    className="px-3.5 py-1.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-1.5 transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Apply Fill</span>
                  </button>
                </div>
              </div>

              {/* Tab 1: Extracted Totality & Remedies */}
              {activeTab === 'analysis' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Left Column: Kentian Totality & Generals */}
                  <div className="lg:col-span-7 space-y-4">
                    {/* Chief Complaints Box */}
                    <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 shadow-2xs">
                      <span className="text-xs font-extrabold text-teal-900 dark:text-teal-400 uppercase block border-b border-slate-200 dark:border-slate-800 pb-1">
                        Kentian Symptom Totality (Boenninghausen Method)
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div>
                          <strong className="text-slate-500 dark:text-slate-400 text-[11px] block">Location:</strong>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{analysisResult.chiefComplaints.location}</span>
                        </div>
                        <div>
                          <strong className="text-slate-500 dark:text-slate-400 text-[11px] block">Sensation:</strong>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{analysisResult.chiefComplaints.sensation}</span>
                        </div>
                        <div>
                          <strong className="text-slate-500 dark:text-slate-400 text-[11px] block">Modalities (&lt; Agg / &gt; Amel):</strong>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{analysisResult.chiefComplaints.modalities}</span>
                        </div>
                        <div>
                          <strong className="text-slate-500 dark:text-slate-400 text-[11px] block">Concomitant:</strong>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{analysisResult.chiefComplaints.concomitant}</span>
                        </div>
                      </div>
                    </div>

                    {/* Physical Generals Breakdown */}
                    <div className="bg-rose-50/50 dark:bg-rose-950/20 p-4 rounded-xl border border-rose-200 dark:border-rose-900/40 space-y-2">
                      <span className="text-xs font-extrabold text-rose-950 dark:text-rose-300 uppercase block border-b border-rose-200 dark:border-rose-900/40 pb-1">
                        Physical Generals (शारीरिक सामान्य लक्षण)
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                        <div>
                          <strong className="text-rose-800 dark:text-rose-400 text-[10px] block">भूख (Appetite):</strong>
                          <span className="text-slate-800 dark:text-slate-200">{analysisResult.physicalGenerals.appetite}</span>
                        </div>
                        <div>
                          <strong className="text-rose-800 dark:text-rose-400 text-[10px] block">प्यास (Thirst):</strong>
                          <span className="text-slate-800 dark:text-slate-200">{analysisResult.physicalGenerals.thirst}</span>
                        </div>
                        <div>
                          <strong className="text-rose-800 dark:text-rose-400 text-[10px] block">पसंद (Craving):</strong>
                          <span className="text-slate-800 dark:text-slate-200">{analysisResult.physicalGenerals.craving}</span>
                        </div>
                        <div>
                          <strong className="text-rose-800 dark:text-rose-400 text-[10px] block">नापसंद (Aversion):</strong>
                          <span className="text-slate-800 dark:text-slate-200">{analysisResult.physicalGenerals.aversion}</span>
                        </div>
                        <div>
                          <strong className="text-rose-800 dark:text-rose-400 text-[10px] block">नींद (Sleep):</strong>
                          <span className="text-slate-800 dark:text-slate-200">{analysisResult.physicalGenerals.sleep}</span>
                        </div>
                        <div>
                          <strong className="text-rose-800 dark:text-rose-400 text-[10px] block">थर्मल (Thermals):</strong>
                          <span className="text-slate-800 dark:text-slate-200 font-semibold">{analysisResult.physicalGenerals.sex}</span>
                        </div>
                      </div>
                    </div>

                    {/* Mind & Emotional Causations */}
                    <div className="bg-amber-50/50 dark:bg-amber-950/20 p-4 rounded-xl border border-amber-200 dark:border-amber-900/40 space-y-2">
                      <span className="text-xs font-extrabold text-amber-950 dark:text-amber-300 uppercase block border-b border-amber-200 dark:border-amber-900/40 pb-1">
                        Mind & Emotional Causation (मानसिक कारण व स्वभाव)
                      </span>
                      <p className="text-xs text-slate-800 dark:text-slate-200">
                        <strong className="text-slate-900 dark:text-slate-100">Trigger / Etiology:</strong> {analysisResult.caseHistory.turningAndTriggeringPoints}
                      </p>
                      <p className="text-xs text-slate-800 dark:text-slate-200">
                        <strong className="text-slate-900 dark:text-slate-100">Dominant Rubrics:</strong> {analysisResult.caseHistory.rubricAndGesture}
                      </p>
                    </div>
                  </div>

                  {/* Right Column: Ranked Remedy Matches */}
                  <div className="lg:col-span-5 space-y-3">
                    <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200 uppercase block">
                      Differential Remedy Totality Ranking
                    </span>

                    {analysisResult.topRemedies.map((remedy, idx) => (
                      <div
                        key={remedy.name}
                        className={`p-4 rounded-xl border transition-all ${
                          idx === 0
                            ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800/60 shadow-xs'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-teal-800 text-white flex items-center justify-center font-bold text-xs">
                              {idx + 1}
                            </span>
                            <span className="font-extrabold text-sm text-slate-900 dark:text-slate-100">{remedy.name}</span>
                            <span className="font-mono text-xs bg-white dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 font-bold text-teal-800 dark:text-teal-400">
                              {remedy.potency}
                            </span>
                          </div>
                          <span
                            className={`text-xs px-2.5 py-0.5 rounded-full font-black ${
                              idx === 0
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {remedy.matchScore}% Match
                          </span>
                        </div>

                        {/* Hindi Rationale */}
                        <div className="bg-white/80 dark:bg-slate-950/70 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1 mt-2">
                          <p className="text-slate-800 dark:text-slate-200">
                            <strong className="text-slate-900 dark:text-slate-100">हिंदी औचित्य:</strong> {remedy.hindiRationale}
                          </p>
                          <p className="text-slate-600 dark:text-slate-400 text-[11px]">
                            <strong className="text-slate-700 dark:text-slate-300">Clinical Rationale:</strong> {remedy.englishRationale}
                          </p>
                        </div>

                        {/* Matched Rubrics Tags */}
                        <div className="flex flex-wrap gap-1 mt-2">
                          {remedy.rubricsMatched.map(r => (
                            <span
                              key={r}
                              className="text-[9px] px-2 py-0.5 rounded bg-teal-100/60 dark:bg-teal-950/60 text-teal-900 dark:text-teal-300 border border-teal-200 dark:border-teal-800 font-medium"
                            >
                              ✓ {r}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tab 2: Extracted Rubrics from 178k Repertory Database */}
              {activeTab === 'rubrics' && (
                <div className="space-y-4">
                  {/* Rubrics Control & Info Bar */}
                  <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Database className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          Extracted Classical Repertory Rubrics ({analysisResult.extractedRubrics?.length || 0})
                        </h4>
                        <span className="bg-teal-50 dark:bg-teal-950/80 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 text-[10px] px-2 py-0.5 rounded font-mono font-semibold">
                          178k Kent/Boericke Database
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Mapped dynamically from patient consultation symptoms to Kent Synthesis, Boger Boenninghausen (BBCR), and Boericke Clinical repertories.
                      </p>
                    </div>

                    <button
                      onClick={handleApplyAllRubricsToRepertoryAndCase}
                      className="px-4 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-2 transition-colors"
                    >
                      <Layers className="w-4 h-4 text-teal-200" />
                      <span>Apply All Rubrics to Repertory & Case</span>
                    </button>
                  </div>

                  {rubricsAppliedToast && (
                    <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-xs px-4 py-2.5 rounded-xl flex items-center gap-2 font-medium animate-in fade-in duration-150">
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>
                        All {analysisResult.extractedRubrics?.length || 0} rubrics successfully transferred to Radar Repertory Desk clipboards and added to Case Paper symptoms!
                      </span>
                    </div>
                  )}

                  {/* Rubrics Grid */}
                  {analysisResult.extractedRubrics && analysisResult.extractedRubrics.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {analysisResult.extractedRubrics.map((rubric, idx) => (
                        <div
                          key={rubric.id || idx}
                          className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-300 dark:hover:border-teal-700/60 transition-all shadow-2xs space-y-2 flex flex-col justify-between"
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[10px] text-slate-400 dark:text-slate-400 font-bold">
                                #{idx + 1}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/80 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                                {rubric.chapter}
                              </span>
                            </div>

                            <h5 className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-snug">
                              {rubric.full_path || rubric.rubric_name}
                            </h5>
                            {rubric.evidence && (
                              <p className="text-[11px] italic text-slate-500 dark:text-slate-400 leading-snug">Said: "{rubric.evidence}"</p>
                            )}
                          </div>

                          <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                              <strong className="text-slate-700 dark:text-slate-300">{rubric.remedy_count}</strong> remedies
                            </span>
                            <span className="text-[10px] text-slate-400 dark:text-slate-400 italic">
                              {rubric.source || 'Kent Synthesis'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-500 dark:text-slate-400">
                      <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
                      <p>No rubrics extracted yet. Record voice or load a sample consultation to extract homeopathic rubrics.</p>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Consultation Summary */}
              {activeTab === 'summary' && (
                <div className="p-5 bg-teal-50/40 dark:bg-teal-950/20 rounded-xl border border-teal-200 dark:border-teal-900/40 space-y-4">
                  <h4 className="text-sm font-bold text-teal-950 dark:text-teal-300">
                    Case Synthesis & Miasmatic Totality
                  </h4>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Apply Fill puts this text and the approved transcript into those two boxes on the case paper. No other field is changed.
                  </p>
                  <div className="bg-white dark:bg-slate-900 p-4 rounded-lg border border-teal-200 dark:border-teal-900/40 text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-line">
                    {(analysisResult.caseSynthesis || '').trim()
                      || 'The AI service was not reachable, so no case synthesis was written. Nothing will be filled.'}
                  </div>
                </div>
              )}

              {/* Tab 4: Full Transcript, every line in order with speaker labels */}
              {activeTab === 'transcript' && (
                <div className="p-4 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Approved transcript ({analysisResult.rawTranscript.length} characters)
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Apply Fill puts it into the case paper's Voice Audio Transcript box
                    </span>
                  </div>
                  {hasArabicScript(analysisResult.rawTranscript) && (
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded px-2.5 py-1.5">
                      {analysisResult.aiStatus === 'ok'
                        ? 'Some words are still in Urdu script: the AI could not convert that part to English letters. Check those lines.'
                        : 'Some words are in Urdu script because the speech was heard as Urdu and the AI was not available to convert it. Record again with the language set to Hindi, or check those lines.'}
                    </p>
                  )}
                  {heardNote && (heardNote.unsure > 0 || heardNote.dropped > 0) && (
                    <p className="text-[11px] text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded px-2.5 py-1.5">
                      {heardNote.unsure > 0 ? `${heardNote.unsure} ${heardNote.unsure === 1 ? 'line is' : 'lines are'} marked (?) because the speech was hard to hear: check ${heardNote.unsure === 1 ? 'it' : 'them'}. ` : ''}
                      {heardNote.dropped > 0 ? `${heardNote.dropped} ${heardNote.dropped === 1 ? 'stretch' : 'stretches'} of silence or repeated noise ${heardNote.dropped === 1 ? 'was' : 'were'} left out.` : ''}
                    </p>
                  )}
                  {analysisResult.speakerLabels !== 'all' && analysisResult.speakerLabels !== 'off' && (
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded px-2.5 py-1.5">
                      {analysisResult.speakerLabels === 'some'
                        ? 'Some lines have no Doctor / Patient label: the AI could not label that part, so it is kept word for word.'
                        : analysisResult.aiStatus === 'no-key'
                          ? 'No Doctor / Patient labels: the AI key is not set on the server, so the words are kept exactly as heard. Ask the clinic owner to switch the AI on.'
                          : analysisResult.aiStatus === 'failed'
                            ? `No Doctor / Patient labels, so the words are kept exactly as heard. Reason: ${explainAiProblems(analysisResult.aiProblems) || 'the AI did not answer in time or its answer was refused.'}`
                            : 'No Doctor / Patient labels: the words are kept exactly as heard.'}
                    </p>
                  )}
                  <div className="bg-white dark:bg-slate-950 p-4 rounded-lg border border-slate-200 dark:border-slate-800 text-xs leading-relaxed text-slate-800 dark:text-slate-200 max-h-96 overflow-y-auto space-y-1.5">
                    {analysisResult.rawTranscript.split('\n').filter(line => line.trim()).map((line, i) => {
                      const m = line.match(/^(Doctor|Patient|Attendant)\s*:\s*(.*)$/i);
                      return m ? (
                        <p key={i}>
                          <span className={`font-semibold ${m[1].toLowerCase() === 'doctor' ? 'text-teal-800 dark:text-teal-300' : 'text-slate-900 dark:text-white'}`}>{m[1]}:</span>{' '}{m[2]}
                        </p>
                      ) : <p key={i}>{line}</p>;
                    })}
                  </div>
                  {approvedRef.current && approvedRef.current.raw !== analysisResult.rawTranscript && (
                    <details className="text-[11px] text-slate-600 dark:text-slate-400">
                      <summary className="cursor-pointer font-medium">Show the raw words as heard, before correction</summary>
                      <pre className="font-sans mt-2 whitespace-pre-wrap break-words bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 max-h-64 overflow-y-auto">{approvedRef.current.raw}</pre>
                    </details>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Empty State when modal just opened */}
          {!analysisResult && !isAnalyzing && !isFinishing && !isRecording && (
            <div className="p-10 text-center bg-slate-50 dark:bg-slate-900/60 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 space-y-3">
              <div className="w-12 h-12 rounded-lg bg-teal-50 dark:bg-teal-950/80 text-teal-800 dark:text-teal-400 mx-auto flex items-center justify-center">
                <Mic className="w-6 h-6" />
              </div>
              <div className="max-w-md mx-auto space-y-1">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Ready for Voice Consultation
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click <strong>Start Voice Recording</strong> to record live patient consultation in English, Hindi, or Marathi.
                </p>
              </div>
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={startRecording}
                  className="px-5 py-2.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center gap-2 transition-colors"
                >
                  <Mic className="w-4 h-4 text-teal-200" />
                  <span>Start Live Recording</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Volume2 className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>Speak naturally in Hindi, Marathi, English or a mix; review the captured text, then save it to this visit</span>
          </div>

          {applyPhase && (
            <span role="status" className={`text-xs font-medium px-3 py-1 rounded-lg border ${applyPhase === 'not-saved'
              ? 'text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800'
              : 'text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/80 border-teal-200 dark:border-teal-800'}`}>
              {applyPhase === 'saving'
                ? `Filling ${TRANSCRIPT_BOX} and ${SYNTHESIS_BOX}, saving to the database...`
                : applyPhase === 'saved'
                  ? `✓ Saved: ${TRANSCRIPT_BOX} is in the database for this visit`
                  : 'Transcript is ready on screen but not saved yet: it will save when the database connection is back.'}
            </span>
          )}

          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 rounded-lg text-xs font-medium cursor-pointer transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
