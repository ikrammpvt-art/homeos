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
                Staff Credential Management (Doctor Admin)
              </div>
              <h2 className="text-lg font-black text-white">
                Front-Desk Receptionist Credentials
              </h2>
            </div>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Create or change your receptionist's <strong>Login ID & Password</strong>. When your staff logs in on the main page with these details, the software <strong>automatically detects them as Receptionist</strong> and unlocks the OPD intake desk.
          </p>
        </div>

        {/* Body Form */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Clinic Badge */}
          <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-teal-100 text-teal-800 flex items-center justify-center font-bold text-xs">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Attending Clinic
                </div>
                <div className="text-sm font-extrabold text-slate-800">
                  {currentClinic?.clinicName}
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 bg-teal-50 border border-teal-200 text-teal-800 text-xs font-mono font-bold rounded-lg">
              CODE: {clinicCode}
            </span>
          </div>

          {/* Form */}
          <form onSubmit={handleSaveCredentials} className="space-y-4">
            {/* Staff Display Name */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-teal-600" />
                Staff / Receptionist Name
              </label>
              <input
                type="text"
                value={staffName}
                onChange={e => setStaffName(e.target.value)}
                placeholder="e.g. Pooja (Front Desk) or Anil Sharma"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 focus:border-teal-600 focus:bg-white rounded-xl text-sm font-semibold text-slate-800 outline-none transition-all"
                required
              />
            </div>

            {/* Login ID / Email */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-teal-600" />
                Staff Login ID or Email (Used on Main Page)
              </label>
              <input
                type="text"
                value={loginId}
                onChange={e => setLoginId(e.target.value)}
                placeholder="e.g. reception@peaceclinic.in or reception1"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 focus:border-teal-600 focus:bg-white rounded-xl text-sm font-mono font-semibold text-slate-800 outline-none transition-all"
                required
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Your receptionist will enter this ID in the "Email or Login ID" box on the main login screen.
              </p>
            </div>

            {/* Password */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-teal-600" />
                Staff Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="e.g. peace2026 or any secure password"
                  className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-300 focus:border-teal-600 focus:bg-white rounded-xl text-sm font-mono font-semibold text-slate-800 outline-none transition-all"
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
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-teal-600" />
                Emergency / Quick PIN (Optional)
              </label>
              <input
                type="text"
                maxLength={6}
                value={pin}
                onChange={e => setPin(e.target.value)}
                placeholder="1234"
                className="w-32 px-3.5 py-2 bg-slate-50 border border-slate-300 focus:border-teal-600 focus:bg-white rounded-xl text-sm font-mono font-bold text-slate-800 outline-none transition-all text-center tracking-widest"
              />
            </div>

            {/* Separator: Doctor Master Account */}
            <div className="pt-4 border-t border-slate-200">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-7 h-7 rounded-lg bg-teal-800 text-white flex items-center justify-center font-black text-xs">
                  DR
                </div>
                <div>
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                    Doctor Master Account (Your Login)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Use these credentials to sign in on the main page.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-teal-50/50 rounded-2xl border border-teal-200">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Doctor Email
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={currentClinic?.email || user?.email || 'doctor@clinic.internal'}
                    className="w-full px-3 py-2 bg-white/70 border border-slate-200 rounded-xl text-xs font-mono text-slate-700 font-medium outline-none cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Doctor Password (Optional)
                  </label>
                  <div className="relative">
                    <input
                      type={showDoctorPassword ? 'text' : 'password'}
                      value={doctorPassword}
                      onChange={e => setDoctorPassword(e.target.value)}
                      placeholder="Set doctor password"
                      className="w-full pl-3 pr-8 py-2 bg-white border border-slate-300 focus:border-teal-600 rounded-xl text-xs font-mono font-semibold text-slate-800 outline-none"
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
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                {errorMessage}
              </div>
            )}

            {successToast && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                {successToast}
              </div>
            )}

            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={isSaving}
                className="flex-1 py-3 px-4 bg-teal-800 hover:bg-teal-900 active:scale-98 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer disabled:opacity-50"
              >
                {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                Save All Credentials
              </button>

              <button
                type="button"
                onClick={handleCopyCredentialsCard}
                className="py-3 px-4 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-xl text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer shadow-xs"
                title="Copy login details formatted to send to your receptionist"
              >
                {copiedCard ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-amber-700" />}
                {copiedCard ? 'Copied Card!' : 'Copy Staff Card'}
              </button>
            </div>
          </form>

          {/* Role Protection Banner */}
          <div className="p-4 bg-teal-50/70 border border-teal-200 rounded-2xl space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-teal-900">
              <Lock className="w-4 h-4 text-teal-700" />
              Automatic Role Detection & Security Shield
            </div>
            <ul className="text-[11px] text-teal-800 space-y-1 list-disc pl-4 font-medium leading-relaxed">
              <li><strong>Receptionist Access:</strong> Form22 Patient Registration, Vitals Collection, OPD Token Issuance & Queue Dispatch.</li>
              <li><strong>Protected Doctor Sections:</strong> 178,000+ Rubrics Repertory, Mind Languages, Materia Medica, and Consultation Case Paper remain securely locked by the Doctor Gatekeeper.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
