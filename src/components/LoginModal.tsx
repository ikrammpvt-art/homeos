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
  Users,
  LogOut,
  Mail,
  ArrowRight
} from 'lucide-react';

export const LoginModal: React.FC = () => {
  const { 
    isLoginModalOpen, 
    setIsLoginModalOpen, 
    loginWithGoogle, 
    loginWithKey, 
    loginAsReceptionist, 
    logout,
    user 
  } = useAuth();

  const [doctorKey, setDoctorKey] = useState('');
  const [keyError, setKeyError] = useState('');
  const [isAuthenticatingGoogle, setIsAuthenticatingGoogle] = useState(false);

  // Custom Gmail input
  const [showCustomGmail, setShowCustomGmail] = useState(false);
  const [customGmail, setCustomGmail] = useState('');
  const [customDocName, setCustomDocName] = useState('');

  if (!isLoginModalOpen) return null;

  const handleGoogleLogin = (email?: string, name?: string) => {
    setIsAuthenticatingGoogle(true);
    setTimeout(() => {
      loginWithGoogle({
        email: email || customGmail || 'dr.kulkarni.homoeo@gmail.com',
        name: name || customDocName || undefined,
      });
      setIsAuthenticatingGoogle(false);
    }, 600);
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
            className="absolute top-5 right-5 text-teal-200 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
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
          {user && (
            <div className="p-3 bg-white rounded-xl border border-slate-200 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="text-slate-500">Current Session:</span>
                <span className={`px-2.5 py-0.5 rounded-full font-bold uppercase text-[10px] ${
                  user.role === 'doctor'
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                    : 'bg-amber-100 text-amber-800 border border-amber-300'
                }`}>
                  {user.role === 'doctor' ? '👨‍⚕️ Doctor' : '👩‍💼 Receptionist'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-800">{user.name}</span>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    setIsLoginModalOpen(false);
                  }}
                  title="Sign Out to Fresh Login Screen"
                  className="p-1 rounded-md hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Section 1: Doctor Login via Google */}
          <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Stethoscope className="w-4 h-4 text-teal-700" />
                <h3 className="text-xs font-black uppercase text-slate-900 tracking-wider">
                  Doctor Login via Google / Gmail
                </h3>
              </div>
              <span className="text-[10px] font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded-full border border-teal-200">
                Google OAuth
              </span>
            </div>

            {/* Presets */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleGoogleLogin('dr.kulkarni.homoeo@gmail.com', 'Dr. A. K. Kulkarni')}
                disabled={isAuthenticatingGoogle}
                className="p-2 rounded-xl border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-left transition-all cursor-pointer flex items-center gap-2"
              >
                <img
                  src="https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=100&auto=format&fit=crop&q=80"
                  alt="Dr. Kulkarni"
                  className="w-7 h-7 rounded-full object-cover border border-teal-500"
                />
                <div className="truncate">
                  <div className="text-[11px] font-bold text-slate-800 truncate">Dr. A. K. Kulkarni</div>
                  <div className="text-[9px] text-slate-400 truncate">dr.kulkarni.homoeo@gmail.com</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleGoogleLogin('ekramqureshi@gmail.com', 'Dr. Ekram Qureshi')}
                disabled={isAuthenticatingGoogle}
                className="p-2 rounded-xl border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-left transition-all cursor-pointer flex items-center gap-2"
              >
                <div className="w-7 h-7 rounded-full bg-teal-700 text-white font-bold text-[10px] flex items-center justify-center shrink-0">
                  EQ
                </div>
                <div className="truncate">
                  <div className="text-[11px] font-bold text-slate-800 truncate">Dr. Ekram Qureshi</div>
                  <div className="text-[9px] text-slate-400 truncate">ekramqureshi@gmail.com</div>
                </div>
              </button>
            </div>

            {/* Custom Gmail Form */}
            <div className="pt-2 border-t border-slate-100">
              {!showCustomGmail ? (
                <button
                  type="button"
                  onClick={() => setShowCustomGmail(true)}
                  className="text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer flex items-center gap-1.5"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Use another Gmail address...</span>
                </button>
              ) : (
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    if (customGmail.trim()) {
                      handleGoogleLogin(customGmail.trim(), customDocName.trim() || undefined);
                    }
                  }}
                  className="space-y-2 pt-1"
                >
                  <input
                    type="email"
                    required
                    placeholder="Enter Gmail (e.g. yourname@gmail.com)"
                    value={customGmail}
                    onChange={e => setCustomGmail(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600"
                  />
                  <input
                    type="text"
                    placeholder="Doctor Name (e.g. Dr. Name)"
                    value={customDocName}
                    onChange={e => setCustomDocName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600"
                  />
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setShowCustomGmail(false)}
                      className="text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isAuthenticatingGoogle}
                      className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-xl text-xs font-bold cursor-pointer transition-all shadow-xs flex items-center gap-1.5"
                    >
                      <span>Sign in with this Gmail</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>

          {/* Section 2: Doctor Master Key / PIN */}
          <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <Key className="w-4 h-4 text-amber-600" />
              <h3 className="text-xs font-black uppercase text-slate-900 tracking-wider">
                Doctor Master Security Key
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Clinic authorization keys: <code className="bg-slate-100 px-1.5 py-0.5 rounded font-bold text-teal-800">DR-2026</code> or <code className="bg-slate-100 px-1.5 py-0.5 rounded font-bold text-teal-800">DOCTOR77</code>.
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
          <button
            type="button"
            onClick={() => {
              logout();
              setIsLoginModalOpen(false);
            }}
            className="flex items-center gap-1 text-rose-600 hover:text-rose-700 font-bold cursor-pointer"
          >
            <LogOut className="w-3 h-3" />
            <span>Sign Out Session</span>
          </button>
          <button
            type="button"
            onClick={() => setIsLoginModalOpen(false)}
            className="text-slate-600 hover:text-slate-900 font-bold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
