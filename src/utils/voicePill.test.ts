import { describe, expect, it } from 'vitest';
import { clampCenter, clampPosition, formatClock, isDrag, isNear, islandHome, levelFromAverage } from './voicePill';

describe('voicePill', () => {
  it('shows minutes and seconds', () => {
    expect(formatClock(4)).toBe('0:04');
    expect(formatClock(75)).toBe('1:15');
    expect(formatClock(3600)).toBe('60:00');
    expect(formatClock(-3)).toBe('0:00');
  });

  it('keeps the pill on screen', () => {
    const pill = { width: 240, height: 56 }, screen = { width: 1000, height: 700 };
    expect(clampPosition({ x: -50, y: -50 }, pill, screen)).toEqual({ x: 12, y: 12 });
    expect(clampPosition({ x: 2000, y: 2000 }, pill, screen)).toEqual({ x: 748, y: 632 });
    expect(clampPosition({ x: 300, y: 200 }, pill, screen)).toEqual({ x: 300, y: 200 });
  });

  it('treats small movements as a tap', () => {
    expect(isDrag(2, 3)).toBe(false);
    expect(isDrag(5, 5)).toBe(true);
  });

  it('turns loudness into 0..1', () => {
    expect(levelFromAverage(0)).toBe(0);
    expect(levelFromAverage(28)).toBe(0.5);
    expect(levelFromAverage(255)).toBe(1);
  });

  it('keeps the expanded island on screen, measured from its centre', () => {
    const island = { width: 300, height: 48 }, screen = { width: 1000, height: 700 };
    expect(clampCenter({ x: 0, y: 0 }, island, screen)).toEqual({ x: 162, y: 12 });
    expect(clampCenter({ x: 990, y: 690 }, island, screen)).toEqual({ x: 838, y: 640 });
  });

  it('snaps home near the top centre only', () => {
    const home = islandHome({ width: 1000, height: 700 });
    expect(home).toEqual({ x: 500, y: 64 });
    expect(isNear({ x: 540, y: 100 }, home)).toBe(true);
    expect(isNear({ x: 700, y: 400 }, home)).toBe(false);
  });
});
