import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  Key, 
  ShieldCheck, 
  UserCheck, 
  Lock, 
  X, 
  AlertCircle,
  Stethoscope,
  Users,
  LogOut,
  Mail,
  Send,
  Building2,
  CheckCircle2,
  RefreshCw
} from 'lucide-react';

export const LoginModal: React.FC = () => {
  const { 
    isLoginModalOpen, 
    setIsLoginModalOpen, 
    loginWithGoogle, 
    loginWithOtp,
    loginWithKey, 
    loginAsReceptionist, 
    logout,
    user,
    registeredClinics 
  } = useAuth();

  const [activeSubTab, setActiveSubTab] = useState<'google' | 'otp' | 'key' | 'receptionist'>('google');

  // Key State
  const [doctorKey, setDoctorKey] = useState('');
  const [keyError, setKeyError] = useState('');

  // OTP State
  const [otpEmail, setOtpEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpStep, setOtpStep] = useState<'email' | 'code'>('email');
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [otpError, setOtpError] = useState('');
  const [simulatedCode, setSimulatedCode] = useState('');

  // Google State
  const [isAuthenticatingGoogle, setIsAuthenticatingGoogle] = useState(false);
  const [customGoogleEmail, setCustomGoogleEmail] = useState('');
  const [customDoctorName, setCustomDoctorName] = useState('');
  const [customClinicName, setCustomClinicName] = useState('');
  const [googleError, setGoogleError] = useState('');

  if (!isLoginModalOpen) return null;

  const handleGoogleLogin = (email: string, name?: string, clinicName?: string) => {
    setIsAuthenticatingGoogle(true);
    setTimeout(() => {
      loginWithGoogle({ email, name, clinicName });
      setIsAuthenticatingGoogle(false);
    }, 400);
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpEmail.trim() || !otpEmail.includes('@')) {
      setOtpError('Please enter a valid email address.');
      return;
    }
    setOtpError('');
    setIsSendingOtp(true);

    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: otpEmail.trim(), purpose: 'login' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to send OTP.');
      }
      setOtpStep('code');
      if (data.previewCode) {
        setSimulatedCode(data.previewCode);
      }
    } catch (err: any) {
      setOtpError(err.message || 'Failed to dispatch code.');
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpCode.trim() || otpCode.trim().length !== 6) {
      setOtpError('Please enter 6-digit code.');
      return;
    }
    setOtpError('');
    setIsVerifyingOtp(true);

    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: otpEmail.trim(), otp: otpCode.trim(), purpose: 'login' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Invalid verification code.');
      }
      loginWithOtp(otpEmail.trim());
    } catch (err: any) {
      setOtpError(err.message || 'Verification failed.');
    } finally {
      setIsVerifyingOtp(false);
    }
  };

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
      setDoctorKey('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto animate-modal-backdrop">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl w-full max-w-lg overflow-hidden flex flex-col animate-modal-dialog">
        {/* Header */}
        <div className="p-5 bg-slate-900 text-white relative border-b border-slate-800">
          <button
            type="button"
            onClick={() => setIsLoginModalOpen(false)}
            className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-teal-800 flex items-center justify-center text-teal-100 font-bold shadow-xs">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
                <span>Clinic Authentication</span>
              </h2>
              <p className="text-xs text-slate-400 font-medium mt-0.5">
                Google Sign-In • Master Key Security
              </p>
            </div>
          </div>
        </div>

        {/* Current Active User Banner */}
        {user && (
          <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 dark:text-slate-400">Current Session:</span>
              <span className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold uppercase ${
                user.role === 'doctor'
                  ? 'bg-teal-50 dark:bg-teal-950/80 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800'
                  : 'bg-amber-50 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
              }`}>
                {user.role === 'doctor' ? 'Doctor' : 'Receptionist'}
              </span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{user.name}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                logout();
                setIsLoginModalOpen(false);
              }}
              className="text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 flex items-center gap-1 cursor-pointer"
            >
              <LogOut className="w-3 h-3" />
              <span>Sign Out</span>
            </button>
          </div>
        )}

        {/* Mode Selector Tabs */}
        <div className="p-6 bg-slate-50/50 dark:bg-slate-950 space-y-4">
          <div className="flex bg-slate-100 dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveSubTab('google')}
              className={`flex-1 py-1.5 rounded-md transition-all cursor-pointer ${
                activeSubTab === 'google' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-2xs font-semibold' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Google
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('otp')}
              className={`flex-1 py-1.5 rounded-md transition-all cursor-pointer ${
                activeSubTab === 'otp' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-2xs font-semibold' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Email OTP
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('key')}
              className={`flex-1 py-1.5 rounded-md transition-all cursor-pointer ${
                activeSubTab === 'key' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-2xs font-semibold' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Security Key
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('receptionist')}
              className={`flex-1 py-1.5 rounded-md transition-all cursor-pointer ${
                activeSubTab === 'receptionist' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-2xs font-semibold' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Reception
            </button>
          </div>

          {/* TAB 1: GOOGLE / REGISTERED CLINICS */}
          {activeSubTab === 'google' && (
            <div className="space-y-3 animate-in fade-in duration-150">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Select your doctor profile or registered clinic to sign in immediately:
              </div>

              <div className="space-y-2">
                {registeredClinics.map(c => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleGoogleLogin(c.email, c.doctorName, c.clinicName)}
                    disabled={isAuthenticatingGoogle}
                    className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-500 dark:hover:border-teal-600 hover:bg-teal-50/50 dark:hover:bg-slate-800/80 bg-white dark:bg-slate-900 text-left transition-all cursor-pointer flex items-center justify-between group"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-teal-700 text-white font-bold text-xs flex items-center justify-center shrink-0">
                        {c.doctorName.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="truncate">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-200 group-hover:text-teal-900 dark:group-hover:text-teal-400 truncate">
                          {c.doctorName}
                        </div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                          {c.clinicName} • {c.email}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] text-teal-700 dark:text-teal-400 font-bold group-hover:underline">
                      Sign In →
                    </span>
                  </button>
                ))}
              </div>

              {/* Or Sign In with another Google account */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  Or Sign In with Another Google Email:
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!customGoogleEmail.trim() || !customGoogleEmail.includes('@')) {
                      setGoogleError('Please enter a valid Google email address.');
                      return;
                    }
                    setGoogleError('');
                    handleGoogleLogin(
                      customGoogleEmail.trim(), 
                      customDoctorName.trim() || undefined, 
                      customClinicName.trim() || undefined
                    );
                  }}
                  className="space-y-2"
                >
                  <input
                    type="email"
                    required
                    placeholder="doctor.email@gmail.com"
                    value={customGoogleEmail}
                    onChange={(e) => {
                      setCustomGoogleEmail(e.target.value);
                      setGoogleError('');
                    }}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-xl border border-slate-300 dark:border-slate-700 font-medium focus:outline-teal-600"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Doctor Name (Optional)"
                      value={customDoctorName}
                      onChange={(e) => setCustomDoctorName(e.target.value)}
                      className="px-3 py-1.5 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-xl border border-slate-300 dark:border-slate-700 font-medium focus:outline-teal-600"
                    />
                    <input
                      type="text"
                      placeholder="Clinic Name (Optional)"
                      value={customClinicName}
                      onChange={(e) => setCustomClinicName(e.target.value)}
                      className="px-3 py-1.5 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-xl border border-slate-300 dark:border-slate-700 font-medium focus:outline-teal-600"
                    />
                  </div>
                  {googleError && (
                    <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">{googleError}</div>
                  )}
                  <button
                    type="submit"
                    disabled={isAuthenticatingGoogle}
                    className="w-full py-2 px-4 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center justify-center gap-2"
                  >
                    {isAuthenticatingGoogle ? 'Authenticating...' : 'Sign In with This Doctor Account →'}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* TAB 2: GMAIL OTP */}
          {activeSubTab === 'otp' && (
            <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-3 animate-in fade-in duration-150">
              {otpStep === 'email' ? (
                <form onSubmit={handleSendOtp} className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Doctor Gmail Address
                    </label>
                    <input
                      type="email"
                      required
                      value={otpEmail}
                      onChange={e => setOtpEmail(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-xl border border-slate-300 dark:border-slate-700 font-medium focus:outline-teal-600"
                    />
                  </div>

                  {otpError && (
                    <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">{otpError}</div>
                  )}

                  <button
                    type="submit"
                    disabled={isSendingOtp}
                    className="w-full py-2 px-4 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center justify-center gap-2"
                  >
                    {isSendingOtp ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Sending OTP...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>Send 6-Digit Code</span>
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-200">Code sent to: {otpEmail}</span>
                    <button
                      type="button"
                      onClick={() => setOtpStep('email')}
                      className="text-teal-700 dark:text-teal-400 font-bold"
                    >
                      Change
                    </button>
                  </div>

                  {simulatedCode && (
                    <div className="p-2 bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 rounded-lg text-xs flex items-center justify-between">
                      <span className="font-mono font-bold text-teal-900 dark:text-teal-300">Code: {simulatedCode}</span>
                      <button
                        type="button"
                        onClick={() => setOtpCode(simulatedCode)}
                        className="text-[10px] text-teal-800 dark:text-teal-300 underline font-bold"
                      >
                        Auto-fill
                      </button>
                    </div>
                  )}

                  <input
                    type="text"
                    required
                    maxLength={6}
                    placeholder="Enter 6-digit OTP..."
                    value={otpCode}
                    onChange={e => setOtpCode(e.target.value)}
                    className="w-full px-3 py-2 text-center text-base tracking-widest font-mono font-bold bg-slate-50 dark:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-xl border border-slate-300 dark:border-slate-700 focus:outline-teal-600"
                  />

                  {otpError && (
                    <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">{otpError}</div>
                  )}

                  <button
                    type="submit"
                    disabled={isVerifyingOtp}
                    className="w-full py-2 px-4 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center justify-center gap-2"
                  >
                    {isVerifyingOtp ? 'Verifying...' : 'Verify & Sign In'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* TAB 3: MASTER KEY */}
          {activeSubTab === 'key' && (
            <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-3 animate-in fade-in duration-150">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Master Security Key
              </p>
              <form onSubmit={handleKeySubmit} className="flex gap-2">
                <input
                  type="password"
                  placeholder="Enter Doctor Security Key..."
                  value={doctorKey}
                  onChange={e => {
                    setDoctorKey(e.target.value);
                    setKeyError('');
                  }}
                  className="flex-1 px-3 py-2 bg-slate-50 dark:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-xl border border-slate-300 dark:border-slate-700 font-mono focus:outline-teal-600"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                >
                  Verify Key
                </button>
              </form>
              {keyError && (
                <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">{keyError}</div>
              )}
            </div>
          )}

          {/* TAB 4: RECEPTIONIST */}
          {activeSubTab === 'receptionist' && (
            <div className="p-4 bg-amber-50 dark:bg-amber-950/30 rounded-2xl border border-amber-200 dark:border-amber-900/50 space-y-3 animate-in fade-in duration-150">
              <div className="text-xs text-amber-950 dark:text-amber-300 font-bold flex items-center gap-1.5">
                <Users className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                <span>Front-Desk Staff Access</span>
              </div>
              <p className="text-xs text-amber-900/80 dark:text-amber-200/80 leading-relaxed">
                Restricted to Form22 Patient Registration and OPD Queue intake. Clinical cases and prescriptions remain hidden.
              </p>
              <button
                type="button"
                onClick={() => loginAsReceptionist()}
                className="w-full py-2.5 px-4 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-extrabold cursor-pointer shadow-xs flex items-center justify-center gap-2"
              >
                <UserCheck className="w-4 h-4" />
                <span>Switch to Receptionist Front-Desk</span>
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end text-xs">
          <button
            type="button"
            onClick={() => setIsLoginModalOpen(false)}
            className="text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 font-bold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
