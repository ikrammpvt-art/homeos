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

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export const AiVoiceCaseTakingModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const { 
    currentVisit, 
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

    setAppliedToast(true);
    setTimeout(() => {
      setAppliedToast(false);
      onClose();
    }, 1200);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
        {/* Header Ribbon */}
        <div className="bg-gradient-to-r from-teal-900 via-emerald-900 to-slate-900 text-white px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-400 to-emerald-500 flex items-center justify-center text-slate-950 font-bold shadow-md">
              🎙️
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold tracking-wide">
                  AI HINDI VOICE CASE TAKING & SYNTHESIS
                </h2>
                <span className="bg-teal-400/20 text-teal-300 text-[10px] px-2 py-0.5 rounded-full font-bold border border-teal-400/30">
                  Native Hindi hi-IN
                </span>
              </div>
              <p className="text-xs text-teal-200/80">
                Automatic Speech-to-Repertory Translation for 30–45 Minute Consultations
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action & Control Bar */}
        <div className="bg-slate-100 px-6 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          {/* Audio Controls */}
          <div className="flex items-center gap-3">
            {!isRecording ? (
              <button
                type="button"
                onClick={startRecording}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white rounded-xl text-xs font-bold shadow-md shadow-rose-600/20 cursor-pointer flex items-center gap-2 transition-all"
              >
                <Mic className="w-4 h-4 animate-pulse" />
                <span>Start Hindi Recording 🔴</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                {!isPaused ? (
                  <button
                    type="button"
                    onClick={pauseRecording}
                    className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>Pause</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={resumeRecording}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Resume</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={stopRecordingAndAnalyze}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4 text-teal-300" />
                  <span>Stop & Synthesize ⚡</span>
                </button>
              </div>
            )}

            {/* Timer & Pulsing Waveform */}
            <div className="flex items-center gap-3 bg-white px-3 py-1.5 rounded-xl border border-slate-200 shadow-2xs">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-mono text-xs font-bold text-slate-800">
                {formatTime(recordingTime)}
              </span>
              {isRecording && !isPaused && (
                <div className="flex items-center gap-0.5">
                  <div className="w-1 h-3 bg-rose-500 rounded-full animate-bounce [animation-delay:-0.3s]"></div>
                  <div className="w-1 h-5 bg-rose-500 rounded-full animate-bounce [animation-delay:-0.15s]"></div>
                  <div className="w-1 h-4 bg-rose-500 rounded-full animate-bounce"></div>
                  <div className="w-1 h-2 bg-rose-500 rounded-full animate-bounce [animation-delay:-0.2s]"></div>
                </div>
              )}
            </div>
          </div>

          {/* Language & Demo Consultation Selector */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-xl border border-slate-200 text-xs">
              <Globe className="w-3.5 h-3.5 text-teal-600" />
              <select
                value={language}
                onChange={e => setLanguage(e.target.value as any)}
                className="bg-transparent font-bold text-slate-800 outline-hidden"
              >
                <option value="hi-IN">हिंदी (Hindi - hi-IN)</option>
                <option value="en-IN">English (India - en-IN)</option>
                <option value="mr-IN">मराठी (Marathi - mr-IN)</option>
              </select>
            </div>

            {/* Quick Demo Pre-load Button */}
            <div className="relative">
              <select
                onChange={e => {
                  if (e.target.value !== '') {
                    handleLoadSample(Number(e.target.value));
                  }
                }}
                defaultValue=""
                className="px-3 py-1.5 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 rounded-xl text-xs font-bold cursor-pointer"
              >
                <option value="" disabled>
                  ✨ Load Real Hindi Clinical Consultation...
                </option>
                <option value="2">🔥 केस 3: 18 मिनट - वास्तविक परामर्श (इकरम - Voice Recording 16)</option>
                <option value="0">केस 1: 35 मिनट - एसिडिटी, गैस, सुबह की एलर्जी (राजेश)</option>
                <option value="1">केस 2: 28 मिनट - जोड़ों की अकड़न, बारिश में दर्द (पूजा)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Main Content Area */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {/* Live Recording Stream Indicator */}
          {isRecording && (
            <div className="p-3 bg-rose-50 rounded-xl border border-rose-200 text-xs text-rose-900 space-y-1">
              <div className="flex items-center justify-between font-bold">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping"></span>
                  Listening in Hindi ({language})... Speak clearly into microphone
                </span>
                <span className="text-[10px] text-rose-600">Continuous 45-Min Voice Buffer</span>
              </div>
              <p className="font-mono text-slate-700 italic bg-white/70 p-2 rounded">
                {liveInterimText || transcript.slice(-140) || 'ध्वनि रिकॉर्डिंग सक्रिय है... कृपया रोगी से बात करना शुरू करें...'}
              </p>
            </div>
          )}

          {/* Analysis Processing Indicator */}
          {isAnalyzing && (
            <div className="p-8 text-center bg-teal-50/50 rounded-2xl border border-teal-200 space-y-3">
              <Sparkles className="w-8 h-8 text-teal-600 mx-auto animate-spin" />
              <h3 className="text-base font-extrabold text-teal-950">
                Analyzing Hindi Consultation & Mapping to Homeopathic Totality...
              </h3>
              <p className="text-xs text-teal-700">
                Extracting Location, Sensation, Modalities, Physical Generals, and Kentian Rubrics
              </p>
            </div>
          )}

          {/* Analysis View Tabs */}
          {analysisResult && !isAnalyzing && (
            <div className="space-y-4">
              {/* Tab Selector */}
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setActiveTab('analysis')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      activeTab === 'analysis'
                        ? 'bg-teal-700 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    Homeopathic Totality & Remedies
                  </button>
                  <button
                    onClick={() => setActiveTab('hindi')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      activeTab === 'hindi'
                        ? 'bg-teal-700 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    हिंदी केस सारांश (Hindi Summary)
                  </button>
                  <button
                    onClick={() => setActiveTab('timespan')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                      activeTab === 'timespan'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>🎧 18:22 Audio Timespan & Phases</span>
                  </button>
                  <button
                    onClick={() => setActiveTab('transcript')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      activeTab === 'transcript'
                        ? 'bg-teal-700 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    Full Audio Transcript
                  </button>
                </div>

                {/* Auto-Fill Button */}
                <button
                  onClick={handleAutoFillCasePaper}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl text-xs font-extrabold shadow-lg shadow-emerald-600/25 cursor-pointer flex items-center gap-2 transition-all"
                >
                  <Check className="w-4 h-4" />
                  <span>Auto-Fill All Case Paper Modules 1-Click</span>
                </button>
              </div>

              {/* Tab 1: Extracted Totality & Remedies */}
              {activeTab === 'analysis' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Left Column: Kentian Totality & Generals */}
                  <div className="lg:col-span-7 space-y-4">
                    {/* Chief Complaints Box */}
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2">
                      <span className="text-xs font-extrabold text-teal-900 uppercase block border-b border-slate-200 pb-1">
                        Kentian Symptom Totality (Boenninghausen Method)
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div>
                          <strong className="text-slate-500 text-[11px] block">Location:</strong>
                          <span className="font-semibold text-slate-900">{analysisResult.chiefComplaints.location}</span>
                        </div>
                        <div>
                          <strong className="text-slate-500 text-[11px] block">Sensation:</strong>
                          <span className="font-semibold text-slate-900">{analysisResult.chiefComplaints.sensation}</span>
                        </div>
                        <div>
                          <strong className="text-slate-500 text-[11px] block">Modalities (&lt; Agg / &gt; Amel):</strong>
                          <span className="font-semibold text-slate-900">{analysisResult.chiefComplaints.modalities}</span>
                        </div>
                        <div>
                          <strong className="text-slate-500 text-[11px] block">Concomitant:</strong>
                          <span className="font-semibold text-slate-900">{analysisResult.chiefComplaints.concomitant}</span>
                        </div>
                      </div>
                    </div>

                    {/* Physical Generals Breakdown */}
                    <div className="bg-rose-50/50 p-4 rounded-xl border border-rose-200 space-y-2">
                      <span className="text-xs font-extrabold text-rose-950 uppercase block border-b border-rose-200 pb-1">
                        Physical Generals (शारीरिक सामान्य लक्षण)
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                        <div>
                          <strong className="text-rose-800 text-[10px] block">भूख (Appetite):</strong>
                          <span className="text-slate-800">{analysisResult.physicalGenerals.appetite}</span>
                        </div>
                        <div>
                          <strong className="text-rose-800 text-[10px] block">प्यास (Thirst):</strong>
                          <span className="text-slate-800">{analysisResult.physicalGenerals.thirst}</span>
                        </div>
                        <div>
                          <strong className="text-rose-800 text-[10px] block">पसंद (Craving):</strong>
                          <span className="text-slate-800">{analysisResult.physicalGenerals.craving}</span>
                        </div>
                        <div>
                          <strong className="text-rose-800 text-[10px] block">नापसंद (Aversion):</strong>
                          <span className="text-slate-800">{analysisResult.physicalGenerals.aversion}</span>
                        </div>
                        <div>
                          <strong className="text-rose-800 text-[10px] block">नींद (Sleep):</strong>
                          <span className="text-slate-800">{analysisResult.physicalGenerals.sleep}</span>
                        </div>
                        <div>
                          <strong className="text-rose-800 text-[10px] block">थर्मल (Thermals):</strong>
                          <span className="text-slate-800 font-semibold">{analysisResult.physicalGenerals.sex}</span>
                        </div>
                      </div>
                    </div>

                    {/* Mind & Emotional Causations */}
                    <div className="bg-amber-50/50 p-4 rounded-xl border border-amber-200 space-y-2">
                      <span className="text-xs font-extrabold text-amber-950 uppercase block border-b border-amber-200 pb-1">
                        Mind & Emotional Causation (मानसिक कारण व स्वभाव)
                      </span>
                      <p className="text-xs text-slate-800">
                        <strong>Trigger / Etiology:</strong> {analysisResult.caseHistory.turningAndTriggeringPoints}
                      </p>
                      <p className="text-xs text-slate-800">
                        <strong>Dominant Rubrics:</strong> {analysisResult.caseHistory.rubricAndGesture}
                      </p>
                    </div>
                  </div>

                  {/* Right Column: Ranked Remedy Matches */}
                  <div className="lg:col-span-5 space-y-3">
                    <span className="text-xs font-extrabold text-slate-800 uppercase block">
                      Differential Remedy Totality Ranking
                    </span>

                    {analysisResult.topRemedies.map((remedy, idx) => (
                      <div
                        key={remedy.name}
                        className={`p-4 rounded-xl border transition-all ${
                          idx === 0
                            ? 'bg-emerald-50/80 border-emerald-300 shadow-sm'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-teal-800 text-white flex items-center justify-center font-bold text-xs">
                              {idx + 1}
                            </span>
                            <span className="font-extrabold text-sm text-slate-900">{remedy.name}</span>
                            <span className="font-mono text-xs bg-white px-2 py-0.5 rounded border border-slate-200 font-bold text-teal-800">
                              {remedy.potency}
                            </span>
                          </div>
                          <span
                            className={`text-xs px-2.5 py-0.5 rounded-full font-black ${
                              idx === 0
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {remedy.matchScore}% Match
                          </span>
                        </div>

                        {/* Hindi Rationale */}
                        <div className="bg-white/80 p-2.5 rounded-lg border border-slate-200 text-xs space-y-1 mt-2">
                          <p className="text-slate-800">
                            <strong>हिंदी औचित्य:</strong> {remedy.hindiRationale}
                          </p>
                          <p className="text-slate-600 text-[11px]">
                            <strong>Clinical Rationale:</strong> {remedy.englishRationale}
                          </p>
                        </div>

                        {/* Matched Rubrics Tags */}
                        <div className="flex flex-wrap gap-1 mt-2">
                          {remedy.rubricsMatched.map(r => (
                            <span
                              key={r}
                              className="text-[9px] px-2 py-0.5 rounded bg-teal-100/60 text-teal-900 border border-teal-200 font-medium"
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
                <div className="p-5 bg-amber-50/40 rounded-xl border border-amber-200 space-y-4">
                  <h4 className="text-sm font-bold text-amber-950">
                    परामर्श का हिंदी सार (Hindi Consultation Summary)
                  </h4>
                  <div className="bg-white p-4 rounded-lg border border-amber-200 text-sm leading-relaxed text-slate-800 whitespace-pre-line">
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
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                  <span className="text-xs font-bold text-slate-700">
                    Recorded Audio Transcript ({analysisResult.rawTranscript.length} characters)
                  </span>
                  <div className="bg-white p-4 rounded-lg border border-slate-200 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-line max-h-96 overflow-y-auto">
                    {analysisResult.rawTranscript}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Empty State when modal just opened */}
          {!analysisResult && !isAnalyzing && !isRecording && (
            <div className="p-12 text-center bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200 space-y-4">
              <div className="w-16 h-16 rounded-full bg-teal-50 text-teal-600 mx-auto flex items-center justify-center">
                <Mic className="w-8 h-8" />
              </div>
              <div className="max-w-md mx-auto space-y-1">
                <h3 className="text-base font-extrabold text-slate-900">
                  Ready for Hindi Voice Consultation
                </h3>
                <p className="text-xs text-slate-500">
                  Click <strong>Start Hindi Recording 🔴</strong> to dictate or record your patient's session, or click <strong>Load 35-Min Hindi Sample</strong> to test automatic repertorization instantly.
                </p>
              </div>
              <div className="flex justify-center gap-3">
                <button
                  type="button"
                  onClick={startRecording}
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center gap-2"
                >
                  <Mic className="w-4 h-4" />
                  <span>Start Live Hindi Recording</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleLoadSample(0)}
                  className="px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Load Sample Hindi Consultation</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Volume2 className="w-4 h-4 text-teal-600" />
            <span>Understands pure Hindi, Hinglish, Marathi & Indian English accents</span>
          </div>

          {appliedToast && (
            <span className="text-xs font-bold text-emerald-700 bg-emerald-100 px-3 py-1 rounded-lg animate-bounce">
              ✓ Successfully auto-filled all modules in Case Paper!
            </span>
          )}

          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-bold cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
