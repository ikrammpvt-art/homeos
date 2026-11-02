// Authenticator-app codes for platform admins (Supabase MFA, TOTP). The server enforces them
// (server/adminStepUp.js); this file only helps the admin set the app up and type codes.
import { supabase } from './supabaseClient';

export interface AdminMfaStatus {
  level: 'aal1' | 'aal2';
  factorId: string | null; // the admin's confirmed authenticator, or null if none is set up yet
}

export interface AdminMfaEnrollment { factorId: string; qrCode: string; secret: string }

const client = () => {
  if (!supabase) throw new Error('Sign-in is not configured.');
  return supabase;
};

export async function getAdminMfaStatus(): Promise<AdminMfaStatus> {
  const auth = client().auth.mfa;
  const [levelRes, factorsRes] = await Promise.all([auth.getAuthenticatorAssuranceLevel(), auth.listFactors()]);
  if (levelRes.error) throw new Error('Could not check your sign-in code status.');
  if (factorsRes.error) throw new Error('Could not list your authenticator apps.');
  const verified = factorsRes.data.totp.find(f => f.status === 'verified');
  return { level: levelRes.data.currentLevel === 'aal2' ? 'aal2' : 'aal1', factorId: verified?.id ?? null };
}

/** Starts setting up an authenticator app. Removes any half-finished earlier attempt first. */
export async function startAdminMfaEnrollment(): Promise<AdminMfaEnrollment> {
  const auth = client().auth.mfa;
  const factors = await auth.listFactors();
  if (factors.error) throw new Error('Could not list your authenticator apps.');
  for (const f of factors.data.all) {
    if (f.factor_type === 'totp' && f.status !== 'verified') await auth.unenroll({ factorId: f.id });
  }
  const { data, error } = await auth.enroll({ factorType: 'totp', friendlyName: 'HomeOS admin', issuer: 'HomeOS' });
  if (error || !data) throw new Error('Could not start the authenticator setup. Try again.');
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

export const isSixDigitCode = (code: string) => /^\d{6}$/.test(code);

/** Checks a 6-digit code. On success Supabase replaces the session with a confirmed (aal2) one. */
export async function verifyAdminCode(factorId: string, code: string): Promise<void> {
  if (!isSixDigitCode(code)) throw new Error('Enter the 6-digit code from your authenticator app.');
  const { error } = await client().auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw new Error('That code did not work. Check the time on your phone and try the newest code.');
}

// ---- fresh code for risky actions -------------------------------------------------------------
// The admin panel registers a prompt; a request the server refused with STEP_UP_REQUIRED asks for
// a code once and is then sent again.

type StepUpPrompt = () => Promise<boolean>;
let prompt: StepUpPrompt | null = null;

export function registerStepUpPrompt(fn: StepUpPrompt | null) {
  prompt = fn;
}

export async function requestStepUp(): Promise<boolean> {
  return prompt ? prompt() : false;
}
