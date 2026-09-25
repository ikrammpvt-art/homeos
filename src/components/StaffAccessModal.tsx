import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  Users, 
  Key, 
  Copy, 
  Check, 
  X, 
  ShieldCheck, 
  Lock, 
  Building2,
  CheckCircle2,
  RefreshCw,
  AlertCircle,
  Eye,
  EyeOff,
  UserCheck,
  Mail,
  Smartphone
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

  const clinicCode = currentClinic?.clinicCode || 'PEACE';

  // Form State - Receptionist
  const [staffName, setStaffName] = useState(currentClinic?.receptionStaffName || 'Pooja (Front Desk)');
  const [loginId, setLoginId] = useState(currentClinic?.receptionLoginId || `reception@${clinicCode.toLowerCase()}clinic.in`);
  const [password, setPassword] = useState(currentClinic?.receptionPassword || `${clinicCode.toLowerCase()}123`);
  const [pin, setPin] = useState(currentClinic?.receptionPin || '1234');
  const [showPassword, setShowPassword] = useState(false);

  // Form State - Doctor
  const [doctorPassword, setDoctorPassword] = useState(currentClinic?.doctorPassword || '');
  const [showDoctorPassword, setShowDoctorPassword] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [successToast, setSuccessToast] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [copiedCard, setCopiedCard] = useState(false);

  if (!isOpen) return null;

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffName.trim()) {
      setErrorMessage('Please enter staff display name.');
      return;
    }
    if (!loginId.trim()) {
      setErrorMessage('Please enter staff Login ID or Email.');
      return;
    }
    if (!password.trim() || password.trim().length < 4) {
      setErrorMessage('Staff password must be at least 4 characters.');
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
        staffName: staffName.trim(),
        loginId: loginId.trim(),
        password: password.trim(),
        pin: pin.trim() || '1234',
        doctorPassword: doctorPassword.trim()
      });

      setIsSaving(false);
      if (res.success) {
        setSuccessToast(res.message);
        setTimeout(() => setSuccessToast(''), 4000);
      } else {
        setErrorMessage(res.message);
      }
    } catch (err: any) {
      setIsSaving(false);
      setErrorMessage(err.message || 'Failed to save credentials.');
    }
  };

  const handleCopyCredentialsCard = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://homeos.in';
    const text = `🏥 *${currentClinic?.clinicName || 'Homeopathy Clinic'} - Front Desk Access*
Portal: ${origin}
Staff Name: ${staffName}
Login ID: ${loginId}
Password: ${password}
Emergency PIN: ${pin}

👉 Enter these credentials on the main login page. The software automatically detects your receptionist account!`;

    navigator.clipboard.writeText(text);
    setCopiedCard(true);
    setTimeout(() => setCopiedCard(false), 3000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div 
        className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-slate-900 p-5 text-white relative">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3 mb-1.5">
            <div className="w-10 h-10 rounded-lg bg-teal-800 flex items-center justify-center text-teal-100 font-bold shadow-xs">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 font-mono">
                Staff Management (Doctor Admin)
              </div>
              <h2 className="text-base font-bold text-white">
                Front-Desk Staff Credentials
              </h2>
            </div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Manage your receptionist's Login ID and Password. When staff logs in on the main portal, the software automatically detects them as Receptionist.
          </p>
        </div>

        {/* Body Form */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Clinic Badge */}
          <div className="flex items-center justify-between p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-teal-100 dark:bg-teal-900/50 text-teal-800 dark:text-teal-300 flex items-center justify-center font-bold text-xs">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                  Attending Clinic
                </div>
                <div className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
                  {currentClinic?.clinicName}
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 text-xs font-mono font-bold rounded-lg">
              CODE: {clinicCode}
            </span>
          </div>

          {/* Form */}
          <form onSubmit={handleSaveCredentials} className="space-y-4">
            {/* Staff Display Name */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-teal-600" />
                Staff / Receptionist Name
              </label>
              <input
                type="text"
                value={staffName}
                onChange={e => setStaffName(e.target.value)}
                placeholder="e.g. Pooja (Front Desk) or Anil Sharma"
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 rounded-xl text-sm font-semibold text-slate-800 dark:text-slate-100 outline-none transition-all"
                required
              />
            </div>

            {/* Login ID / Email */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-teal-600" />
                Staff Login ID or Email (Used on Main Page)
              </label>
              <input
                type="text"
                value={loginId}
                onChange={e => setLoginId(e.target.value)}
                placeholder="e.g. reception@peaceclinic.in or reception1"
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 rounded-xl text-sm font-mono font-semibold text-slate-800 dark:text-slate-100 outline-none transition-all"
                required
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Your receptionist will enter this ID in the "Email or Login ID" box on the main login screen.
              </p>
            </div>

            {/* Password */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-teal-600" />
                Staff Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="e.g. peace2026 or any secure password"
                  className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 rounded-xl text-sm font-mono font-semibold text-slate-800 dark:text-slate-100 outline-none transition-all"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Quick 4-Digit PIN */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-teal-600" />
                Emergency / Quick PIN (Optional)
              </label>
              <input
                type="text"
                maxLength={6}
                value={pin}
                onChange={e => setPin(e.target.value)}
                placeholder="1234"
                className="w-32 px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 rounded-xl text-sm font-mono font-bold text-slate-800 dark:text-slate-100 outline-none transition-all text-center tracking-widest"
              />
            </div>

            {/* Separator: Doctor Master Account */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-7 h-7 rounded-lg bg-teal-800 text-white flex items-center justify-center font-black text-xs">
                  DR
                </div>
                <div>
                  <h3 className="text-xs font-black text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                    Doctor Master Account (Your Login)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Use these credentials to sign in on the main page.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-teal-50/50 dark:bg-teal-950/30 rounded-2xl border border-teal-200 dark:border-teal-900">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Doctor Email
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={currentClinic?.email || user?.email || 'doctor@clinic.internal'}
                    className="w-full px-3 py-2 bg-white/70 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-700 dark:text-slate-300 font-medium outline-none cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Doctor Password (Optional)
                  </label>
                  <div className="relative">
                    <input
                      type={showDoctorPassword ? 'text' : 'password'}
                      value={doctorPassword}
                      onChange={e => setDoctorPassword(e.target.value)}
                      placeholder="Set doctor password"
                      className="w-full pl-3 pr-8 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-teal-600 rounded-xl text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowDoctorPassword(!showDoctorPassword)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showDoctorPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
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

            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="submit"
                disabled={isSaving}
                className="flex-1 py-2.5 px-4 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                Save Credentials
              </button>

              <button
                type="button"
                onClick={handleCopyCredentialsCard}
                className="py-2.5 px-4 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer shadow-xs"
                title="Copy login details formatted to send to your receptionist"
              >
                {copiedCard ? <Check className="w-4 h-4 text-teal-700 dark:text-teal-400" /> : <Copy className="w-4 h-4 text-slate-500 dark:text-slate-400" />}
                {copiedCard ? 'Copied Card' : 'Copy Staff Card'}
              </button>
            </div>
          </form>

          {/* Role Protection Banner */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Lock className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              Automatic Role Detection
            </div>
            <ul className="text-[11px] text-slate-600 dark:text-slate-400 space-y-1 list-disc pl-4 font-normal leading-relaxed">
              <li><strong>Receptionist Access:</strong> Form22 Patient Registration, Vitals Collection, OPD Queue Dispatch.</li>
              <li><strong>Doctor Only:</strong> Repertory Analysis, Boericke Materia Medica, and Consultation Case Paper.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
