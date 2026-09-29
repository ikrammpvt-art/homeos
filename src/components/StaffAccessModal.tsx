import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  Users, 
  Key, 
  Copy, 
  Check, 
  X, 
  ShieldCheck, 
  Building2,
  CheckCircle2,
  AlertCircle,
  UserCheck,
  RefreshCw
} from 'lucide-react';

interface StaffAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const StaffAccessModal: React.FC<StaffAccessModalProps> = ({ isOpen, onClose }) => {
  const { user, registeredClinics, updateClinicStaffCredentials } = useAuth();
  
  // Find current doctor's registered clinic
  const currentClinic = registeredClinics.find(c => 
    (user?.clinicId && c.id === user.clinicId) ||
    (user?.email && c.email.toLowerCase() === user.email.toLowerCase()) ||
    (user?.clinicCode && c.clinicCode?.toUpperCase() === user.clinicCode.toUpperCase())
  ) || registeredClinics[0];

  const rawCode = currentClinic?.clinicCode || 'PEACE';
  const defaultCode = rawCode.toUpperCase().startsWith('PEACE') ? 'PEACE' : rawCode;

  const [clinicCodeInput, setClinicCodeInput] = useState(defaultCode);
  const [staffName, setStaffName] = useState(currentClinic?.receptionStaffName || 'Pooja (Front Desk)');
  const [pin, setPin] = useState(currentClinic?.receptionPin || '1234');

  const [isSaving, setIsSaving] = useState(false);
  const [successToast, setSuccessToast] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Keep state in sync if clinic changes
  useEffect(() => {
    if (currentClinic?.clinicCode) {
      const code = currentClinic.clinicCode.toUpperCase().startsWith('PEACE') ? 'PEACE' : currentClinic.clinicCode;
      setClinicCodeInput(code);
    }
    if (currentClinic?.receptionPin) {
      setPin(currentClinic.receptionPin);
    }
    if (currentClinic?.receptionStaffName) {
      setStaffName(currentClinic.receptionStaffName);
    }
  }, [currentClinic?.id, currentClinic?.clinicCode, currentClinic?.receptionPin, currentClinic?.receptionStaffName]);

  if (!isOpen) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.homeos.in';
  const cleanCode = (clinicCodeInput.trim() || 'PEACE').toUpperCase();
  const frontDeskUrl = `${origin}/?desk=reception&code=${encodeURIComponent(cleanCode)}`;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(frontDeskUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 3000);
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    const saveCode = cleanCode;
    if (!saveCode) {
      setErrorMessage('Clinic code cannot be empty.');
      return;
    }
    if (!staffName.trim()) {
      setErrorMessage('Please enter staff display name.');
      return;
    }
    if (!pin.trim() || pin.trim().length < 3) {
      setErrorMessage('Reception PIN must be at least 3 digits / characters.');
      return;
    }

    if (!currentClinic) {
      setErrorMessage('No active clinic found.');
      return;
    }

    setIsSaving(true);
    setErrorMessage('');

    try {
      const res = await updateClinicStaffCredentials(currentClinic.id, {
        clinicCode: saveCode,
        staffName: staffName.trim(),
        pin: pin.trim(),
      });

      setIsSaving(false);
      if (res.success) {
        setSuccessToast(`Front-desk credentials saved! PIN: ${pin.trim()}`);
        setTimeout(() => setSuccessToast(''), 4000);
      } else {
        setErrorMessage(res.message);
      }
    } catch (err: any) {
      setIsSaving(false);
      setErrorMessage(err.message || 'Failed to save credentials.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-modal-backdrop">
      <div 
        className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col animate-modal-dialog"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-slate-900 px-5 py-4 text-white relative flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-800 flex items-center justify-center text-teal-100 font-bold shadow-xs">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">
                Front Desk Access Link
              </h2>
              <div className="text-xs text-slate-400 font-medium truncate max-w-[280px] sm:max-w-md">
                {currentClinic?.clinicName || 'PEACE Clinical Homeopathy & Research Center'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5">
          {/* Shareable Front-Desk Link with Big Copy Button */}
          <div className="p-4 bg-teal-50/80 dark:bg-teal-950/40 border-2 border-teal-500/40 dark:border-teal-700/60 rounded-2xl space-y-2.5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Front Desk Direct Link
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-teal-100 dark:bg-teal-900 text-teal-900 dark:text-teal-300 font-mono">
                PIN: {pin || '1234'}
              </span>
            </div>

            {/* URL Input & 1-Click Copy */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={frontDeskUrl}
                className="flex-1 px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-800 dark:text-slate-200 select-all outline-none"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all shadow-sm shrink-0 ${
                  copiedLink
                    ? 'bg-emerald-600 text-white ring-2 ring-emerald-500/50'
                    : 'bg-teal-800 hover:bg-teal-900 text-white'
                }`}
                title="Copy link to clipboard"
              >
                {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? 'Copied!' : 'Copy Link'}</span>
              </button>
            </div>
          </div>

          {/* Configuration Form */}
          <form onSubmit={handleSaveCredentials} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Permanent Clinic Code */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-teal-600" />
                  Clinic Code
                </label>
                <div className="px-3.5 py-2.5 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-teal-900 dark:text-teal-200 text-center select-all">
                  {cleanCode}
                </div>
              </div>

              {/* 4-Digit PIN */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                  <Key className="w-3.5 h-3.5 text-teal-600" />
                  Access PIN
                </label>
                <input
                  type="text"
                  maxLength={6}
                  value={pin}
                  onChange={e => setPin(e.target.value)}
                  placeholder="1234"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 rounded-xl text-sm font-mono font-bold text-slate-800 dark:text-slate-100 outline-none transition-all tracking-wider text-center"
                  required
                />
              </div>

              {/* Staff / Receptionist Name */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                  <UserCheck className="w-3.5 h-3.5 text-teal-600" />
                  Staff Name
                </label>
                <input
                  type="text"
                  value={staffName}
                  onChange={e => setStaffName(e.target.value)}
                  placeholder="Pooja"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none transition-all"
                  required
                />
              </div>
            </div>

            {errorMessage && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 rounded-xl text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                {errorMessage}
              </div>
            )}

            {successToast && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200 rounded-xl text-xs font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                {successToast}
              </div>
            )}

            <button
              type="submit"
              disabled={isSaving}
              className="w-full py-2.5 px-4 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              <span>Save PIN & Settings</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
