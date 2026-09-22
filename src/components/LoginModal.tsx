import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  Key, 
  ShieldCheck, 
  UserCheck, 
  Lock, 
  X, 
  Sparkles, 
  CheckCircle2, 
  AlertCircle,
  Stethoscope,
  Users
} from 'lucide-react';

export const LoginModal: React.FC = () => {
  const { 
    isLoginModalOpen, 
    setIsLoginModalOpen, 
    loginWithGoogle, 
    loginWithKey, 
    loginAsReceptionist, 
    user 
  } = useAuth();

  const [doctorKey, setDoctorKey] = useState('');
  const [keyError, setKeyError] = useState('');
  const [isAuthenticatingGoogle, setIsAuthenticatingGoogle] = useState(false);

  if (!isLoginModalOpen) return null;

  const handleGoogleLogin = () => {
    setIsAuthenticatingGoogle(true);
    // Simulate high-fidelity Google OAuth handshake
    setTimeout(() => {
      loginWithGoogle({
        name: 'Dr. A. K. Kulkarni',
        email: 'dr.kulkarni.homoeo@gmail.com',
        avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=150&auto=format&fit=crop&q=80',
      });
      setIsAuthenticatingGoogle(false);
    }, 700);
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto animate-in fade-in duration-150">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-6 bg-gradient-to-r from-teal-900 via-emerald-900 to-slate-900 text-white relative">
          <button
            type="button"
            onClick={() => setIsLoginModalOpen(false)}
            className="absolute top-5 right-5 text-teal-200 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-teal-500/30 border border-teal-400/40 flex items-center justify-center text-teal-300 font-bold shadow-inner">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-black tracking-tight text-white flex items-center gap-2">
                <span>Clinic Access & Authorization</span>
              </h2>
              <p className="text-xs text-teal-200 font-medium">
                Sanjeevani EMR • Doctor & Front-Desk Role Security
              </p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6 bg-slate-50/50">
          {/* Active Status Badge */}
          <div className="p-3 bg-white rounded-xl border border-slate-200 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500">Current Active Session:</span>
              <span className={`px-2.5 py-0.5 rounded-full font-bold uppercase text-[10px] ${
                user.role === 'doctor'
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                  : 'bg-amber-100 text-amber-800 border border-amber-300'
              }`}>
                {user.role === 'doctor' ? '👨‍⚕️ Doctor (Full Clinical Access)' : '👩‍💼 Receptionist (OPD Desk)'}
              </span>
            </div>
            <span className="font-bold text-slate-800">{user.name}</span>
          </div>

          {/* Section 1: Doctor Login via Google */}
          <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <Stethoscope className="w-4 h-4 text-teal-700" />
              <h3 className="text-xs font-black uppercase text-slate-900 tracking-wider">
                Option 1: Sign in with Google (Doctor Master)
              </h3>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Authenticate via Doctor Google Account for full access to the Daily OPD Sheet, confidential Consultation Case Paper, Audio Timespan, and Radar Repertory.
            </p>

            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={isAuthenticatingGoogle}
              className="w-full py-3 px-4 bg-white hover:bg-slate-50 active:scale-[0.99] border-2 border-slate-300 hover:border-teal-500 text-slate-800 rounded-xl text-xs font-extrabold shadow-sm transition-all flex items-center justify-center gap-3 cursor-pointer"
            >
              {/* Google G Logo SVG */}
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
              <span>{isAuthenticatingGoogle ? 'Authenticating with Google...' : 'Sign in with Google Account'}</span>
            </button>
          </div>

          {/* Section 2: Doctor Master Key / PIN */}
          <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <Key className="w-4 h-4 text-amber-600" />
              <h3 className="text-xs font-black uppercase text-slate-900 tracking-wider">
                Option 2: Doctor Master Security Key
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Quick offline login using clinic security key (Default: <code className="bg-slate-100 px-1.5 py-0.5 rounded font-bold text-teal-800">DR-2026</code> or <code className="bg-slate-100 px-1.5 py-0.5 rounded font-bold text-teal-800">DOCTOR77</code>).
            </p>

            <form onSubmit={handleKeySubmit} className="flex gap-2">
              <div className="relative flex-1">
                <input
                  type="password"
                  placeholder="Enter Doctor Security Key..."
                  value={doctorKey}
                  onChange={e => {
                    setDoctorKey(e.target.value);
                    setKeyError('');
                  }}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-mono tracking-wider focus:outline-teal-600"
                />
                <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
              </div>
              <button
                type="submit"
                className="px-4 py-2 bg-teal-800 hover:bg-teal-900 active:scale-95 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer transition-all"
              >
                Verify Key
              </button>
            </form>

            {keyError && (
              <div className="flex items-center gap-1.5 text-xs text-rose-600 font-medium">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{keyError}</span>
              </div>
            )}
          </div>

          {/* Section 3: Receptionist Front Desk Mode */}
          <div className="p-5 bg-amber-50/60 rounded-2xl border border-amber-200 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-700" />
                <h3 className="text-xs font-black uppercase text-amber-950 tracking-wider">
                  Front-Desk Receptionist Mode
                </h3>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200 text-amber-900">
                OPD & Form22 Access
              </span>
            </div>
            <p className="text-xs text-amber-900/80 leading-relaxed">
              Restricts access strictly to Patient Master Registration (Form22) and OPD Triage Queue (Vitals & Token). Confidential case records and prescriptions remain hidden from reception staff.
            </p>
            <button
              type="button"
              onClick={() => loginAsReceptionist()}
              className="w-full py-2.5 px-4 bg-amber-500 hover:bg-amber-600 active:scale-[0.99] text-white rounded-xl text-xs font-extrabold shadow-sm shadow-amber-500/20 cursor-pointer transition-all flex items-center justify-center gap-2"
            >
              <UserCheck className="w-4 h-4" />
              <span>Switch to Receptionist Front-Desk</span>
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
          <span className="flex items-center gap-1">
            <Lock className="w-3 h-3 text-slate-400" />
            256-Bit Clinic Session Guard
          </span>
          <button
            type="button"
            onClick={() => setIsLoginModalOpen(false)}
            className="text-slate-600 hover:text-slate-900 font-bold"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
