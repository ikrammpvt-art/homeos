/**
 * When should the live check run next? Pure rules: no React, no network, no timers.
 * Two things decide the wait, multiplied together:
 *  1. need: how many checks in a row found nothing new (busy clinic = check fast, quiet clinic = slow down);
 *  2. health: how quickly the database answers (slow or failing answers = back off to protect it).
 */

export type CheckOutcome = 'changed' | 'quiet' | 'failed' | 'skipped';
export type Load = 'healthy' | 'busy' | 'heavy' | 'overloaded';

export const QUIET_MAX_MS = 10_000;
export const LOADED_MAX_MS = 30_000;
const JITTER = 0.2;
const MIN_DELAY_MS = 500;
/** Healthy checks in a row before the wait is allowed to shrink again (no flapping). */
export const HEALTHY_CHECKS_TO_RECOVER = 3;

const LEVELS: Load[] = ['healthy', 'busy', 'heavy', 'overloaded'];
const FACTOR: Record<Load, number> = { healthy: 1, busy: 2, heavy: 4, overloaded: 8 };

/** Need: 1 s right after activity, then 2 s, 3 s, 5 s, and 10 s once it has been quiet for 20 checks. */
export function baseDelay(quietStreak: number): number {
  if (quietStreak < 5) return 1000;
  if (quietStreak < 10) return 2000;
  if (quietStreak < 15) return 3000;
  if (quietStreak < 20) return 5000;
  return QUIET_MAX_MS;
}

/** Health: how loaded the database looks from how long one check took (smoothed). */
export function loadForDuration(ms: number): Load {
  // Generous limits: a normal check takes a few hundred ms (a cold first one about a second), and clinic
  // networks are often mobile data, so only clearly slow answers count as load.
  if (ms < 1000) return 'healthy';
  if (ms < 2000) return 'busy';
  if (ms < 4000) return 'heavy';
  return 'overloaded';
}

export interface ScheduleState {
  quietStreak: number;
  failStreak: number;
  load: Load;
  healthyRun: number;
  smoothedMs: number;
  /** Timed checks done so far. The first one is a cold start (new connection), so its speed is not judged. */
  checks: number;
}

export const initialSchedule = (): ScheduleState => ({ quietStreak: 0, failStreak: 0, load: 'healthy', healthyRun: 0, smoothedMs: 0, checks: 0 });

/** Something happened (tab shown, network back, own save): go back to the fastest pace. Health is kept. */
export const resetToFast = (s: ScheduleState): ScheduleState => ({ ...s, quietStreak: 0 });

/** Records one finished check. `ms` is how long its database requests took. A skipped check changes nothing. */
export function afterCheck(s: ScheduleState, outcome: CheckOutcome, ms: number): ScheduleState {
  if (outcome === 'skipped') return s;

  if (outcome === 'failed') {
    // Any failure is the strongest overload signal; the next successes must prove it is healthy again.
    return { ...s, failStreak: s.failStreak + 1, load: 'overloaded', healthyRun: 0, smoothedMs: Math.max(s.smoothedMs, 4000) };
  }

  if (s.checks === 0) {
    // Warm-up: count what it found, but do not judge the database by a cold first request.
    return { ...s, quietStreak: outcome === 'changed' ? 0 : s.quietStreak + 1, failStreak: 0, checks: 1 };
  }

  const smoothedMs = s.smoothedMs ? 0.5 * ms + 0.5 * s.smoothedMs : ms;
  const seen = loadForDuration(smoothedMs);
  const quietStreak = outcome === 'changed' ? 0 : s.quietStreak + 1;
  const worse = LEVELS.indexOf(seen) > LEVELS.indexOf(s.load);
  const better = LEVELS.indexOf(seen) < LEVELS.indexOf(s.load);

  let load = s.load;
  let healthyRun = 0;
  if (worse) load = seen; // slow down at once
  else if (better) {
    healthyRun = s.healthyRun + 1;
    if (healthyRun >= HEALTHY_CHECKS_TO_RECOVER) {
      load = seen; // proved itself: go straight to what the speed says
      healthyRun = 0;
    }
  }
  return { quietStreak, failStreak: 0, load, healthyRun, smoothedMs, checks: s.checks + 1 };
}

/** The wait before the next check, with +/-20% random spread so many tabs do not hit together. */
export function nextPollDelay(s: ScheduleState, random: () => number = Math.random): number {
  const ceiling = s.load === 'healthy' && s.failStreak === 0 ? QUIET_MAX_MS : LOADED_MAX_MS;
  let delay = baseDelay(s.quietStreak) * FACTOR[s.load];
  // Repeated failures wait 5 s, 10 s, 20 s, then the ceiling, however busy the clinic was.
  if (s.failStreak > 0) delay = Math.max(delay, 5000 * 2 ** Math.min(s.failStreak - 1, 3));
  delay = Math.min(delay, ceiling);
  const spread = 1 - JITTER + 2 * JITTER * random();
  return Math.max(MIN_DELAY_MS, Math.round(delay * spread));
}
