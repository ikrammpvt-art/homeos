import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  Users, 
  Key, 
  Copy, 
  Check, 
  X, 
  ShieldCheck, 
  ExternalLink, 
  Sparkles, 
  Lock, 
  Building2,
  CheckCircle2,
  RefreshCw,
  AlertCircle
} from 'lucide-react';

interface StaffAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const StaffAccessModal: React.FC<StaffAccessModalProps> = ({ isOpen, onClose }) => {
  const { user, registeredClinics, updateClinicStaffPin } = useAuth();
  
  // Find current doctor's registered clinic
  const currentClinic = registeredClinics.find(c => 
    (user?.clinicId && c.id === user.clinicId) ||
    (user?.email && c.email.toLowerCase() === user.email.toLowerCase()) ||
    (user?.clinicCode && c.clinicCode?.toUpperCase() === user.clinicCode.toUpperCase())
  ) || registeredClinics[0];

  const clinicCode = currentClinic?.clinicCode || 'PEACE';
  const currentPin = currentClinic?.receptionPin || '1234';

  const [pinInput, setPinInput] = useState(currentPin);
  const [isUpdatingPin, setIsUpdatingPin] = useState(false);
  const [pinSuccessToast, setPinSuccessToast] = useState('');
  const [pinError, setPinError] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Generate 1-click front desk link
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const directReceptionUrl = `${origin}/?clinic=${encodeURIComponent(clinicCode)}`;

  if (!isOpen) return null;

  const handleSavePin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim() || pinInput.trim().length < 3) {
      setPinError('PIN must be at least 3 digits or characters.');
      return;
    }

    if (!currentClinic) {
      setPinError('No active clinic found.');
      return;
    }

    setIsUpdatingPin(true);
    setPinError('');

    setTimeout(() => {
      const res = updateClinicStaffPin(currentClinic.id, pinInput.trim());
      setIsUpdatingPin(false);
      if (res.success) {
        setPinSuccessToast(res.message);
        setTimeout(() => setPinSuccessToast(''), 3500);
      } else {
        setPinError(res.message);
      }
    }, 300);
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(directReceptionUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(clinicCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div 
        className="w-full max-w-xl bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-teal-900 via-slate-900 to-emerald-950 p-6 text-white relative">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-5 right-5 p-1.5 rounded-full hover:bg-white/10 text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-teal-500/20 border border-teal-400/30 flex items-center justify-center text-teal-300 shadow-inner">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[10px] font-black uppercase tracking-wider text-teal-300">
                Multi-Clinic Access Control
              </div>
              <h2 className="text-lg font-black text-white">
                Front-Desk Staff & OPD Access
              </h2>
            </div>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Manage your clinic's staff access. Receptionists can register patients and take vitals, while your <strong>178,000+ rubrics database and clinical case papers remain protected</strong>.
          </p>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1 text-slate-800 text-xs">
          {pinSuccessToast && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 flex items-center justify-between animate-in slide-in-from-top-2">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{pinSuccessToast}</span>
              </div>
              <button 
                type="button" 
                onClick={() => setPinSuccessToast('')} 
                className="text-[11px] text-emerald-700 hover:underline font-semibold"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Clinic Identity & Unique Code Card */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-teal-600" />
                <span>Your Registered Clinic</span>
              </div>
              <div className="font-extrabold text-sm text-slate-900 mt-0.5">
                {currentClinic?.clinicName || user?.clinicName || 'PEACE Clinical Homeopathy'}
              </div>
              <div className="text-[11px] text-slate-500">
                Doctor: <span className="font-semibold text-slate-700">{user?.name}</span> • {currentClinic?.email || user?.email}
              </div>
            </div>

            <div className="text-right">
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                Unique Clinic Code
              </div>
              <div className="flex items-center gap-2 mt-1">
                <span className="px-3 py-1 bg-teal-100 text-teal-900 font-mono font-black text-sm rounded-lg border border-teal-300">
                  {clinicCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="p-1.5 bg-white border border-slate-300 hover:border-teal-500 rounded-lg text-slate-600 hover:text-teal-700 transition-colors cursor-pointer"
                  title="Copy Clinic Code"
                >
                  {copiedCode ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {/* Staff Access PIN Form */}
          <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 flex items-center gap-1.5 text-xs">
                  <Key className="w-4 h-4 text-amber-600" />
                  <span>Receptionist Access PIN</span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  Give this 4-digit PIN to your front-desk receptionist staff.
                </p>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                Active PIN: {currentPin}
              </span>
            </div>

            <form onSubmit={handleSavePin} className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <input
                  type="text"
                  value={pinInput}
                  onChange={e => {
                    setPinInput(e.target.value);
                    setPinError('');
                  }}
                  placeholder="e.g. 1234 or OPD26"
                  maxLength={10}
                  className="w-full px-3.5 py-2.5 bg-slate-50 focus:bg-white text-xs font-mono font-bold rounded-xl border border-slate-300 focus:outline-teal-600 tracking-wider"
                />
              </div>
              <button
                type="submit"
                disabled={isUpdatingPin}
                className="py-2.5 px-4 bg-teal-800 hover:bg-teal-900 active:scale-[0.99] text-white font-extrabold rounded-xl shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
              >
                {isUpdatingPin ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Update Staff PIN</span>
                  </>
                )}
              </button>
            </form>

            {pinError && (
              <div className="text-[11px] text-rose-600 font-semibold flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{pinError}</span>
              </div>
            )}

            <p className="text-[10px] text-slate-500">
              💡 <strong>Security Tip:</strong> If staff members resign or change, simply update this PIN here. Any old staff member will be immediately locked out.
            </p>
          </div>

          {/* 1-Click Direct Link */}
          <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
            <div>
              <h3 className="font-bold text-slate-900 flex items-center gap-1.5 text-xs">
                <ExternalLink className="w-4 h-4 text-teal-600" />
                <span>1-Click Front-Desk Direct Link</span>
              </h3>
              <p className="text-[11px] text-slate-500">
                Bookmark this URL on your clinic's front-desk computer. It automatically opens your clinic's OPD portal.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={directReceptionUrl}
                className="flex-1 px-3 py-2 bg-slate-100 rounded-xl border border-slate-200 text-slate-700 font-mono text-[11px] select-all"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className="py-2 px-3.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Summary Box */}
          <div className="p-3.5 bg-teal-50/60 border border-teal-200/80 rounded-2xl text-[11px] text-teal-950 space-y-1.5 leading-relaxed">
            <div className="font-extrabold flex items-center gap-1.5 text-teal-900">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Multi-Tenant Clinic Protection Summary:</span>
            </div>
            <ul className="list-disc pl-4 space-y-0.5 text-teal-900/90 text-[10.5px]">
              <li>Receptionist logs in with Clinic Code <strong>{clinicCode}</strong> and PIN <strong>{currentPin}</strong>.</li>
              <li>Receptionist registers patients (Form22) and enters clinical vitals into your OPD queue.</li>
              <li>The <strong>178,000+ Rubric Master Repertory Database</strong> and psychological case papers are <strong>strictly inaccessible</strong> to receptionists (403 Forbidden).</li>
              <li>Your patients and tokens are isolated to your clinic only and cannot be accessed by other doctors.</li>
            </ul>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            Close Settings
          </button>
        </div>
      </div>
    </div>
  );
};
