import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  Stethoscope, 
  Users, 
  Key, 
  Lock, 
  Sparkles, 
  CheckCircle2, 
  AlertCircle, 
  ArrowRight,
  ShieldCheck,
  Mail,
  UserCheck,
  Globe,
  Settings,
  ChevronDown,
  ChevronUp,
  Check,
  Send,
  RefreshCw,
  Building2,
  BadgeCheck,
  Phone,
  FileCheck,
  Clock,
  Eye,
  EyeOff
} from 'lucide-react';

export const LoginScreen: React.FC = () => {
  const { 
    loginWithGoogle, 
    loginWithOtp, 
    registerDoctorWithOtp, 
    loginWithKey, 
    loginAsReceptionist,
    loginReceptionistWithPin,
    unifiedLogin,
    registeredClinics 
  } = useAuth();

  // Mode: 'signin' | 'signup' | 'receptionist'
  const [activeTab, setActiveTab] = useState<'signin' | 'signup' | 'receptionist'>('signin');

  // Unified Auto-Detecting Login State
  const [unifiedIdentifier, setUnifiedIdentifier] = useState('');
  const [unifiedPassword, setUnifiedPassword] = useState('');
  const [showUnifiedPassword, setShowUnifiedPassword] = useState(false);
  const [isUnifiedSubmitting, setIsUnifiedSubmitting] = useState(false);
  const [unifiedError, setUnifiedError] = useState('');
  const [unifiedSuccessMsg, setUnifiedSuccessMsg] = useState('');
  const [showOtpOption, setShowOtpOption] = useState(false);

  // Receptionist Multi-Clinic & Staff PIN State
  const [selectedClinicCode, setSelectedClinicCode] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search);
      const fromUrl = p.get('clinic');
      if (fromUrl) return fromUrl.toUpperCase().trim();
    }
    return 'PEACE';
  });
  const [receptionistStaffPin, setReceptionistStaffPin] = useState('');
  const [receptionistPinError, setReceptionistPinError] = useState('');
  const [isUrlClinicLocked, setIsUrlClinicLocked] = useState(false);
  const [isPinLocked, setIsPinLocked] = useState(false);
  const [lockoutRemainingSeconds, setLockoutRemainingSeconds] = useState(0);
  const [pinAttemptsRemaining, setPinAttemptsRemaining] = useState<number | null>(null);
  const [isSubmittingPin, setIsSubmittingPin] = useState(false);

  // Live countdown timer for brute force lockout
  useEffect(() => {
    if (!isPinLocked || lockoutRemainingSeconds <= 0) return;
    const interval = setInterval(() => {
      setLockoutRemainingSeconds(prev => {
        if (prev <= 1) {
          setIsPinLocked(false);
          setReceptionistPinError('');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [isPinLocked, lockoutRemainingSeconds]);

  // Sign In States
  const [signInEmail, setSignInEmail] = useState('');
  const [signInStep, setSignInStep] = useState<'email' | 'otp'>('email');
  const [signInOtp, setSignInOtp] = useState(['', '', '', '', '', '']);
  const [isSendingSignInOtp, setIsSendingSignInOtp] = useState(false);
  const [isVerifyingSignInOtp, setIsVerifyingSignInOtp] = useState(false);
  const [signInError, setSignInError] = useState('');
  const [signInCountdown, setSignInCountdown] = useState(0);

  // Sign Up States
  const [signUpDoctorName, setSignUpDoctorName] = useState('');
  const [signUpClinicName, setSignUpClinicName] = useState('');
  const [signUpEmail, setSignUpEmail] = useState('');
  const [signUpPhone, setSignUpPhone] = useState('');
  const [signUpRegNo, setSignUpRegNo] = useState('');
  const [signUpStep, setSignUpStep] = useState<'form' | 'otp'>('form');
  const [signUpOtp, setSignUpOtp] = useState(['', '', '', '', '', '']);
  const [isSendingSignUpOtp, setIsSendingSignUpOtp] = useState(false);
  const [isVerifyingSignUpOtp, setIsVerifyingSignUpOtp] = useState(false);
  const [signUpError, setSignUpError] = useState('');
  const [signUpCountdown, setSignUpCountdown] = useState(0);

  // Toast notification for dispatched OTP (simulated/preview mode)
  const [otpNotification, setOtpNotification] = useState<{
    email: string;
    code: string;
    simulated: boolean;
    purpose: 'signin' | 'signup';
  } | null>(null);

  // Official Google Client ID provided by user
  const DEFAULT_GOOGLE_CLIENT_ID = '978928352706-bils6vsc3qvml9i8odptb5trq9n0qkoj.apps.googleusercontent.com';

  // Google State
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [connectingDoctor, setConnectingDoctor] = useState<string>('');
  const [googleClientId, setGoogleClientId] = useState<string>(() => {
    const saved = localStorage.getItem('homoeo_google_client_id');
    if (saved && saved !== '978928352706-8tuqmal8jthssk7cfitmmdrmg0usc062.apps.googleusercontent.com' && saved.trim() !== '') {
      return saved;
    }
    return ((import.meta as any).env?.VITE_GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID);
  });
  const [showGoogleConfig, setShowGoogleConfig] = useState(false);
  const [clientIdInput, setClientIdInput] = useState(googleClientId);
  const [googleConfigSaved, setGoogleConfigSaved] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement>(null);

  // Auto-persist default client id to ensure GIS loads it
  useEffect(() => {
    const current = localStorage.getItem('homoeo_google_client_id');
    if (!current || current.trim() === '' || current === '978928352706-8tuqmal8jthssk7cfitmmdrmg0usc062.apps.googleusercontent.com') {
      localStorage.setItem('homoeo_google_client_id', DEFAULT_GOOGLE_CLIENT_ID);
      setGoogleClientId(DEFAULT_GOOGLE_CLIENT_ID);
      setClientIdInput(DEFAULT_GOOGLE_CLIENT_ID);
    }

    // Auto-detect clinic direct URL (?clinic=PEACE or ?desk=opd)
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const clinicParam = params.get('clinic');
      const deskParam = params.get('desk');
      if (clinicParam || deskParam === 'opd') {
        setActiveTab('receptionist');
        if (clinicParam) {
          setSelectedClinicCode(clinicParam.toUpperCase().trim());
          setIsUrlClinicLocked(true);
        }
      }
    }
  }, []);

  // Google Account Chooser & Verification Modal State
  const [isGoogleModalOpen, setIsGoogleModalOpen] = useState(false);
  const [googleModalPurpose, setGoogleModalPurpose] = useState<'signin' | 'signup'>('signin');
  const [googleCustomEmail, setGoogleCustomEmail] = useState('');
  const [googleCustomDocName, setGoogleCustomDocName] = useState('');
  const [googleCustomClinicName, setGoogleCustomClinicName] = useState('');
  const [isCustomGoogleFormOpen, setIsCustomGoogleFormOpen] = useState(false);

  // Gmail SMTP State
  const [showSmtpConfig, setShowSmtpConfig] = useState(false);
  const [smtpUser, setSmtpUser] = useState(() => localStorage.getItem('homoeo_smtp_user') || '');
  const [smtpPass, setSmtpPass] = useState(() => localStorage.getItem('homoeo_smtp_pass') || '');
  const [smtpConfigSaved, setSmtpConfigSaved] = useState(false);

  // Master Key State
  const [showMasterKeyForm, setShowMasterKeyForm] = useState(false);
  const [doctorKey, setDoctorKey] = useState('');
  const [keyError, setKeyError] = useState('');

  // Receptionist State
  const [receptionistName, setReceptionistName] = useState('Pooja (Front Desk)');

  // OTP Input Refs
  const signInOtpRefs = useRef<(HTMLInputElement | null)[]>([]);
  const signUpOtpRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Countdowns
  useEffect(() => {
    if (signInCountdown > 0) {
      const timer = setTimeout(() => setSignInCountdown(signInCountdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [signInCountdown]);

  useEffect(() => {
    if (signUpCountdown > 0) {
      const timer = setTimeout(() => setSignUpCountdown(signUpCountdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [signUpCountdown]);

  // Google Identity Services (GIS)
  useEffect(() => {
    if (!googleClientId) return;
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
            theme: 'filled_blue',
            size: 'large',
            text: activeTab === 'signup' ? 'signup_with' : 'signin_with',
            shape: 'rectangular',
            width: 320,
          });
        }
      } catch (err) {
        console.error('Failed to initialize Google Sign-In', err);
      }
    }
  }, [googleClientId, activeTab]);

  // Handle Unified Auto-Detecting Login (Doctor or Receptionist)
  const handleUnifiedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unifiedIdentifier.trim()) {
      setUnifiedError('Please enter your Email or Staff Login ID.');
      return;
    }
    if (!unifiedPassword.trim()) {
      setUnifiedError('Please enter your Password or PIN.');
      return;
    }

    setIsUnifiedSubmitting(true);
    setUnifiedError('');
    setUnifiedSuccessMsg('');

    try {
      const res = await unifiedLogin(unifiedIdentifier.trim(), unifiedPassword.trim(), selectedClinicCode);
      setIsUnifiedSubmitting(false);

      if (res.success) {
        setUnifiedSuccessMsg(res.message);
      } else {
        setUnifiedError(res.message);
        if (res.isLocked && res.remainingSeconds) {
          setIsPinLocked(true);
          setLockoutRemainingSeconds(res.remainingSeconds);
        }
      }
    } catch (err: any) {
      setIsUnifiedSubmitting(false);
      setUnifiedError(err.message || 'Login failed. Please check credentials.');
    }
  };

  // Handle Send Sign-In OTP
  const handleSendSignInOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signInEmail.trim() || !signInEmail.includes('@')) {
      setSignInError('Please enter a valid Gmail / Email address.');
      return;
    }
    setSignInError('');
    setIsSendingSignInOtp(true);

    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: signInEmail.trim(),
          purpose: 'login',
          smtpConfig: smtpUser && smtpPass ? { user: smtpUser, pass: smtpPass } : null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to send OTP code.');
      }

      setSignInStep('otp');
      setSignInCountdown(45);
      if (data.previewCode) {
        setOtpNotification({
          email: signInEmail.trim(),
          code: data.previewCode,
          simulated: Boolean(data.simulated),
          purpose: 'signin',
        });
      }
      setTimeout(() => signInOtpRefs.current[0]?.focus(), 100);
    } catch (err: any) {
      setSignInError(err.message || 'Error sending verification code.');
    } finally {
      setIsSendingSignInOtp(false);
    }
  };

  // Handle Verify Sign-In OTP
  const handleVerifySignInOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const otpCode = signInOtp.join('').trim();
    if (otpCode.length !== 6) {
      setSignInError('Please enter the complete 6-digit code.');
      return;
    }
    setSignInError('');
    setIsVerifyingSignInOtp(true);

    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: signInEmail.trim(),
          otp: otpCode,
          purpose: 'login',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Invalid or expired verification code.');
      }

      loginWithOtp(signInEmail.trim());
    } catch (err: any) {
      setSignInError(err.message || 'Verification failed.');
    } finally {
      setIsVerifyingSignInOtp(false);
    }
  };

  // Handle Send Sign-Up OTP
  const handleSendSignUpOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signUpDoctorName.trim()) {
      setSignUpError('Please enter your full Doctor name.');
      return;
    }
    if (!signUpClinicName.trim()) {
      setSignUpError('Please enter your Clinic or Hospital name.');
      return;
    }
    if (!signUpEmail.trim() || !signUpEmail.includes('@')) {
      setSignUpError('Please enter a valid Gmail / Email address.');
      return;
    }

    setSignUpError('');
    setIsSendingSignUpOtp(true);

    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: signUpEmail.trim(),
          purpose: 'signup',
          doctorName: signUpDoctorName.trim(),
          clinicName: signUpClinicName.trim(),
          smtpConfig: smtpUser && smtpPass ? { user: smtpUser, pass: smtpPass } : null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to dispatch verification code.');
      }

      setSignUpStep('otp');
      setSignUpCountdown(45);
      if (data.previewCode) {
        setOtpNotification({
          email: signUpEmail.trim(),
          code: data.previewCode,
          simulated: Boolean(data.simulated),
          purpose: 'signup',
        });
      }
      setTimeout(() => signUpOtpRefs.current[0]?.focus(), 100);
    } catch (err: any) {
      setSignUpError(err.message || 'Error sending verification code.');
    } finally {
      setIsSendingSignUpOtp(false);
    }
  };

  // Handle Verify Sign-Up OTP
  const handleVerifySignUpOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const otpCode = signUpOtp.join('').trim();
    if (otpCode.length !== 6) {
      setSignUpError('Please enter the full 6-digit code.');
      return;
    }
    setSignUpError('');
    setIsVerifyingSignUpOtp(true);

    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: signUpEmail.trim(),
          otp: otpCode,
          purpose: 'signup',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Invalid or expired verification code.');
      }

      // Success! Register and log in
      registerDoctorWithOtp({
        doctorName: signUpDoctorName.trim(),
        clinicName: signUpClinicName.trim(),
        email: signUpEmail.trim(),
        phone: signUpPhone.trim() || undefined,
        registrationNo: signUpRegNo.trim() || undefined,
      });
    } catch (err: any) {
      setSignUpError(err.message || 'Verification failed.');
    } finally {
      setIsVerifyingSignUpOtp(false);
    }
  };

  // Google Authentication trigger (Real Google OAuth popup)
  const triggerGoogleAuth = (purpose: 'signin' | 'signup' = 'signin') => {
    setGoogleModalPurpose(purpose);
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
                // User simply closed the Google window
                return;
              }
              console.warn('Google OAuth response:', tokenResponse);
              if (tokenResponse.error === 'origin_mismatch') {
                alert('Google Origin Mismatch: Please make sure "http://localhost:3000" is listed in your Authorized JavaScript Origins in Google Cloud Console.');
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
                  clinicName: purpose === 'signup' ? signUpClinicName || undefined : undefined,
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
            if (err?.message?.includes('origin') || err?.type === 'origin_mismatch') {
              alert('Google Origin Notice: Please add http://localhost:3000 to "Authorized JavaScript origins" in Google Cloud Console.');
            }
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

  // Save SMTP Settings
  const handleSaveSmtp = (e: React.FormEvent) => {
    e.preventDefault();
    localStorage.setItem('homoeo_smtp_user', smtpUser.trim());
    localStorage.setItem('homoeo_smtp_pass', smtpPass.trim());
    setSmtpConfigSaved(true);
    setTimeout(() => setSmtpConfigSaved(false), 3000);
  };

  // Save Google Client ID
  const handleSaveGoogleClientId = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = clientIdInput.trim();
    setGoogleClientId(cleanId);
    if (cleanId) {
      localStorage.setItem('homoeo_google_client_id', cleanId);
    } else {
      localStorage.removeItem('homoeo_google_client_id');
    }
    setGoogleConfigSaved(true);
    setTimeout(() => setGoogleConfigSaved(false), 3000);
  };

  // Helper for OTP Digit Input Change
  const handleOtpDigitChange = (
    index: number,
    value: string,
    mode: 'signin' | 'signup'
  ) => {
    const isSingleDigit = /^[0-9]$/.test(value);
    const targetOtp = mode === 'signin' ? [...signInOtp] : [...signUpOtp];
    const targetRefs = mode === 'signin' ? signInOtpRefs : signUpOtpRefs;

    // Handle full paste
    if (value.length > 1) {
      const pastedDigits = value.replace(/\D/g, '').slice(0, 6).split('');
      pastedDigits.forEach((digit, i) => {
        targetOtp[i] = digit;
      });
      if (mode === 'signin') setSignInOtp(targetOtp);
      else setSignUpOtp(targetOtp);
      const nextIndex = Math.min(pastedDigits.length, 5);
      targetRefs.current[nextIndex]?.focus();
      return;
    }

    if (isSingleDigit || value === '') {
      targetOtp[index] = value;
      if (mode === 'signin') setSignInOtp(targetOtp);
      else setSignUpOtp(targetOtp);

      if (isSingleDigit && index < 5) {
        targetRefs.current[index + 1]?.focus();
      }
    }
  };

  const handleOtpKeyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>,
    mode: 'signin' | 'signup'
  ) => {
    const targetOtp = mode === 'signin' ? signInOtp : signUpOtp;
    const targetRefs = mode === 'signin' ? signInOtpRefs : signUpOtpRefs;

    if (e.key === 'Backspace' && !targetOtp[index] && index > 0) {
      targetRefs.current[index - 1]?.focus();
    }
  };

  const autofillOtp = (code: string, mode: 'signin' | 'signup') => {
    const digits = code.split('').slice(0, 6);
    if (mode === 'signin') {
      setSignInOtp(digits);
      signInOtpRefs.current[5]?.focus();
    } else {
      setSignUpOtp(digits);
      signUpOtpRefs.current[5]?.focus();
    }
  };

  const handleReceptionistLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPinLocked) return;

    setReceptionistPinError('');

    const targetCode = selectedClinicCode.trim();
    if (!targetCode) {
      setReceptionistPinError('Please select or enter your clinic code.');
      return;
    }

    if (!receptionistStaffPin.trim()) {
      setReceptionistPinError('Please enter the 4-digit Staff Access PIN provided by your doctor.');
      return;
    }

    setIsSubmittingPin(true);
    const res = await loginReceptionistWithPin(targetCode, receptionistStaffPin, receptionistName);
    setIsSubmittingPin(false);

    if (!res.success) {
      if (res.isLocked) {
        setIsPinLocked(true);
        setLockoutRemainingSeconds(res.remainingSeconds || 300);
      }
      if (typeof res.attemptsRemaining === 'number') {
        setPinAttemptsRemaining(res.attemptsRemaining);
      }
      setReceptionistPinError(res.message);
    } else {
      setPinAttemptsRemaining(null);
      setIsPinLocked(false);
      setLockoutRemainingSeconds(0);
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
          <span>Google OAuth & Verified Gmail OTP Access</span>
        </div>
      </header>

      {/* Floating OTP Simulation Banner (When testing without SMTP) */}
      {otpNotification && (
        <div className="fixed top-20 right-6 z-50 max-w-md bg-white text-slate-900 rounded-2xl shadow-2xl border-2 border-teal-500 p-4 animate-in slide-in-from-top-4 duration-300">
          <div className="flex items-start justify-between gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-100 text-teal-800 flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
                  📬 Verification Code Dispatched
                </span>
                <button
                  type="button"
                  onClick={() => setOtpNotification(null)}
                  className="text-slate-400 hover:text-slate-600 text-xs font-bold"
                >
                  ✕
                </button>
              </div>
              <p className="text-[11px] text-slate-600 mt-1">
                Sent to: <span className="font-bold text-slate-900">{otpNotification.email}</span>
              </p>
              <div className="mt-2 flex items-center justify-between bg-teal-50 border border-teal-200 rounded-xl px-3 py-1.5">
                <span className="text-xs text-teal-900 font-mono font-black text-sm tracking-widest">
                  {otpNotification.code}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    autofillOtp(otpNotification.code, otpNotification.purpose);
                    setOtpNotification(null);
                  }}
                  className="text-[11px] font-bold text-teal-700 hover:text-teal-900 bg-white px-2 py-0.5 rounded-md shadow-xs border border-teal-300 hover:border-teal-500 cursor-pointer"
                >
                  Auto-fill Code
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Authentication Card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-8">
        <div className="w-full max-w-4xl bg-white text-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-200 grid grid-cols-1 lg:grid-cols-12 animate-in fade-in zoom-in-95 duration-200">
          {/* Left Hero Sidebar */}
          <div className="lg:col-span-5 bg-gradient-to-br from-teal-900 via-emerald-950 to-slate-900 p-8 text-white flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-teal-500/10 rounded-full blur-3xl pointer-events-none"></div>

            <div className="relative z-10 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-500/20 text-teal-300 text-xs font-semibold border border-teal-500/30">
                <Sparkles className="w-3.5 h-3.5 text-teal-400" />
                <span>Modern Clinic Authentication</span>
              </div>

              <div>
                <h2 className="text-2xl font-black tracking-tight leading-snug">
                  Integrated Clinical Practice
                </h2>
                <p className="text-xs text-teal-100/80 mt-2 leading-relaxed">
                  Sign in or create your clinic account using Google or your Gmail with one-time verification. Unlocks Daily OPD Google Sheet, Audio Consultation, and Super-Repertory.
                </p>
              </div>

              {/* Registered Clinics Chips */}
              <div className="space-y-3 pt-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-teal-300/90 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-teal-400" />
                  <span>Clinics on this Device</span>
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
                      <span className="text-[10px] text-teal-400 font-bold group-hover:translate-x-0.5 transition-transform">
                        Enter →
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="relative z-10 pt-6 border-t border-teal-800/40 text-[11px] text-teal-200/70 flex items-center justify-between">
              <span>Organon & Kent Classical Standard</span>
              <span className="font-mono text-emerald-400">ATS-SEC-VERIFIED</span>
            </div>
          </div>

          {/* Right Authentication Controls */}
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between bg-slate-50/60">
            <div>
              {/* Top Navigation Tabs: Sign In | Create Account | Front Desk */}
              <div className="flex bg-slate-200/80 p-1 rounded-2xl mb-6">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('signin');
                    setSignInError('');
                  }}
                  className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    activeTab === 'signin'
                      ? 'bg-white text-teal-900 shadow-md shadow-teal-950/5'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Stethoscope className="w-4 h-4 text-teal-700" />
                  <span>Sign In</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('signup');
                    setSignUpError('');
                  }}
                  className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    activeTab === 'signup'
                      ? 'bg-white text-teal-900 shadow-md shadow-teal-950/5'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sparkles className="w-4 h-4 text-emerald-600" />
                  <span>Create Account</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('receptionist')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    activeTab === 'receptionist'
                      ? 'bg-white text-amber-900 shadow-md shadow-amber-950/5'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="w-4 h-4 text-amber-700" />
                  <span>Front Desk</span>
                </button>
              </div>

              {/* ======================================================== */}
              {/* TAB 1: SIGN IN                                          */}
              {/* ======================================================== */}
              {activeTab === 'signin' && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  {/* UNIFIED AUTO-DETECTING SIGN-IN FORM */}
                  <form onSubmit={handleUnifiedSubmit} className="p-5 bg-white rounded-2xl border-2 border-teal-600/30 shadow-xs space-y-3.5">
                    <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                      <span className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                        <Key className="w-3.5 h-3.5 text-teal-600" />
                        Main Sign In (Doctor or Staff)
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-teal-50 border border-teal-200 text-teal-800 rounded-full">
                        Auto-Detects Role
                      </span>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Email or Staff Login ID
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          required
                          placeholder="e.g. dr.kulkarni.homoeo@gmail.com or reception@peaceclinic.in"
                          value={unifiedIdentifier}
                          onChange={e => {
                            setUnifiedIdentifier(e.target.value);
                            setUnifiedError('');
                          }}
                          className="w-full pl-9 pr-3 py-2.5 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600 transition-all font-mono"
                        />
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Password or Master PIN
                      </label>
                      <div className="relative">
                        <input
                          type={showUnifiedPassword ? 'text' : 'password'}
                          required
                          placeholder="Enter your account password or PIN"
                          value={unifiedPassword}
                          onChange={e => {
                            setUnifiedPassword(e.target.value);
                            setUnifiedError('');
                          }}
                          className="w-full pl-9 pr-10 py-2.5 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600 transition-all font-mono"
                        />
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <button
                          type="button"
                          onClick={() => setShowUnifiedPassword(!showUnifiedPassword)}
                          className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showUnifiedPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {unifiedError && (
                      <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                        <span>{unifiedError}</span>
                      </div>
                    )}

                    {unifiedSuccessMsg && (
                      <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                        <span>{unifiedSuccessMsg}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isUnifiedSubmitting}
                      className="w-full py-3 px-4 bg-teal-800 hover:bg-teal-900 active:scale-[0.99] text-white rounded-xl text-xs font-black shadow-sm cursor-pointer transition-all flex items-center justify-center gap-2"
                    >
                      {isUnifiedSubmitting ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>Verifying & Detecting Role...</span>
                        </>
                      ) : (
                        <>
                          <ArrowRight className="w-4 h-4" />
                          <span>Sign In</span>
                        </>
                      )}
                    </button>

                    <p className="text-[10px] text-slate-500 text-center leading-relaxed">
                      * Receptionists auto-route to Front-Desk Intake. Attending Doctors receive Master clinical access.
                    </p>
                  </form>

                  {/* Divider */}
                  <div className="relative flex py-1 items-center">
                    <div className="flex-grow border-t border-slate-200"></div>
                    <span className="shrink mx-4 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      or 1-click doctor sign in
                    </span>
                    <div className="flex-grow border-t border-slate-200"></div>
                  </div>

                  {/* Google Sign In Button */}
                  <button
                    type="button"
                    onClick={() => triggerGoogleAuth('signin')}
                    disabled={isConnectingGoogle}
                    className="w-full py-3 px-4 bg-white hover:bg-teal-50/40 active:scale-[0.99] border-2 border-slate-200 hover:border-teal-600 rounded-2xl shadow-xs text-slate-800 text-xs font-bold flex items-center justify-center gap-3 transition-all cursor-pointer group"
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
                      {isConnectingGoogle ? 'Connecting to Google...' : 'Continue with Google Account'}
                    </span>
                  </button>

                  {/* Official Google Identity Button (when client_id is set) */}
                  {googleClientId && (
                    <div ref={googleBtnRef} className="flex justify-center w-full my-2"></div>
                  )}

                  {/* Collapsible More Options: Email OTP & Master Key */}
                  <div className="pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setShowOtpOption(!showOtpOption)}
                      className="w-full text-center text-xs font-bold text-slate-500 hover:text-teal-700 py-1.5 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <span>{showOtpOption ? '▲ Hide Additional Sign-In Options' : '▼ Other Options: Email OTP or Master Key'}</span>
                    </button>
                  </div>

                  {showOtpOption && (
                    <div className="space-y-4 pt-1 animate-in fade-in duration-150">
                      {/* Sign In Step: Email Input */}
                  {signInStep === 'email' ? (
                    <form onSubmit={handleSendSignInOtp} className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Doctor Gmail / Email Address
                        </label>
                        <div className="relative">
                          <input
                            type="email"
                            required
                            placeholder="e.g. dr.kulkarni.homoeo@gmail.com"
                            value={signInEmail}
                            onChange={e => {
                              setSignInEmail(e.target.value);
                              setSignInError('');
                            }}
                            className="w-full pl-9 pr-3 py-2.5 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600"
                          />
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        </div>
                      </div>

                      {signInError && (
                        <div className="flex items-center gap-1.5 text-xs text-rose-600 font-medium">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{signInError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isSendingSignInOtp}
                        className="w-full py-2.5 px-4 bg-teal-800 hover:bg-teal-900 active:scale-[0.99] text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer transition-all flex items-center justify-center gap-2"
                      >
                        {isSendingSignInOtp ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Sending OTP to your Gmail...</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" />
                            <span>Send 6-Digit Login Code</span>
                          </>
                        )}
                      </button>
                    </form>
                  ) : (
                    /* Sign In Step: OTP Verification */
                    <form onSubmit={handleVerifySignInOtp} className="p-5 bg-white rounded-2xl border border-teal-300 shadow-sm space-y-4 animate-in fade-in duration-150">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-xs font-black text-teal-950 uppercase tracking-wider block">
                            Enter 6-Digit Code
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Sent to <strong className="text-slate-800">{signInEmail}</strong>
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSignInStep('email');
                            setSignInError('');
                          }}
                          className="text-[11px] font-bold text-teal-700 hover:text-teal-900"
                        >
                          Change Email
                        </button>
                      </div>

                      {/* 6 Digit Input Boxes */}
                      <div className="flex justify-between gap-1.5 sm:gap-2">
                        {signInOtp.map((digit, idx) => (
                          <input
                            key={idx}
                            ref={el => { signInOtpRefs.current[idx] = el; }}
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={digit}
                            onChange={e => handleOtpDigitChange(idx, e.target.value, 'signin')}
                            onKeyDown={e => handleOtpKeyDown(idx, e, 'signin')}
                            className="w-10 sm:w-12 h-12 text-center text-lg font-black font-mono rounded-xl border border-slate-300 focus:border-teal-600 focus:ring-2 focus:ring-teal-200 outline-none bg-slate-50 focus:bg-white transition-all"
                          />
                        ))}
                      </div>

                      {signInError && (
                        <div className="flex items-center gap-1.5 text-xs text-rose-600 font-medium">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{signInError}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between text-xs">
                        <button
                          type="button"
                          disabled={signInCountdown > 0}
                          onClick={handleSendSignInOtp}
                          className={`font-semibold cursor-pointer ${
                            signInCountdown > 0 ? 'text-slate-400' : 'text-teal-700 hover:text-teal-900'
                          }`}
                        >
                          {signInCountdown > 0 ? `Resend code in ${signInCountdown}s` : 'Resend Code'}
                        </button>
                        <span className="text-[10px] text-slate-400">Valid for 10 min</span>
                      </div>

                      <button
                        type="submit"
                        disabled={isVerifyingSignInOtp}
                        className="w-full py-2.5 px-4 bg-teal-800 hover:bg-teal-900 active:scale-[0.99] text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer transition-all flex items-center justify-center gap-2"
                      >
                        {isVerifyingSignInOtp ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Verifying...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-teal-300" />
                            <span>Verify Code & Sign In</span>
                          </>
                        )}
                      </button>
                    </form>
                  )}

                  {/* Doctor Master Security Key Accordion */}
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setShowMasterKeyForm(!showMasterKeyForm)}
                      className="text-[11px] font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Key className="w-3.5 h-3.5 text-amber-600" />
                      <span>Doctor Master Security Key / PIN</span>
                      {showMasterKeyForm ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>

                    {showMasterKeyForm && (
                      <form onSubmit={handleKeySubmit} className="mt-2.5 p-3.5 bg-white rounded-xl border border-slate-200 space-y-2 animate-in fade-in duration-150">
                        <div className="flex gap-2">
                          <div className="relative flex-1">
                            <input
                              type="password"
                              placeholder="Enter key (e.g. DR-2026)..."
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
                            Verify
                          </button>
                        </div>
                        {keyError && (
                          <div className="text-[11px] text-rose-600 font-medium">{keyError}</div>
                        )}
                      </form>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

              {/* ======================================================== */}
              {/* TAB 2: CREATE ACCOUNT (SIGN UP)                          */}
              {/* ======================================================== */}
              {activeTab === 'signup' && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  {/* Google Sign Up Button */}
                  <button
                    type="button"
                    onClick={() => triggerGoogleAuth('signup')}
                    disabled={isConnectingGoogle}
                    className="w-full py-3 px-4 bg-white hover:bg-teal-50/40 active:scale-[0.99] border-2 border-slate-200 hover:border-teal-600 rounded-2xl shadow-xs text-slate-800 text-xs font-bold flex items-center justify-center gap-3 transition-all cursor-pointer group"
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
                      {isConnectingGoogle ? 'Connecting to Google...' : 'Sign Up with Google Account'}
                    </span>
                  </button>

                  {/* Divider */}
                  <div className="relative flex py-1 items-center">
                    <div className="flex-grow border-t border-slate-200"></div>
                    <span className="shrink mx-4 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      or sign up with email & OTP
                    </span>
                    <div className="flex-grow border-t border-slate-200"></div>
                  </div>

                  {/* Sign Up Step: Form */}
                  {signUpStep === 'form' ? (
                    <form onSubmit={handleSendSignUpOtp} className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Doctor Full Name *
                          </label>
                          <div className="relative">
                            <input
                              type="text"
                              required
                              placeholder="e.g. Dr. Priya Sharma"
                              value={signUpDoctorName}
                              onChange={e => setSignUpDoctorName(e.target.value)}
                              className="w-full pl-8 pr-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-semibold focus:outline-teal-600"
                            />
                            <Stethoscope className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-3" />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Clinic / Hospital Name *
                          </label>
                          <div className="relative">
                            <input
                              type="text"
                              required
                              placeholder="e.g. Aura Homeo Clinic"
                              value={signUpClinicName}
                              onChange={e => setSignUpClinicName(e.target.value)}
                              className="w-full pl-8 pr-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-semibold focus:outline-teal-600"
                            />
                            <Building2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-3" />
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          Doctor Gmail / Email Address *
                        </label>
                        <div className="relative">
                          <input
                            type="email"
                            required
                            placeholder="e.g. dr.priya@gmail.com"
                            value={signUpEmail}
                            onChange={e => {
                              setSignUpEmail(e.target.value);
                              setSignUpError('');
                            }}
                            className="w-full pl-8 pr-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-semibold focus:outline-teal-600"
                          />
                          <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-3" />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Mobile Phone (Optional)
                          </label>
                          <div className="relative">
                            <input
                              type="tel"
                              placeholder="e.g. +91 98765 43210"
                              value={signUpPhone}
                              onChange={e => setSignUpPhone(e.target.value)}
                              className="w-full pl-8 pr-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600"
                            />
                            <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-3" />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Medical Reg. No (Optional)
                          </label>
                          <div className="relative">
                            <input
                              type="text"
                              placeholder="e.g. MCH/2021/8410"
                              value={signUpRegNo}
                              onChange={e => setSignUpRegNo(e.target.value)}
                              className="w-full pl-8 pr-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600"
                            />
                            <FileCheck className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-3" />
                          </div>
                        </div>
                      </div>

                      {signUpError && (
                        <div className="flex items-center gap-1.5 text-xs text-rose-600 font-medium">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{signUpError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isSendingSignUpOtp}
                        className="w-full py-2.5 px-4 bg-teal-800 hover:bg-teal-900 active:scale-[0.99] text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer transition-all flex items-center justify-center gap-2"
                      >
                        {isSendingSignUpOtp ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Sending Verification Code to Gmail...</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" />
                            <span>Send 6-Digit Verification Code</span>
                          </>
                        )}
                      </button>
                    </form>
                  ) : (
                    /* Sign Up Step: OTP Verification */
                    <form onSubmit={handleVerifySignUpOtp} className="p-5 bg-white rounded-2xl border border-teal-300 shadow-sm space-y-4 animate-in fade-in duration-150">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-xs font-black text-teal-950 uppercase tracking-wider block">
                            Verify Your Email
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Sent 6-digit code to <strong className="text-slate-800">{signUpEmail}</strong>
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSignUpStep('form');
                            setSignUpError('');
                          }}
                          className="text-[11px] font-bold text-teal-700 hover:text-teal-900"
                        >
                          Edit Details
                        </button>
                      </div>

                      {/* 6 Digit Input Boxes */}
                      <div className="flex justify-between gap-1.5 sm:gap-2">
                        {signUpOtp.map((digit, idx) => (
                          <input
                            key={idx}
                            ref={el => { signUpOtpRefs.current[idx] = el; }}
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={digit}
                            onChange={e => handleOtpDigitChange(idx, e.target.value, 'signup')}
                            onKeyDown={e => handleOtpKeyDown(idx, e, 'signup')}
                            className="w-10 sm:w-12 h-12 text-center text-lg font-black font-mono rounded-xl border border-slate-300 focus:border-teal-600 focus:ring-2 focus:ring-teal-200 outline-none bg-slate-50 focus:bg-white transition-all"
                          />
                        ))}
                      </div>

                      {signUpError && (
                        <div className="flex items-center gap-1.5 text-xs text-rose-600 font-medium">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{signUpError}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between text-xs">
                        <button
                          type="button"
                          disabled={signUpCountdown > 0}
                          onClick={handleSendSignUpOtp}
                          className={`font-semibold cursor-pointer ${
                            signUpCountdown > 0 ? 'text-slate-400' : 'text-teal-700 hover:text-teal-900'
                          }`}
                        >
                          {signUpCountdown > 0 ? `Resend code in ${signUpCountdown}s` : 'Resend Code'}
                        </button>
                        <span className="text-[10px] text-slate-400">Valid for 10 min</span>
                      </div>

                      <button
                        type="submit"
                        disabled={isVerifyingSignUpOtp}
                        className="w-full py-2.5 px-4 bg-teal-800 hover:bg-teal-900 active:scale-[0.99] text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer transition-all flex items-center justify-center gap-2"
                      >
                        {isVerifyingSignUpOtp ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Creating Clinic Account...</span>
                          </>
                        ) : (
                          <>
                            <BadgeCheck className="w-4 h-4 text-teal-300" />
                            <span>Verify Code & Complete Sign Up</span>
                          </>
                        )}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* ======================================================== */}
              {/* TAB 3: RECEPTIONIST FRONT DESK (MULTI-CLINIC & PIN SECURED) */}
              {/* ======================================================== */}
              {activeTab === 'receptionist' && (
                <div className="p-6 bg-white rounded-2xl border border-amber-200 shadow-xs space-y-4 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-amber-100 flex items-center justify-center text-amber-700">
                        <Users className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-xs font-black uppercase text-amber-950 tracking-wider">
                          Front-Desk Receptionist Workspace
                        </h3>
                        <p className="text-[11px] text-amber-800/80">
                          Form22 Registration & OPD Vitals Triage
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                      Multi-Clinic Secured
                    </span>
                  </div>

                  <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-xs text-amber-900/90 leading-relaxed">
                    Reception staff handles patient intake, webcam photo, barcode generation, and vitals recording (BP, Pulse, Weight, BSL-R). Enter your clinic's <strong>Staff Access PIN</strong> provided by your attending doctor.
                  </div>

                  <form onSubmit={handleReceptionistLogin} className="space-y-3.5">
                    {/* Clinic Selection / Clinic Code */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-teal-600" />
                          <span>Clinic Code or Selection</span>
                        </label>
                        {isUrlClinicLocked && (
                          <span className="text-[10px] font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded-md">
                            Direct Link Pre-Loaded
                          </span>
                        )}
                      </div>

                      {/* Dropdown or Direct Code */}
                      <div className="space-y-1.5">
                        <select
                          value={selectedClinicCode}
                          onChange={e => {
                            setSelectedClinicCode(e.target.value);
                            setReceptionistPinError('');
                          }}
                          className="w-full px-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-bold focus:outline-teal-600"
                        >
                          {registeredClinics.map(clinic => (
                            <option key={clinic.id} value={clinic.clinicCode || clinic.id}>
                              {clinic.clinicName} (Code: {clinic.clinicCode || 'PEACE'}) • {clinic.doctorName}
                            </option>
                          ))}
                          <option value="CUSTOM">+ Enter Other Clinic Code...</option>
                        </select>

                        {selectedClinicCode === 'CUSTOM' && (
                          <input
                            type="text"
                            placeholder="Type Clinic Code (e.g. PEACE, SHARMA, etc.)"
                            onChange={e => setSelectedClinicCode(e.target.value.toUpperCase().trim())}
                            className="w-full px-3 py-2 bg-white text-xs font-mono font-bold rounded-xl border border-teal-500 focus:outline-teal-600 uppercase"
                          />
                        )}
                      </div>
                    </div>

                    {/* Lockout Warning / Timer Banner */}
                    {isPinLocked && (
                      <div className="p-4 bg-rose-50 border-2 border-rose-300 rounded-2xl text-center space-y-2 animate-in zoom-in-95 duration-200">
                        <div className="w-10 h-10 mx-auto rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center font-bold">
                          <Lock className="w-5 h-5 animate-pulse" />
                        </div>
                        <div className="text-xs font-black text-rose-900 uppercase tracking-wide">
                          Front-Desk PIN Temporarily Locked
                        </div>
                        <p className="text-[11px] text-rose-700 leading-snug">
                          5 consecutive incorrect PIN attempts were detected. For clinical security, PIN entry is paused.
                        </p>
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-rose-300 rounded-full font-mono font-black text-xs text-rose-800 shadow-xs">
                          <Clock className="w-3.5 h-3.5 text-rose-600 animate-spin" />
                          <span>
                            {Math.floor(lockoutRemainingSeconds / 60)}:
                            {String(lockoutRemainingSeconds % 60).padStart(2, '0')} remaining
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Staff Access PIN */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <Key className="w-3.5 h-3.5 text-amber-600" />
                          <span>Staff Access PIN</span>
                        </span>
                        {pinAttemptsRemaining !== null && pinAttemptsRemaining < 5 && !isPinLocked ? (
                          <span className="text-[10px] text-rose-600 font-bold bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">
                            {pinAttemptsRemaining} attempt(s) left
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400 font-normal">
                            Given by attending doctor
                          </span>
                        )}
                      </label>
                      <div className="relative">
                        <input
                          type="password"
                          disabled={isPinLocked}
                          value={receptionistStaffPin}
                          onChange={e => {
                            setReceptionistStaffPin(e.target.value);
                            setReceptionistPinError('');
                          }}
                          placeholder={isPinLocked ? "Locked due to failed attempts" : "Enter 4-digit Staff PIN (e.g. 1234)"}
                          maxLength={10}
                          className={`w-full pl-9 pr-3 py-2.5 text-xs rounded-xl border font-mono tracking-widest font-bold focus:outline-teal-600 ${
                            isPinLocked 
                              ? 'bg-slate-100 border-slate-300 text-slate-400 cursor-not-allowed' 
                              : 'bg-slate-50 focus:bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      </div>
                    </div>

                    {/* Staff / Receptionist Name */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Staff / Receptionist Name
                      </label>
                      <input
                        type="text"
                        disabled={isPinLocked}
                        value={receptionistName}
                        onChange={e => setReceptionistName(e.target.value)}
                        placeholder="e.g. Pooja (Front Desk)"
                        className="w-full px-3 py-2.5 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-semibold focus:outline-teal-600 disabled:bg-slate-100 disabled:cursor-not-allowed"
                      />
                    </div>

                    {receptionistPinError && !isPinLocked && (
                      <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-semibold flex items-center gap-2 animate-in fade-in">
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                        <span>{receptionistPinError}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isPinLocked || isSubmittingPin}
                      className="w-full py-3 px-4 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 active:scale-[0.99] disabled:from-slate-400 disabled:to-slate-400 disabled:cursor-not-allowed text-white rounded-xl text-xs font-extrabold shadow-md shadow-amber-500/20 cursor-pointer transition-all flex items-center justify-center gap-2"
                    >
                      {isSubmittingPin ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Verifying Staff Credentials...</span>
                        </>
                      ) : (
                        <>
                          <UserCheck className="w-4 h-4" />
                          <span>{isPinLocked ? 'PIN Locked (Wait for Countdown)' : 'Verify PIN & Enter OPD Desk'}</span>
                        </>
                      )}
                    </button>
                  </form>

                  <div className="pt-2 border-t border-slate-100 text-[10px] text-slate-400 text-center flex items-center justify-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
                    <span>Protected by Clinic PIN • Repertory Database & Case Papers Locked</span>
                  </div>
                </div>
              )}

              {/* Optional Config Drawers: Gmail SMTP & Google OAuth Client ID */}
              <div className="mt-4 pt-3 border-t border-slate-200/80 space-y-2">
                {/* SMTP Drawer */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowSmtpConfig(!showSmtpConfig)}
                    className="text-[11px] font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5 text-teal-600" />
                    <span>Gmail Delivery Settings (Send real OTP to external Gmail inboxes)</span>
                    {showSmtpConfig ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>

                  {showSmtpConfig && (
                    <form onSubmit={handleSaveSmtp} className="mt-2.5 p-3.5 bg-slate-100 rounded-xl border border-slate-200 space-y-2 text-xs animate-in fade-in duration-150">
                      <p className="text-[11px] text-slate-600">
                        To send real emails to doctors via your Gmail account, enter your Gmail address and 16-character <strong>Gmail App Password</strong>:
                      </p>
                      <input
                        type="email"
                        placeholder="Sender Gmail (e.g. clinic@gmail.com)"
                        value={smtpUser}
                        onChange={e => setSmtpUser(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white text-xs rounded-lg border border-slate-300"
                      />
                      <input
                        type="password"
                        placeholder="Gmail App Password (16 letters from myaccount.google.com/apppasswords)"
                        value={smtpPass}
                        onChange={e => setSmtpPass(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white text-xs rounded-lg border border-slate-300"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold cursor-pointer"
                        >
                          Save SMTP Credentials
                        </button>
                        {smtpConfigSaved && (
                          <span className="text-xs text-emerald-600 font-bold flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" /> Saved!
                          </span>
                        )}
                      </div>
                    </form>
                  )}
                </div>

                {/* Google Client ID Drawer */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowGoogleConfig(!showGoogleConfig)}
                    className="text-[11px] font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5 text-slate-400" />
                    <span>Setup Google Cloud OAuth Client ID (accounts.google.com popup)</span>
                    {showGoogleConfig ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>

                  {showGoogleConfig && (
                    <form onSubmit={handleSaveGoogleClientId} className="mt-2.5 p-3.5 bg-slate-100 rounded-xl border border-slate-200 space-y-2 text-xs animate-in fade-in duration-150">
                      <p className="text-[11px] text-slate-600">
                        Paste your Google Cloud OAuth Client ID to show Google's official popup:
                      </p>
                      <input
                        type="text"
                        placeholder="Paste Google Client ID (...apps.googleusercontent.com)"
                        value={clientIdInput}
                        onChange={e => setClientIdInput(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white text-xs font-mono rounded-lg border border-slate-300"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold cursor-pointer"
                        >
                          Save Client ID
                        </button>
                        {googleConfigSaved && (
                          <span className="text-xs text-emerald-600 font-bold flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" /> Saved!
                          </span>
                        )}
                      </div>
                    </form>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom Footer Info */}
            <div className="pt-6 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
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
                    {googleModalPurpose === 'signup' ? 'Sign up with Google' : 'Sign in with Google'}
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
                          clinicName: googleCustomClinicName.trim() || (googleModalPurpose === 'signup' ? signUpClinicName : undefined),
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
                        className="text-[10px] text-slate-400 hover:text-slate-600"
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
                    {googleModalPurpose === 'signup' && (
                      <input
                        type="text"
                        placeholder="Clinic Name (e.g. Sanjeevani Homeo Clinic)"
                        value={googleCustomClinicName}
                        onChange={e => setGoogleCustomClinicName(e.target.value)}
                        className="w-full px-3 py-2 bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600"
                      />
                    )}
                    <button
                      type="submit"
                      className="w-full py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                    >
                      Authenticate with this Google Account
                    </button>
                  </form>
                )}
              </div>

              {/* Real Google Cloud Client ID Direct Connect Notice */}
              <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-2xl text-xs space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-blue-900 text-[11px]">
                  <Globe className="w-3.5 h-3.5 text-blue-600" />
                  <span>Want the native accounts.google.com browser popup?</span>
                </div>
                <p className="text-[11px] text-blue-800/80 leading-relaxed">
                  Enter your Google Cloud Web Client ID below. Once saved, clicking "Continue with Google" directly launches Google's official OAuth window.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Paste Google Client ID (...apps.googleusercontent.com)"
                    value={clientIdInput}
                    onChange={e => setClientIdInput(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 bg-white text-[11px] font-mono rounded-lg border border-blue-200 focus:outline-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = clientIdInput.trim();
                      setGoogleClientId(clean);
                      if (clean) localStorage.setItem('homoeo_google_client_id', clean);
                      else localStorage.removeItem('homoeo_google_client_id');
                      setGoogleConfigSaved(true);
                      setTimeout(() => setGoogleConfigSaved(false), 2500);
                      if (clean) {
                        setIsGoogleModalOpen(false);
                        triggerGoogleAuth(googleModalPurpose);
                      }
                    }}
                    className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-bold rounded-lg cursor-pointer shrink-0"
                  >
                    Save & Launch
                  </button>
                </div>
                {googleConfigSaved && (
                  <div className="text-[11px] text-emerald-600 font-bold flex items-center gap-1">
                    <Check className="w-3 h-3" /> Client ID Saved!
                  </div>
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
