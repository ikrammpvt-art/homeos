import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  getAdminMfaStatus, startAdminMfaEnrollment, verifyAdminCode, registerStepUpPrompt, isSixDigitCode,
  type AdminMfaEnrollment,
} from '../services/adminMfa';
import { supabase } from '../services/supabaseClient';

const inputClass = 'w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-lg tracking-[0.3em] font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700';
const primaryClass = 'min-h-11 px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2';
const secondaryClass = 'min-h-11 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700';

/** Six-digit code field and submit button, shared by sign-in, setup and confirm-action. */
const CodeForm: React.FC<{ label: string; submitLabel: string; onSubmit: (code: string) => Promise<void>; onCancel?: () => void }> = ({ label, submitLabel, onSubmit, onCancel }) => {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form
      noValidate
      className="mt-4"
      onSubmit={async e => {
        e.preventDefault();
        if (busy) return;
        setBusy(true); setError('');
        try { await onSubmit(code); } catch (err) { setError(err instanceof Error ? err.message : 'That code did not work.'); setCode(''); }
        setBusy(false);
      }}
    >
      <label htmlFor="admin-code" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">{label}</label>
      <input
        id="admin-code" value={code} autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6}
        onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        aria-invalid={Boolean(error)} aria-describedby={error ? 'admin-code-error' : undefined}
        className={inputClass}
      />
      {error && <p id="admin-code-error" role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-400">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        {onCancel && <button type="button" onClick={onCancel} className={secondaryClass}>Cancel</button>}
        <button type="submit" disabled={busy || !isSixDigitCode(code)} className={primaryClass}>{busy ? 'Checking…' : submitLabel}</button>
      </div>
    </form>
  );
};

/**
 * Admin panel door: the server refuses every admin request until this session is confirmed with an
 * authenticator code (server/adminStepUp.js). First time: set up the app with a QR code. Later: type a code.
 * Also answers "confirm with a fresh code" requests from risky actions.
 */
export const AdminCodeGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<'checking' | 'setup' | 'code' | 'ok' | 'error'>('checking');
  const [factorId, setFactorId] = useState<string | null>(null);
  const [enrollment, setEnrollment] = useState<AdminMfaEnrollment | null>(null);
  const [message, setMessage] = useState('');
  const [stepUp, setStepUp] = useState(false);
  const stepUpResolve = useRef<((ok: boolean) => void) | null>(null);

  const refresh = useCallback(async () => {
    try {
      const status = await getAdminMfaStatus();
      setFactorId(status.factorId);
      setState(status.level === 'aal2' ? 'ok' : status.factorId ? 'code' : 'setup');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not check your sign-in code status.');
      setState('error');
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    registerStepUpPrompt(() => new Promise<boolean>(resolve => {
      stepUpResolve.current?.(false);
      stepUpResolve.current = resolve;
      setStepUp(true);
    }));
    return () => { registerStepUpPrompt(null); stepUpResolve.current?.(false); };
  }, []);
  const closeStepUp = (ok: boolean) => { setStepUp(false); stepUpResolve.current?.(ok); stepUpResolve.current = null; };

  const startSetup = async () => {
    setMessage('');
    try { setEnrollment(await startAdminMfaEnrollment()); } catch (err) { setMessage(err instanceof Error ? err.message : 'Could not start the setup.'); }
  };

  if (state === 'ok') {
    return (
      <>
        {children}
        {stepUp && factorId && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60" role="dialog" aria-modal="true" aria-labelledby="step-up-title">
            <div className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-5">
              <h2 id="step-up-title" className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">Confirm with your code</h2>
              <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">This action needs a fresh code from your authenticator app.</p>
              <CodeForm label="6-digit code" submitLabel="Confirm" onCancel={() => closeStepUp(false)}
                onSubmit={async code => { await verifyAdminCode(factorId, code); closeStepUp(true); }} />
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
      <section className="w-full max-w-md bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6" aria-labelledby="admin-code-title">
        {state === 'checking' && <p className="text-sm text-slate-600 dark:text-slate-400" role="status">Checking your sign-in…</p>}

        {state === 'error' && (
          <>
            <h1 id="admin-code-title" className="text-lg font-bold text-slate-900 dark:text-white">Admin sign-in code</h1>
            <p role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-400">{message}</p>
            <div className="mt-4 flex gap-2"><button className={primaryClass} onClick={() => { setState('checking'); void refresh(); }}>Try again</button></div>
          </>
        )}

        {state === 'code' && factorId && (
          <>
            <h1 id="admin-code-title" className="text-lg font-bold text-slate-900 dark:text-white">Enter your admin code</h1>
            <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">Open your authenticator app and type the 6-digit code for HomeOS.</p>
            <CodeForm label="6-digit code" submitLabel="Open admin panel" onSubmit={async code => { await verifyAdminCode(factorId, code); await refresh(); }} />
          </>
        )}

        {state === 'setup' && (
          <>
            <h1 id="admin-code-title" className="text-lg font-bold text-slate-900 dark:text-white">Set up your admin code</h1>
            <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">
              Admins confirm their sign-in with a code from an authenticator app (Google Authenticator, Microsoft Authenticator or similar, free).
              A stolen password or open session alone then cannot use the admin panel.
            </p>
            {!enrollment ? (
              <>
                {message && <p role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-400">{message}</p>}
                <div className="mt-4"><button className={primaryClass} onClick={startSetup}>Start setup</button></div>
              </>
            ) : (
              <>
                <ol className="mt-3 list-decimal pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                  <li>In the app, add an account and scan this code.</li>
                  <li>Type the 6-digit code the app shows.</li>
                </ol>
                <img src={enrollment.qrCode} alt="QR code for your authenticator app" width={180} height={180} className="mt-3 bg-white p-2 rounded-lg border border-slate-200" />
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">Cannot scan? Enter this key by hand: <span className="font-mono break-all select-all">{enrollment.secret}</span></p>
                <CodeForm label="6-digit code" submitLabel="Finish setup" onSubmit={async code => { await verifyAdminCode(enrollment.factorId, code); setEnrollment(null); await refresh(); }} />
              </>
            )}
          </>
        )}

        {state !== 'checking' && (
          <button className="mt-6 text-sm font-semibold text-slate-600 dark:text-slate-400 underline min-h-11" onClick={() => void supabase?.auth.signOut()}>Sign out</button>
        )}
      </section>
    </main>
  );
};
