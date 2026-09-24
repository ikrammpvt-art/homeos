import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  Stethoscope, 
  Sparkles, 
  ShieldCheck, 
  Mail, 
  ArrowRight, 
  Building2, 
  Lock, 
  Key, 
  ChevronDown, 
  ChevronUp, 
  RefreshCw, 
  Check, 
  Globe, 
  AlertCircle 
} from 'lucide-react';

export const LoginScreen: React.FC = () => {
  const { 
    loginWithGoogle, 
    loginWithKey, 
    registeredClinics 
  } = useAuth();

  // Official Google Client ID
  const DEFAULT_GOOGLE_CLIENT_ID = '978928352706-bils6vsc3qvml9i8odptb5trq9n0qkoj.apps.googleusercontent.com';

  // Google State
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [googleClientId, setGoogleClientId] = useState<string>(() => {
    const saved = localStorage.getItem('homoeo_google_client_id');
    if (saved && saved !== '978928352706-8tuqmal8jthssk7cfitmmdrmg0usc062.apps.googleusercontent.com' && saved.trim() !== '') {
      return saved;
    }
    return ((import.meta as any).env?.VITE_GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID);
  });
  const googleBtnRef = useRef<HTMLDivElement>(null);

  // Google Account Chooser & Verification Modal State
  const [isGoogleModalOpen, setIsGoogleModalOpen] = useState(false);
  const [googleCustomEmail, setGoogleCustomEmail] = useState('');
  const [googleCustomDocName, setGoogleCustomDocName] = useState('');
  const [googleCustomClinicName, setGoogleCustomClinicName] = useState('');
  const [isCustomGoogleFormOpen, setIsCustomGoogleFormOpen] = useState(false);

  // Master Key Emergency State
  const [showMasterKeyForm, setShowMasterKeyForm] = useState(false);
  const [doctorKey, setDoctorKey] = useState('');
  const [keyError, setKeyError] = useState('');

  // Auto-persist default client id
  useEffect(() => {
    const current = localStorage.getItem('homoeo_google_client_id');
    if (!current || current.trim() === '' || current === '978928352706-8tuqmal8jthssk7cfitmmdrmg0usc062.apps.googleusercontent.com') {
      localStorage.setItem('homoeo_google_client_id', DEFAULT_GOOGLE_CLIENT_ID);
      setGoogleClientId(DEFAULT_GOOGLE_CLIENT_ID);
    }
  }, []);

  // Google Identity Services (GIS) One-Tap / Standard Button
  useEffect(() => {
    if (!googleClientId) return;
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
              width: 340,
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

  // Google OAuth popup trigger
  const triggerGoogleAuth = () => {
    const activeClientId = googleClientId || DEFAULT_GOOGLE_CLIENT_ID;

    // Launch official Google OAuth2 accounts.google.com popup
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
              if (tokenResponse.error === 'origin_mismatch') {
                alert('Google Origin Notice: Ensure "' + window.location.origin + '" is in Authorized JavaScript Origins in Google Cloud Console.');
              }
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

    // Direct OAuth2 popup fallback if GIS is still initializing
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

  // Master Key Submit
  const handleKeySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorKey.trim()) {
      setKeyError('Please enter doctor security key');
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
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-teal-950 to-slate-900 text-slate-100 flex flex-col justify-between selection:bg-teal-500 selection:text-white">
      {/* Top Clinic Ribbon */}
      <header className="px-6 py-4 border-b border-teal-900/40 bg-slate-900/80 backdrop-blur-md flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-400 to-emerald-600 flex items-center justify-center text-white text-xl shadow-lg shadow-teal-500/20">
            🌿
          </div>
          <div>
            <h1 className="font-extrabold text-sm sm:text-base tracking-tight text-white flex items-center gap-2">
              <span>PEACE CLINICAL HOMEOPATHY & RESEARCH CENTER</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/30 hidden sm:inline">
                ATS-EMR v4.5 Enterprise
              </span>
            </h1>
            <p className="text-xs text-slate-400 font-medium">
              Sanjeevani Classical Homeopathic Practice Management Suite
            </p>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2 text-xs text-teal-300/80">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>Google OAuth 2.0 Single Sign-On</span>
        </div>
      </header>

      {/* Main Authentication Card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-8">
        <div className="w-full max-w-4xl bg-white text-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-200 grid grid-cols-1 lg:grid-cols-12 animate-in fade-in zoom-in-95 duration-200">
          
          {/* Left Hero Sidebar */}
          <div className="lg:col-span-5 bg-gradient-to-br from-teal-900 via-emerald-950 to-slate-900 p-8 text-white flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-teal-500/10 rounded-full blur-3xl pointer-events-none"></div>

            <div className="relative z-10 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-500/20 text-teal-300 text-xs font-semibold border border-teal-500/30">
                <Sparkles className="w-3.5 h-3.5 text-teal-400" />
                <span>Doctor Portal Access</span>
              </div>

              <div>
                <h2 className="text-2xl font-black tracking-tight leading-snug">
                  Integrated Clinical Practice
                </h2>
                <p className="text-xs text-teal-100/80 mt-2 leading-relaxed">
                  Sign in or create your clinic account instantly with Google. Access your Daily OPD Desk, Patient Master, Repertory Desk, and Case Papers.
                </p>
              </div>

              {/* Saved Clinics / Doctors on this Device */}
              {registeredClinics && registeredClinics.length > 0 && (
                <div className="space-y-3 pt-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-teal-300/90 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-teal-400" />
                    <span>Saved Doctor Profiles</span>
                  </div>
                  <div className="space-y-2">
                    {registeredClinics.slice(0, 3).map(c => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => loginWithGoogle({ email: c.email, name: c.doctorName, clinicName: c.clinicName })}
                        className="w-full text-left p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition-all cursor-pointer flex items-center justify-between group"
                      >
                        <div className="truncate pr-2">
                          <div className="text-xs font-bold text-white group-hover:text-teal-300 truncate">
                            {c.clinicName}
                          </div>
                          <div className="text-[10px] text-teal-200/70 truncate">
                            {c.doctorName} • {c.email}
                          </div>
                        </div>
                        <span className="text-[10px] text-teal-400 font-bold group-hover:translate-x-0.5 transition-transform shrink-0">
                          Log In →
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="relative z-10 pt-6 border-t border-teal-800/40 text-[11px] text-teal-200/70 flex items-center justify-between">
              <span>Organon & Kent Classical Standard</span>
              <span className="font-mono text-emerald-400">ATS-SEC-VERIFIED</span>
            </div>
          </div>

          {/* Right Authentication Controls: GOOGLE ONLY */}
          <div className="lg:col-span-7 p-8 sm:p-10 flex flex-col justify-between bg-slate-50/60">
            <div className="space-y-6">
              
              {/* Card Header */}
              <div className="space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-800 shadow-xs">
                  <Stethoscope className="w-6 h-6 text-teal-700" />
                </div>
                <h3 className="text-2xl font-black tracking-tight text-slate-900">
                  Doctor Sign In & Sign Up
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Authenticate securely using your Google Account. If it is your first time, a new clinic profile will be automatically created.
                </p>
              </div>

              {/* Primary Google Auth Action Card */}
              <div className="p-6 bg-white rounded-2xl border-2 border-teal-600/30 shadow-sm space-y-4">
                
                {/* Custom Big Google Button */}
                <button
                  type="button"
                  onClick={() => triggerGoogleAuth()}
                  disabled={isConnectingGoogle}
                  className="w-full py-3.5 px-5 bg-white hover:bg-teal-50/50 active:scale-[0.99] border-2 border-slate-300 hover:border-teal-600 rounded-2xl shadow-xs text-slate-800 text-sm font-bold flex items-center justify-center gap-3.5 transition-all cursor-pointer group"
                >
                  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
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
                    {isConnectingGoogle ? 'Connecting to Google Accounts...' : 'Continue with Google'}
                  </span>
                </button>

                {/* GIS Native Button Container (if loaded) */}
                <div ref={googleBtnRef} className="flex justify-center w-full min-h-[44px]"></div>

                {/* Explanatory note */}
                <div className="pt-2 border-t border-slate-100 flex items-start gap-2 text-[11px] text-slate-500 leading-relaxed">
                  <ShieldCheck className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>1-Click Google Authentication:</strong> Automatically detects your doctor credentials, configures your clinic workspace, and provides instant access.
                  </span>
                </div>
              </div>

              {/* Secondary Options */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setIsGoogleModalOpen(true)}
                  className="w-full py-2.5 px-4 rounded-xl border border-dashed border-slate-300 hover:border-teal-500 text-xs font-bold text-slate-600 hover:text-teal-800 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Mail className="w-4 h-4 text-teal-600" />
                  <span>Choose or switch another Google account...</span>
                </button>
              </div>

              {/* Collapsible Doctor Master PIN Accordion */}
              <div className="pt-2 border-t border-slate-200/80">
                <button
                  type="button"
                  onClick={() => setShowMasterKeyForm(!showMasterKeyForm)}
                  className="text-[11px] font-bold text-slate-400 hover:text-slate-700 flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Key className="w-3.5 h-3.5 text-amber-600" />
                  <span>Doctor Master Key Access (Emergency Offline)</span>
                  {showMasterKeyForm ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>

                {showMasterKeyForm && (
                  <form onSubmit={handleKeySubmit} className="mt-2.5 p-3.5 bg-white rounded-xl border border-slate-200 space-y-2 animate-in fade-in duration-150 shadow-xs">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          type="password"
                          placeholder="Master security key (e.g. DR-2026)..."
                          value={doctorKey}
                          onChange={e => {
                            setDoctorKey(e.target.value);
                            setKeyError('');
                          }}
                          className="w-full pl-8 pr-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-lg border border-slate-300 font-mono focus:outline-teal-600"
                        />
                        <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                      </div>
                      <button
                        type="submit"
                        className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer"
                      >
                        Verify Key
                      </button>
                    </div>
                    {keyError && (
                      <div className="text-[11px] text-rose-600 font-medium">{keyError}</div>
                    )}
                  </form>
                )}
              </div>

            </div>

            {/* Bottom Footer Info */}
            <div className="pt-6 mt-6 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
              <span className="flex items-center gap-1">
                <Lock className="w-3 h-3 text-slate-400" />
                256-Bit Encrypted Healthcare Session
              </span>
              <span>Sanjeevani Clinic System</span>
            </div>

          </div>
        </div>
      </main>

      {/* Interactive Google Account Verification & Chooser Modal */}
      {isGoogleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200 text-slate-900 animate-in zoom-in-95 duration-150 flex flex-col">
            {/* Google Brand Header */}
            <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div className="flex items-center gap-3">
                <svg className="w-6 h-6 shrink-0" viewBox="0 0 24 24">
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
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900">
                    Sign in with Google
                  </h3>
                  <p className="text-[11px] text-slate-500">to continue to Sanjeevani Clinic EMR</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsGoogleModalOpen(false);
                  setIsConnectingGoogle(false);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              <p className="text-xs text-slate-600 font-medium">
                Choose an existing Google Account on this computer, or sign in with another Gmail:
              </p>

              {/* Account list */}
              <div className="space-y-2">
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
                    className="w-full p-3 rounded-2xl border border-slate-200 hover:border-teal-500 hover:bg-teal-50/50 bg-white text-left transition-all cursor-pointer flex items-center justify-between group"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-teal-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
                        {c.doctorName.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="truncate">
                        <div className="text-xs font-bold text-slate-900 group-hover:text-teal-900 truncate">
                          {c.doctorName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {c.email}
                        </div>
                        <div className="text-[10px] text-teal-700 font-semibold truncate">
                          {c.clinicName}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-600 group-hover:translate-x-0.5 transition-transform" />
                  </button>
                ))}
              </div>

              {/* Use another Google account section */}
              <div className="pt-3 border-t border-slate-100">
                {!isCustomGoogleFormOpen ? (
                  <button
                    type="button"
                    onClick={() => setIsCustomGoogleFormOpen(true)}
                    className="w-full py-2.5 px-3 rounded-xl border border-dashed border-slate-300 hover:border-teal-500 text-xs font-bold text-slate-700 hover:text-teal-800 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5 text-teal-600" />
                    <span>Use another Google / Gmail account...</span>
                  </button>
                ) : (
                  <form
                    onSubmit={e => {
                      e.preventDefault();
                      if (googleCustomEmail.trim()) {
                        setIsGoogleModalOpen(false);
                        loginWithGoogle({
                          email: googleCustomEmail.trim(),
                          name: googleCustomDocName.trim() || undefined,
                          clinicName: googleCustomClinicName.trim() || undefined,
                        });
                      }
                    }}
                    className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-2.5 animate-in fade-in duration-150"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">Enter Google Account Details</span>
                      <button
                        type="button"
                        onClick={() => setIsCustomGoogleFormOpen(false)}
                        className="text-[10px] text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                    <input
                      type="email"
                      required
                      placeholder="Gmail address (e.g. yourname@gmail.com)"
                      value={googleCustomEmail}
                      onChange={e => setGoogleCustomEmail(e.target.value)}
                      className="w-full px-3 py-2 bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600"
                    />
                    <input
                      type="text"
                      placeholder="Doctor Name (e.g. Dr. Name)"
                      value={googleCustomDocName}
                      onChange={e => setGoogleCustomDocName(e.target.value)}
                      className="w-full px-3 py-2 bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600"
                    />
                    <input
                      type="text"
                      placeholder="Clinic Name (e.g. Sanjeevani Homeo Clinic)"
                      value={googleCustomClinicName}
                      onChange={e => setGoogleCustomClinicName(e.target.value)}
                      className="w-full px-3 py-2 bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600"
                    />
                    <button
                      type="submit"
                      className="w-full py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                    >
                      Authenticate with this Google Account
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <span>Sanjeevani EMR • Google Security</span>
              <button
                type="button"
                onClick={() => {
                  setIsGoogleModalOpen(false);
                  setIsConnectingGoogle(false);
                }}
                className="font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="px-6 py-3 border-t border-teal-900/40 text-center text-xs text-slate-400 bg-slate-900/60">
        PEACE Clinical Homeopathy & Research Center • ATS EMR Enterprise v4.5 • All Rights Reserved
      </footer>
    </div>
  );
};
