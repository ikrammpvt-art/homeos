import React, { useState } from 'react';
import { cleanPhone, indianMobile, phoneProblem } from '../utils/patientForm';
import { useAuth } from '../context/AuthContext';

type Mode = 'signin' | 'signup' | 'reset';

const inputClass =
  'w-full h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:border-teal-700';
const labelClass = 'block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1';
const primaryButton =
  'w-full h-11 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed';
const secondaryButton =
  'w-full h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed';
const linkButton =
  'min-h-11 px-1 text-sm font-medium text-teal-700 dark:text-teal-400 hover:text-teal-900 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded';

const Field: React.FC<{
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}> = ({ id, label, hint, children }) => (
  <div>
    <label htmlFor={id} className={labelClass}>{label}</label>
    {children}
    {hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
  </div>
);

/** Sign in, create a clinic account, or reset a password. Used on the login screen and in the login modal. */
export const AuthPanel: React.FC<{ onDone?: () => void }> = ({ onDone }) => {
  const { signInWithPassword, signUpDoctor, signInWithGoogle, sendPasswordReset, authNotice } = useAuth();

  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [clinicName, setClinicName] = useState('');
  const [phone, setPhone] = useState('');
  const [registrationNo, setRegistrationNo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const switchMode = (next: Mode) => {
    setMode(next);
    setError('');
    setNotice('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!email.trim()) return setError('Enter your email address.');
    if (mode !== 'reset' && !password) return setError('Enter your password.');
    if (mode === 'signup') {
      if (!doctorName.trim()) return setError('Enter your name.');
      if (!clinicName.trim()) return setError('Enter your clinic name.');
      const phoneIssue = phoneProblem(phone);
      if (phoneIssue) return setError(phoneIssue);
    }

    setBusy(true);
    try {
      const result =
        mode === 'signin'
          ? await signInWithPassword(email, password)
          : mode === 'signup'
            ? await signUpDoctor({ email, password, doctorName, clinicName, phone: indianMobile(phone), registrationNo })
            : await sendPasswordReset(email);
      if (!result.success) setError(result.message);
      else if (mode === 'reset' || ('needsEmailConfirmation' in result && result.needsEmailConfirmation)) setNotice(result.message);
      else onDone?.();
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const result = await signInWithGoogle();
      if (!result.success) setError(result.message);
    } catch {
      setError('Could not reach Google sign-in. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const title = mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create your clinic account' : 'Reset your password';

  return (
    <div className="w-full">
      <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">{title}</h1>
      <p className="mt-1 mb-5 text-sm text-slate-600 dark:text-slate-400">
        {mode === 'signin' && 'Doctors and front desk staff use the email and password set up for them.'}
        {mode === 'signup' && 'For a doctor starting a new clinic. Front desk staff are added later by the doctor.'}
        {mode === 'reset' && 'We will email you a link to choose a new password.'}
      </p>

      <form onSubmit={submit} className="space-y-4" noValidate>
        {mode === 'signup' && (
          <>
            <Field id="auth-name" label="Your name">
              <input id="auth-name" className={inputClass} value={doctorName} onChange={e => setDoctorName(e.target.value)} autoComplete="name" />
            </Field>
            <Field id="auth-clinic" label="Clinic name">
              <input id="auth-clinic" className={inputClass} value={clinicName} onChange={e => setClinicName(e.target.value)} autoComplete="organization" />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field id="auth-phone" label="Phone (optional)">
                <input id="auth-phone" type="tel" className={inputClass} value={phone} onChange={e => setPhone(cleanPhone(e.target.value))} inputMode="tel" placeholder="10-digit mobile" autoComplete="tel" />
              </Field>
              <Field id="auth-reg" label="Registration no. (optional)">
                <input id="auth-reg" className={inputClass} value={registrationNo} onChange={e => setRegistrationNo(e.target.value)} />
              </Field>
            </div>
          </>
        )}

        <Field id="auth-email" label="Email">
          <input id="auth-email" type="email" inputMode="email" className={inputClass} value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
        </Field>

        {mode !== 'reset' && (
          <Field id="auth-password" label="Password" hint={mode === 'signup' ? 'At least 8 characters.' : undefined}>
            <input
              id="auth-password"
              type="password"
              className={inputClass}
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            />
          </Field>
        )}

        {authNotice && !error && (
          <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{authNotice}</p>
        )}
        {error && (
          <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error}</p>
        )}
        {notice && (
          <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{notice}</p>
        )}

        <button type="submit" className={primaryButton} disabled={busy}>
          {busy ? 'Please wait' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create clinic account' : 'Send reset link'}
        </button>
      </form>

      {mode !== 'reset' && (
        <div className="mt-4">
          <div className="flex items-center gap-3 mb-4" aria-hidden="true">
            <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
            <span className="text-xs text-slate-500">or</span>
            <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
          </div>
          <button type="button" className={secondaryButton} onClick={google} disabled={busy}>
            Continue with Google
          </button>
          {mode === 'signin' && (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              New to HomeoOS? Create a clinic account first. Google sign-in then asks for your clinic name.
            </p>
          )}
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4">
        {mode === 'signin' ? (
          <>
            <button type="button" className={linkButton} onClick={() => switchMode('reset')}>Forgot password</button>
            <button type="button" className={linkButton} onClick={() => switchMode('signup')}>Create a clinic account</button>
          </>
        ) : (
          <button type="button" className={linkButton} onClick={() => switchMode('signin')}>Back to sign in</button>
        )}
      </div>
    </div>
  );
};
