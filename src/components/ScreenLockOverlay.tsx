import React, { useState } from 'react';
import { useSecurity } from '../context/SecurityContext';
import { useAuth } from '../context/AuthContext';
import { Lock, ShieldCheck, Key, LogOut, AlertCircle, Clock, Sparkles } from 'lucide-react';

export const ScreenLockOverlay: React.FC = () => {
  const { isScreenLocked, lockReason, unlockScreen } = useSecurity();
  const { user, logout } = useAuth();

  const [inputVal, setInputVal] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isScreenLocked || !user) return null;

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputVal.trim()) {
      setErrorMsg('Please enter your key or PIN');
      return;
    }

    setIsSubmitting(true);
    const res = unlockScreen(inputVal);
    setIsSubmitting(false);

    if (!res.success) {
      setErrorMsg(res.message);
    } else {
      setErrorMsg('');
      setInputVal('');
    }
  };

  return (
    <div className="fixed inset-0 z-[100] backdrop-blur-2xl bg-slate-950/85 flex items-center justify-center p-4 animate-in fade-in duration-300 select-none">
      <div className="w-full max-w-md bg-slate-900 border border-teal-500/40 rounded-3xl shadow-2xl overflow-hidden text-slate-100 relative">
        {/* Glow accent */}
        <div className="absolute -top-16 -right-16 w-48 h-48 bg-teal-500/20 rounded-full blur-3xl pointer-events-none"></div>

        {/* Top Header */}
        <div className="p-6 text-center border-b border-slate-800 bg-slate-900/60 relative z-10">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 flex items-center justify-center text-white shadow-xl shadow-teal-500/30 mb-3 animate-pulse">
            <Lock className="w-8 h-8" />
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/30 text-xs font-bold mb-2">
            <ShieldCheck className="w-3.5 h-3.5 text-teal-400" />
            <span>CLINICAL PRIVACY LOCK ACTIVE</span>
          </div>

          <h2 className="text-xl font-black text-white tracking-tight">
            Session Paused for Privacy
          </h2>
          <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">
            Sensitive patient totality, psychiatric notes, and prescriptions are protected from unauthorized view.
          </p>

          <div className="mt-3 flex items-center justify-center gap-2 text-xs font-medium text-slate-400">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>
              {lockReason === 'inactivity'
                ? 'Auto-locked due to inactive consultation desk'
                : 'Locked manually by attending clinician'}
            </span>
          </div>
        </div>

        {/* Form Body */}
        <div className="p-6 space-y-4 relative z-10">
          {/* Active Clinician Banner */}
          <div className="p-3 bg-slate-800/80 border border-slate-700/60 rounded-xl flex items-center gap-3">
            {user.avatar ? (
              <img src={user.avatar} alt={user.name} className="w-10 h-10 rounded-full object-cover border border-teal-500/40" />
            ) : (
              <div className="w-10 h-10 rounded-full bg-teal-800 text-teal-200 flex items-center justify-center font-bold text-sm">
                {user.role === 'doctor' ? 'DR' : 'RC'}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold text-white truncate">{user.name}</div>
              <div className="text-[11px] text-teal-400/90 truncate font-medium">
                {user.clinicName || 'PEACE CLINICAL HOMEOPATHY'} ({user.clinicCode || 'PEACE'})
              </div>
            </div>
            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">
              {user.role}
            </span>
          </div>

          <form onSubmit={handleUnlock} className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5 flex items-center justify-between">
                <span>Enter Security Key or Clinic PIN to Resume</span>
                <span className="text-[10px] text-teal-400 font-normal">Hint: DR-2026 or 1234</span>
              </label>
              <div className="relative">
                <Key className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  autoFocus
                  value={inputVal}
                  onChange={e => {
                    setInputVal(e.target.value);
                    setErrorMsg('');
                  }}
                  placeholder="e.g. DR-2026 or 1234"
                  className="w-full pl-10 pr-4 py-3 bg-slate-950 border border-slate-700 rounded-xl text-white placeholder-slate-500 text-sm font-mono tracking-wider focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20 outline-hidden transition-all"
                />
              </div>
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2 animate-in fade-in">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-400 hover:to-emerald-500 text-white font-extrabold text-sm rounded-xl shadow-lg shadow-teal-500/20 active:scale-98 transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <Lock className="w-4 h-4" />
              <span>Resume Consultation Desk</span>
            </button>
          </form>

          {/* Quick Exit / Switch User */}
          <div className="pt-2 border-t border-slate-800 text-center">
            <button
              type="button"
              onClick={() => logout()}
              className="text-xs text-slate-400 hover:text-rose-400 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Not {user.name.split(' ')[0]}? Log Out / Switch Account</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
