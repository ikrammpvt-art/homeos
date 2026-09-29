import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  Stethoscope, 
  Lock, 
  Key, 
  ChevronDown, 
  ChevronUp, 
  Mail,
  UserCheck,
  Building2,
  Delete,
  RefreshCw,
  AlertCircle,
  Smartphone,
  CheckCircle2,
  Users
} from 'lucide-react';

export const LoginScreen: React.FC = () => {
  const { 
    loginWithGoogle, 
    loginWithKey, 
    loginReceptionistWithPin,
    registeredClinics 
  } = useAuth();

  const DEFAULT_GOOGLE_CLIENT_ID = '978928352706-bils6vsc3qvml9i8odptb5trq9n0qkoj.apps.googleusercontent.com';

  // Front Desk PIN Mode Detection from URL (?desk=reception&code=PEACE)
  const [isFrontDeskMode, setIsFrontDeskMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const desk = params.get('desk');
      const role = params.get('role');
      return desk === 'reception' || desk === 'frontdesk' || role === 'receptionist' || params.get('frontdesk') === 'true';
    }
    return false;
  });

  const [clinicCodeInput, setClinicCodeInput] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const code = (params.get('code') || params.get('clinic') || '').trim().toUpperCase();
      if (code) return code;
    }
    return 'PEACE';
  });

  const baseCode = clinicCodeInput.trim().toUpperCase().replace(/\d+$/, '');

  const matchedClinic = registeredClinics.find(c => 
    c.clinicCode?.toUpperCase() === clinicCodeInput.trim().toUpperCase() ||
    c.id.toUpperCase() === clinicCodeInput.trim().toUpperCase() ||
    (baseCode && c.clinicCode?.toUpperCase() === baseCode) ||
    (baseCode && c.clinicCode?.toUpperCase().startsWith(baseCode))
  ) || registeredClinics[0];

  const [staffNameInput, setStaffNameInput] = useState<string>(() => matchedClinic?.receptionStaffName || 'Pooja (Front Desk)');
  const [pinInput, setPinInput] = useState<string>('');
  const [pinError, setPinError] = useState<string>('');
  const [isVerifyingPin, setIsVerifyingPin] = useState<boolean>(false);
  const [pinLockoutSeconds, setPinLockoutSeconds] = useState<number>(0);
  const [pinSuccess, setPinSuccess] = useState<boolean>(false);

  // Sync staff name if clinic changes or server lookup returns it
  useEffect(() => {
    if (matchedClinic?.receptionStaffName) {
      setStaffNameInput(matchedClinic.receptionStaffName);
    }
  }, [clinicCodeInput, matchedClinic?.receptionStaffName]);

  // Pre-fetch clinic metadata from server if in front desk mode
  useEffect(() => {
    if (!isFrontDeskMode || !clinicCodeInput) return;
    fetch(`/api/clinics?code=${encodeURIComponent(clinicCodeInput)}`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.clinic && data.clinic.receptionStaffName) {
          setStaffNameInput(data.clinic.receptionStaffName);
        }
      })
      .catch(e => console.warn('Could not pre-fetch clinic metadata:', e));
  }, [isFrontDeskMode, clinicCodeInput]);

  // Lockout countdown timer
  useEffect(() => {
    if (pinLockoutSeconds <= 0) return;
    const interval = setInterval(() => {
      setPinLockoutSeconds(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [pinLockoutSeconds]);

  // Keyboard number listener for front desk PIN entry
  useEffect(() => {
    if (!isFrontDeskMode) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if user is typing in a text field
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        if (pinInput.length < 6) {
          const next = pinInput + e.key;
          setPinInput(next);
          setPinError('');
          if (next.length === 4) {
            setTimeout(() => triggerPinLogin(undefined, next), 80);
          }
        }
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setPinInput(prev => prev.slice(0, -1));
        setPinError('');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        triggerPinLogin();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFrontDeskMode, pinInput, clinicCodeInput, staffNameInput]);

  const triggerPinLogin = async (e?: React.FormEvent, customPin?: string) => {
    if (e) e.preventDefault();
    if (pinLockoutSeconds > 0) {
      setPinError(`Account locked for security. Wait ${pinLockoutSeconds}s.`);
      return;
    }
    const pinToVerify = (customPin !== undefined ? customPin : pinInput).trim();
    if (!pinToVerify) {
      setPinError('Please enter your 4-digit PIN.');
      return;
    }

    setIsVerifyingPin(true);
    setPinError('');

    try {
      const activeCode = clinicCodeInput.trim() || matchedClinic?.clinicCode || 'PEACE';
      const res = await loginReceptionistWithPin(activeCode, pinToVerify, staffNameInput.trim());

      if (!res.success) {
        setPinError(res.message);
        if (res.isLocked && res.remainingSeconds) {
          setPinLockoutSeconds(res.remainingSeconds);
        }
      } else {
        setPinSuccess(true);
        // Clear query parameters from URL so page refresh remains clean
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }
    } catch (err: any) {
      setPinError(err.message || 'Staff PIN verification failed.');
    } finally {
      setIsVerifyingPin(false);
    }
  };

  const handleKeypadPress = (digit: string) => {
    if (pinLockoutSeconds > 0) return;
    setPinError('');
    if (pinInput.length < 6) {
      const next = pinInput + digit;
      setPinInput(next);
      if (next.length === 4) {
        setTimeout(() => triggerPinLogin(undefined, next), 80);
      }
    }
  };

  const handleKeypadBackspace = () => {
    setPinError('');
    setPinInput(prev => prev.slice(0, -1));
  };

  const handleKeypadClear = () => {
    setPinError('');
    setPinInput('');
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

  const [showMasterKeyForm, setShowMasterKeyForm] = useState(false);
  const [doctorKey, setDoctorKey] = useState('');
  const [keyError, setKeyError] = useState('');

  useEffect(() => {
    const current = localStorage.getItem('homoeo_google_client_id');
    if (!current || current.trim() === '' || current === '978928352706-8tuqmal8jthssk7cfitmmdrmg0usc062.apps.googleusercontent.com') {
      localStorage.setItem('homoeo_google_client_id', DEFAULT_GOOGLE_CLIENT_ID);
      setGoogleClientId(DEFAULT_GOOGLE_CLIENT_ID);
    }
  }, []);

  useEffect(() => {
    if (!googleClientId || isFrontDeskMode) return;
    const initGis = () => {
      if (typeof window !== 'undefined' && window.google?.accounts?.id) {
        try {
          window.google.accounts.id.initialize({
            client_id: googleClientId,
            callback: (response: any) => {
              if (response.credential) {
                try {
                  const base64Url = response.credential.split('.')[1];
                  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
                  const jsonPayload = decodeURIComponent(
                    atob(base64)
                      .split('')
                      .map((c: string) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
                      .join('')
                  );
                  const data = JSON.parse(jsonPayload);
                  loginWithGoogle({
                    email: data.email,
                    name: data.name ? `Dr. ${data.name.replace(/^Dr\.\s*/i, '')}` : undefined,
                    avatar: data.picture,
                  });
                } catch (err) {
                  console.error('Failed to parse Google JWT credential', err);
                }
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
  }, [googleClientId, isFrontDeskMode]);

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
                const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                  headers: { Authorization: `Bearer ${tokenResponse.access_token}` },
                });
                const profile = await res.json();
                loginWithGoogle({
                  email: profile.email,
                  name: profile.name ? `Dr. ${profile.name.replace(/^Dr\.\s*/i, '')}` : undefined,
                  avatar: profile.picture,
                });
              } catch (err) {
                console.error('Failed to fetch userinfo from Google', err);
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

    try {
      const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(activeClientId)}&redirect_uri=${encodeURIComponent(window.location.origin)}&response_type=token&scope=email%20profile%20openid&prompt=select_account`;
      const popup = window.open(authUrl, 'GoogleLogin', 'width=500,height=650,left=200,top=100');
      if (popup) {
        setIsConnectingGoogle(false);
        return;
      }
    } catch (e) {}

    setIsConnectingGoogle(false);
    setIsGoogleModalOpen(true);
  };

  const handleKeySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorKey.trim()) {
      setKeyError('Please enter clinic security key');
      return;
    }
    const result = loginWithKey(doctorKey);
    if (!result.success) {
      setKeyError(result.message);
    } else {
      setKeyError('');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-between selection:bg-teal-700 selection:text-white">
      {/* Top Clinical Header */}
      <header className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-teal-800 text-white flex items-center justify-center font-bold text-base shadow-xs">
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

        <div className="flex items-center gap-2">
          {isFrontDeskMode ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              Front Desk Station
            </span>
          ) : (
            <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Physician & Staff Portal
            </div>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl space-y-6">
          
          {/* Apple-Style Segmented Control */}
          <div className="grid grid-cols-2 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl border border-slate-200/80 dark:border-slate-700/80 text-xs font-semibold select-none">
            <button
              type="button"
              onClick={() => {
                setIsFrontDeskMode(false);
                setPinError('');
              }}
              className={`py-2 px-3 rounded-lg flex items-center justify-center gap-2 transition-all cursor-pointer ${
                !isFrontDeskMode
                  ? 'bg-white dark:bg-slate-900 text-teal-900 dark:text-teal-300 shadow-xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Stethoscope className="w-3.5 h-3.5" />
              <span>Doctor Portal</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsFrontDeskMode(true);
                setKeyError('');
              }}
              className={`py-2 px-3 rounded-lg flex items-center justify-center gap-2 transition-all cursor-pointer ${
                isFrontDeskMode
                  ? 'bg-white dark:bg-slate-900 text-teal-900 dark:text-teal-300 shadow-xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Front Desk Terminal</span>
            </button>
          </div>

          {/* DOCTOR VIEW */}
          {!isFrontDeskMode ? (
            <div className="space-y-5 animate-in fade-in duration-200">
              {/* Header */}
              <div className="space-y-1.5 text-center">
                <div className="w-12 h-12 rounded-xl bg-teal-50 dark:bg-teal-950/80 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 flex items-center justify-center mx-auto mb-2 shadow-xs">
                  <Stethoscope className="w-6 h-6 text-teal-800 dark:text-teal-300" />
                </div>
                <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Physician Workspace
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Access patient records, Kentian repertory, and consultation case paper.
                </p>
              </div>

              {/* 1-Click Direct Doctor Access */}
              <button
                type="button"
                onClick={() => loginWithKey('DOCTOR77')}
                className="w-full py-3 px-4 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 active:scale-[0.97] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
              >
                <Stethoscope className="w-4 h-4" />
                <span>Direct Practice Entry (Dr. Qureshi)</span>
              </button>

              <div className="relative flex items-center justify-center my-3">
                <div className="border-t border-slate-200 dark:border-slate-800 w-full"></div>
                <span className="bg-white dark:bg-slate-900 px-2.5 text-[10px] uppercase font-bold text-slate-400 tracking-wider absolute">
                  or sign in with google
                </span>
              </div>

              {/* Google Auth Button */}
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => triggerGoogleAuth()}
                  disabled={isConnectingGoogle}
                  className="w-full py-2.5 px-4 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 active:scale-[0.98] border border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600 rounded-xl shadow-2xs text-slate-800 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-3 transition-colors cursor-pointer"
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

                <div ref={googleBtnRef} className="flex justify-center w-full min-h-[40px]"></div>
              </div>

              {/* Offline Security Key */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowMasterKeyForm(!showMasterKeyForm)}
                  className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 flex items-center justify-between w-full cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-1.5">
                    <Key className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                    <span>Emergency Master Key Entry</span>
                  </span>
                  {showMasterKeyForm ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>

                {showMasterKeyForm && (
                  <form onSubmit={handleKeySubmit} className="mt-2.5 p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          type="password"
                          placeholder="Enter security key..."
                          value={doctorKey}
                          onChange={e => {
                            setDoctorKey(e.target.value);
                            setKeyError('');
                          }}
                          className="w-full pl-8 pr-3 py-1.5 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-mono outline-hidden focus:border-teal-700"
                        />
                        <Lock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-2" />
                      </div>
                      <button
                        type="submit"
                        className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        Verify
                      </button>
                    </div>
                    {keyError && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">{keyError}</div>
                    )}
                  </form>
                )}
              </div>
            </div>
          ) : (
            /* FRONT DESK VIEW */
            <div className="space-y-4 animate-in fade-in duration-200">
              {/* Header */}
              <div className="space-y-1.5 text-center">
                <div className="w-12 h-12 rounded-xl bg-teal-50 dark:bg-teal-950/80 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 flex items-center justify-center mx-auto mb-2 shadow-xs">
                  <Users className="w-6 h-6 text-teal-800 dark:text-teal-300" />
                </div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                  Clinic Code: {clinicCodeInput || matchedClinic?.clinicCode || 'PEACE'}
                </div>
                <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  {matchedClinic?.clinicName || 'Clinic Front Desk'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Enter 4-digit PIN for OPD Intake & Queue Management
                </p>
              </div>

              {/* Staff Assigned Input */}
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <UserCheck className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                  <div className="truncate">
                    <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Staff on Duty
                    </div>
                    <input
                      type="text"
                      value={staffNameInput}
                      onChange={e => setStaffNameInput(e.target.value)}
                      placeholder="Staff name"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 bg-transparent outline-none border-b border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-teal-600 truncate"
                    />
                  </div>
                </div>
                <span className="text-[10px] font-mono text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
                  PIN: 1234
                </span>
              </div>

              {/* PIN Indicators Display */}
              <div className="py-1">
                <div className={`flex justify-center gap-3 ${pinError ? 'animate-shake' : ''}`}>
                  {[0, 1, 2, 3].map(idx => (
                    <div 
                      key={idx}
                      className={`w-11 h-11 rounded-xl border flex items-center justify-center text-lg font-mono font-bold transition-all duration-150 ${
                        pinInput.length > idx 
                          ? 'bg-teal-800 text-white border-teal-800 shadow-sm scale-105' 
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-transparent'
                      }`}
                    >
                      {pinInput.length > idx ? '●' : ''}
                    </div>
                  ))}
                </div>

                {pinError && (
                  <div className="mt-3 p-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 animate-shake">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                    <span>{pinError}</span>
                  </div>
                )}

                {pinLockoutSeconds > 0 && (
                  <div className="mt-2 text-center text-xs font-bold text-amber-700 dark:text-amber-400">
                    Security Lockout Active: {pinLockoutSeconds}s remaining
                  </div>
                )}

                {pinSuccess && (
                  <div className="mt-3 p-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Verified! Opening OPD Desk...</span>
                  </div>
                )}
              </div>

              {/* Touch Number Keypad */}
              <div className="grid grid-cols-3 gap-2 max-w-[270px] mx-auto select-none">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(digit => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => handleKeypadPress(digit)}
                    className="h-11 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-[0.95] border border-slate-200 dark:border-slate-700 rounded-xl text-base font-bold text-slate-800 dark:text-slate-100 transition-all cursor-pointer flex items-center justify-center shadow-2xs"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleKeypadClear}
                  className="h-11 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-[0.95] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-xl text-[11px] font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center"
                  title="Clear PIN"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => handleKeypadPress('0')}
                  className="h-11 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-[0.95] border border-slate-200 dark:border-slate-700 rounded-xl text-base font-bold text-slate-800 dark:text-slate-100 transition-all cursor-pointer flex items-center justify-center shadow-2xs"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleKeypadBackspace}
                  className="h-11 bg-slate-100 dark:bg-slate-800/60 hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-[0.95] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center"
                  title="Backspace"
                >
                  <Delete className="w-4 h-4" />
                </button>
              </div>

              {/* Submit Button */}
              <button
                type="button"
                onClick={() => triggerPinLogin()}
                disabled={isVerifyingPin || pinInput.length < 3 || pinLockoutSeconds > 0}
                className="w-full py-2.5 px-4 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 active:scale-[0.97] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isVerifyingPin ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                <span>Unlock Front Desk Station</span>
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Account Verification Modal */}
      {isGoogleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-lg max-w-md w-full overflow-hidden border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 flex flex-col">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                Select Google Profile
              </h3>
              <button
                type="button"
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
                      setIsGoogleModalOpen(false);
                      loginWithGoogle({
                        email: c.email,
                        name: c.doctorName,
                        clinicName: c.clinicName,
                      });
                    }}
                    className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-teal-600 dark:hover:border-teal-500 hover:bg-slate-50 dark:hover:bg-slate-800/80 bg-white dark:bg-slate-900 text-left transition-colors cursor-pointer flex items-center justify-between"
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
                    onSubmit={e => {
                      e.preventDefault();
                      if (!googleCustomEmail.trim()) return;
                      setIsGoogleModalOpen(false);
                      loginWithGoogle({
                        email: googleCustomEmail.trim(),
                        name: googleCustomDocName.trim() ? `Dr. ${googleCustomDocName.replace(/^Dr\.\s*/i, '').trim()}` : undefined,
                        clinicName: googleCustomClinicName.trim() || undefined,
                      });
                    }}
                    className="mt-2 space-y-2"
                  >
                    <input
                      type="email"
                      required
                      placeholder="Doctor Gmail (e.g. doctor@gmail.com)"
                      value={googleCustomEmail}
                      onChange={e => setGoogleCustomEmail(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-md border border-slate-300 dark:border-slate-700 focus:outline-teal-700"
                    />
                    <input
                      type="text"
                      placeholder="Full Name (e.g. Dr. Jane Doe)"
                      value={googleCustomDocName}
                      onChange={e => setGoogleCustomDocName(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-md border border-slate-300 dark:border-slate-700 focus:outline-teal-700"
                    />
                    <input
                      type="text"
                      placeholder="Clinic Name (e.g. City Homeo Clinic)"
                      value={googleCustomClinicName}
                      onChange={e => setGoogleCustomClinicName(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-md border border-slate-300 dark:border-slate-700 focus:outline-teal-700"
                    />
                    <button
                      type="submit"
                      className="w-full py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-md text-xs font-semibold cursor-pointer"
                    >
                      Authenticate Account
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
        HomeoOS Clinical Practice Suite
      </footer>
    </div>
  );
};
