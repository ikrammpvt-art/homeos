import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Maximize2, Pause, Play, Square } from 'lucide-react';
import { clampCenter, formatClock, isDrag, isNear, islandHome, type Point } from '../../utils/voicePill';

export type PillState = 'listening' | 'speaking' | 'paused' | 'analyzing';

interface Props {
  state: PillState;
  /** Whose consultation is being recorded; read out to screen readers and shown on hover. */
  patientName: string;
  seconds: number;
  /** Current loudness 0..1, read every frame for the ring animation. */
  getLevel: () => number;
  /** Set when the island was made by dragging the window header: it follows that pointer until release. */
  followFrom?: Point | null;
  /** The window's box at the moment Minimize was pressed: the island grows out of it. */
  morphFrom?: DOMRect | null;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  /** Open the full window; gets the island's box so the window can grow out of it. */
  onExpand: (from: DOMRect | null) => void;
}

// Only where the island sits is remembered (its top-centre point); nothing about the patient or recording.
const POS_KEY = 'homeos_voice_island_pos';
const LABEL: Record<PillState, string> = { listening: 'Listening', speaking: 'Speaking', paused: 'Paused', analyzing: 'Analyzing' };
// Widest the island gets when open; used to keep it on screen near the edges.
const OPEN_SIZE = { width: 340, height: 52 };
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

const readSaved = (): Point | null => {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  } catch { return null; }
};
const save = (p: Point) => { try { localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch { /* storage blocked: the place is just not remembered */ } };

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

  return (
    <svg viewBox="0 0 32 32" className="w-7 h-7 shrink-0" aria-hidden="true">
      <circle ref={halo} cx="16" cy="16" r="9" fill="currentColor" className="voice-scale" style={{ opacity: 0 }} />
      <circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4.2 3.2" strokeLinecap="round"
        className={state === 'paused' ? '' : state === 'analyzing' ? 'voice-spin voice-spin-fast' : 'voice-spin'} opacity={state === 'paused' ? 0.55 : 0.9} />
      <circle ref={dot} cx="16" cy="16" r="3.6" fill={state === 'paused' ? '#f2c27a' : 'currentColor'} className="voice-scale" />
    </svg>
  );
};

/** Content that slides open sideways when the island expands (CSS grid 0fr -> 1fr, so it animates its real width). */
const Reveal: React.FC<{ open: boolean; children: React.ReactNode }> = ({ open, children }) => (
  <span className="island-reveal grid" style={{ gridTemplateColumns: open ? '1fr' : '0fr' }} aria-hidden={!open || undefined}>
    <span className={`min-w-0 overflow-hidden flex items-center transition-opacity duration-200 ${open ? 'opacity-100 delay-75' : 'opacity-0'}`}>{children}</span>
  </span>
);

/**
 * "Dynamic island" for a minimised recording: a small black capsule at the top centre with the ring and the
 * clock. It grows from its centre to show the controls on hover, keyboard focus or a tap, and shrinks back.
 * Hold and drag it anywhere; dropped near the top centre it snaps home.
 */
export const VoiceRecordingPill: React.FC<Props> = ({ state, patientName, seconds, getLevel, followFrom, morphFrom, onPause, onResume, onStop, onExpand }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Point>(() => clampCenter(readSaved() || islandHome(viewport()), OPEN_SIZE, viewport()));
  const [gliding, setGliding] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const drag = useRef<{ start: Point; from: Point; moved: boolean; touch: boolean } | null>(null);
  const suppressClick = useRef(false);
  const busy = state === 'analyzing';
  const open = !busy && (hovered || focused || pinned || state === 'paused');

  const place = (p: Point) => setPos(clampCenter(p, OPEN_SIZE, viewport()));

  // A tap opened it on a touch screen: close again after a few quiet seconds.
  useEffect(() => {
    if (!pinned) return;
    const t = setTimeout(() => setPinned(false), 4500);
    return () => clearTimeout(t);
  }, [pinned]);

  useEffect(() => {
    const onResize = () => setPos(p => clampCenter(p, OPEN_SIZE, viewport()));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Grow out of the window that was just minimised (skipped when motion is turned off).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !morphFrom || reducedMotion() || !el.animate) return;
    const to = el.getBoundingClientRect();
    const dx = morphFrom.left + morphFrom.width / 2 - (to.left + to.width / 2);
    const dy = morphFrom.top + morphFrom.height / 2 - (to.top + to.height / 2);
    el.animate(
      [
        { transform: `translate(calc(-50% + ${dx}px), ${dy}px) scale(${morphFrom.width / to.width}, ${morphFrom.height / to.height})`, borderRadius: '16px', opacity: 0.35 },
        { transform: 'translate(-50%, 0) scale(1, 1)', borderRadius: '999px', opacity: 1 },
      ],
      { duration: 460, easing: 'cubic-bezier(.2,.9,.25,1.04)' },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dropped near the top centre: glide back home. Anywhere else: stay there.
  const finishDrop = (p: Point) => {
    const home = clampCenter(islandHome(viewport()), OPEN_SIZE, viewport());
    const snap = isNear(p, home) && (p.x !== home.x || p.y !== home.y);
    if (snap) { setGliding(true); setTimeout(() => setGliding(false), 320); }
    const final = snap ? home : p;
    setPos(final);
    save(final);
  };

  // Made by dragging the window header: follow that same pointer until it is released.
  useEffect(() => {
    if (!followFrom) return;
    const at = (x: number, y: number) => clampCenter({ x, y: y - 24 }, OPEN_SIZE, viewport());
    let last = at(followFrom.x, followFrom.y);
    setPos(last);
    const move = (e: PointerEvent) => { last = at(e.clientX, e.clientY); setPos(last); };
    const up = () => { finishDrop(last); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followFrom]);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-island-action]')) return;
    drag.current = { start: { x: e.clientX, y: e.clientY }, from: pos, moved: false, touch: e.pointerType !== 'mouse' };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.start.x, dy = e.clientY - d.start.y;
    if (!d.moved && !isDrag(dx, dy)) return;
    // Capture only once it is really a drag, so a plain tap still reaches the buttons.
    if (!d.moved) { try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* pointer gone: drag without capture */ } }
    d.moved = true;
    place({ x: d.from.x + dx, y: d.from.y + dy });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    suppressClick.current = true;
    finishDrop(clampCenter({ x: d.from.x + e.clientX - d.start.x, y: d.from.y + e.clientY - d.start.y }, OPEN_SIZE, viewport()));
  };

  // Arrow keys move the island for people using a keyboard (Shift moves further).
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 40 : 12;
    const delta: Record<string, Point> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } };
    const d = delta[e.key];
    if (!d) return;
    e.preventDefault();
    const next = clampCenter({ x: pos.x + d.x, y: pos.y + d.y }, OPEN_SIZE, viewport());
    setPos(next); save(next);
  };

  const expand = () => onExpand(ref.current?.getBoundingClientRect() || null);
  const iconBtn = 'w-9 h-9 shrink-0 flex items-center justify-center rounded-full text-white/80 hover:text-white hover:bg-white/10 cursor-pointer transition-colors';

  return (
    <div
      ref={ref}
      role="group"
      aria-label={`Voice recording for ${patientName}`}
      title={`Recording for ${patientName}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { drag.current = null; }}
      onPointerEnter={e => { if (e.pointerType === 'mouse') setHovered(true); }}
      onPointerLeave={e => { if (e.pointerType === 'mouse') setHovered(false); }}
      onFocus={() => setFocused(true)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setFocused(false); }}
      onKeyDown={onKeyDown}
      style={{ left: pos.x, top: pos.y, transform: 'translateX(-50%)', touchAction: 'none', transition: gliding ? 'left .3s cubic-bezier(.2,.9,.25,1), top .3s cubic-bezier(.2,.9,.25,1)' : undefined }}
      className={`no-print voice-island fixed z-[60] flex items-center h-12 rounded-full bg-[#0b0b0c] text-white border border-white/10 shadow-[0_18px_40px_-14px_rgba(0,0,0,.6)] select-none cursor-grab active:cursor-grabbing transition-[padding] duration-300 ${open ? 'pl-2 pr-1.5' : 'pl-2 pr-3.5'}`}
    >
      <button
        type="button"
        onClick={() => {
          if (suppressClick.current) { suppressClick.current = false; return; }
          // Touch has no hover: the first tap opens the island, the next tap opens the window.
          if (!open && !busy) { setPinned(true); return; }
          expand();
        }}
        aria-label={`${LABEL[state]}, ${formatClock(seconds)}, recording for ${patientName}. Open the voice window. Drag to move, or use the arrow keys.`}
        className="flex items-center gap-2.5 h-11 pl-0.5 rounded-full cursor-[inherit] focus-visible:outline-white"
      >
        <VoiceRing state={state} getLevel={getLevel} />
        <Reveal open={open || busy}>
          <span className="text-[15px] font-medium tracking-[-0.01em] whitespace-nowrap pr-1" aria-live="polite">{LABEL[state]}{busy ? '…' : ''}</span>
        </Reveal>
        <span className="text-[15px] tabular-nums text-white/60 min-w-[3.4ch]">{formatClock(seconds)}</span>
      </button>
      {!busy && (
        <Reveal open={open}>
          <span className="w-px h-6 bg-white/15 mx-1.5 shrink-0" aria-hidden="true" />
          {state === 'paused' ? (
            <button type="button" data-island-action onClick={onResume} tabIndex={open ? 0 : -1} className={iconBtn} aria-label="Resume recording" title="Resume">
              <Play className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            <button type="button" data-island-action onClick={onPause} tabIndex={open ? 0 : -1} className={iconBtn} aria-label="Pause recording" title="Pause">
              <Pause className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <button type="button" data-island-action onClick={onStop} tabIndex={open ? 0 : -1} className={iconBtn} aria-label="Stop and analyze" title="Stop and analyze">
            <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
          </button>
          <button type="button" data-island-action onClick={expand} tabIndex={open ? 0 : -1} className={iconBtn} aria-label="Open the voice window" title="Open">
            <Maximize2 className="w-4 h-4" aria-hidden="true" />
          </button>
        </Reveal>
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
