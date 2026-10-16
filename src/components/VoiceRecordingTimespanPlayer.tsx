import { apiFetch } from '../services/apiClient';
import React, { useState, useRef, useEffect } from 'react';
import { 
  Play, 
  Pause, 
  RotateCcw, 
  RotateCw, 
  Volume2, 
  VolumeX, 
  Sparkles, 
  Clock, 
  Pill, 
  Bookmark, 
  Zap, 
  CheckCircle2, 
  ChevronRight,
  Headphones
} from 'lucide-react';

export interface TimespanPhase {
  id: string;
  phaseNum: number;
  timeRange: string;
  startSec: number;
  endSec: number;
  title: string;
  theme: string;
  color: string;
  borderColor: string;
  bgLight: string;
  patientQuote: string;
  repertoryRubrics: string[];
  remedyKeynote: string;
}

export const RECORDING_16_PHASES: TimespanPhase[] = [
  {
    id: 'phase-1',
    phaseNum: 1,
    timeRange: '00:00 – 03:00',
    startSec: 0,
    endSec: 180,
    title: 'Chief Complaints & Throat Symptoms',
    theme: 'Physical Onset (Right ➔ Left Throat & Muscular Trembling)',
    color: 'text-rose-700',
    borderColor: 'border-rose-300',
    bgLight: 'bg-rose-50/70',
    patientQuote: 'Do-teen din se gala jam hai... pehle right side tha, par aaj subah utha to left side dard de raha hai. Do floor seedhi chadha to pair kaanp rahe the, extreme weakness thi.',
    repertoryRubrics: [
      'Throat, pain, sore, right, extending to left (Lyc Gr 3)',
      'Extremities, trembling, lower limbs, ascending stairs (Lyc Gr 2)'
    ],
    remedyKeynote: 'Lycopodium Clavatum (Right-to-left directionality & muscular debility)'
  },
  {
    id: 'phase-2',
    phaseNum: 2,
    timeRange: '03:00 – 06:00',
    startSec: 180,
    endSec: 360,
    title: 'Physical Generals & Ineffectual Urging',
    theme: 'Bowels, Tenacious Mucus & Complete Thirstlessness',
    color: 'text-amber-800',
    borderColor: 'border-amber-300',
    bgLight: 'bg-amber-50/70',
    patientQuote: 'Paani bohot kam peeta hoon, sirf khate waqt peeta hoon. Washroom lagta hai par motion hota nahi, zor lagana padta hai. Balgham itna sticky hai kheencho toh nikalta nahi.',
    repertoryRubrics: [
      'Stomach, thirstless (Lyc, Puls)',
      'Throat, mucus, tenacious (Lyc, Kali-bi)',
      'Rectum, constipation, ineffectual urging and straining (Lyc Gr 3, Nux-v)'
    ],
    remedyKeynote: 'Lycopodium / Nux Vomica (Sluggish peristalsis & thick viscous secretion)'
  },
  {
    id: 'phase-3',
    phaseNum: 3,
    timeRange: '06:00 – 09:00',
    startSec: 360,
    endSec: 540,
    title: 'Anticipatory Anxiety & Sensitivity',
    theme: 'Hypervigilance & Weeping from Reprimands',
    color: 'text-purple-800',
    borderColor: 'border-purple-300',
    bgLight: 'bg-purple-50/70',
    patientQuote: 'Antenna hamesha chalu rehta hai... baithe-baithe darr hai ki baapu phone karega. Daantne par gussa nahi aata, rona aata hai, bahut zyada chubh ti hai.',
    repertoryRubrics: [
      'Mind, anticipation, complaints from (Lyc Gr 3, Gels)',
      'Mind, weeping, admonitions, cause (Lyc Gr 2, Nat-m Gr 2)',
      'Mind, sensitive, reprimands, to'
    ],
    remedyKeynote: 'Lycopodium / Natrum Mur (Cowardice with acute inner emotional hurt)'
  },
  {
    id: 'phase-4',
    phaseNum: 4,
    timeRange: '09:00 – 12:00',
    startSec: 540,
    endSec: 720,
    title: 'Craving for Approval & Secretive Defense',
    theme: 'Validation Hunger & Withholding Emotional Wall',
    color: 'text-indigo-800',
    borderColor: 'border-indigo-300',
    bgLight: 'bg-indigo-50/70',
    patientQuote: 'Agar baapu ek baar tareef kar de, toh ek crore se zyada khushi hoti hai. Lekin main unke aage confront nahi karta. Main tala laga deta hoon, chaabi apne paas rakh leta hoon.',
    repertoryRubrics: [
      'Mind, praise, desires, excessive',
      'Mind, reserved, taciturn (Lyc Gr 2, Nat-m Gr 3)',
      'Mind, anger, suppressed, from (Staph Gr 3, Lyc)'
    ],
    remedyKeynote: 'Lycopodium & Staphysagria (Craving paternal respect; internal locking)'
  },
  {
    id: 'phase-5',
    phaseNum: 5,
    timeRange: '12:00 – 15:00',
    startSec: 720,
    endSec: 900,
    title: 'Childhood Deprivation & Forsaken Feeling',
    theme: 'Absence of Father & Nana Upbringing',
    color: 'text-sky-800',
    borderColor: 'border-sky-300',
    bgLight: 'bg-sky-50/70',
    patientQuote: 'Bachpan mein baapu nahi the, Nana ne pala. Fatherly connection aur validation ki kami hamesha mehsoos hui.',
    repertoryRubrics: [
      'Mind, forsaken feeling (Lyc Gr 2, Puls)',
      'Mind, ailments from, emotional neglect / prolonged grief'
    ],
    remedyKeynote: 'Natrum Muriaticum / Lycopodium (Early developmental emotional deficit)'
  },
  {
    id: 'phase-6',
    phaseNum: 6,
    timeRange: '15:00 – 18:22',
    startSec: 900,
    endSec: 1102,
    title: 'The Accountability Trauma ("Hisaab Dena")',
    theme: 'Waking at Kalyan, Demanding Accounts of Every Minute',
    color: 'text-teal-900',
    borderColor: 'border-teal-400',
    bgLight: 'bg-teal-50/80',
    patientQuote: 'Kalyan mein gehri neend mein so raha tha, utha ke bolte hain: "Pura din mein tu kya khata hai, kya peeta hai, uska hisaab dene ka... pura din kya kiya bata mere ko." Yeh mere dimag se delete nahi hoti.',
    repertoryRubrics: [
      'Mind, conscientious about trifles (Lyc Gr 3, Ars Gr 3)',
      'Mind, mortification, ailments after (Lyc Gr 2, Staph Gr 3)',
      'Mind, rudeness, ailments, from (Staph Gr 3)'
    ],
    remedyKeynote: 'Simillimum: Lycopodium 200C (Intercurrent: Staphysagria / Nat-m)'
  }
];

export const VoiceRecordingTimespanPlayer: React.FC<{
  onSelectPhase?: (phase: TimespanPhase) => void;
}> = ({ onSelectPhase }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // An <audio src> cannot send the login header, so fetch the file with it and play from a blob URL.
  const [audioSrc, setAudioSrc] = useState('');
  useEffect(() => {
    let objectUrl = '';
    let cancelled = false;
    apiFetch('/api/audio/recording-16')
      .then(res => (res.ok ? res.blob() : Promise.reject(new Error('audio'))))
      .then(blob => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setAudioSrc(objectUrl);
      })
      .catch(() => { if (!cancelled) setAudioError(true); });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, []);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(1102); // 18m 22s = 1102 seconds
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [isMuted, setIsMuted] = useState(false);
  const [activePhaseId, setActivePhaseId] = useState<string>('phase-1');
  const [audioError, setAudioError] = useState(false);

  // Format seconds to mm:ss
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // Sync active phase based on current time
  useEffect(() => {
    const matched = RECORDING_16_PHASES.find(
      p => currentTime >= p.startSec && currentTime < p.endSec
    );
    if (matched && matched.id !== activePhaseId) {
      setActivePhaseId(matched.id);
      if (onSelectPhase) onSelectPhase(matched);
    }
  }, [currentTime, activePhaseId, onSelectPhase]);

  // Pause audio on unmount to prevent ghost audio playback
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  // Audio event handlers
  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current && audioRef.current.duration) {
      setDuration(Math.floor(audioRef.current.duration));
    }
  };

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.play().then(() => {
        setIsPlaying(true);
      }).catch(err => {
        console.warn('Playback error:', err);
        setAudioError(true);
      });
    }
  };

  const seekTo = (sec: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = sec;
      setCurrentTime(sec);
      if (!isPlaying) {
        audioRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
      }
    } else {
      setCurrentTime(sec);
    }
  };

  const skipSeconds = (delta: number) => {
    if (audioRef.current) {
      const nextTime = Math.min(duration, Math.max(0, audioRef.current.currentTime + delta));
      seekTo(nextTime);
    }
  };

  const changeSpeed = (rate: number) => {
    setPlaybackRate(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  };

  const toggleMute = () => {
    if (audioRef.current) {
      audioRef.current.muted = !isMuted;
      setIsMuted(!isMuted);
    }
  };

  const activePhase = RECORDING_16_PHASES.find(p => p.id === activePhaseId) || RECORDING_16_PHASES[0];

  return (
    <div className="bg-gradient-to-br from-slate-900 via-teal-950 to-slate-900 text-white p-4 rounded-2xl border border-teal-500/30 shadow-xl space-y-4">
      {/* Hidden Native Audio Element connecting to streaming endpoint */}
      <audio
        ref={audioRef}
        src={audioSrc || undefined}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={() => setIsPlaying(false)}
        onError={() => setAudioError(true)}
        preload="metadata"
      />

      {/* Header Info */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-800/40 pb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-600/30 border border-teal-500/40 flex items-center justify-center text-teal-300">
            <Headphones className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase text-teal-300 tracking-wider">
                REAL CONSULTATION AUDIO TIMESPAN
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-200 border border-teal-500/30 font-bold">
                Voice Recording 16 • 18m 22s
              </span>
            </div>
            <p className="text-xs text-slate-300 font-medium">
              Ekram Qureshi (Standard recording 16.mp3) • Total Timespan: 00:00 ➔ 18:22
            </p>
          </div>
        </div>

        {/* Current Time Display & Speed controls */}
        <div className="flex items-center gap-2">
          <div className="bg-black/40 px-3 py-1.5 rounded-xl border border-teal-500/20 font-mono text-sm font-bold text-teal-300">
            {formatTime(currentTime)} <span className="text-slate-500 text-xs">/ {formatTime(duration)}</span>
          </div>

          <div className="flex items-center bg-black/40 rounded-xl border border-teal-500/20 p-1 text-[11px] font-bold">
            {[1.0, 1.25, 1.5].map(rate => (
              <button
                key={rate}
                type="button"
                onClick={() => changeSpeed(rate)}
                className={`px-2 py-0.5 rounded-lg transition-all ${
                  playbackRate === rate
                    ? 'bg-teal-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={toggleMute}
            className="p-1.5 hover:bg-white/10 rounded-lg text-slate-300 hover:text-white transition-colors"
            title={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Main Interactive Audio Scrubber & Controls */}
      <div className="space-y-2">
        {/* Scrubber Track */}
        <div className="relative w-full group">
          <input
            type="range"
            min={0}
            max={duration || 1102}
            value={currentTime}
            onChange={e => seekTo(Number(e.target.value))}
            className="w-full h-2.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-teal-400 focus:outline-hidden"
          />

          {/* Timespan Segment Markers along Track */}
          <div className="flex justify-between text-[10px] text-slate-400 font-mono pt-1">
            <span>00:00</span>
            <span>03:00 (P2)</span>
            <span>06:00 (P3)</span>
            <span>09:00 (P4)</span>
            <span>12:00 (P5)</span>
            <span>15:00 (P6)</span>
            <span>18:22</span>
          </div>
        </div>

        {/* Player Controls Bar */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => skipSeconds(-10)}
              className="p-2 hover:bg-white/10 rounded-xl text-slate-300 hover:text-white transition-all text-xs flex items-center gap-1 font-bold"
              title="Rewind 10 seconds"
            >
              <RotateCcw className="w-4 h-4" />
              <span>10s</span>
            </button>

            <button
              type="button"
              onClick={togglePlay}
              className="px-5 py-2 bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-600 hover:to-emerald-600 text-slate-950 rounded-xl text-xs font-black shadow-lg shadow-teal-500/30 flex items-center gap-2 cursor-pointer transition-all active:scale-95"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-4 h-4 fill-slate-950" />
                  <span>PAUSE AUDIO</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-slate-950" />
                  <span>PLAY VOICE RECORDING</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => skipSeconds(10)}
              className="p-2 hover:bg-white/10 rounded-xl text-slate-300 hover:text-white transition-all text-xs flex items-center gap-1 font-bold"
              title="Forward 10 seconds"
            >
              <RotateCw className="w-4 h-4" />
              <span>10s</span>
            </button>
          </div>

          <div className="text-[11px] text-teal-300/80 font-medium hidden sm:block">
            Phase {activePhase.phaseNum} Active: <strong className="text-white">{activePhase.title}</strong>
          </div>
        </div>
      </div>

      {/* 6 Clickable Timespan Phases Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 pt-2">
        {RECORDING_16_PHASES.map(phase => {
          const isActive = activePhaseId === phase.id;
          return (
            <button
              key={phase.id}
              type="button"
              onClick={() => seekTo(phase.startSec)}
              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer relative flex flex-col justify-between ${
                isActive
                  ? 'bg-teal-500/20 border-teal-400 ring-2 ring-teal-400/50 shadow-md'
                  : 'bg-black/30 border-slate-700/60 hover:bg-white/5 hover:border-slate-500'
              }`}
            >
              <div>
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-1">
                  <span>P{phase.phaseNum}</span>
                  <span className="font-bold text-teal-300">{phase.timeRange}</span>
                </div>
                <div className="font-bold text-xs text-white line-clamp-1">
                  {phase.title}
                </div>
              </div>

              <div className="mt-2 flex items-center justify-between text-[10px]">
                <span className="text-teal-400 font-medium">Click to seek ➔</span>
                {isActive && (
                  <span className="w-2 h-2 rounded-full bg-teal-400 animate-ping"></span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Phase Deep Dive Card */}
      <div className="p-3.5 bg-black/40 rounded-xl border border-teal-500/30 space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-md bg-teal-500/30 text-teal-200 border border-teal-500/40 font-mono text-xs font-bold">
              {activePhase.timeRange}
            </span>
            <span className="font-extrabold text-sm text-white">
              {activePhase.title}
            </span>
          </div>
          <span className="text-[11px] font-bold text-teal-300">
            Keynote: {activePhase.remedyKeynote}
          </span>
        </div>

        {/* Verbatim Patient Dialogue */}
        <div className="p-3 bg-white/5 rounded-lg border border-white/10 text-xs italic text-slate-200 leading-relaxed">
          "{activePhase.patientQuote}"
        </div>

        {/* Mapped Classical Rubrics Chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
            <Pill className="w-3 h-3 text-teal-400" />
            Mapped Rubrics:
          </span>
          {activePhase.repertoryRubrics.map((r, i) => (
            <span
              key={i}
              className="text-[10px] px-2 py-0.5 rounded-md bg-teal-950/80 text-teal-200 border border-teal-600/40 font-mono"
            >
              ✓ {r}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
