import React, { useState, useEffect } from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { 
  SERVICE_ACCOUNT_EMAIL, 
  getSavedSpreadsheetId, 
  saveSpreadsheetId, 
  verifyGoogleSheet, 
  syncAllDataToGoogleSheet,
  DEFAULT_SPREADSHEET_ID,
  extractSpreadsheetId
} from '../services/googleSheetsSyncService';
import { 
  FileSpreadsheet, 
  Check, 
  Copy, 
  RefreshCw, 
  ExternalLink, 
  AlertCircle, 
  X, 
  CloudCheck, 
  Database,
  ArrowRight
} from 'lucide-react';

interface GoogleSheetsCrmModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const GoogleSheetsCrmModal: React.FC<GoogleSheetsCrmModalProps> = ({ isOpen, onClose }) => {
  const { patients, visits, doctorSheetUrl, setDoctorSheetUrl } = useClinic();
  const { user } = useAuth();

  const [sheetInput, setSheetInput] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [connectedSheetTitle, setConnectedSheetTitle] = useState<string | null>(null);

  useEffect(() => {
    const saved = getSavedSpreadsheetId(user?.clinicCode, user?.email);
    if (saved && saved !== DEFAULT_SPREADSHEET_ID) {
      setSheetInput(saved);
      setConnectedSheetTitle('Connected Private Spreadsheet');
    } else if (doctorSheetUrl) {
      setConnectedSheetTitle('Connected Spreadsheet');
    }
  }, [isOpen, user?.clinicCode, user?.email, doctorSheetUrl]);

  if (!isOpen) return null;

  const handleCopyEmail = () => {
    navigator.clipboard.writeText(SERVICE_ACCOUNT_EMAIL);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 2500);
  };

  const handleTestConnection = async () => {
    if (!sheetInput.trim()) {
      setStatusMessage({ type: 'error', text: 'Please enter a Google Sheet URL or Spreadsheet ID.' });
      return;
    }

    setIsVerifying(true);
    setStatusMessage({ type: 'info', text: 'Connecting to Google Sheet & verifying permissions...' });

    const result = await verifyGoogleSheet(sheetInput, user?.clinicCode, user?.email, user?.name);
    setIsVerifying(false);

    if (result.success) {
      setConnectedSheetTitle(result.sheetTitle || 'Google Sheet Connected');
      const directUrl = result.directUrl || `https://docs.google.com/spreadsheets/d/${extractSpreadsheetId(sheetInput)}/edit`;
      setDoctorSheetUrl(directUrl);
      if (user?.clinicCode) {
        localStorage.setItem(`homoeo_sheet_url_${user.clinicCode.toUpperCase()}`, directUrl);
        localStorage.setItem(`homoeo_sheet_id_${user.clinicCode.toUpperCase()}`, extractSpreadsheetId(sheetInput));
      }
      setStatusMessage({
        type: 'success',
        text: `Connected to "${result.sheetTitle || 'Spreadsheet'}"! Your private Google Sheet is active for all intakes, consults, and prescriptions.`
      });
    } else {
      setStatusMessage({
        type: 'error',
        text: `${result.error} Ensure you have shared the sheet with ${SERVICE_ACCOUNT_EMAIL} as "Editor".`
      });
    }
  };

  const handleSyncAll = async () => {
    setIsSyncingAll(true);
    setStatusMessage({ type: 'info', text: 'Pushing all patients and consultations to your Google Sheet...' });

    const result = await syncAllDataToGoogleSheet(patients, visits, user?.name);
    setIsSyncingAll(false);

    if (result.success) {
      setStatusMessage({
        type: 'success',
        text: `Successfully synced ${result.count} total records into your Google Sheet!`
      });
    } else {
      setStatusMessage({ type: 'error', text: result.error || 'Failed to sync data.' });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 animate-modal-backdrop">
      <div className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden text-slate-900 dark:text-slate-100 animate-modal-dialog">
        
        {/* Header */}
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-950/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center font-bold shadow-xs">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm tracking-tight text-slate-900 dark:text-slate-100">
                Personal Google Sheet Master CRM Sync
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real-time automated cloud backup of all doctor logins, patients, consultations, and audio transcripts.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
          
          {/* Step 1: Share Robot Email */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-200 text-xs">
                Step 1: Share your Google Sheet with the Sync Robot
              </span>
              <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 font-bold bg-emerald-50 dark:bg-emerald-950 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                Editor Access
              </span>
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed text-[11px]">
              Open your Google Sheet $\rightarrow$ click the green <strong>Share</strong> button at the top right $\rightarrow$ paste this service robot email:
            </p>

            <div className="flex items-center gap-2 bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-300 dark:border-slate-700">
              <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200 flex-1 truncate select-all">
                {SERVICE_ACCOUNT_EMAIL}
              </span>
              <button
                type="button"
                onClick={handleCopyEmail}
                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold rounded text-[11px] flex items-center gap-1 cursor-pointer transition-colors"
              >
                {copiedEmail ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                <span>{copiedEmail ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
              <span>Don't have a spreadsheet ready?</span>
              <a 
                href="https://sheets.new" 
                target="_blank" 
                rel="noopener noreferrer" 
                className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold hover:underline"
              >
                <span>Create Blank Sheet (sheets.new)</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          {/* Step 2: Paste Sheet Link */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
            <span className="font-bold text-slate-800 dark:text-slate-200 text-xs block">
              Step 2: Paste your Google Sheet Link or ID
            </span>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="https://docs.google.com/spreadsheets/d/1BxiMVs.../edit or Spreadsheet ID"
                value={sheetInput}
                onChange={e => setSheetInput(e.target.value)}
                className="flex-1 p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-mono outline-hidden focus:border-teal-700"
              />
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={isVerifying}
                className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs shrink-0"
              >
                {isVerifying ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>{isVerifying ? 'Verifying...' : 'Connect & Test'}</span>
              </button>
            </div>
          </div>

          {/* Status Message */}
          {statusMessage && (
            <div className={`p-3 rounded-lg text-xs font-medium leading-relaxed flex items-start gap-2 ${
              statusMessage.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                : statusMessage.type === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                : 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800'
            }`}>
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{statusMessage.text}</span>
            </div>
          )}

          {/* Automated Cloud Tabs Preview */}
          <div className="space-y-1.5">
            <span className="font-bold text-[11px] text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
              What gets backed up automatically to your Google Sheet:
            </span>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <span className="font-bold text-teal-800 dark:text-teal-400 block">📑 Doctor_Logins</span>
                <span className="text-slate-500 text-[10px]">Timestamp, Name, Google Email, Clinic</span>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <span className="font-bold text-sky-800 dark:text-sky-400 block">👥 Clients_Master</span>
                <span className="text-slate-500 text-[10px]">PRN, Name, Phone, Address, City</span>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <span className="font-bold text-emerald-800 dark:text-emerald-400 block">🩺 Consultations_CRM</span>
                <span className="text-slate-500 text-[10px]">Date, Token, Chief Complaint, Rx, Vitals, Fees</span>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <span className="font-bold text-purple-800 dark:text-purple-400 block">🎙️ Voice_Transcripts</span>
                <span className="text-slate-500 text-[10px]">Full Audio Hindi/English Transcripts & Remedies</span>
              </div>
            </div>
          </div>

          {/* Sync All Existing Data Action */}
          {connectedSheetTitle && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <span className="font-bold text-slate-900 dark:text-slate-100 block text-xs">
                  Initial Data Migration
                </span>
                <span className="text-slate-500 text-[11px]">
                  Push all {patients.length} current patients and {visits.length} past consultations to your Google Sheet now.
                </span>
              </div>
              <button
                type="button"
                onClick={handleSyncAll}
                disabled={isSyncingAll}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-lg font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs shrink-0"
              >
                {isSyncingAll ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Database className="w-3.5 h-3.5 text-teal-400" />
                )}
                <span>{isSyncingAll ? 'Syncing...' : 'Sync All Data Now'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center text-xs">
          <span className="text-slate-500 font-mono text-[11px]">
            {connectedSheetTitle ? `🟢 Active: ${connectedSheetTitle}` : '⚪ Not Connected'}
          </span>
          <div className="flex items-center gap-2">
            {doctorSheetUrl && (
              <a
                href={doctorSheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Open Sheet</span>
                <ExternalLink className="w-3 h-3 opacity-80" />
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold rounded-lg cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
