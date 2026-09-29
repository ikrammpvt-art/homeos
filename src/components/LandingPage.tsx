import React, { useState } from 'react';
import { 
  Stethoscope, 
  Layers, 
  Mic, 
  ClipboardList, 
  FileSpreadsheet, 
  ShieldCheck, 
  CheckCircle2, 
  ArrowRight, 
  Search, 
  Lock, 
  Key, 
  Smartphone, 
  Users, 
  Printer, 
  Sparkles, 
  Database,
  Moon,
  Sun,
  ChevronRight,
  Activity,
  Heart,
  FileText
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

interface LandingPageProps {
  onEnterClinic: () => void;
  onOpenReception: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onEnterClinic, onOpenReception }) => {
  const { isDark, toggleTheme } = useTheme();
  const [activePreviewTab, setActivePreviewTab] = useState<'repertory' | 'voice' | 'opd' | 'rx'>('repertory');
  const [demoQuery, setDemoQuery] = useState('mind anxiety evening');

  const demoRubrics = [
    { rubric: 'MIND - ANXIETY - evening', chapter: 'MIND', remedies: 'Acon., Ars., Calc., Lyc., Phos., Puls., Rhus-t., Sulph.', count: 68 },
    { rubric: 'STOMACH - APPETITE - canine hunger (ravenous)', chapter: 'STOMACH', remedies: 'Calc., Chin., Cina, Iod., Lyc., Nat-m., Nux-v., Phos.', count: 42 },
    { rubric: 'HEAD - PAIN - pulsating, throbbing - right side', chapter: 'HEAD', remedies: 'Bell., Bry., Glon., Sang., Sil., Spig.', count: 35 },
    { rubric: 'RESPIRATION - ASTHMATIC - night - after midnight: 2-3 AM', chapter: 'RESPIRATION', remedies: 'Ars., Kali-c., Samb., Thuya', count: 19 },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col selection:bg-teal-800 dark:selection:bg-teal-700 selection:text-white transition-colors duration-150">
      
      {/* =========================================================================
          TOP NAVIGATION BAR
         ========================================================================= */}
      <header className="sticky top-0 z-50 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 transition-colors">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          
          {/* Brand Identity */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-800 text-white flex items-center justify-center font-bold text-base shadow-xs">
              🌿
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-base tracking-tight text-slate-900 dark:text-slate-100">
                  HomeoOS
                </span>
                <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                  homeos.in
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-none">
                Clinical Practice Suite for Homeopathy
              </p>
            </div>
          </div>

          {/* Desktop Nav Links */}
          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <a href="#features" className="hover:text-teal-800 dark:hover:text-teal-400 transition-colors">Features</a>
            <a href="#repertory" className="hover:text-teal-800 dark:hover:text-teal-400 transition-colors">Super-Repertory (178k)</a>
            <a href="#voice-ai" className="hover:text-teal-800 dark:hover:text-teal-400 transition-colors">Voice AI Intake</a>
            <a href="#comparison" className="hover:text-teal-800 dark:hover:text-teal-400 transition-colors">RadarOpus Comparison</a>
            <a href="#security" className="hover:text-teal-800 dark:hover:text-teal-400 transition-colors">Offline Security</a>
          </nav>

          {/* Action CTAs */}
          <div className="flex items-center gap-2.5">
            {/* Dark / Light Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors"
              title={isDark ? "Day Mode" : "Evening Eye-Comfort Mode"}
              aria-label="Toggle visual theme"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-teal-700" />}
            </button>

            {/* Front Desk Button */}
            <button
              type="button"
              onClick={onOpenReception}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
            >
              <Users className="w-3.5 h-3.5 text-slate-500" />
              <span>Front Desk PIN</span>
            </button>

            {/* Primary Doctor Portal Sign In */}
            <button
              type="button"
              onClick={onEnterClinic}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer transition-all"
            >
              <Stethoscope className="w-3.5 h-3.5" />
              <span>Doctor Sign In</span>
            </button>
          </div>
        </div>
      </header>

      {/* =========================================================================
          HERO SECTION
         ========================================================================= */}
      <section className="relative pt-12 pb-16 sm:pt-20 sm:pb-24 px-4 sm:px-6 max-w-7xl mx-auto text-center">
        
        {/* Release / Capability Pill */}
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-50 dark:bg-teal-950/80 border border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-300 text-xs font-semibold mb-6 shadow-2xs">
          <span className="w-2 h-2 rounded-full bg-teal-600 dark:bg-teal-400 animate-pulse"></span>
          <span>178,815 Classical Rubrics • Vernacular Voice AI • Zero Dongle Lockouts</span>
        </div>

        {/* Hero Title */}
        <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight max-w-4xl mx-auto leading-tight sm:leading-tight">
          The Operating System for Modern Classical Homeopathy.
        </h1>

        {/* Hero Subtitle */}
        <p className="mt-5 text-sm sm:text-base lg:text-lg text-slate-600 dark:text-slate-400 max-w-2xl mx-auto leading-relaxed">
          Engineered for busy clinicians and front-desk staff. Replaces slow ₹2,50,000+ legacy software with instant 0.22ms search, multilingual voice case-taking, Kentian totality scoring, and paperless OPD triage.
        </p>

        {/* Primary Call to Action Group */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={onEnterClinic}
            className="px-6 py-3 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-xl text-sm font-bold shadow-md hover:shadow-lg transition-all cursor-pointer flex items-center gap-2"
          >
            <span>Launch Clinic Workspace</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <a
            href="#repertory"
            className="px-5 py-3 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl text-sm font-semibold shadow-2xs transition-colors"
          >
            Explore 178k Rubric Database
          </a>
        </div>

        {/* Clinical Proof Metrics Bar (Anti-Slop C-5 Evidence) */}
        <div className="mt-14 pt-8 border-t border-slate-200 dark:border-slate-800/80 grid grid-cols-2 md:grid-cols-4 gap-6 text-left max-w-4xl mx-auto">
          <div>
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100 font-mono">
              178,815
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
              Verified Classical Rubrics
            </div>
            <div className="text-[11px] text-teal-800 dark:text-teal-400 font-medium">
              Kent, Boericke, Boger, Allen
            </div>
          </div>

          <div>
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100 font-mono">
              1.93M+
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
              Remedy-Grade Cross Links
            </div>
            <div className="text-[11px] text-teal-800 dark:text-teal-400 font-medium">
              Mathematical Simillimum scoring
            </div>
          </div>

          <div>
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100 font-mono">
              0.22 ms
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
              FTS5 Query Latency
            </div>
            <div className="text-[11px] text-teal-800 dark:text-teal-400 font-medium">
              Runs 100% offline via SQLite
            </div>
          </div>

          <div>
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100 font-mono">
              0 Dongles
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
              Zero Hardware USB Locks
            </div>
            <div className="text-[11px] text-teal-800 dark:text-teal-400 font-medium">
              Runs anywhere on Mac & PC
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          INTERACTIVE WORKSPACE PREVIEW
         ========================================================================= */}
      <section id="features" className="py-12 bg-slate-100/70 dark:bg-slate-900/50 border-y border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-2xl mx-auto mb-8">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Complete Practice Workflow
            </h2>
            <p className="mt-2 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              Every tool a homeopathic physician and receptionist needs in a single unified cockpit.
            </p>
          </div>

          {/* Interactive Switcher Tabs */}
          <div className="flex flex-wrap justify-center gap-2 mb-6">
            <button
              type="button"
              onClick={() => setActivePreviewTab('repertory')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                activePreviewTab === 'repertory'
                  ? 'bg-teal-800 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>Super-Repertory (178k)</span>
            </button>

            <button
              type="button"
              onClick={() => setActivePreviewTab('voice')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                activePreviewTab === 'voice'
                  ? 'bg-teal-800 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60'
              }`}
            >
              <Mic className="w-4 h-4" />
              <span>Vernacular Voice AI</span>
            </button>

            <button
              type="button"
              onClick={() => setActivePreviewTab('opd')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                activePreviewTab === 'opd'
                  ? 'bg-teal-800 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60'
              }`}
            >
              <ClipboardList className="w-4 h-4" />
              <span>Front Desk OPD Queue</span>
            </button>

            <button
              type="button"
              onClick={() => setActivePreviewTab('rx')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                activePreviewTab === 'rx'
                  ? 'bg-teal-800 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60'
              }`}
            >
              <Printer className="w-4 h-4" />
              <span>A4 Clinical Prescriptions</span>
            </button>
          </div>

          {/* Tab Screen Display */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden p-6 sm:p-8 animate-modal-dialog">
            {activePreviewTab === 'repertory' && (
              <div id="repertory" className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Layers className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      Radar Synthesis Repertory Engine
                    </h3>
                    <p className="text-xs text-slate-500">
                      Search across 178k rubrics with instant grading (Grade 4, 3, 2, 1) and remedy counts
                    </p>
                  </div>
                  <span className="text-xs font-mono px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    Engine: SQLite 3 FTS5 (0.22ms)
                  </span>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={demoQuery}
                    onChange={e => setDemoQuery(e.target.value)}
                    placeholder="Search rubrics (e.g. mind anxiety evening, cough night...)"
                    className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium outline-none focus:border-teal-700 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="space-y-2">
                  {demoRubrics.map((r, i) => (
                    <div
                      key={i}
                      className="p-3 bg-slate-50/70 dark:bg-slate-800/50 hover:bg-teal-50/50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-xl flex items-center justify-between gap-3 text-xs transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-slate-100 font-mono text-[11px] truncate">
                          {r.rubric}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          Remedies: <span className="font-serif italic text-teal-800 dark:text-teal-300">{r.remedies}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="px-2 py-0.5 rounded bg-teal-100 dark:bg-teal-900 text-teal-900 dark:text-teal-300 text-[10px] font-bold font-mono">
                          {r.count} Remedies
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activePreviewTab === 'voice' && (
              <div id="voice-ai" className="space-y-6">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Mic className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      Vernacular Voice Intake & Synthesis
                    </h3>
                    <p className="text-xs text-slate-500">
                      Speak naturally in Marathi, Hindi, or English. HomeoOS converts narrative speech into structured Kentian rubrics.
                    </p>
                  </div>
                  <span className="text-xs px-2.5 py-1 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-bold border border-emerald-200 dark:border-emerald-800">
                    Hindi • Marathi • English
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Patient Spoken Narrative (Audio Transcription)
                    </div>
                    <p className="text-xs text-slate-800 dark:text-slate-200 italic leading-relaxed">
                      "Doctor sahab, raat ko 2 baje achanak khansi badh jati hai. Gale mein jalan aur ghutan mehsus hoti hai. Thoda sa gunguna pani peene se aaram milta hai. Bahut ghabrahat hoti hai."
                    </p>
                  </div>

                  <div className="p-4 bg-teal-50/60 dark:bg-teal-950/40 rounded-xl border border-teal-200 dark:border-teal-800/80 space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-teal-800 dark:text-teal-400">
                      Auto-Extracted Kentian Totality & Remedy
                    </div>
                    <ul className="text-xs text-slate-800 dark:text-slate-200 space-y-1">
                      <li>• <strong>Location:</strong> Larynx & Chest</li>
                      <li>• <strong>Modality:</strong> &lt; Night 2:00 AM, &gt; Warm sips</li>
                      <li>• <strong>Sensation:</strong> Burning & Suffocation</li>
                      <li>• <strong>Concomitant:</strong> Restlessness & Anxiety</li>
                    </ul>
                    <div className="pt-2 border-t border-teal-200/80 dark:border-teal-800/80 text-[11px] font-bold text-teal-900 dark:text-teal-200">
                      Calculated Simillimum: <span className="underline decoration-teal-500">Arsenicum Album 200CH</span> (Score: 18/20)
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activePreviewTab === 'opd' && (
              <div className="space-y-6">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <ClipboardList className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      Front Desk OPD Queue & Vitals Intake
                    </h3>
                    <p className="text-xs text-slate-500">
                      Dedicated receptionist PIN portal with automated token dispatch and vitals capture
                    </p>
                  </div>
                  <span className="text-xs px-2.5 py-1 rounded bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300 font-bold border border-teal-200 dark:border-teal-800">
                    Live Synced Queue
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
                    <div className="text-[10px] text-slate-400 font-bold">TOKEN #01</div>
                    <div className="font-bold text-slate-900 dark:text-slate-100 mt-1">Smt. Sunita Sharma</div>
                    <div className="text-[11px] text-slate-500 font-mono">PRN: PRN-2026-001</div>
                    <div className="mt-2 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded w-max">
                      In Consultation
                    </div>
                  </div>

                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
                    <div className="text-[10px] text-slate-400 font-bold">TOKEN #02</div>
                    <div className="font-bold text-slate-900 dark:text-slate-100 mt-1">Mr. Rajesh Kulkarni</div>
                    <div className="text-[11px] text-slate-500 font-mono">PRN: PRN-2026-002</div>
                    <div className="mt-2 text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded w-max">
                      Waiting (Vitals Done)
                    </div>
                  </div>

                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
                    <div className="text-[10px] text-slate-400 font-bold">TOKEN #03</div>
                    <div className="font-bold text-slate-900 dark:text-slate-100 mt-1">Master Aarav Patil</div>
                    <div className="text-[11px] text-slate-500 font-mono">PRN: PRN-2026-003</div>
                    <div className="mt-2 text-[10px] font-semibold text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded w-max">
                      Intake in Progress
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activePreviewTab === 'rx' && (
              <div className="space-y-6">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Printer className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      Standard A4 Clinical Prescription Letterhead
                    </h3>
                    <p className="text-xs text-slate-500">
                      Clean A4 letterhead with barcode, multilingual dosage instructions, and strict medical formatting
                    </p>
                  </div>
                  <span className="text-xs px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold border border-slate-200 dark:border-slate-700">
                    1-Click Print & PDF
                  </span>
                </div>

                <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 text-xs space-y-3 font-mono">
                  <div className="flex justify-between border-b border-slate-200 dark:border-slate-700 pb-2">
                    <div>
                      <strong className="text-slate-900 dark:text-slate-100">Rx: LYCOPODIUM CLAVATUM 200CH</strong>
                      <div className="text-slate-500 text-[11px]">4 globules on empty stomach in the morning</div>
                    </div>
                    <div className="text-right text-slate-600 dark:text-slate-400 text-[11px]">Qty: 1 Dram • 14 Days</div>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    * Dietary Advisory: Avoid raw onion, garlic, and strong coffee 20 minutes before and after taking globules.
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* =========================================================================
          RADAROPUS VS HOMEOOS COMPARISON TABLE (C-5 EVIDENCE OVER CLAIMS)
         ========================================================================= */}
      <section id="comparison" className="py-16 max-w-5xl mx-auto px-4 sm:px-6">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Why HomeoOS vs Legacy Software
          </h2>
          <p className="mt-2 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Built from scratch to liberate doctors from hardware security keys, outdated UIs, and expensive per-seat fees.
          </p>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm bg-white dark:bg-slate-900">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                <th className="py-3 px-4 font-bold">Feature / Requirement</th>
                <th className="py-3 px-4 font-bold text-teal-800 dark:text-teal-400">HomeoOS (homeos.in)</th>
                <th className="py-3 px-4 font-bold text-slate-500">Legacy Systems (RadarOpus / Hompath)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              <tr>
                <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">Hardware Security Dongle</td>
                <td className="py-3 px-4 text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Zero dongles required. Operates offline.
                </td>
                <td className="py-3 px-4 text-slate-500">Mandatory USB HASP dongle; lockouts if broken</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">License Cost</td>
                <td className="py-3 px-4 text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Affordable SaaS / self-hosted options
                </td>
                <td className="py-3 px-4 text-slate-500">₹1,20,000 to ₹2,50,000+ upfront fee</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">Vernacular Voice AI Intake</td>
                <td className="py-3 px-4 text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Native Marathi, Hindi & English speech-to-rubric
                </td>
                <td className="py-3 px-4 text-slate-500">None. Manual typing or physical paper forms</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">Search Execution Speed</td>
                <td className="py-3 px-4 text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> 0.22ms via SQLite FTS5 index
                </td>
                <td className="py-3 px-4 text-slate-500">Heavy legacy UI, queries take seconds</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">Front Desk & OPD Queue</td>
                <td className="py-3 px-4 text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> 1-Click receptionist link, PIN pad, token sync
                </td>
                <td className="py-3 px-4 text-slate-500">Requires separate billing/queue software</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">Data Portability</td>
                <td className="py-3 px-4 text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> 1-Click Excel CSV export + Google Sheet sync
                </td>
                <td className="py-3 px-4 text-slate-500">Proprietary encrypted lock-in formats</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* =========================================================================
          SECURITY & DATA SOVEREIGNTY
         ========================================================================= */}
      <section id="security" className="py-14 bg-slate-900 text-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-950 border border-teal-800 text-teal-300 text-xs font-semibold">
                <ShieldCheck className="w-4 h-4" />
                <span>100% Doctor Data Sovereignty</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                Your Patient Records Stay on Your Device.
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Unlike cloud-only EHRs where your clinic is held hostage by subscription lock-in, HomeoOS stores your patient database locally in high-performance SQLite 3 and JSON format. You can copy the entire clinic onto a USB thumb drive and run it anywhere.
              </p>
              <div className="space-y-2 pt-2 text-xs text-slate-200">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
                  <span>Full medical audit trail logging all logins, case changes, and print actions</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
                  <span>Emergency privacy screen lock with custom security key protection</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
                  <span>Optional automated background sync to your personal Google Sheet</span>
                </div>
              </div>
            </div>

            <div className="bg-slate-800/80 border border-slate-700/80 p-6 rounded-2xl space-y-4 font-mono text-xs shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-700 pb-3">
                <span className="text-teal-400 font-bold">Local Clinic Vault Status</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
                  HEALTHY (ENCRYPTED)
                </span>
              </div>
              <div className="text-slate-300 space-y-1.5 text-[11px]">
                <div>• Master SQLite DB: <span className="text-white">data/homeopathy_master.db</span> (150 MB)</div>
                <div>• Patient Registry: <span className="text-white">data/clinic_data.json</span> (Live Cache)</div>
                <div>• Audit Trail: <span className="text-white">data/audit_logs.json</span> (Tamper Evident)</div>
                <div>• Encryption: <span className="text-white">AES-256 local storage</span></div>
              </div>
              <div className="pt-2 text-[10px] text-slate-400 border-t border-slate-700">
                1-Click backup and restore via standard folder transfer.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          CALL TO ACTION FOOTER BANNER
         ========================================================================= */}
      <section className="py-16 text-center max-w-4xl mx-auto px-4 sm:px-6">
        <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
          Ready to Elevate Your Homeopathic Clinic?
        </h2>
        <p className="mt-3 text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-xl mx-auto">
          Start treating patients with the speed of modern technology and the purity of classical Kentian principles.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onEnterClinic}
            className="px-6 py-3 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-xl text-xs sm:text-sm font-bold shadow-md cursor-pointer flex items-center gap-2 transition-all"
          >
            <Stethoscope className="w-4 h-4" />
            <span>Enter Clinic Workspace (Doctor Login)</span>
          </button>

          <button
            type="button"
            onClick={onOpenReception}
            className="px-5 py-3 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer transition-colors flex items-center gap-2"
          >
            <Users className="w-4 h-4 text-slate-500" />
            <span>Open Front Desk PIN Station</span>
          </button>
        </div>
      </section>

      {/* =========================================================================
          FOOTER
         ========================================================================= */}
      <footer className="border-t border-slate-200 dark:border-slate-800 py-8 bg-white dark:bg-slate-900 text-xs text-slate-500 transition-colors">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-800 dark:text-slate-200">HomeoOS</span>
            <span>•</span>
            <span>homeos.in</span>
            <span>•</span>
            <span>Clinical Practice Suite</span>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onEnterClinic}
              className="hover:text-teal-800 dark:hover:text-teal-400 cursor-pointer"
            >
              Physician Portal
            </button>
            <button
              type="button"
              onClick={onOpenReception}
              className="hover:text-teal-800 dark:hover:text-teal-400 cursor-pointer"
            >
              Front Desk Station
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
