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
  Languages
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
    addPrescription,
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

  // Speech Recognition & Timer Refs for Continuous 1-Hour Recording
  const recognitionRef = useRef<any>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const timerRef = useRef<any>(null);
  const isRecordingRef = useRef(false);
  const isPausedRef = useRef(false);
  const recordingTimeRef = useRef(0);
  const speechStateRef = useRef<'idle' | 'starting' | 'active' | 'stopping'>('idle');
  const isSpeechActiveRef = useRef(false);
  const restartTimerRef = useRef<any>(null);
  const watchdogIntervalRef = useRef<any>(null);
  const soundTimeoutRef = useRef<any>(null);

  // Helper to release hardware microphone stream and audio context cleanly
  const stopMediaStream = () => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (audioContextRef.current) {
      try {
        audioContextRef.current.close();
      } catch (e) {}
      audioContextRef.current = null;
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

  // Safe Start Helper to prevent InvalidStateError
  const safeStartRecognition = () => {
    if (!isRecordingRef.current || isPausedRef.current) return;
    if (speechStateRef.current === 'active' || speechStateRef.current === 'starting') return;

    try {
      let rec = recognitionRef.current;
      if (!rec) {
        rec = initSpeechRecognition();
      }
      if (rec) {
        speechStateRef.current = 'starting';
        rec.start();
      }
    } catch (err: any) {
      speechStateRef.current = 'idle';
      console.warn('[Voice Recognition] Start retry...', err?.message);
      try {
        const fresh = initSpeechRecognition();
        if (fresh && isRecordingRef.current && !isPausedRef.current) {
          speechStateRef.current = 'starting';
          fresh.start();
        }
      } catch (e) {
        speechStateRef.current = 'idle';
      }
    }
  };

  // Safe Speech Recognition Factory & Continuous Watchdog Setup
  const initSpeechRecognition = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return null;

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onstart = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onspeechstart = null;
        recognitionRef.current.onspeechend = null;
        recognitionRef.current.stop();
      } catch (e) {}
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = language;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      speechStateRef.current = 'active';
    };

    recognition.onspeechstart = () => {
      setSoundDetected(true);
    };

    recognition.onspeechend = () => {
      setTimeout(() => {
        if (!isSpeechActiveRef.current) {
          setSoundDetected(false);
        }
      }, 800);
    };

    recognition.onresult = (event: any) => {
      isSpeechActiveRef.current = true;
      setSoundDetected(true);
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalChunk += event.results[i][0].transcript + ' ';
        } else {
          interim += event.results[i][0].transcript;
        }
      }
      if (finalChunk) {
        setTranscript(prev => {
          const trimmed = finalChunk.trim();
          if (!prev) return trimmed;
          return prev.endsWith(' ') ? prev + trimmed : prev + ' ' + trimmed;
        });
      }
      setLiveInterimText(interim);

      clearTimeout(soundTimeoutRef.current);
      soundTimeoutRef.current = setTimeout(() => {
        isSpeechActiveRef.current = false;
        setSoundDetected(false);
      }, 1000);
    };

    recognition.onend = () => {
      speechStateRef.current = 'idle';
      setSoundDetected(false);
      // Smoothly auto-restart if user has not paused or stopped recording
      if (isRecordingRef.current && !isPausedRef.current && recordingTimeRef.current < 3600) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = setTimeout(() => {
          if (isRecordingRef.current && !isPausedRef.current) {
            safeStartRecognition();
          }
        }, 80);
      }
    };

    recognition.onerror = (event: any) => {
      console.warn('[Voice Recognition Status]:', event.error);
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        // If hardware media stream is actively streaming, this is a transient race condition in Chrome/macOS
        if (mediaStreamRef.current && mediaStreamRef.current.active && isRecordingRef.current) {
          console.warn('[Voice Recognition] Transient speech engine not-allowed while stream is active. Retrying...');
          speechStateRef.current = 'idle';
          setTimeout(() => {
            if (isRecordingRef.current && !isPausedRef.current) {
              safeStartRecognition();
            }
          }, 300);
          return;
        }

        console.error('Microphone permission blocked');
        isRecordingRef.current = false;
        setIsRecording(false);
        speechStateRef.current = 'idle';
        stopMediaStream();
        alert('Microphone access was denied. Please allow microphone permissions in your browser to record consultations.');
        return;
      }
      // For temporary timeouts like 'no-speech', 'audio-capture', 'network',
      // onend will fire and restart safely without throwing InvalidStateError.
    };

    recognitionRef.current = recognition;
    return recognition;
  };

  useEffect(() => {
    initSpeechRecognition();

    return () => {
      clearTimeout(restartTimerRef.current);
      clearTimeout(soundTimeoutRef.current);
      if (watchdogIntervalRef.current) clearInterval(watchdogIntervalRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch (e) {}
      }
      stopMediaStream();
    };
  }, [language]);

  // Clean up all streams and timers when modal is closed
  useEffect(() => {
    if (!isOpen) {
      isRecordingRef.current = false;
      setIsRecording(false);
      isPausedRef.current = false;
      setIsPaused(false);
      speechStateRef.current = 'idle';
      clearTimeout(restartTimerRef.current);
      clearTimeout(soundTimeoutRef.current);
      if (watchdogIntervalRef.current) clearInterval(watchdogIntervalRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch (e) {}
      }
      stopMediaStream();
    }
  }, [isOpen]);

  // Handle Recording start / stop (Continuous up to 1 Hour with robust auto-restart)
  const startRecording = async () => {
    try {
      // 1. Explicitly acquire active hardware microphone stream first to prevent false "not-allowed" errors on Chrome/Mac
      if (navigator?.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true
            }
          });
          mediaStreamRef.current = stream;

          // Attach stream to AudioContext for live sound & volume detection
          try {
            const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
            if (AudioCtx) {
              const audioCtx = new AudioCtx();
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
                setSoundDetected(avg > 12);
                animationFrameRef.current = requestAnimationFrame(checkVolume);
              };
              animationFrameRef.current = requestAnimationFrame(checkVolume);
            }
          } catch (audioErr) {
            console.warn('[Voice Engine] AudioContext analyser init warning:', audioErr);
          }
        } catch (micErr: any) {
          console.error('[Voice Engine] Microphone hardware access denied/failed:', micErr);
          if (micErr?.name === 'NotAllowedError' || micErr?.name === 'PermissionDeniedError') {
            alert('Microphone access was denied. Please allow microphone permissions in your browser or system settings to record consultations.');
            return;
          }
        }
      }

      setIsRecording(true);
      setIsPaused(false);
      isRecordingRef.current = true;
      isPausedRef.current = false;
      setLiveInterimText('');

      safeStartRecognition();

      // Continuous Watchdog: checks every 2.5 seconds to restart if engine became idle
      if (watchdogIntervalRef.current) clearInterval(watchdogIntervalRef.current);
      watchdogIntervalRef.current = setInterval(() => {
        if (isRecordingRef.current && !isPausedRef.current) {
          if (speechStateRef.current === 'idle') {
            safeStartRecognition();
          }
        }
      }, 2500);

      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => {
          const next = prev + 1;
          recordingTimeRef.current = next;
          // 1 Hour Cap (3600 seconds)
          if (next >= 3600) {
            stopRecordingAndAnalyze();
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      console.error('Failed to start recording', err);
    }
  };

  const pauseRecording = () => {
    setIsPaused(true);
    isPausedRef.current = true;
    speechStateRef.current = 'stopping';
    clearTimeout(restartTimerRef.current);
    clearTimeout(soundTimeoutRef.current);
    if (watchdogIntervalRef.current) clearInterval(watchdogIntervalRef.current);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {}
    }
    speechStateRef.current = 'idle';
    setSoundDetected(false);
    if (timerRef.current) clearInterval(timerRef.current);
  };

  const resumeRecording = async () => {
    setIsPaused(false);
    isPausedRef.current = false;

    // Ensure hardware microphone stream is active before restarting recognition
    if (!mediaStreamRef.current || !mediaStreamRef.current.active) {
      if (navigator?.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true
            }
          });
          mediaStreamRef.current = stream;
        } catch (e) {
          console.warn('[Voice Engine] Resume stream re-acquisition warning:', e);
        }
      }
    }

    safeStartRecognition();

    if (watchdogIntervalRef.current) clearInterval(watchdogIntervalRef.current);
    watchdogIntervalRef.current = setInterval(() => {
      if (isRecordingRef.current && !isPausedRef.current) {
        if (speechStateRef.current === 'idle') {
          safeStartRecognition();
        }
      }
    }, 2500);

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
    speechStateRef.current = 'stopping';
    clearTimeout(restartTimerRef.current);
    clearTimeout(soundTimeoutRef.current);
    if (watchdogIntervalRef.current) clearInterval(watchdogIntervalRef.current);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {}
    }
    speechStateRef.current = 'idle';
    setSoundDetected(false);
    if (timerRef.current) clearInterval(timerRef.current);
    stopMediaStream();

    const clean = transcript.trim();
    if (clean) {
      handleSynthesize(clean);
    }
  };

  // Real Dynamic AI Voice Consultation Synthesizer (Kent / Boericke 178,000 Rubrics DB)
  const handleSynthesize = async (textToAnalyze: string) => {
    setIsAnalyzing(true);
    let finalResult: HindiCaseAnalysisResult | null = null;

    try {
      const resp = await fetch('/api/ai-voice-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: textToAnalyze, language })
      });

      if (resp.ok) {
        const data = await resp.json();
        if (data.success && data.result) {
          finalResult = data.result;
        }
      }
    } catch (err) {
      console.warn('Backend AI dynamic analysis endpoint unavailable, using local synthesizer fallback', err);
    }

    // Client-side fallback if offline
    if (!finalResult) {
      finalResult = analyzeHindiConsultation(textToAnalyze);
    }

    // Always preserve the authentic recorded Hinglish transcript (no English translation)
    finalResult.rawTranscript = textToAnalyze;

    setAnalysisResult(finalResult);
    setIsAnalyzing(false);
    setActiveTab('analysis');

    // Auto-save transcript immediately to case history & auto-sync to Google Sheets Column AF
    updateCurrentVisitCaseHistory({
      audioTranscript: textToAnalyze
    });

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
      chiefComplaints: (finalResult.chiefComplaints ? [finalResult.chiefComplaints.location, finalResult.chiefComplaints.sensation, finalResult.chiefComplaints.modalities].filter(Boolean).join('; ') : '') || finalResult.englishSummary || '-',
      associatedComplaints: finalResult.chiefComplaints?.concomitant || '-',
      physicalGenerals: finalResult.physicalGenerals || currentVisit?.physicalGenerals,
      mindLanguages: finalResult.mindLanguages || currentVisit?.mindLanguages,
      prescriptions: (finalResult.topRemedies || []).map((r: any) => `${r.name} (${r.potency})`).join(', '),
      summaryOfTheCase: finalResult.englishSummary || '',
      audioTranscript: textToAnalyze,
      transcript: textToAnalyze,
      feesCharged: currentVisit?.feesCharged || 500
    });
  };

  // Apply all extracted rubrics to Radar Repertory Desk and Case Paper
  const handleApplyAllRubricsToRepertoryAndCase = () => {
    if (!analysisResult) return;
    const rubrics = analysisResult.extractedRubrics || [];
    if (rubrics.length === 0) return;

    // 1. Sync into Radar Repertory Desk Clipboards (localStorage + Event)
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

    // 2. Add top rubrics as symptoms in Case Paper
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

  const handleAutoFillCasePaper = () => {
    if (!analysisResult || !currentVisit) return;

    // Apply all rubrics to Repertory Desk & Case Paper
    handleApplyAllRubricsToRepertoryAndCase();

    // 1. Update Chief Complaints & History
    updateCurrentVisitCaseHistory({
      chiefComplaints: `• [${analysisResult.chiefComplaints.location}]: ${analysisResult.chiefComplaints.sensation}\n  (घट-बढ़ / Modalities: ${analysisResult.chiefComplaints.modalities})\n  (सह-लक्षण / Concomitants: ${analysisResult.chiefComplaints.concomitant})`,
      associatedComplaints: analysisResult.englishSummary,
      ongoingMedicine: analysisResult.caseHistory.ongoingMedicine,
      familyHistory: analysisResult.caseHistory.familyHistory,
      sexualAndSurgicalHistory: analysisResult.caseHistory.sexualAndSurgicalHistory,
      diseaseHistoryAndPattern: analysisResult.caseHistory.diseaseHistoryAndPattern,
      turningAndTriggeringPoints: analysisResult.caseHistory.turningAndTriggeringPoints,
      investigationDietAdvised: analysisResult.caseHistory.investigationDietAdvised,
      medicinePrescribedNotes: analysisResult.caseHistory.medicinePrescribedNotes,
      rubricAndGesture: analysisResult.caseHistory.rubricAndGesture,
      remediesAndReviewCase: analysisResult.caseHistory.remediesAndReviewCase,
      summaryOfTheCase: analysisResult.caseHistory.summaryOfTheCase,
      feesSpecialInstructionSos: analysisResult.caseHistory.feesSpecialInstructionSos,
      audioTranscript: (transcript || analysisResult.rawTranscript || '').slice(0, 5000),
    });

    // 2. Update Physical Generals
    updateCurrentVisitGenerals(analysisResult.physicalGenerals);

    // 3. Update Mind Languages
    updateCurrentVisitMind(analysisResult.mindLanguages);

    // 4. Preload Top Prescribed Remedy
    if (analysisResult.topRemedies.length > 0) {
      const best = analysisResult.topRemedies[0];
      addPrescription({
        medicineName: best.name,
        potency: best.potency,
        prescription: '4 globules in morning on empty stomach',
        tips: 'Take dry on tongue, avoid raw onions/garlic 20m before & after',
        days: 14,
        yesGenericName: best.name,
      });
    }

    // Auto-sync audio transcript and clinical extraction to Google Sheets CRM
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
      chiefComplaints: analysisResult.chiefComplaints 
        ? [analysisResult.chiefComplaints.location, analysisResult.chiefComplaints.sensation, analysisResult.chiefComplaints.modalities].filter(Boolean).join('; ') || analysisResult.englishSummary || '-'
        : (analysisResult.englishSummary || '-'),
      associatedComplaints: analysisResult.chiefComplaints?.concomitant || (analysisResult.caseHistory as any)?.associatedComplaints || '-',
      familyHistory: analysisResult.caseHistory?.familyHistory || '-',
      diseaseHistoryAndPattern: analysisResult.caseHistory?.diseaseHistoryAndPattern || '-',
      ongoingMedicine: analysisResult.caseHistory?.ongoingMedicine || '-',
      sexualAndSurgicalHistory: analysisResult.caseHistory?.sexualAndSurgicalHistory || '-',
      turningAndTriggeringPoints: analysisResult.caseHistory?.turningAndTriggeringPoints || '-',
      physicalGenerals: analysisResult.physicalGenerals || currentVisit?.physicalGenerals,
      mindLanguages: analysisResult.mindLanguages || currentVisit?.mindLanguages,
      topRemedies: analysisResult.topRemedies.map(r => `${r.name} (${r.potency})`).join(', '),
      dosageInstructions: analysisResult.topRemedies[0] ? `${analysisResult.topRemedies[0].name} ${analysisResult.topRemedies[0].potency}: 4 globules in morning on empty stomach` : '-',
      vitals: currentVisit?.vitals,
      investigationDietAdvised: analysisResult.caseHistory?.investigationDietAdvised || '-',
      duration: formatTime(recordingTime),
      transcript: (transcript || analysisResult.rawTranscript || '').slice(0, 5000),
      summary: analysisResult.englishSummary || ''
    });

    setAppliedToast(true);
    setTimeout(() => {
      setAppliedToast(false);
      onClose();
    }, 1200);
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
                Speech-to-text recording, 1-hour consultations & Kentian repertory synthesis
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
              <button
                type="button"
                onClick={startRecording}
                className="px-4 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-2 transition-colors"
              >
                <Mic className="w-4 h-4 text-teal-200" />
                <span>Start Voice Recording</span>
              </button>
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
          {/* Live Recording Stream Indicator */}
          {isRecording && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 rounded-xl border border-rose-200 dark:border-rose-900/50 text-xs text-rose-900 dark:text-rose-200 space-y-1">
              <div className="flex items-center justify-between font-bold">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping"></span>
                  Listening ({language})... Speak clearly into microphone
                </span>
                <span className="text-[10px] text-rose-600 dark:text-rose-400">Continuous 1-Hour Clinical Voice Buffer (Max 3,600s)</span>
              </div>
              <p className="font-mono text-slate-700 dark:text-slate-300 italic bg-white/70 dark:bg-slate-900/80 p-2 rounded border border-rose-100 dark:border-rose-900/30">
                {liveInterimText || transcript.slice(-140) || 'Audio capture active... Please speak into microphone...'}
              </p>
            </div>
          )}

          {/* Analysis Processing Indicator */}
          {isAnalyzing && (
            <div className="p-8 text-center bg-teal-50/50 dark:bg-slate-900 rounded-2xl border border-teal-200 dark:border-teal-800/60 space-y-3">
              <Sparkles className="w-8 h-8 text-teal-600 dark:text-teal-400 mx-auto animate-spin" />
              <h3 className="text-base font-extrabold text-teal-950 dark:text-teal-300">
                Analyzing Consultation & Querying 178,000 Master Repertory Rubrics...
              </h3>
              <p className="text-xs text-teal-700 dark:text-teal-400">
                Mining Mentals, Physical Generals, Modalities and Kentian Rubrics dynamically from transcript in English alphabet
              </p>
            </div>
          )}

          {/* Analysis View Tabs */}
          {analysisResult && !isAnalyzing && (
            <div className="space-y-4">
              {analysisResult.aiModelUsed && (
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

              {/* Tab 4: Raw Transcript */}
              {activeTab === 'transcript' && (
                <div className="p-4 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Recorded Audio Transcript ({analysisResult.rawTranscript.length} characters)
                    </span>
                    {containsDevanagari(analysisResult.rawTranscript) && (
                      <button
                        type="button"
                        onClick={() => {
                          const transliterated = devanagariToEnglishAlphabet(analysisResult.rawTranscript);
                          setAnalysisResult({ ...analysisResult, rawTranscript: transliterated });
                          setTranscript(transliterated);
                        }}
                        className="px-2.5 py-1 bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900 border border-teal-300 dark:border-teal-800 text-teal-800 dark:text-teal-300 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Languages className="w-3.5 h-3.5" />
                        <span>Transliterate to English Alphabet</span>
                      </button>
                    )}
                  </div>
                  <div className="bg-white dark:bg-slate-950 p-4 rounded-lg border border-slate-200 dark:border-slate-800 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-line max-h-96 overflow-y-auto">
                    {analysisResult.rawTranscript}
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
