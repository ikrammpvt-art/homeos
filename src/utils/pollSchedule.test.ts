import { describe, expect, it } from 'vitest';
import {
  afterCheck,
  baseDelay,
  initialSchedule,
  loadForDuration,
  nextPollDelay,
  resetToFast,
  type CheckOutcome,
  type ScheduleState,
} from './pollSchedule';

const mid = () => 0.5; // no jitter: 0.8 + 0.4 * 0.5 = 1
// The first check is warm-up (its speed is not judged), so tests start after it.
const warm = (): ScheduleState => ({ ...initialSchedule(), checks: 1 });

function run(s: ScheduleState, outcome: CheckOutcome, ms: number, times: number) {
  let out = s;
  for (let i = 0; i < times; i++) out = afterCheck(out, outcome, ms);
  return out;
}

describe('baseDelay (need)', () => {
  it('follows the ladder 1 s, 2 s, 3 s, 5 s, 10 s', () => {
    const at = (n: number) => baseDelay(n);
    expect([at(0), at(4)]).toEqual([1000, 1000]);
    expect([at(5), at(9)]).toEqual([2000, 2000]);
    expect([at(10), at(14)]).toEqual([3000, 3000]);
    expect([at(15), at(19)]).toEqual([5000, 5000]);
    expect([at(20), at(500)]).toEqual([10000, 10000]);
  });
});

describe('loadForDuration (health)', () => {
  it('maps check speed to a load tier', () => {
    expect(loadForDuration(120)).toBe('healthy');
    expect(loadForDuration(999)).toBe('healthy');
    expect(loadForDuration(1000)).toBe('busy');
    expect(loadForDuration(1999)).toBe('busy');
    expect(loadForDuration(2000)).toBe('heavy');
    expect(loadForDuration(3999)).toBe('heavy');
    expect(loadForDuration(4000)).toBe('overloaded');
  });
});

describe('nextPollDelay', () => {
  it('starts at 1 s and never exceeds 10 s while healthy', () => {
    let s = warm();
    expect(nextPollDelay(s, mid)).toBe(1000);
    s = run(s, 'quiet', 100, 60);
    expect(s.load).toBe('healthy');
    expect(nextPollDelay(s, mid)).toBe(10000);
  });

  it('reaches the 10 s ceiling after 20 quiet checks', () => {
    const s = run(warm(), 'quiet', 100, 20);
    expect(nextPollDelay(s, mid)).toBe(10000);
    expect(nextPollDelay(run(warm(), 'quiet', 100, 19), mid)).toBe(5000);
  });

  it('multiplies the wait by the load tier and allows up to 30 s under load', () => {
    const busy = run(warm(), 'quiet', 1200, 1); // busy x2
    expect(busy.load).toBe('busy');
    expect(nextPollDelay(busy, mid)).toBe(2000);
    const heavy = run(warm(), 'quiet', 2500, 1); // heavy x4
    expect(nextPollDelay(heavy, mid)).toBe(4000);
    const slowQuiet = run(warm(), 'quiet', 5000, 20); // overloaded x8 on a 10 s base, capped
    expect(slowQuiet.load).toBe('overloaded');
    expect(nextPollDelay(slowQuiet, mid)).toBe(30000);
  });

  it('keeps jitter inside plus or minus 20% and never below the minimum', () => {
    const s = run(warm(), 'quiet', 100, 20); // 10 s base
    expect(nextPollDelay(s, () => 0)).toBe(8000);
    expect(nextPollDelay(s, () => 1)).toBe(12000);
    expect(nextPollDelay(initialSchedule(), () => 0)).toBe(800);
  });
});

describe('afterCheck', () => {
  it('a found change sends the pace back to 1 s', () => {
    let s = run(warm(), 'quiet', 100, 30);
    expect(nextPollDelay(s, mid)).toBe(10000);
    s = afterCheck(s, 'changed', 100);
    expect(s.quietStreak).toBe(0);
    expect(nextPollDelay(s, mid)).toBe(1000);
  });

  it('resetToFast keeps the health reading', () => {
    const s = resetToFast(run(warm(), 'quiet', 2500, 12));
    expect(s.quietStreak).toBe(0);
    expect(s.load).toBe('heavy');
  });

  it('a skipped check changes nothing', () => {
    const s = run(warm(), 'quiet', 100, 7);
    expect(afterCheck(s, 'skipped', 9999)).toBe(s);
  });

  it('steps up at once but steps down only after 3 healthy checks in a row', () => {
    let s = afterCheck(warm(), 'quiet', 2500); // heavy at once
    expect(s.load).toBe('heavy');
    // fast answers pull the smoothed speed down; two better checks are not enough yet
    s = afterCheck(s, 'quiet', 50);
    s = afterCheck(s, 'quiet', 50);
    expect(s.load).toBe('heavy');
    expect(s.healthyRun).toBe(2);
    // the third better check in a row proves it: straight back to what the speed says
    s = afterCheck(s, 'quiet', 50);
    expect(s.load).toBe('healthy');
  });

  it('a slow check in the middle of recovery restarts the count', () => {
    let s = run(afterCheck(warm(), 'quiet', 2500), 'quiet', 50, 2);
    s = afterCheck(s, 'quiet', 3600);
    expect(s.healthyRun).toBe(0);
  });
});

describe('warm-up', () => {
  it('does not judge the database by the cold first check', () => {
    const s = afterCheck(initialSchedule(), 'quiet', 5000);
    expect(s.load).toBe('healthy');
    expect(s.quietStreak).toBe(1);
    expect(afterCheck(s, 'quiet', 100).load).toBe('healthy');
  });
});

describe('failures', () => {
  it('any failure means overloaded and the wait doubles 5 s, 10 s, 20 s, 30 s', () => {
    let s = initialSchedule();
    const waits: number[] = [];
    for (let i = 0; i < 5; i++) {
      s = afterCheck(s, 'failed', 0);
      expect(s.load).toBe('overloaded');
      waits.push(nextPollDelay(s, mid));
    }
    expect(waits).toEqual([8000, 10000, 20000, 30000, 30000]);
  });

  it('recovers on its own once checks succeed quickly again', () => {
    let s = afterCheck(afterCheck(initialSchedule(), 'failed', 0), 'failed', 0);
    expect(s.failStreak).toBe(2);
    s = run(s, 'quiet', 80, 12);
    expect(s.failStreak).toBe(0);
    expect(s.load).toBe('healthy');
    expect(nextPollDelay(s, mid)).toBeLessThanOrEqual(10000);
  });
});
