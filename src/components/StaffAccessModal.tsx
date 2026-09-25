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
  Smartphone,
  Share2,
  ExternalLink,
  QrCode,
  MessageCircle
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
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCard, setCopiedCard] = useState(false);
  const [showQrCode, setShowQrCode] = useState(false);

  if (!isOpen) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.homeos.in';
  const frontDeskUrl = `${origin}/?desk=reception&code=${encodeURIComponent(clinicCode)}`;
  const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(frontDeskUrl)}`;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(frontDeskUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 3000);
  };

  const handleShareWhatsApp = () => {
    const text = `🏥 *${currentClinic?.clinicName || 'Homeopathy Clinic'} - Front Desk Access*

Hello ${staffName || 'Front Desk'},\nHere is your secure link to access the clinic Front Desk:
👉 ${frontDeskUrl}

🔐 *Access PIN:* ${pin}

📋 *Your Front Desk Controls:*
• Register New & Follow-up Patients (Form 22)
• OPD Queue & Call Patient Tokens
• Record Patient Vitals (BP, Pulse, Temp, Weight, SpO2)
• Generate Billing Receipts & Prescription Slips

*(Clinical case histories, repertory analysis, and private notes are restricted to the doctor)*`;

    const waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
    window.open(waUrl, '_blank');
  };

  const handleCopyCredentialsCard = () => {
    const text = `🏥 *${currentClinic?.clinicName || 'Homeopathy Clinic'} - Front Desk Access*
Direct Link: ${frontDeskUrl}
Staff Name: ${staffName}
Access PIN: ${pin}
Staff Login ID: ${loginId}
Password: ${password}

👉 Click the link and enter your PIN (${pin}) on the reception computer or tablet!`;

    navigator.clipboard.writeText(text);
    setCopiedCard(true);
    setTimeout(() => setCopiedCard(false), 3000);
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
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
        staffName: staffName.trim(),
        loginId: loginId.trim(),
        password: password.trim(),
        pin: pin.trim(),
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div 
        className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-slate-900 p-5 text-white relative">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3 mb-1.5">
            <div className="w-10 h-10 rounded-lg bg-teal-800 flex items-center justify-center text-teal-100 font-bold shadow-xs">
              <Share2 className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 font-mono">
                Staff Management • Doctor Admin
              </div>
              <h2 className="text-base font-bold text-white">
                Front-Desk Link & Reception Access
              </h2>
            </div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Generate and share a direct link for your receptionist. Staff accesses patient intake and OPD queue via their 4-digit PIN while private clinical notes stay locked.
          </p>
        </div>

        {/* Body Form */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {/* Clinic Badge */}
          <div className="flex items-center justify-between p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-teal-100 dark:bg-teal-900/50 text-teal-800 dark:text-teal-300 flex items-center justify-center font-bold text-xs">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                  Clinic Identity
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

          {/* Featured Front Desk Shareable Link Card */}
          <div className="p-4 bg-teal-50/70 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900/80 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Shareable Front-Desk Link
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-teal-100 dark:bg-teal-900 text-teal-900 dark:text-teal-300 font-mono">
                  PIN PROTECTED
                </span>
              </div>
            </div>

            {/* URL Display */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={frontDeskUrl}
                className="flex-1 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono text-slate-800 dark:text-slate-200 select-all outline-none"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className="px-3 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
                title="Copy link"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
                <span>{copiedLink ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            {/* Quick Actions: WhatsApp Share + Test Link + QR Code */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={handleShareWhatsApp}
                className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                title="Share link with receptionist via WhatsApp"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp Staff</span>
              </button>

              <button
                type="button"
                onClick={() => window.open(frontDeskUrl, '_blank')}
                className="w-full py-2 px-3 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                title="Open front desk in a new tab"
              >
                <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                <span>Test Reception</span>
              </button>

              <button
                type="button"
                onClick={() => setShowQrCode(!showQrCode)}
                className="w-full py-2 px-3 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                title="Show QR Code for tablet or phone scanning"
              >
                <QrCode className="w-3.5 h-3.5 text-slate-500" />
                <span>{showQrCode ? 'Hide QR' : 'Tablet QR'}</span>
              </button>
            </div>

            {/* QR Code Container */}
            {showQrCode && (
              <div className="p-3 bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-900 rounded-lg flex flex-col items-center justify-center text-center animate-in fade-in duration-150">
                <img 
                  src={qrCodeUrl} 
                  alt="Front Desk QR Code" 
                  className="w-36 h-36 border border-slate-200 dark:border-slate-700 rounded-md p-1 bg-white"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 font-medium">
                  Scan with the reception iPad or tablet camera to open the Front Desk directly.
                </p>
              </div>
            )}
          </div>

          {/* Form */}
          <form onSubmit={handleSaveCredentials} className="space-y-4">
            {/* PIN & Staff Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Quick 4-Digit PIN */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-teal-600" />
                  Front Desk Access PIN
                </label>
                <input
                  type="text"
                  maxLength={6}
                  value={pin}
                  onChange={e => setPin(e.target.value)}
                  placeholder="1234"
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 rounded-xl text-sm font-mono font-bold text-slate-800 dark:text-slate-100 outline-none transition-all tracking-widest text-center"
                  required
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Staff enters this PIN to unlock the reception desk.
                </p>
              </div>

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
                  placeholder="e.g. Pooja (Front Desk)"
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 rounded-xl text-sm font-semibold text-slate-800 dark:text-slate-100 outline-none transition-all"
                  required
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Name shown on the reception station & audit logs.
                </p>
              </div>
            </div>

            {/* Optional ID/Password credentials for main login page */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                Alternative Main-Portal Login (Optional)
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Login ID / Email */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    Staff Login ID
                  </label>
                  <input
                    type="text"
                    value={loginId}
                    onChange={e => setLoginId(e.target.value)}
                    placeholder="e.g. reception1"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-teal-600 rounded-xl text-xs font-mono text-slate-800 dark:text-slate-100 outline-none"
                  />
                </div>

                {/* Password */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                    <Key className="w-3.5 h-3.5 text-slate-400" />
                    Staff Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder="e.g. peace123"
                      className="w-full pl-3 pr-8 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-teal-600 rounded-xl text-xs font-mono text-slate-800 dark:text-slate-100 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Doctor Master Account */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-5 h-5 rounded-md bg-teal-800 text-white flex items-center justify-center font-bold text-[10px]">
                  DR
                </div>
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Doctor Master Account
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">
                    Doctor Email
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={currentClinic?.email || user?.email || 'doctor@clinic.internal'}
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-mono text-slate-600 dark:text-slate-300 outline-none cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">
                    Doctor Master Password (Optional)
                  </label>
                  <div className="relative">
                    <input
                      type={showDoctorPassword ? 'text' : 'password'}
                      value={doctorPassword}
                      onChange={e => setDoctorPassword(e.target.value)}
                      placeholder="Set doctor password"
                      className="w-full pl-2.5 pr-8 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-teal-600 rounded-lg text-xs font-mono text-slate-800 dark:text-slate-100 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowDoctorPassword(!showDoctorPassword)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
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
                <span>Save Staff Credentials</span>
              </button>

              <button
                type="button"
                onClick={handleCopyCredentialsCard}
                className="py-2.5 px-4 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer shadow-xs"
                title="Copy full staff access card"
              >
                {copiedCard ? <Check className="w-4 h-4 text-teal-700 dark:text-teal-400" /> : <Copy className="w-4 h-4 text-slate-500" />}
                <span>{copiedCard ? 'Copied' : 'Copy Staff Card'}</span>
              </button>
            </div>
          </form>

          {/* Role Protection Banner */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Lock className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              Role Boundary Security
            </div>
            <ul className="text-[11px] text-slate-600 dark:text-slate-400 space-y-1 list-disc pl-4 font-normal leading-relaxed">
              <li><strong>Front Desk / Reception:</strong> Form 22 Patient Intake, Vitals Triage, OPD Token Queue, and Billing Receipts.</li>
              <li><strong>Doctor Only:</strong> Consultation Case Papers, Audio Transcripts, Radar Repertory, and Master Database exports.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
