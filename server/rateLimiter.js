// In-memory rate limiting & brute force defense for staff PIN authentication
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes

// Map of key -> { failedAttempts: number, lockoutUntil: number, lastAttempt: number }
const attemptsStore = new Map();

// Periodically clean up records older than 1 hour to prevent memory growth
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, data] of attemptsStore.entries()) {
    if (now - data.lastAttempt > 60 * 60 * 1000 && now > data.lockoutUntil) {
      attemptsStore.delete(key);
    }
  }
}, 10 * 60 * 1000);
cleanupTimer.unref?.();

export function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '127.0.0.1';
}

export function getRateLimitStatus(req, clinicCode) {
  const ip = getClientIp(req);
  const key = `${ip}:${(clinicCode || 'GENERIC').toUpperCase()}`;
  const now = Date.now();

  const record = attemptsStore.get(key) || { failedAttempts: 0, lockoutUntil: 0, lastAttempt: now };

  if (record.lockoutUntil > now) {
    const remainingSeconds = Math.ceil((record.lockoutUntil - now) / 1000);
    return {
      isLocked: true,
      remainingSeconds,
      failedAttempts: record.failedAttempts,
      attemptsRemaining: 0,
    };
  }

  // If lockout expired, reset attempts
  if (record.lockoutUntil > 0 && record.lockoutUntil <= now) {
    record.failedAttempts = 0;
    record.lockoutUntil = 0;
    attemptsStore.set(key, record);
  }

  return {
    isLocked: false,
    remainingSeconds: 0,
    failedAttempts: record.failedAttempts,
    attemptsRemaining: Math.max(0, MAX_FAILED_ATTEMPTS - record.failedAttempts),
  };
}

export function recordFailedAttempt(req, clinicCode) {
  const ip = getClientIp(req);
  const key = `${ip}:${(clinicCode || 'GENERIC').toUpperCase()}`;
  const now = Date.now();

  let record = attemptsStore.get(key);
  if (!record) {
    record = { failedAttempts: 0, lockoutUntil: 0, lastAttempt: now };
  }

  record.failedAttempts += 1;
  record.lastAttempt = now;

  let isLocked = false;
  let remainingSeconds = 0;

  if (record.failedAttempts >= MAX_FAILED_ATTEMPTS) {
    record.lockoutUntil = now + LOCKOUT_DURATION_MS;
    isLocked = true;
    remainingSeconds = Math.ceil(LOCKOUT_DURATION_MS / 1000);
  }

  attemptsStore.set(key, record);

  return {
    isLocked,
    remainingSeconds,
    failedAttempts: record.failedAttempts,
    attemptsRemaining: Math.max(0, MAX_FAILED_ATTEMPTS - record.failedAttempts),
  };
}

export function recordSuccessfulAttempt(req, clinicCode) {
  const ip = getClientIp(req);
  const key = `${ip}:${(clinicCode || 'GENERIC').toUpperCase()}`;
  attemptsStore.delete(key);
}
