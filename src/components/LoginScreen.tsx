import { apiFetch } from '../services/apiClient';
import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  Stethoscope,
  Lock,
  UserCheck,
  RefreshCw,
  AlertCircle,
  Building2,
  Users,
  Eye,
  EyeOff,
  ArrowRight,
  LogIn
} from 'lucide-react';

export const LoginScreen: React.FC = () => {
  const {
    loginWithGoogle,
    loginWithOtp,
    unifiedLogin,
    loginReceptionistWithPin,
    registeredClinics
  } = useAuth();

  const DEFAULT_GOOGLE_CLIENT_ID = '978928352706-bils6vsc3qvml9i8odptb5trq9n0qkoj.apps.googleusercontent.com';

  // Parse URL search parameters for reception desk access
  const [searchParams] = useState(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search);
    }
    return new URLSearchParams();
  });

  const urlDesk = searchParams.get('desk')?.toLowerCase();
  const urlCode = (searchParams.get('code') || '').trim().toUpperCase();

  // Mode: 'reception' if ?desk=reception or ?code= is present; otherwise 'doctor'
  const [mode, setMode] = useState<'doctor' | 'reception'>(() => {
    if (urlDesk === 'reception' || (urlCode && urlCode !== 'PEACE')) {
      return 'reception';
    }
    return 'doctor';
  });

  // Receptionist Form State
  const [clinicCodeInput, setClinicCodeInput] = useState<string>(() => {
    if (urlCode) return urlCode;
    const nonPeace = registeredClinics.find(c => c.clinicCode && c.clinicCode !== 'PEACE');
    return nonPeace?.clinicCode || 'PEACE';
  });
  const [staffNameInput, setStaffNameInput] = useState<string>('Front Desk Staff');
  const [pinInput, setPinInput] = useState<string>('');
  const [showPin, setShowPin] = useState(false);
  const [isSubmittingStaff, setIsSubmittingStaff] = useState(false);
  const [receptionError, setReceptionError] = useState<string>('');
  const [clinicLookupInfo, setClinicLookupInfo] = useState<{
    clinicName?: string;
    doctorName?: string;
    receptionStaffName?: string;
  } | null>(null);

  // Pre-fetch clinic information for nice branding & feedback
  useEffect(() => {
    const query = clinicCodeInput.trim().toUpperCase();
    if (!query) return;

    // Check local clinics first
    const matched = registeredClinics.find(c => c.clinicCode?.toUpperCase() === query);
    if (matched) {
      setClinicLookupInfo({
        clinicName: matched.clinicName,
        doctorName: matched.doctorName,
        receptionStaffName: matched.receptionStaffName
      });
      if (matched.receptionStaffName && staffNameInput === 'Front Desk Staff') {
        setStaffNameInput(matched.receptionStaffName);
      }
      return;
    }

    // Query server
    apiFetch(`/api/clinics?code=${encodeURIComponent(query)}`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.clinic) {
          setClinicLookupInfo({
            clinicName: data.clinic.clinicName,
            doctorName: data.clinic.doctorName,
            receptionStaffName: data.clinic.receptionStaffName
          });
          if (data.clinic.receptionStaffName && staffNameInput === 'Front Desk Staff') {
            setStaffNameInput(data.clinic.receptionStaffName);
          }
        }
      })
      .catch(() => {});
  }, [clinicCodeInput]);

  const handleReceptionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = clinicCodeInput.trim().toUpperCase();
    const cleanPin = pinInput.trim();

    if (!cleanCode) {
      setReceptionError('Please enter your Clinic Access Code.');
      return;
    }
    if (!cleanPin) {
      setReceptionError('Please enter the 4-digit Staff PIN.');
      return;
    }

    setIsSubmittingStaff(true);
    setReceptionError('');

    try {
      const res = await loginReceptionistWithPin(cleanCode, cleanPin, staffNameInput.trim());
      if (!res.success) {
        setReceptionError(res.message || 'Staff PIN verification failed.');
      }
    } catch (err: any) {
      setReceptionError(err.message || 'Network error occurred. Please try again.');
    } finally {
      setIsSubmittingStaff(false);
    }
  };

  // Google OAuth State
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [googleClientId, setGoogleClientId] = useState<string>(() => {
    const saved = localStorage.getItem('homoeo_google_client_id');
    if (saved && saved !== '978928352706-8tuqmal8jthssk7cfitmmdrmg0usc062.apps.googleusercontent.com' && saved.trim() !== '') {
      return saved;
    }
    return ((import.meta as any).env?.VITE_GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID);
  });
  const googleBtnRef = useRef<HTMLDivElement>(null);

  const [isGoogleModalOpen, setIsGoogleModalOpen] = useState(false);
  const [googleCustomEmail, setGoogleCustomEmail] = useState('');
  const [googleCustomDocName, setGoogleCustomDocName] = useState('');
  const [googleCustomClinicName, setGoogleCustomClinicName] = useState('');
  const [isCustomGoogleFormOpen, setIsCustomGoogleFormOpen] = useState(false);
  const [emailCode, setEmailCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [usePassword, setUsePassword] = useState(false);
  const [doctorPassword, setDoctorPassword] = useState('');
  const emailDialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isGoogleModalOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const dialog = emailDialogRef.current;
    dialog?.querySelector<HTMLInputElement>('input[type="email"]')?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsGoogleModalOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;
      const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')];
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
      previousFocus?.focus();
    };
  }, [isGoogleModalOpen]);

  const verifyEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    setEmailError('');
    setEmailBusy(true);
    try {
      if (usePassword) {
        const result = await unifiedLogin(googleCustomEmail, doctorPassword);
        if (!result.success) throw new Error(result.message);
        return;
      }
      const res = await apiFetch(codeSent ? '/api/auth/verify-otp' : '/api/auth/send-otp', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: googleCustomEmail.trim(), purpose: 'login', otp: emailCode,
          doctorName: googleCustomDocName, clinicName: googleCustomClinicName })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Email verification failed.');
      if (codeSent) loginWithOtp(googleCustomEmail, data.user);
      else { setCodeSent(true); if (data.previewCode) setEmailCode(data.previewCode); }
    } catch (err) { setEmailError(err instanceof Error ? err.message : 'Email verification failed.'); }
    finally { setEmailBusy(false); }
  };

  useEffect(() => {
    const current = localStorage.getItem('homoeo_google_client_id');
    if (!current || current.trim() === '' || current === '978928352706-8tuqmal8jthssk7cfitmmdrmg0usc062.apps.googleusercontent.com') {
      localStorage.setItem('homoeo_google_client_id', DEFAULT_GOOGLE_CLIENT_ID);
      setGoogleClientId(DEFAULT_GOOGLE_CLIENT_ID);
    }
  }, []);

  useEffect(() => {
    if (!googleClientId) return;
    const initGis = () => {
      if (typeof window !== 'undefined' && window.google?.accounts?.id) {
        try {
          window.google.accounts.id.initialize({
            client_id: googleClientId,
            callback: (response: any) => {
              if (response.credential) {
                loginWithGoogle({ credential: response.credential }).catch(err => setReceptionError(err.message));
              }
            },
          });

          if (googleBtnRef.current) {
            googleBtnRef.current.innerHTML = '';
            window.google.accounts.id.renderButton(googleBtnRef.current, {
              theme: 'outline',
              size: 'large',
              text: 'continue_with',
              shape: 'rectangular',
              width: 320,
            });
          }
          return true;
        } catch (err) {
          console.error('Failed to initialize Google Sign-In', err);
        }
      }
      return false;
    };

    if (!initGis()) {
      const timer = setInterval(() => {
        if (initGis()) clearInterval(timer);
      }, 500);
      return () => clearInterval(timer);
    }
  }, [googleClientId]);

  const triggerGoogleAuth = () => {
    const activeClientId = googleClientId || DEFAULT_GOOGLE_CLIENT_ID;

    if (typeof window !== 'undefined' && window.google?.accounts?.oauth2) {
      try {
        setIsConnectingGoogle(true);
        const tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: activeClientId,
          scope: 'email profile openid',
          callback: async (tokenResponse: any) => {
            if (tokenResponse.error) {
              setIsConnectingGoogle(false);
              if (tokenResponse.error === 'popup_closed_by_user' || tokenResponse.type === 'popup_closed') {
                return;
              }
              console.warn('Google OAuth response:', tokenResponse);
              return;
            }
            if (tokenResponse.access_token) {
              try {
                await loginWithGoogle({ accessToken: tokenResponse.access_token });
              } catch (err) {
                setReceptionError(err instanceof Error ? err.message : 'Google sign-in failed.');
              } finally {
                setIsConnectingGoogle(false);
              }
            }
          },
          error_callback: (err: any) => {
            console.warn('Google token client error:', err);
            setIsConnectingGoogle(false);
          }
        });

        tokenClient.requestAccessToken({ prompt: 'select_account' });
        return;
      } catch (err: any) {
        console.warn('Error launching Google popup:', err);
        setIsConnectingGoogle(false);
      }
    }

    setIsConnectingGoogle(false);
    setIsGoogleModalOpen(true);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-between selection:bg-teal-700 selection:text-white">
      {/* Top Clinical Header */}
      <header className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-teal-800 text-white flex items-center justify-center font-bold text-base shadow-xs">
            🌿
          </div>
          <div>
            <h1 className="font-bold text-sm tracking-tight text-slate-900 dark:text-slate-100">
              HomeoOS Clinical Suite
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Homeopathic Practice & OPD Management
            </p>
          </div>
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
          {mode === 'reception' ? 'Front Desk Access' : 'Physician Portal'}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-800 rounded-2xl p-7 sm:p-9 shadow-xl space-y-6">

          {mode === 'reception' ? (
            /* ===============================================================
               FRONT DESK STAFF RECEPTIONIST ACCESS VIEW
               =============================================================== */
            <>
              {/* Header */}
              <div className="space-y-2 text-center">
                <div className="w-14 h-14 rounded-2xl bg-teal-50 dark:bg-teal-950/80 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 flex items-center justify-center mx-auto mb-3 shadow-xs">
                  <Users className="w-7 h-7 text-teal-800 dark:text-teal-300" />
                </div>
                <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                  Front Desk Staff Access
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                  {clinicLookupInfo?.clinicName ? (
                    <span>
                      Welcome to <strong className="text-slate-800 dark:text-slate-200">{clinicLookupInfo.clinicName}</strong>
                      {clinicLookupInfo.doctorName ? ` (${clinicLookupInfo.doctorName})` : ''}
                    </span>
                  ) : (
                    'Enter your clinic code and 4-digit staff PIN to access patient registration, queue triage, and vitals.'
                  )}
                </p>
              </div>

              {/* Error Message */}
              {receptionError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <span>{receptionError}</span>
                </div>
              )}

              {/* Form */}
              <form onSubmit={handleReceptionSubmit} className="space-y-4">
                {/* Clinic Code */}
                <div className="space-y-1.5 text-left">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Clinic Access Code
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      required
                      value={clinicCodeInput}
                      onChange={e => setClinicCodeInput(e.target.value.toUpperCase())}
                      placeholder="e.g. MEDIA"
                      className="w-full pl-9 pr-3 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-slate-100 focus:outline-teal-700 focus:bg-white dark:focus:bg-slate-900 transition-colors"
                    />
                  </div>
                </div>

                {/* Staff Name */}
                <div className="space-y-1.5 text-left">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Staff Display Name
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Users className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      value={staffNameInput}
                      onChange={e => setStaffNameInput(e.target.value)}
                      placeholder="e.g. Front Desk Staff"
                      className="w-full pl-9 pr-3 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-teal-700 focus:bg-white dark:focus:bg-slate-900 transition-colors"
                    />
                  </div>
                </div>

                {/* Staff PIN */}
                <div className="space-y-1.5 text-left">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      4-Digit Staff PIN
                    </label>
                    <span className="text-[11px] text-slate-400">
                      Default: 1234
                    </span>
                  </div>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      type={showPin ? 'text' : 'password'}
                      required
                      autoFocus
                      maxLength={10}
                      inputMode="numeric"
                      value={pinInput}
                      onChange={e => setPinInput(e.target.value)}
                      placeholder="••••"
                      className="w-full pl-9 pr-10 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold tracking-widest text-slate-900 dark:text-slate-100 focus:outline-teal-700 focus:bg-white dark:focus:bg-slate-900 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin(!showPin)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Submit Button */}
                <button
                  type="submit"
                  disabled={isSubmittingStaff}
                  className="w-full py-3 px-4 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 active:scale-[0.98] text-white font-semibold text-xs rounded-xl shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingStaff ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Verifying Staff Access...</span>
                    </>
                  ) : (
                    <>
                      <LogIn className="w-4 h-4" />
                      <span>Enter Front Desk & OPD Queue</span>
                    </>
                  )}
                </button>
              </form>

              {/* Toggle to Doctor Login */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setReceptionError('');
                    setMode('doctor');
                  }}
                  className="text-xs font-medium text-teal-800 dark:text-teal-400 hover:underline cursor-pointer inline-flex items-center gap-1.5"
                >
                  <span>Are you the attending doctor? Sign in with Google</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : (
            /* ===============================================================
               DOCTOR GOOGLE SIGN-IN VIEW
               =============================================================== */
            <>
              {/* Header */}
              <div className="space-y-2 text-center">
                <div className="w-14 h-14 rounded-2xl bg-teal-50 dark:bg-teal-950/80 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 flex items-center justify-center mx-auto mb-3 shadow-xs">
                  <Stethoscope className="w-7 h-7 text-teal-800 dark:text-teal-300" />
                </div>
                <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                  Sign In to Your Clinic
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                  Sign in with your Google account to access patient records, consultations, and radar repertory.
                </p>
              </div>

              {/* Primary Google Auth Action */}
              <div className="space-y-3 pt-2">
                <button
                  type="button"
                  onClick={() => triggerGoogleAuth()}
                  disabled={isConnectingGoogle}
                  className="w-full py-3 px-4 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 active:scale-[0.98] border border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600 rounded-xl shadow-xs text-slate-800 dark:text-slate-200 text-sm font-semibold flex items-center justify-center gap-3 transition-all cursor-pointer"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.34 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                    />
                  </svg>
                  <span>
                    {isConnectingGoogle ? 'Connecting to Google...' : 'Continue with Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsCustomGoogleFormOpen(true);
                    setIsGoogleModalOpen(true);
                  }}
                  className="w-full py-2 text-sm font-semibold text-teal-800 dark:text-teal-300 underline focus-visible:outline-2 focus-visible:outline-teal-700"
                >
                  Sign in with email
                </button>
                {receptionError && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-300">{receptionError}</p>
                )}

                {/* GIS Native One-Tap Container - kept hidden to avoid duplicate button */}
                <div ref={googleBtnRef} className="hidden"></div>
              </div>
            </>
          )}
        </div>
      </main>

      {/* Account Verification / Google Fallback Modal */}
      {isGoogleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 animate-modal-backdrop">
          <div ref={emailDialogRef} role="dialog" aria-modal="true" aria-labelledby="email-sign-in-title" className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl max-w-md w-full overflow-hidden border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 flex flex-col animate-modal-dialog">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 id="email-sign-in-title" className="font-bold text-sm text-slate-900 dark:text-slate-100">
                Verify your email
              </h3>
              <button
                type="button"
                aria-label="Close email sign-in"
                onClick={() => {
                  setIsGoogleModalOpen(false);
                  setIsConnectingGoogle(false);
                }}
                className="p-1 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-4 space-y-3 max-h-[80vh] overflow-y-auto">
              <div className="space-y-1.5">
                {registeredClinics.map(c => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setGoogleCustomEmail(c.email);
                      setGoogleCustomDocName(c.doctorName);
                      setGoogleCustomClinicName(c.clinicName);
                      setCodeSent(false);
                      setIsCustomGoogleFormOpen(true);
                    }}
                    className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-600 dark:hover:border-teal-500 hover:bg-slate-50 dark:hover:bg-slate-800/80 bg-white dark:bg-slate-900 text-left transition-colors cursor-pointer flex items-center justify-between"
                  >
                    <div className="truncate">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {c.doctorName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {c.email}
                      </div>
                    </div>
                    <UserCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  </button>
                ))}
              </div>

              {/* Custom manual login fallback */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCustomGoogleFormOpen(!isCustomGoogleFormOpen)}
                  className="text-[11px] font-semibold text-teal-800 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  {isCustomGoogleFormOpen ? 'Hide Manual Entry' : '+ Sign in with another Gmail address'}
                </button>

                {isCustomGoogleFormOpen && (
                  <form
                    onSubmit={verifyEmail}
                    className="mt-2 space-y-2"
                  >
                    <input
                      type="email"
                      required
                      placeholder="Doctor email address"
                      aria-label="Doctor email address"
                      autoComplete="email"
                      value={googleCustomEmail}
                      onChange={e => { setGoogleCustomEmail(e.target.value); setCodeSent(false); }}
                      className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:outline-teal-700"
                    />
                    <input
                      type="text"
                      aria-label="Doctor full name"
                      placeholder="Doctor Full Name"
                      value={googleCustomDocName}
                      onChange={e => setGoogleCustomDocName(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:outline-teal-700"
                    />
                    <input
                      type="text"
                      aria-label="Clinic name"
                      placeholder="Clinic Name"
                      value={googleCustomClinicName}
                      onChange={e => setGoogleCustomClinicName(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:outline-teal-700"
                    />
                    {usePassword && (
                      <input
                        aria-label="Clinic password"
                        type="password"
                        autoComplete="current-password"
                        required
                        value={doctorPassword}
                        onChange={e => setDoctorPassword(e.target.value)}
                        placeholder="Clinic password"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-teal-700"
                      />
                    )}
                    <button type="button" className="text-xs underline focus-visible:outline-2 focus-visible:outline-teal-700" onClick={() => { setUsePassword(!usePassword); setCodeSent(false); setEmailError(''); }}>
                      {usePassword ? 'Use email verification code' : 'Use clinic password'}
                    </button>
                    {codeSent && !usePassword && (
                      <input
                        aria-label="Email verification code"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        required
                        pattern="[0-9]{6}"
                        maxLength={6}
                        value={emailCode}
                        onChange={e => setEmailCode(e.target.value)}
                        placeholder="6-digit email code"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-teal-700"
                      />
                    )}
                    {emailError && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{emailError}</p>}
                    <button
                      type="submit"
                      disabled={emailBusy}
                      className="w-full py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      {emailBusy ? 'Please wait…' : usePassword ? 'Sign in' : codeSent ? 'Verify and sign in' : 'Send email code'}
                    </button>
                  </form>
                )}
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setIsGoogleModalOpen(false);
                  setIsConnectingGoogle(false);
                }}
                className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 text-center text-[11px] text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-900">
        © 2026 HomeoOS. A unit of Media X Lab. All rights reserved.
      </footer>
    </div>
  );
};
