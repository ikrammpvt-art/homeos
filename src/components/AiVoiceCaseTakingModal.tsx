import React, { useState, useEffect, useRef } from 'react';
import { useClinic } from '../context/ClinicContext';
import { 
  analyzeHindiConsultation, 
  SAMPLE_HINDI_CONSULTATIONS, 
  HindiCaseAnalysisResult 
} from '../services/hindiCaseSynthesizer';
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
  Headphones
} from 'lucide-react';
import { VoiceRecordingTimespanPlayer } from './VoiceRecordingTimespanPlayer';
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
    addPrescription
  } = useClinic();

  const [language, setLanguage] = useState<'hi-IN' | 'en-IN' | 'mr-IN'>('hi-IN');
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0); // in seconds
  const [transcript, setTranscript] = useState('');
  const [liveInterimText, setLiveInterimText] = useState('');
  const [analysisResult, setAnalysisResult] = useState<HindiCaseAnalysisResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [activeTab, setActiveTab] = useState<'analysis' | 'transcript' | 'hindi' | 'timespan'>('analysis');
  const [appliedToast, setAppliedToast] = useState(false);

  // Speech Recognition Ref
  const recognitionRef = useRef<any>(null);
  const timerRef = useRef<any>(null);

  // Format seconds to HH:MM:SS
  const formatTime = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Setup Web Speech API for Hindi
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = language;

      recognition.onresult = (event: any) => {
        let interim = '';
        let final = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            final += event.results[i][0].transcript + ' ';
          } else {
            interim += event.results[i][0].transcript;
          }
        }
        if (final) {
          setTranscript(prev => prev + final);
        }
        setLiveInterimText(interim);
      };

      recognition.onerror = (event: any) => {
        console.warn('Speech recognition error:', event.error);
      };

      recognitionRef.current = recognition;
    }

    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch (e) {}
      }
    };
  }, [language]);

  // Handle Recording start / stop
  const startRecording = () => {
    try {
      setIsRecording(true);
      setIsPaused(false);
      setLiveInterimText('');
      if (recognitionRef.current) {
        recognitionRef.current.lang = language;
        recognitionRef.current.start();
      }

      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    } catch (err) {
      console.error('Failed to start recording', err);
    }
  };

  const pauseRecording = () => {
    setIsPaused(true);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {}
    }
    if (timerRef.current) clearInterval(timerRef.current);
  };

  const resumeRecording = () => {
    setIsPaused(false);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.start();
      } catch (e) {}
    }
    timerRef.current = setInterval(() => {
      setRecordingTime(prev => prev + 1);
    }, 1000);
  };

  const stopRecordingAndAnalyze = () => {
    setIsRecording(false);
    setIsPaused(false);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {}
    }
    if (timerRef.current) clearInterval(timerRef.current);

    handleSynthesize(transcript || SAMPLE_HINDI_CONSULTATIONS[0].transcript);
  };

  const handleLoadSample = (sampleIndex: number) => {
    const sample = SAMPLE_HINDI_CONSULTATIONS[sampleIndex];
    setTranscript(sample.transcript);
    if (sampleIndex === 2) {
      setRecordingTime(18 * 60 + 22); // 18m 22s for Recording 16
      setActiveTab('timespan');
    } else if (sampleIndex === 1) {
      setRecordingTime(28 * 60 + 15);
    } else {
      setRecordingTime(34 * 60 + 20);
    }
    handleSynthesize(sample.transcript);
  };

  const handleSynthesize = (textToAnalyze: string) => {
    setIsAnalyzing(true);
    setTimeout(() => {
      const result = analyzeHindiConsultation(textToAnalyze);
      setAnalysisResult(result);
      setIsAnalyzing(false);
      setActiveTab('analysis');
    }, 800);
  };

  const handleAutoFillCasePaper = () => {
    if (!analysisResult || !currentVisit) return;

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

    pushEventToGoogleSheet('transcript', {
      dateTime: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      prn: selectedPatient?.prn || currentVisit?.prn || '',
      patientName: selectedPatient ? `${selectedPatient.title || ''} ${selectedPatient.firstName} ${selectedPatient.surname}`.trim() : (currentVisit?.prn || 'Patient'),
      age: selectedPatient?.age || '-',
      gender: selectedPatient?.gender || '-',
      phone: selectedPatient?.phone || '-',
      city: selectedPatient?.city || '-',
      address: patientAddress,
      bloodGroup: selectedPatient?.bloodGroup || '-',
      occupation: selectedPatient?.occupation || '-',
      maritalStatus: selectedPatient?.maritalStatus || '-',
      refBy: selectedPatient?.refByDoctor || 'SELF',
      visitNo: currentVisit?.visitNo || 1,
      opdNo: currentVisit?.opdNo || '',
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden animate-in fade-in duration-150">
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
                <span className="bg-slate-800 text-teal-300 text-[10px] px-2 py-0.5 rounded font-mono border border-slate-700">
                  {language}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Speech-to-text recording and symptom totality analysis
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
                {formatTime(recordingTime)}
              </span>
              {isRecording && !isPaused && (
                <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse"></span>
              )}
            </div>
          </div>

          {/* Language & Demo Consultation Selector */}
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
              <Globe className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <select
                value={language}
                onChange={e => setLanguage(e.target.value as any)}
                className="bg-transparent font-medium text-slate-800 dark:text-slate-200 outline-hidden"
              >
                <option value="hi-IN" className="bg-white dark:bg-slate-900">हिंदी (Hindi - hi-IN)</option>
                <option value="en-IN" className="bg-white dark:bg-slate-900">English (India - en-IN)</option>
                <option value="mr-IN" className="bg-white dark:bg-slate-900">मराठी (Marathi - mr-IN)</option>
              </select>
            </div>

            {/* Demo Pre-load Selector */}
            <select
              onChange={e => {
                if (e.target.value !== '') {
                  handleLoadSample(Number(e.target.value));
                }
              }}
              defaultValue=""
              className="px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium cursor-pointer transition-colors"
            >
              <option value="" disabled className="bg-white dark:bg-slate-900">
                Load Sample Clinical Consultation...
              </option>
              <option value="2" className="bg-white dark:bg-slate-900">Case 3: 18 min consultation (Ekram - Voice Recording 16)</option>
              <option value="0" className="bg-white dark:bg-slate-900">Case 1: 35 min - Gastric acidity, morning sneezing (Rajesh)</option>
              <option value="1" className="bg-white dark:bg-slate-900">Case 2: 28 min - Joint stiffness, damp weather agg (Pooja)</option>
            </select>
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
                  Listening in Hindi ({language})... Speak clearly into microphone
                </span>
                <span className="text-[10px] text-rose-600 dark:text-rose-400">Continuous 45-Min Voice Buffer</span>
              </div>
              <p className="font-mono text-slate-700 dark:text-slate-300 italic bg-white/70 dark:bg-slate-900/80 p-2 rounded border border-rose-100 dark:border-rose-900/30">
                {liveInterimText || transcript.slice(-140) || 'ध्वनि रिकॉर्डिंग सक्रिय है... कृपया रोगी से बात करना शुरू करें...'}
              </p>
            </div>
          )}

          {/* Analysis Processing Indicator */}
          {isAnalyzing && (
            <div className="p-8 text-center bg-teal-50/50 dark:bg-slate-900 rounded-2xl border border-teal-200 dark:border-teal-800/60 space-y-3">
              <Sparkles className="w-8 h-8 text-teal-600 dark:text-teal-400 mx-auto animate-spin" />
              <h3 className="text-base font-extrabold text-teal-950 dark:text-teal-300">
                Analyzing Hindi Consultation & Mapping to Homeopathic Totality...
              </h3>
              <p className="text-xs text-teal-700 dark:text-teal-400">
                Extracting Location, Sensation, Modalities, Physical Generals, and Kentian Rubrics
              </p>
            </div>
          )}

          {/* Analysis View Tabs */}
          {analysisResult && !isAnalyzing && (
            <div className="space-y-4">
              {/* Tab Selector */}
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                <div className="flex items-center gap-2">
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
                    onClick={() => setActiveTab('hindi')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      activeTab === 'hindi'
                        ? 'bg-teal-800 hover:bg-teal-900 text-white shadow-xs font-semibold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    हिंदी केस सारांश (Hindi Summary)
                  </button>
                  <button
                    onClick={() => setActiveTab('timespan')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                      activeTab === 'timespan'
                        ? 'bg-teal-800 hover:bg-teal-900 text-white shadow-xs font-semibold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>18:22 Audio & Phases</span>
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

                {/* Auto-Fill Button */}
                <button
                  onClick={handleAutoFillCasePaper}
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-2 transition-colors"
                >
                  <Check className="w-4 h-4" />
                  <span>Auto-Fill Case Paper</span>
                </button>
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

              {/* Tab 2: Hindi Summary */}
              {activeTab === 'hindi' && (
                <div className="p-5 bg-amber-50/40 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-900/40 space-y-4">
                  <h4 className="text-sm font-bold text-amber-950 dark:text-amber-300">
                    परामर्श का हिंदी सार (Hindi Consultation Summary)
                  </h4>
                  <div className="bg-white dark:bg-slate-900 p-4 rounded-lg border border-amber-200 dark:border-amber-900/40 text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-line">
                    {analysisResult.hindiSummary}
                  </div>
                </div>
              )}

              {/* Tab 3: Audio Timespan & Phases */}
              {activeTab === 'timespan' && (
                <div className="space-y-4">
                  <VoiceRecordingTimespanPlayer />
                </div>
              )}

              {/* Tab 4: Raw Transcript */}
              {activeTab === 'transcript' && (
                <div className="p-4 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Recorded Audio Transcript ({analysisResult.rawTranscript.length} characters)
                  </span>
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
                  Click <strong>Start Voice Recording</strong> to record consultation, or select a sample consultation above.
                </p>
              </div>
              <div className="flex justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={startRecording}
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-2 transition-colors"
                >
                  <Mic className="w-4 h-4 text-teal-200" />
                  <span>Start Live Recording</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleLoadSample(0)}
                  className="px-4 py-2 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium cursor-pointer flex items-center gap-2 transition-colors"
                >
                  <Sparkles className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  <span>Load Sample Case</span>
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
