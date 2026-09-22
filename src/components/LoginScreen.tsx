import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  Shield, 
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
  UserCheck
} from 'lucide-react';

export const LoginScreen: React.FC = () => {
  const { loginWithGoogle, loginWithKey, loginAsReceptionist } = useAuth();

  const [activeTab, setActiveTab] = useState<'doctor' | 'receptionist'>('doctor');

  // Google Login State
  const [customGmail, setCustomGmail] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [showCustomGmailForm, setShowCustomGmailForm] = useState(false);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);

  // Security Key State
  const [doctorKey, setDoctorKey] = useState('');
  const [keyError, setKeyError] = useState('');

  // Receptionist State
  const [receptionistName, setReceptionistName] = useState('Pooja (Front Desk)');

  const handleGoogleSignIn = (email?: string, name?: string) => {
    setIsConnectingGoogle(true);
    setTimeout(() => {
      loginWithGoogle({
        email: email || customGmail || 'dr.kulkarni.homoeo@gmail.com',
        name: name || doctorName || undefined,
      });
      setIsConnectingGoogle(false);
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
          <span>Role-Based Clinic Security Guard</span>
        </div>
      </header>

      {/* Main Login Workspace */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-8">
        <div className="w-full max-w-4xl bg-white text-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-200 grid grid-cols-1 lg:grid-cols-12 animate-in fade-in zoom-in-95 duration-200">
          {/* Left Hero Sidebar */}
          <div className="lg:col-span-5 bg-gradient-to-br from-teal-900 via-emerald-950 to-slate-900 p-8 text-white flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-teal-500/10 rounded-full blur-3xl pointer-events-none"></div>

            <div className="relative z-10 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-500/20 text-teal-300 text-xs font-semibold border border-teal-500/30">
                <Sparkles className="w-3.5 h-3.5 text-teal-400" />
                <span>Next-Gen Homeopathic EHR</span>
              </div>

              <div>
                <h2 className="text-2xl font-black tracking-tight leading-snug">
                  Integrated Clinical Workflow
                </h2>
                <p className="text-xs text-teal-100/80 mt-2 leading-relaxed">
                  Seamlessly connects Front-Desk Patient Intake (Form22) and OPD Vitals directly with the Doctor Consultation Desk, Trajectory Timeline, and Radar Repertory.
                </p>
              </div>

              <div className="space-y-3 pt-2">
                <div className="flex items-start gap-3 p-3 rounded-2xl bg-white/5 border border-white/10 text-xs">
                  <div className="p-1.5 rounded-lg bg-teal-500/20 text-teal-300 shrink-0">
                    <Stethoscope className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-bold text-teal-200">Attending Doctor</span>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      Daily OPD Google Sheet, 18:22 audio timespan player, Kentian totality, 178k rubrics, and prescriptions.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 p-3 rounded-2xl bg-white/5 border border-white/10 text-xs">
                  <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-300 shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-bold text-amber-200">Front-Desk Reception</span>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      Form22 patient registration, PRN barcodes, and vital triage with instant queue dispatch to doctor.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="relative z-10 pt-6 border-t border-teal-800/40 text-[11px] text-teal-200/70 flex items-center justify-between">
              <span>Organon & Kent Classical Standard</span>
              <span className="font-mono">ATS-SEC-OK</span>
            </div>
          </div>

          {/* Right Portal Login Controls */}
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between bg-slate-50/60">
            <div>
              {/* Role Toggle Tabs */}
              <div className="flex bg-slate-200/80 p-1 rounded-2xl mb-6">
                <button
                  type="button"
                  onClick={() => setActiveTab('doctor')}
                  className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-2 ${
                    activeTab === 'doctor'
                      ? 'bg-white text-teal-900 shadow-md shadow-teal-950/5'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Stethoscope className="w-4 h-4 text-teal-700" />
                  <span>Doctor Portal (Master Access)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('receptionist')}
                  className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-2 ${
                    activeTab === 'receptionist'
                      ? 'bg-white text-amber-900 shadow-md shadow-amber-950/5'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="w-4 h-4 text-amber-700" />
                  <span>Receptionist Front-Desk</span>
                </button>
              </div>

              {/* Doctor Login View */}
              {activeTab === 'doctor' && (
                <div className="space-y-5 animate-in fade-in duration-150">
                  {/* Option 1: Google Account Sign-In */}
                  <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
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
                        <span>Sign In with Google Account</span>
                      </span>
                      <span className="text-[10px] font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded-full border border-teal-200">
                        Doctor Recommended
                      </span>
                    </div>

                    {/* Quick Doctor Preset Buttons */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleGoogleSignIn('dr.kulkarni.homoeo@gmail.com', 'Dr. A. K. Kulkarni')}
                        disabled={isConnectingGoogle}
                        className="p-2.5 rounded-xl border border-slate-200 hover:border-teal-500 hover:bg-teal-50/50 text-left transition-all cursor-pointer group flex items-center gap-2.5"
                      >
                        <img
                          src="https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=100&auto=format&fit=crop&q=80"
                          alt="Dr. Kulkarni"
                          className="w-8 h-8 rounded-full object-cover border border-teal-500 shrink-0"
                        />
                        <div className="truncate">
                          <div className="text-xs font-bold text-slate-800 group-hover:text-teal-900 truncate">
                            Dr. A. K. Kulkarni
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            dr.kulkarni.homoeo@gmail.com
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleGoogleSignIn('ekramqureshi@gmail.com', 'Dr. Ekram Qureshi')}
                        disabled={isConnectingGoogle}
                        className="p-2.5 rounded-xl border border-slate-200 hover:border-teal-500 hover:bg-teal-50/50 text-left transition-all cursor-pointer group flex items-center gap-2.5"
                      >
                        <div className="w-8 h-8 rounded-full bg-teal-700 text-white font-bold text-xs flex items-center justify-center shrink-0">
                          EQ
                        </div>
                        <div className="truncate">
                          <div className="text-xs font-bold text-slate-800 group-hover:text-teal-900 truncate">
                            Dr. Ekram Qureshi
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            ekramqureshi@gmail.com
                          </div>
                        </div>
                      </button>
                    </div>

                    {/* Custom Gmail Input Toggle */}
                    <div className="pt-2 border-t border-slate-100">
                      {!showCustomGmailForm ? (
                        <button
                          type="button"
                          onClick={() => setShowCustomGmailForm(true)}
                          className="text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer flex items-center gap-1.5"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Login with another Gmail / Google Account...</span>
                        </button>
                      ) : (
                        <form
                          onSubmit={e => {
                            e.preventDefault();
                            if (customGmail.trim()) {
                              handleGoogleSignIn(customGmail.trim(), doctorName.trim() || undefined);
                            }
                          }}
                          className="space-y-2.5 pt-1"
                        >
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Your Gmail Address
                            </label>
                            <div className="relative">
                              <input
                                type="email"
                                required
                                placeholder="e.g. yourname@gmail.com"
                                value={customGmail}
                                onChange={e => setCustomGmail(e.target.value)}
                                className="w-full pl-8 pr-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600"
                              />
                              <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Doctor Full Name (Optional)
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. Dr. Jane Doe"
                              value={doctorName}
                              onChange={e => setDoctorName(e.target.value)}
                              className="w-full px-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-medium focus:outline-teal-600"
                            />
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <button
                              type="button"
                              onClick={() => setShowCustomGmailForm(false)}
                              className="text-xs text-slate-500 hover:text-slate-700"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={isConnectingGoogle}
                              className="py-2 px-4 bg-teal-800 hover:bg-teal-900 active:scale-95 text-white rounded-xl text-xs font-bold cursor-pointer transition-all shadow-xs flex items-center gap-1.5"
                            >
                              <span>{isConnectingGoogle ? 'Connecting...' : 'Sign In with Gmail'}</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  </div>

                  {/* Option 2: Doctor Master Security Key */}
                  <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3">
                    <div className="flex items-center gap-2">
                      <Key className="w-4 h-4 text-amber-600" />
                      <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
                        Or Enter Doctor Security Key / PIN
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Pre-authorized clinic keys: <code className="bg-slate-100 px-1.5 py-0.5 rounded font-bold text-teal-800">DR-2026</code> or <code className="bg-slate-100 px-1.5 py-0.5 rounded font-bold text-teal-800">DOCTOR77</code>.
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
                        <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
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
                </div>
              )}

              {/* Receptionist Login View */}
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
                      Front-Desk Only
                    </span>
                  </div>

                  <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-xs text-amber-900/90 leading-relaxed">
                    Reception staff handles patient intake, webcam photo, barcode generation, and vitals recording (BP, Pulse, Weight, BSL-R). Once completed, the patient is forwarded to Dr. A. K. Kulkarni.
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Staff / Receptionist Name
                    </label>
                    <input
                      type="text"
                      value={receptionistName}
                      onChange={e => setReceptionistName(e.target.value)}
                      placeholder="e.g. Pooja (Front Desk)"
                      className="w-full px-3 py-2.5 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-semibold focus:outline-teal-600"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => loginAsReceptionist(receptionistName)}
                    className="w-full py-3 px-4 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 active:scale-[0.99] text-white rounded-xl text-xs font-extrabold shadow-md shadow-amber-500/20 cursor-pointer transition-all flex items-center justify-center gap-2"
                  >
                    <UserCheck className="w-4 h-4" />
                    <span>Enter as Front-Desk Staff</span>
                  </button>
                </div>
              )}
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

      {/* Footer */}
      <footer className="px-6 py-3 border-t border-teal-900/40 text-center text-xs text-slate-400 bg-slate-900/60">
        PEACE Clinical Homeopathy & Research Center • ATS EMR Enterprise v4.5 • All Rights Reserved
      </footer>
    </div>
  );
};
