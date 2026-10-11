import { apiFetch } from '../services/apiClient';
import React, { useState, useEffect, useRef } from 'react';
import { useClinic } from '../context/ClinicContext';
import { 
  analyzeHindiConsultation, 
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
  Zap
} from 'lucide-react';
import { pushEventToGoogleSheet } from '../services/googleSheetsSyncService';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export const AiVoiceCaseTakingModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const { 
    currentVisit, 
    selectedPatient,
    updateCurrentVisit, 
    updateCurrentVisitCaseHistory, 
    updateCurrentVisitGenerals, 
    updateCurrentVisitMind,
    addSymptom
  } = useClinic();

  const [language, setLanguage] = useState<'en-IN' | 'hi-IN' | 'mr-IN'>('en-IN');
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0); // in seconds, up to 3600 (1 hr)
  const [transcript, setTranscript] = useState(() => currentVisit?.caseHistory?.audioTranscript || '');
  const [liveInterimText, setLiveInterimText] = useState('');
  const [analysisResult, setAnalysisResult] = useState<HindiCaseAnalysisResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [activeTab, setActiveTab] = useState<'analysis' | 'rubrics' | 'transcript' | 'summary'>('analysis');
  const [appliedToast, setAppliedToast] = useState(false);
  const [rubricsAppliedToast, setRubricsAppliedToast] = useState(false);
  const [soundDetected, setSoundDetected] = useState(false);

  // Audio Capture Refs for Groq Whisper Large-v3 (Continuous 1-Hour MediaRecorder)
  const accumulatedTranscriptRef = useRef<string>(currentVisit?.caseHistory?.audioTranscript || '');
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const supportedMimeTypeRef = useRef<string>('audio/webm');
  const audioContextRef = useRef<AudioContext | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const timerRef = useRef<any>(null);
  const isRecordingRef = useRef(false);
  const isPausedRef = useRef(false);
  const recordingTimeRef = useRef(0);

  // Helper to release hardware microphone stream and audio context cleanly
  const stopMediaStream = () => {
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

  // Start continuous 1-hour hardware audio capture via MediaRecorder (0% browser CPU)
  const startRecording = async () => {
    try {
      if (!navigator?.mediaDevices?.getUserMedia) {
        alert('Microphone recording is not supported in this browser.');
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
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
      const options = mimeType ? { mimeType } : undefined;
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
            setSoundDetected(avg > 10);
            animationFrameRef.current = requestAnimationFrame(checkVolume);
          };
          animationFrameRef.current = requestAnimationFrame(checkVolume);
        }
      } catch (audioErr) {
        console.warn('[Voice Engine] AudioContext analyser note:', audioErr);
      }

      setIsRecording(true);
      setIsPaused(false);
      isRecordingRef.current = true;
      isPausedRef.current = false;
      setRecordingTime(0);
      recordingTimeRef.current = 0;

      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => {
          const next = prev + 1;
          recordingTimeRef.current = next;
          // 1 Hour Cap (3,600 seconds)
          if (next >= 3600) {
            stopRecordingAndAnalyze();
          }
          return next;
        });
      }, 1000);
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
  };

  const resumeRecording = () => {
    setIsPaused(false);
    isPausedRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'paused') {
      try {
        mediaRecorderRef.current.resume();
      } catch (e) {}
    }
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setRecordingTime(prev => {
        const next = prev + 1;
        recordingTimeRef.current = next;
        if (next >= 3600) {
          stopRecordingAndAnalyze();
        }
        return next;
      });
    }, 1000);
  };

  const stopRecordingAndAnalyze = () => {
    setIsRecording(false);
    setIsPaused(false);
    isRecordingRef.current = false;
    isPausedRef.current = false;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setSoundDetected(false);

    const finishAndAnalyze = () => {
      stopMediaStream();
      mediaRecorderRef.current = null;

      const mimeType = supportedMimeTypeRef.current || 'audio/webm';
      const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });

      if (audioBlob.size === 0) {
        const existing = (transcript || accumulatedTranscriptRef.current || '').trim();
        if (existing) {
          handleAnalyzePayload({ transcript: existing, language });
        } else {
          alert('No audio was captured. Please ensure your microphone is connected and allowed.');
        }
        return;
      }

      const reader = new FileReader();
      reader.readAsDataURL(audioBlob);
      reader.onloadend = () => {
        const base64Audio = reader.result as string;
        handleAnalyzePayload({
          audioBase64: base64Audio,
          mimeType: mimeType.split(';')[0] || 'audio/webm',
          language
        });
      };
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

  // High-Speed Groq Whisper Large-v3 Scribe + Gemini Flash Repertory Engine
  const handleAnalyzePayload = async (payload: { audioBase64?: string; transcript?: string; mimeType?: string; language?: string }) => {
    setIsAnalyzing(true);
    let finalResult: HindiCaseAnalysisResult | null = null;
    let finalTranscript = payload.transcript || '';

    try {
      const resp = await apiFetch('/api/ai-voice-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, patientId: selectedPatient?.id })
      });

      if (resp.ok) {
        const data = await resp.json();
        if (data.success && data.result) {
          finalResult = data.result;
          finalTranscript = data.transcript || data.result.rawTranscript || finalTranscript;
        }
      } else {
        const errText = await resp.text();
        console.warn('Groq/Gemini AI Voice Analyze backend warning:', errText);
      }
    } catch (err) {
      console.warn('Backend AI analysis endpoint unavailable, using local synthesizer fallback', err);
    }

    // Client-side fallback if offline
    if (!finalResult) {
      const fallbackText = finalTranscript || transcript || '';
      finalResult = analyzeHindiConsultation(fallbackText);
      finalTranscript = fallbackText;
    }

    if (!finalResult.reconstructedTranscript) {
      finalResult.reconstructedTranscript = finalTranscript;
    }
    finalResult.rawTranscript = finalTranscript;

    setTranscript(finalTranscript);
    accumulatedTranscriptRef.current = finalTranscript;
    setAnalysisResult(finalResult);
    setIsAnalyzing(false);
    setActiveTab('analysis');

    // Auto-fill Case Paper, Repertory Desk clipboards, and 35-Column Google Sheets Totality
    applyAnalysisToCaseAndSheets(finalResult, finalTranscript);
  };

  // Synchronize extracted totality to Case Paper, Repertory Desk Clipboards, and Google Sheets Single-Row 35-Column Totality
  const applyAnalysisToCaseAndSheets = (result: HindiCaseAnalysisResult, rawOrReconstructedText: string) => {
    if (!result) return;
    if (result.aiModelUsed === 'Transcript retained for doctor review') {
      if (rawOrReconstructedText.trim()) updateCurrentVisitCaseHistory({ audioTranscript: rawOrReconstructedText });
      return;
    }
    const rubrics = result.extractedRubrics || [];

    // 1. Sync into Radar Repertory Desk Clipboards (localStorage + Event)
    if (rubrics.length > 0) {
      let currentMeta: Record<string | number, any> = {};
      try {
        const saved = localStorage.getItem('homoeo_selected_rubrics');
        if (saved) currentMeta = JSON.parse(saved);
      } catch (e) {}

      rubrics.forEach(rubric => {
        const ch = (rubric.chapter || '').toLowerCase();
        let clipboardId = 2; // Generals default
        if (ch.includes('mind')) clipboardId = 1; // Mentals
        else if (ch.includes('general')) clipboardId = 2; // Generals
        else if (ch.includes('cause') || ch.includes('ailment')) clipboardId = 4; // Causation
        else clipboardId = 3; // Particulars

        currentMeta[rubric.id] = {
          clipboardId,
          weight: 1,
          isEliminative: false,
        };
      });

      try {
        localStorage.setItem('homoeo_selected_rubrics', JSON.stringify(currentMeta));
        window.dispatchEvent(new Event('homoeo_rubrics_updated'));
      } catch (e) {}

      // Add top rubrics as symptoms in Case Paper
      rubrics.slice(0, 8).forEach(rubric => {
        addSymptom({
          location: rubric.chapter || 'Constitutional',
          sensation: rubric.rubric_name || rubric.full_path,
          modalities: result.chiefComplaints?.modalities || 'Worse exertion/stress; better rest',
          concomitant: result.chiefComplaints?.concomitant || '',
          rubricName: rubric.full_path || rubric.rubric_name,
          symptom: rubric.rubric_name || rubric.full_path,
        });
      });
    }

    // 2. Update Chief Complaints & History
    const fullTranscriptText = rawOrReconstructedText || result.reconstructedTranscript || result.rawTranscript || '';
    updateCurrentVisitCaseHistory({
      chiefComplaints: result.chiefComplaints 
        ? `• [${result.chiefComplaints.location}]: ${result.chiefComplaints.sensation}\n  (घट-बढ़ / Modalities: ${result.chiefComplaints.modalities})\n  (सह-लक्षण / Concomitants: ${result.chiefComplaints.concomitant})`
        : '',
      associatedComplaints: result.englishSummary,
      ongoingMedicine: result.caseHistory?.ongoingMedicine,
      familyHistory: result.caseHistory?.familyHistory,
      sexualAndSurgicalHistory: result.caseHistory?.sexualAndSurgicalHistory,
      diseaseHistoryAndPattern: result.caseHistory?.diseaseHistoryAndPattern,
      turningAndTriggeringPoints: result.caseHistory?.turningAndTriggeringPoints,
      investigationDietAdvised: result.caseHistory?.investigationDietAdvised,
      medicinePrescribedNotes: result.caseHistory?.medicinePrescribedNotes,
      rubricAndGesture: result.caseHistory?.rubricAndGesture,
      remediesAndReviewCase: result.caseHistory?.remediesAndReviewCase,
      summaryOfTheCase: result.caseHistory?.summaryOfTheCase,
      feesSpecialInstructionSos: result.caseHistory?.feesSpecialInstructionSos,
      audioTranscript: fullTranscriptText.slice(0, 5000),
    });

    // 3. Update Physical Generals
    if (result.physicalGenerals) {
      updateCurrentVisitGenerals(result.physicalGenerals);
    }

    // 4. Update Mind Languages
    if (result.mindLanguages) {
      updateCurrentVisitMind(result.mindLanguages);
    }

    // 6. Push 35-Column Google Sheets Single-Row Totality Sync
    const patientAddress = selectedPatient 
      ? [selectedPatient.houseNo, selectedPatient.streetBuilding, selectedPatient.villageArea, selectedPatient.city, selectedPatient.state].filter(Boolean).join(', ') || selectedPatient.address || '-' 
      : '-';

    const resolvedPrn = selectedPatient?.prn || currentVisit?.prn || '';
    const resolvedName = selectedPatient 
      ? [selectedPatient.title, selectedPatient.firstName, selectedPatient.middleName, selectedPatient.surname].filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ')
      : (currentVisit?.prn || 'Patient');
    const visitNum = currentVisit?.visitNo || 1;
    const isNew = visitNum <= 1;
    const visitTypeStr = isNew ? 'New Client' : `Follow-up (Visit #${visitNum})`;

    pushEventToGoogleSheet('transcript', {
      dateTime: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      visitType: visitTypeStr,
      isNewClient: isNew,
      visitNo: visitNum,
      opdNo: currentVisit?.opdNo || '',
      prn: resolvedPrn,
      patientName: resolvedName,
      fullName: resolvedName,
      age: selectedPatient?.age || '-',
      gender: selectedPatient?.gender || '-',
      phone: selectedPatient?.phone || '-',
      city: selectedPatient?.city || '-',
      address: patientAddress,
      bloodGroup: selectedPatient?.bloodGroup || '-',
      occupation: selectedPatient?.occupation || '-',
      maritalStatus: selectedPatient?.maritalStatus || '-',
      refBy: selectedPatient?.refByDoctor || 'SELF',
      chiefComplaints: result.chiefComplaints 
        ? [result.chiefComplaints.location, result.chiefComplaints.sensation, result.chiefComplaints.modalities].filter(Boolean).join('; ') || result.englishSummary || '-'
        : (result.englishSummary || '-'),
      associatedComplaints: result.chiefComplaints?.concomitant || (result.caseHistory as any)?.associatedComplaints || '-',
      familyHistory: result.caseHistory?.familyHistory || '-',
      diseaseHistoryAndPattern: result.caseHistory?.diseaseHistoryAndPattern || '-',
      ongoingMedicine: result.caseHistory?.ongoingMedicine || '-',
      sexualAndSurgicalHistory: result.caseHistory?.sexualAndSurgicalHistory || '-',
      turningAndTriggeringPoints: result.caseHistory?.turningAndTriggeringPoints || '-',
      physicalGenerals: result.physicalGenerals || currentVisit?.physicalGenerals,
      mindLanguages: result.mindLanguages || currentVisit?.mindLanguages,
      topRemedies: (result.topRemedies || []).map(r => `${r.name} (${r.potency})`).join(', '),
      dosageInstructions: result.topRemedies?.[0] ? `${result.topRemedies[0].name} ${result.topRemedies[0].potency}: 4 globules in morning on empty stomach` : '-',
      vitals: currentVisit?.vitals,
      investigationDietAdvised: result.caseHistory?.investigationDietAdvised || '-',
      duration: formatTime(recordingTimeRef.current || recordingTime),
      transcript: fullTranscriptText.slice(0, 5000),
      summary: result.englishSummary || ''
    });

    setAppliedToast(true);
    setTimeout(() => setAppliedToast(false), 3000);
  };

  // Manual trigger button to apply rubrics to Repertory Desk
  const handleApplyAllRubricsToRepertoryAndCase = () => {
    if (!analysisResult) return;
    const rubrics = analysisResult.extractedRubrics || [];
    if (rubrics.length === 0) return;

    let currentMeta: Record<string | number, any> = {};
    try {
      const saved = localStorage.getItem('homoeo_selected_rubrics');
      if (saved) currentMeta = JSON.parse(saved);
    } catch (e) {}

    rubrics.forEach(rubric => {
      const ch = (rubric.chapter || '').toLowerCase();
      let clipboardId = 2;
      if (ch.includes('mind')) clipboardId = 1;
      else if (ch.includes('general')) clipboardId = 2;
      else if (ch.includes('cause') || ch.includes('ailment')) clipboardId = 4;
      else clipboardId = 3;

      currentMeta[rubric.id] = {
        clipboardId,
        weight: 1,
        isEliminative: false,
      };
    });

    try {
      localStorage.setItem('homoeo_selected_rubrics', JSON.stringify(currentMeta));
      window.dispatchEvent(new Event('homoeo_rubrics_updated'));
    } catch (e) {}

    rubrics.slice(0, 8).forEach(rubric => {
      addSymptom({
        location: rubric.chapter || 'Constitutional',
        sensation: rubric.rubric_name || rubric.full_path,
        modalities: analysisResult.chiefComplaints.modalities || 'Worse exertion/stress; better rest',
        concomitant: analysisResult.chiefComplaints.concomitant || '',
        rubricName: rubric.full_path || rubric.rubric_name,
        symptom: rubric.rubric_name || rubric.full_path,
      });
    });

    setRubricsAppliedToast(true);
    setTimeout(() => setRubricsAppliedToast(false), 3000);
  };

  // Manual trigger button to auto-fill Case Paper & sync to sheets
  const handleAutoFillCasePaper = () => {
    if (!analysisResult || !currentVisit) return;
    applyAnalysisToCaseAndSheets(
      analysisResult,
      analysisResult.reconstructedTranscript || transcript || analysisResult.rawTranscript || ''
    );
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto animate-modal-backdrop">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden animate-modal-dialog">
        {/* Header Ribbon */}
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between border-b border-slate-800">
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
                Groq Whisper Large-v3 Scribe, 1-hour consultations & Kentian repertory synthesis
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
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
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-2 transition-colors"
                >
                  <Mic className="w-4 h-4 text-teal-200" />
                  <span>Start Voice Recording</span>
                </button>
                {Boolean(transcript || accumulatedTranscriptRef.current) && (
                  <button
                    type="button"
                    onClick={() => {
                      accumulatedTranscriptRef.current = '';
                      setTranscript('');
                      setAnalysisResult(null);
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
              <div className="flex items-center gap-2">
                {!isPaused ? (
                  <button
                    type="button"
                    onClick={pauseRecording}
                    className="px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium cursor-pointer flex items-center gap-1.5 transition-colors"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>Pause</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={resumeRecording}
                    className="px-3.5 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Resume</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={stopRecordingAndAnalyze}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-2 transition-colors border border-slate-800"
                >
                  <Sparkles className="w-4 h-4 text-teal-300" />
                  <span>Stop & Analyze</span>
                </button>
              </div>
            )}

            {/* Timer */}
            <div className="flex items-center gap-2.5 bg-white dark:bg-slate-900 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs">
              <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
              <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                {formatTime(recordingTime)} / 01:00:00 (1 Hr Max)
              </span>
              {isRecording && !isPaused && (
                <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse"></span>
              )}
            </div>

            {/* Technology Badge */}
            <div className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 shadow-2xs">
              <Zap className="w-3.5 h-3.5 text-amber-500" />
              <span>⚡ Powered by Groq Whisper Large-v3 & Gemini Flash</span>
            </div>
          </div>

          {/* Language Selector & Enhanced Microphone Status */}
          <div className="flex items-center gap-2.5">
            {isRecording && !isPaused && (
              <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
                <Volume2 className={`w-3.5 h-3.5 transition-colors ${soundDetected ? 'text-teal-600 animate-pulse' : 'text-slate-400'}`} />
                <div className="w-16 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-teal-500 rounded-full transition-all duration-150"
                    style={{ width: soundDetected ? '85%' : '20%' }}
                  />
                </div>
                <span className="text-[10px] font-mono text-slate-500">{soundDetected ? 'Speaking' : 'Listening'}</span>
              </div>
            )}

            <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
              <Languages className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <select
                value={language}
                onChange={e => setLanguage(e.target.value as any)}
                className="bg-transparent font-medium text-slate-800 dark:text-slate-200 outline-hidden cursor-pointer"
              >
                <option value="en-IN" className="bg-white dark:bg-slate-900">English (India / Hinglish)</option>
                <option value="hi-IN" className="bg-white dark:bg-slate-900">हिंदी (Hindi Speech to English Script)</option>
                <option value="mr-IN" className="bg-white dark:bg-slate-900">मराठी (Marathi Speech to English Script)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Main Content Area */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6 bg-slate-50/50 dark:bg-slate-950">
          {/* Clean Recording State UI */}
          {isRecording && (
            <div className="p-6 bg-slate-900 text-white rounded-2xl border border-teal-800/60 shadow-lg space-y-5 animate-in fade-in duration-200">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <span className="relative flex h-3.5 w-3.5">
                    <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${isPaused ? 'bg-amber-400' : 'bg-emerald-400'} opacity-75`}></span>
                    <span className={`relative inline-flex rounded-full h-3.5 w-3.5 ${isPaused ? 'bg-amber-500' : 'bg-emerald-500'}`}></span>
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold tracking-wide text-white">
                        🟢 Clinical HD Audio Active — Speaking freely...
                      </h3>
                      {isPaused && (
                        <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          Paused
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Continuous hardware audio buffer active. Speak naturally in Hindi, Marathi, or English.
                    </p>
                  </div>
                </div>

                {/* Technology Badge */}
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-950/80 border border-teal-700/50 text-teal-300 text-xs font-semibold shadow-xs">
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  <span>⚡ Powered by Groq Whisper Large-v3 & Gemini Flash</span>
                </div>
              </div>

              {/* Pulsing Audio Waveform Animation & Sound Meter */}
              <div className="bg-slate-950/80 p-5 rounded-xl border border-slate-800 flex flex-col items-center justify-center space-y-4">
                <div className="flex items-center justify-center gap-1.5 h-12">
                  {[18, 30, 46, 32, 22, 38, 50, 26, 20, 42, 48, 24, 36, 50, 28, 20, 40, 44, 22, 32, 48, 26, 18, 22].map((height, i) => {
                    const activeHeight = soundDetected && !isPaused ? `${height}px` : '6px';
                    return (
                      <div
                        key={i}
                        className={`w-1.5 rounded-full transition-all duration-150 ${
                          isPaused 
                            ? 'bg-amber-500/40' 
                            : (soundDetected ? 'bg-gradient-to-t from-teal-500 to-emerald-400' : 'bg-slate-700')
                        }`}
                        style={{ height: activeHeight }}
                      />
                    );
                  })}
                </div>

                <div className="flex items-center gap-4 text-xs">
                  <div className="flex items-center gap-1.5 font-mono text-slate-300">
                    <Clock className="w-4 h-4 text-teal-400" />
                    <span className="font-bold text-sm tracking-wider text-teal-200">
                      {formatTime(recordingTime)}
                    </span>
                    <span className="text-slate-500">/ 01:00:00 (1 Hr Max)</span>
                  </div>
                  <span className="text-slate-600">•</span>
                  <span className="text-slate-400 text-xs">
                    {soundDetected && !isPaused ? 'Voice detected (Streaming HD audio)' : (isPaused ? 'Consultation paused' : 'Listening for doctor & patient voice...')}
                  </span>
                </div>
              </div>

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
                  <span>Stop & Analyze Consultation</span>
                </button>
              </div>
            </div>
          )}

          {/* Analysis Processing Indicator */}
          {isAnalyzing && (
            <div className="p-10 text-center bg-teal-50/50 dark:bg-slate-900 rounded-2xl border border-teal-200 dark:border-teal-800/60 space-y-4 shadow-sm animate-in fade-in duration-200">
              <div className="relative inline-flex items-center justify-center">
                <div className="w-16 h-16 rounded-full bg-teal-100 dark:bg-teal-950/80 flex items-center justify-center">
                  <Sparkles className="w-8 h-8 text-teal-600 dark:text-teal-400 animate-spin" />
                </div>
                <Zap className="w-5 h-5 text-amber-500 absolute -bottom-1 -right-1" />
              </div>
              <div className="space-y-1.5 max-w-lg mx-auto">
                <h3 className="text-base font-extrabold text-teal-950 dark:text-teal-200">
                  Groq Whisper transcribing consultation audio... Matching 178,000 Kent rubrics with Gemini Flash...
                </h3>
                <p className="text-xs text-teal-700 dark:text-teal-400">
                  Transcribing the consultation and preparing analysis for doctor review.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 text-[11px] font-mono text-slate-500">
                <span className="w-2 h-2 rounded-full bg-teal-500 animate-pulse"></span>
                <span>Processing audio buffer & 178k Kent/Boericke database...</span>
              </div>
            </div>
          )}

          {/* Analysis View Tabs */}
          {analysisResult && !isAnalyzing && (
            <div className="space-y-4">
              {analysisResult.aiModelUsed === 'Transcript retained for doctor review' && <p role="status" className="text-sm text-amber-900 dark:text-amber-200">AI analysis was unavailable or permission was not recorded. The available transcript is retained for doctor review; existing clinical notes and prescriptions are unchanged.</p>}
              {analysisResult.aiModelUsed && (
                <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl px-4 py-2 flex flex-wrap items-center justify-between text-xs text-emerald-950 dark:text-emerald-200 gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-bold">Source: {analysisResult.aiModelUsed}</span>
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400 hidden sm:inline">• 178,000 Kent & Boericke Rubric Database Integrated</span>
                  </div>
                  <span className="text-[10px] font-mono bg-emerald-100 dark:bg-emerald-900/60 px-2 py-0.5 rounded text-emerald-800 dark:text-emerald-300 font-medium">
                    1-Hour Full Consultation Ready
                  </span>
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
                    Consultation Summary (English Script)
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
                    onClick={handleAutoFillCasePaper}
                    className="px-3.5 py-1.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-1.5 transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Auto-Fill Case Paper</span>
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
                              <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500 font-bold">
                                #{idx + 1}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/80 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                                {rubric.chapter}
                              </span>
                            </div>

                            <h5 className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-snug">
                              {rubric.full_path || rubric.rubric_name}
                            </h5>
                          </div>

                          <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                              <strong className="text-slate-700 dark:text-slate-300">{rubric.remedy_count}</strong> remedies
                            </span>
                            <span className="text-[10px] text-slate-400 dark:text-slate-500 italic">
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
                    Clinical Consultation Summary (English Script)
                  </h4>
                  <div className="bg-white dark:bg-slate-900 p-4 rounded-lg border border-teal-200 dark:border-teal-900/40 text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-line">
                    {analysisResult.hindiSummary}
                  </div>
                </div>
              )}

              {/* Tab 4: Raw & Polished Transcript */}
              {activeTab === 'transcript' && (
                <div className="p-4 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4">
                  {analysisResult.reconstructedTranscript && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-teal-800 dark:text-teal-300 flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Gemini Polished Clinical Dialogue (Speech Reconstructed)</span>
                        </span>
                        <span className="text-[10px] font-mono bg-teal-100 dark:bg-teal-950/80 px-2 py-0.5 rounded text-teal-800 dark:text-teal-300">
                          Phonetically Corrected
                        </span>
                      </div>
                      <div className="bg-white dark:bg-slate-950 p-4 rounded-lg border border-teal-200 dark:border-teal-800/60 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-line max-h-60 overflow-y-auto">
                        {analysisResult.reconstructedTranscript}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        Raw Spoken Audio Transcript ({analysisResult.rawTranscript.length} characters)
                      </span>
                      {containsDevanagari(analysisResult.rawTranscript) && (
                        <button
                          type="button"
                          onClick={() => {
                            const transliterated = devanagariToEnglishAlphabet(analysisResult.rawTranscript);
                            setAnalysisResult({ ...analysisResult, rawTranscript: transliterated });
                            setTranscript(transliterated);
                            accumulatedTranscriptRef.current = transliterated;
                          }}
                          className="px-2.5 py-1 bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900 border border-teal-300 dark:border-teal-800 text-teal-800 dark:text-teal-300 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Languages className="w-3.5 h-3.5" />
                          <span>Transliterate to English Alphabet</span>
                        </button>
                      )}
                    </div>
                    <div className="bg-white dark:bg-slate-950 p-4 rounded-lg border border-slate-200 dark:border-slate-800 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-line max-h-60 overflow-y-auto">
                      {analysisResult.rawTranscript}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Empty State when modal just opened */}
          {!analysisResult && !isAnalyzing && !isRecording && (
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
            <span>Voice intake supports Hindi, Marathi & Indian English accents</span>
          </div>

          {appliedToast && (
            <span className="text-xs font-medium text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/80 border border-teal-200 dark:border-teal-800 px-3 py-1 rounded-lg">
              ✓ Successfully applied to Case Paper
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
