import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { 
  SERVICE_ACCOUNT_EMAIL, 
  getSavedSpreadsheetId, 
  verifyGoogleSheet, 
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
  X 
} from 'lucide-react';

interface GoogleSheetsCrmModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const GoogleSheetsCrmModal: React.FC<GoogleSheetsCrmModalProps> = ({ isOpen, onClose }) => {
  const { doctorSheetUrl, setDoctorSheetUrl } = useClinic();
  const { user } = useAuth();

  const [sheetInput, setSheetInput] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [connectedSheetTitle, setConnectedSheetTitle] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStatusMessage(null);
    const saved = getSavedSpreadsheetId(user?.clinicCode, user?.email);
    if (saved && saved !== DEFAULT_SPREADSHEET_ID) {
      setSheetInput(saved);
      setConnectedSheetTitle('Connected Private Spreadsheet');
    } else if (doctorSheetUrl) {
      setConnectedSheetTitle('Connected Spreadsheet');
    }
  }, [isOpen, user?.clinicCode, user?.email, doctorSheetUrl]);

  // Keyboard shortcut to close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopyEmail = () => {
    navigator.clipboard.writeText(SERVICE_ACCOUNT_EMAIL);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 2500);
  };

  const handleConnect = async () => {
    if (!sheetInput.trim()) {
      setStatusMessage({ type: 'error', text: 'Please enter a Google Sheet URL or Spreadsheet ID.' });
      return;
    }

    setIsVerifying(true);
    setStatusMessage(null);

    const result = await verifyGoogleSheet(sheetInput, user?.clinicCode, user?.email, user?.name);
    setIsVerifying(false);

    if (result.success) {
      const sheetTitle = result.sheetTitle || 'Google Sheet Connected';
      setConnectedSheetTitle(sheetTitle);
      const directUrl = result.directUrl || `https://docs.google.com/spreadsheets/d/${extractSpreadsheetId(sheetInput)}/edit`;
      setDoctorSheetUrl(directUrl);
      if (user?.clinicCode) {
        localStorage.setItem(`homoeo_sheet_url_${user.clinicCode.toUpperCase()}`, directUrl);
        localStorage.setItem(`homoeo_sheet_id_${user.clinicCode.toUpperCase()}`, extractSpreadsheetId(sheetInput));
      }
      setStatusMessage({
        type: 'success',
        text: `Connected to "${sheetTitle}"`
      });
    } else {
      setStatusMessage({
        type: 'error',
        text: result.error || 'Connection failed. Please ensure editor access is granted and try again.'
      });
    }
  };

  return createPortal(
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-modal-backdrop"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 text-slate-900 dark:text-slate-100 animate-modal-dialog">
        
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-600/10 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <h3 className="font-semibold text-base tracking-tight text-slate-900 dark:text-slate-100">
              Connect Google Sheet
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="pt-5 space-y-4">
          {/* Prominent Input & Connect Button */}
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder="Paste Google Sheet Link or ID"
              value={sheetInput}
              onChange={e => setSheetInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !isVerifying) handleConnect();
              }}
              className="flex-1 min-w-0 px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm rounded-xl border border-slate-300 dark:border-slate-700 font-mono placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-hidden focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-1 focus:ring-emerald-600/20 transition-all"
              autoFocus
            />
            <button
              type="button"
              onClick={handleConnect}
              disabled={isVerifying || !sheetInput.trim()}
              className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-medium text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors shrink-0 shadow-xs"
            >
              {isVerifying ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Connecting...</span>
                </>
              ) : (
                <span>Connect</span>
              )}
            </button>
          </div>

          {/* Subtle Compact 1-line Helper */}
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-0.5">
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              <span>Ensure editor access is granted to:</span>
              <span className="font-mono text-slate-700 dark:text-slate-300 font-medium truncate select-all">
                {SERVICE_ACCOUNT_EMAIL}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyEmail}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors shrink-0 cursor-pointer"
              title="Copy service account email"
            >
              {copiedEmail ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedEmail ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          {/* Clean Status Banner (Success / Error) */}
          {statusMessage && (
            <div className={`p-3 rounded-xl text-xs font-medium flex items-center justify-between gap-2.5 ${
              statusMessage.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60'
                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60'
            }`}>
              <div className="flex items-center gap-2 min-w-0">
                {statusMessage.type === 'success' ? (
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span className="truncate">{statusMessage.text}</span>
              </div>
              {statusMessage.type === 'success' && doctorSheetUrl && (
                <a
                  href={doctorSheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0 text-xs ml-2"
                >
                  <span>Open Sheet</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}

          {/* Active status indicator when already connected and no recent message */}
          {!statusMessage && connectedSheetTitle && (
            <div className="p-3 rounded-xl text-xs bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/40 flex items-center justify-between">
              <div className="flex items-center gap-2 truncate">
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                <span className="font-medium truncate">Connected: {connectedSheetTitle}</span>
              </div>
              {doctorSheetUrl && (
                <a
                  href={doctorSheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0 text-xs ml-2"
                >
                  <span>Open Sheet</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
