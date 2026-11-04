import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pause, Play, Square } from 'lucide-react';
import { clampPosition, formatClock, isDrag, type Point } from '../../utils/voicePill';

export type PillState = 'listening' | 'speaking' | 'paused' | 'analyzing';

interface Props {
  state: PillState;
  seconds: number;
  /** Current loudness 0..1, read every frame for the ring animation. */
  getLevel: () => number;
  /** Set when the pill was made by dragging the window header: it follows that pointer until release. */
  followFrom?: Point | null;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onExpand: () => void;
}

// Only where the pill sits is remembered; nothing about the patient or the recording.
const POS_KEY = 'homeos_voice_pill_pos';
const LABEL: Record<PillState, string> = { listening: 'Listening', speaking: 'Speaking', paused: 'Paused', analyzing: 'Analyzing' };

const readSaved = (): Point | null => {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  } catch { return null; }
};

/** Animated ring: dashed circle that turns while recording, centre dot and halo that grow with the voice. */
const VoiceRing: React.FC<{ state: PillState; getLevel: () => number }> = ({ state, getLevel }) => {
  const dot = useRef<SVGCircleElement>(null);
  const halo = useRef<SVGCircleElement>(null);
  useEffect(() => {
    let raf = 0, smooth = 0;
    const tick = () => {
      const target = state === 'speaking' || state === 'listening' ? getLevel() : 0;
      smooth += (target - smooth) * 0.25;
      if (dot.current) dot.current.style.transform = `scale(${1 + smooth * 0.55})`;
      if (halo.current) { halo.current.style.opacity = String(smooth * 0.55); halo.current.style.transform = `scale(${0.7 + smooth * 0.5})`; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, getLevel]);

  const turning = state !== 'paused';
  return (
    <svg viewBox="0 0 32 32" className="w-8 h-8 shrink-0" aria-hidden="true">
      <circle ref={halo} cx="16" cy="16" r="9" fill="currentColor" className="voice-scale" style={{ opacity: 0 }} />
      <circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4.2 3.2" strokeLinecap="round"
        className={turning ? (state === 'analyzing' ? 'voice-spin voice-spin-fast' : 'voice-spin') : ''} opacity={state === 'paused' ? 0.55 : 0.9} />
      <circle ref={dot} cx="16" cy="16" r="3.6" fill={state === 'paused' ? '#f2c27a' : 'currentColor'} className="voice-scale" />
    </svg>
  );
};

/**
 * Floating pill shown while the voice window is minimised. Hold and drag to move it anywhere on screen;
 * a tap on the name and timer opens the full window again.
 */
export const VoiceRecordingPill: React.FC<Props> = ({ state, seconds, getLevel, followFrom, onPause, onResume, onStop, onExpand }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Point>(() => readSaved() || { x: window.innerWidth - 300, y: window.innerHeight - 120 });
  const drag = useRef<{ start: Point; from: Point; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const size = () => ({ width: ref.current?.offsetWidth || 260, height: ref.current?.offsetHeight || 56 });
  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
  const place = (p: Point) => setPos(clampPosition(p, size(), viewport()));
  const save = (p: Point) => { try { localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch { /* storage full or blocked: position is just not remembered */ } };

  // Keep it on screen after the window is resized or a phone is rotated.
  useLayoutEffect(() => {
    place(pos);
    const onResize = () => setPos(p => clampPosition(p, size(), viewport()));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Made by dragging the window header: follow that same pointer until it is released.
  useEffect(() => {
    if (!followFrom) return;
    const { width, height } = size();
    const at = (x: number, y: number) => clampPosition({ x: x - width / 2, y: y - height / 2 }, { width, height }, viewport());
    setPos(at(followFrom.x, followFrom.y));
    let last = at(followFrom.x, followFrom.y);
    const move = (e: PointerEvent) => { last = at(e.clientX, e.clientY); setPos(last); };
    const up = () => { save(last); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followFrom]);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-pill-action]')) return;
    drag.current = { start: { x: e.clientX, y: e.clientY }, from: pos, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.start.x, dy = e.clientY - d.start.y;
    if (!d.moved && !isDrag(dx, dy)) return;
    // Capture only once it is really a drag, so a plain tap still reaches the open button.
    if (!d.moved) { try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* pointer already gone: keep dragging without capture */ } }
    d.moved = true;
    place({ x: d.from.x + dx, y: d.from.y + dy });
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) { suppressClick.current = true; setPos(p => { save(p); return p; }); }
  };

  // Arrow keys move the pill for people using a keyboard (Shift moves further).
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 40 : 12;
    const delta: Record<string, Point> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } };
    const d = delta[e.key];
    if (!d) return;
    e.preventDefault();
    const next = clampPosition({ x: pos.x + d.x, y: pos.y + d.y }, size(), viewport());
    setPos(next); save(next);
  };

  const busy = state === 'analyzing';
  const iconBtn = 'w-9 h-9 flex items-center justify-center rounded-full text-white/80 hover:text-white hover:bg-white/10 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-default';

  return (
    <div
      ref={ref}
      role="group"
      aria-label="Voice recording"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      style={{ left: pos.x, top: pos.y, touchAction: 'none' }}
      className="no-print voice-pill fixed z-[60] flex items-center gap-1 pl-2 pr-1.5 py-1.5 rounded-full bg-[#0b0b0c] text-white border border-white/10 shadow-[0_18px_40px_-12px_rgba(0,0,0,.55)] select-none cursor-grab active:cursor-grabbing"
    >
      <button
        type="button"
        onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } onExpand(); }}
        aria-label={`${LABEL[state]}, ${formatClock(seconds)}. Open the voice window. Drag to move, or use the arrow keys.`}
        className="flex items-center gap-3 pl-1 pr-3 min-h-11 rounded-full cursor-[inherit] focus-visible:outline-white"
      >
        <VoiceRing state={state} getLevel={getLevel} />
        <span className="text-[17px] font-medium tracking-[-0.01em]" aria-live="polite">{LABEL[state]}{busy ? '…' : ''}</span>
        <span className="text-[17px] tabular-nums text-white/55 min-w-[3.2ch]">{formatClock(seconds)}</span>
      </button>
      {!busy && (
        <>
          <span className="w-px h-6 bg-white/15 mx-0.5" aria-hidden="true" />
          {state === 'paused' ? (
            <button type="button" data-pill-action onClick={onResume} className={iconBtn} aria-label="Resume recording" title="Resume">
              <Play className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            <button type="button" data-pill-action onClick={onPause} className={iconBtn} aria-label="Pause recording" title="Pause">
              <Pause className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <button type="button" data-pill-action onClick={onStop} className={iconBtn} aria-label="Stop and analyze" title="Stop and analyze">
            <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
};

/** Live waveform for the full window: bars follow the real loudness instead of two fixed heights. */
export const VoiceWave: React.FC<{ getLevel: () => number; paused: boolean; bars?: number }> = ({ getLevel, paused, bars = 28 }) => {
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0, smooth = 0;
    const els = () => Array.from(wrap.current?.children || []) as HTMLElement[];
    const tick = (t: number) => {
      smooth += ((paused ? 0 : getLevel()) - smooth) * 0.2;
      els().forEach((el, i) => {
        const wave = 0.55 + 0.45 * Math.sin(t / 170 + i * 0.7) * Math.cos(t / 410 + i * 0.33);
        const h = 4 + smooth * 44 * Math.abs(wave) + (paused ? 0 : 2 * Math.abs(Math.sin(t / 900 + i)));
        el.style.height = `${h.toFixed(1)}px`;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [getLevel, paused]);
  return (
    <div ref={wrap} className="flex items-center justify-center gap-1.5 h-14" aria-hidden="true">
      {Array.from({ length: bars }, (_, i) => (
        <span key={i} className={`w-1.5 rounded-full ${paused ? 'bg-amber-400/50' : 'bg-gradient-to-t from-[#0f6e74] to-[#8fc6cc]'}`} style={{ height: 4 }} />
      ))}
    </div>
  );
};
