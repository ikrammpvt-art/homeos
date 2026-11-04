// Rules for the floating voice-recording pill: its clock, where it may sit, and when a press is a drag.

/** 4 -> "0:04", 75 -> "1:15", 3600 -> "60:00" (recordings stop at one hour). */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }

/** Keeps the pill fully on screen, `margin` px from every edge. */
export function clampPosition(pos: Point, pill: Size, viewport: Size, margin = 12): Point {
  const maxX = Math.max(margin, viewport.width - pill.width - margin);
  const maxY = Math.max(margin, viewport.height - pill.height - margin);
  return {
    x: Math.min(Math.max(pos.x, margin), maxX),
    y: Math.min(Math.max(pos.y, margin), maxY),
  };
}

/** A press becomes a drag once the pointer has moved this far, so a tap still opens the pill. */
export const DRAG_THRESHOLD = 6;
export const isDrag = (dx: number, dy: number, threshold = DRAG_THRESHOLD): boolean => Math.hypot(dx, dy) >= threshold;

/** Microphone loudness (average of the analyser's 0-255 bins) as 0..1 for the animations. */
export const levelFromAverage = (avg: number): number => Math.min(1, Math.max(0, (avg - 6) / 44));

/**
 * Island position is its top-centre point, so it grows evenly to both sides when it expands.
 * Keeps the widest (expanded) island fully on screen.
 */
export function clampCenter(pos: Point, island: Size, viewport: Size, margin = 12): Point {
  const half = island.width / 2;
  const minX = margin + half, maxX = Math.max(minX, viewport.width - margin - half);
  const maxY = Math.max(margin, viewport.height - island.height - margin);
  return { x: Math.min(Math.max(pos.x, minX), maxX), y: Math.min(Math.max(pos.y, margin), maxY) };
}

/** Home spot of the island: top centre, just under the 56 px top bar. */
export const islandHome = (viewport: Size): Point => ({ x: viewport.width / 2, y: 64 });

/** Dropped this close to home, the island snaps back into place. */
export const SNAP_RADIUS = 90;
export const isNear = (a: Point, b: Point, radius = SNAP_RADIUS): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= radius;
