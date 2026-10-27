import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { useClinic } from '../context/ClinicContext';
import {
  SheetStatus,
  fetchSheetStatus,
  connectSheet,
  disconnectSheet,
  syncSheetNow,
  repairSheet,
  getSheetName,
  renameSheet,
  checkSheet,
  startGoogleSheet,
  takeSheetReturn,
  type SheetCheck,
} from '../services/googleSheetsSyncService';
import { FileSpreadsheet, Check, Copy, RefreshCw, ExternalLink, AlertCircle, X } from 'lucide-react';

interface GoogleSheetsCrmModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2';

export const GoogleSheetsCrmModal: React.FC<GoogleSheetsCrmModalProps> = ({ isOpen, onClose }) => {
  const { user, isOwner } = useAuth();
  const { setDoctorSheetUrl } = useClinic();

  const [status, setStatus] = useState<SheetStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [sheetInput, setSheetInput] = useState('');
  const [busy, setBusy] = useState<'' | 'connect' | 'sync' | 'repair' | 'check' | 'disconnect' | 'google' | 'rename'>('');
  const [sheetName, setSheetName] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [check, setCheck] = useState<SheetCheck | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const s = await fetchSheetStatus();
    setStatus(s);
    setDoctorSheetUrl(s?.connected && s.sheetUrl ? s.sheetUrl : null);
    setLoading(false);
  }, [setDoctorSheetUrl]);

  // Just connected: build the tabs now, while the owner watches, instead of on Google's redirect.
  // Repair is safe to run again; if it fails, the worker builds the tabs on its next pass.
  const finishSetup = useCallback(async () => {
    setBusy('repair');
    setMessage({ type: 'success', text: 'Connected. Setting up the tabs in your sheet...' });
    const result = await repairSheet();
    setBusy('');
    setMessage(result.ok
      ? { type: 'success', text: 'Your sheet is ready in your Google Drive. New visits appear in it within a minute.' }
      : { type: 'error', text: `Connected, but setting up the sheet did not finish (${result.message || 'no answer'}). It is retried automatically, or press Repair.` });
    await load();
  }, [load]);

  const [setupPending, setSetupPending] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const back = takeSheetReturn(); // the result of a round trip to Google, if we just came back from one
    setMessage(back?.text ? { type: back.type, text: back.text } : null);
    void load();
    if (back?.code === 'connected') setSetupPending(true);
  }, [isOpen, load]);

  useEffect(() => {
    if (!setupPending || !isOwner) return;
    setSetupPending(false);
    void finishSetup();
  }, [setupPending, isOwner, finishSetup]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const copyEmail = () => {
    if (!status?.serviceAccountEmail) return;
    navigator.clipboard.writeText(status.serviceAccountEmail);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleConnect = async () => {
    setBusy('connect');
    setMessage(null);
    const result = await connectSheet(sheetInput, user?.name || user?.doctorName || '');
    setBusy('');
    if (result.error) {
      setMessage({ type: 'error', text: result.error });
      return;
    }
    setSheetInput('');
    setMessage({ type: 'success', text: 'Sheet connected. Your visits will appear in it within a minute or two.' });
    await load();
  };

  // Leaves HomeoOS for Google's own screen; Google sends the owner back here afterwards.
  const handleGoogle = async () => {
    setBusy('google');
    setMessage(null);
    const result = await startGoogleSheet(user?.name || user?.doctorName || '');
    if (result.url) {
      window.location.assign(result.url);
      return;
    }
    setBusy('');
    setMessage({ type: 'error', text: result.error || 'Could not start the connection to Google.' });
  };

  const handleSyncNow = async () => {
    setBusy('sync');
    setMessage(null);
    const result = await syncSheetNow();
    setBusy('');
    if (result.waiting === 'reconnect') {
      setMessage({ type: 'error', text: 'Reconnect the Google account first.' });
    } else if (result.waiting === 'later') {
      setMessage({ type: 'error', text: isOwner
        ? 'Copying is paused after the last Google error and tries again by itself. To try now, press Repair sheet.'
        : 'Copying is paused after the last Google error and tries again by itself.' });
    } else if (result.waiting) {
      setMessage({ type: 'success', text: 'A copy is already running. It will finish in a moment.' });
    } else if (result.ok) {
      setMessage({ type: 'success', text: 'The latest changes were copied to the sheet.' });
    } else {
      setMessage({ type: 'error', text: result.message || 'Could not copy right now. It will try again shortly.' });
    }
    await load();
  };

  const handleRepair = async () => {
    if (!window.confirm('Rebuild the sheet layout and copy this clinic again? Nothing in HomeoOS is deleted.')) return;
    setBusy('repair');
    setMessage(null);
    setCheck(null);
    const result = await repairSheet();
    setBusy('');
    if (result.ok) {
      setMessage({ type: 'success', text: 'The sheet was repaired and the latest data was copied. More rows may follow within a minute.' });
    } else {
      setMessage({ type: 'error', text: result.message || 'Could not repair the sheet. Try again in a minute.' });
    }
    await load();
  };

  // The file name is read from Google only for the owner, once per opening of this window.
  const connectedNow = Boolean(status?.connected) && !status?.needsReconnect;
  useEffect(() => {
    if (!isOpen || !isOwner || !connectedNow) { setSheetName(null); setRenaming(false); return; }
    let cancelled = false;
    void getSheetName().then(t => { if (!cancelled) setSheetName(t); });
    return () => { cancelled = true; };
  }, [isOpen, isOwner, connectedNow]);

  const handleRename = async () => {
    const title = nameInput.trim();
    if (!title) return;
    setBusy('rename');
    setMessage(null);
    const result = await renameSheet(title);
    setBusy('');
    if (result.ok) {
      setSheetName(result.title || title);
      setRenaming(false);
      setMessage({ type: 'success', text: `The sheet is now called "${result.title || title}" in your Google Drive.` });
    } else {
      setMessage({ type: 'error', text: result.message || 'Could not rename the sheet. Try again in a minute.' });
    }
  };

  const handleCheck = async () => {
    setBusy('check');
    setMessage(null);
    const result = await checkSheet();
    setBusy('');
    if (result.check) setCheck(result.check);
    else setMessage({ type: 'error', text: result.message || 'Could not check the sheet.' });
  };

  const handleDisconnect = async () => {
    if (!window.confirm('Disconnect this sheet? Your visits stay safe in HomeoOS. The sheet keeps what was already copied, and stays in its Google Drive.')) return;
    setBusy('disconnect');
    setMessage(null);
    const ok = await disconnectSheet();
    setBusy('');
    if (!ok) setMessage({ type: 'error', text: 'Could not disconnect. Try again.' });
    await load();
  };

  const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString() : 'Not yet');
  const btn = `min-h-11 px-4 rounded-xl text-sm font-medium flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${focusRing}`;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-modal-backdrop"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-dialog-title"
        className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 text-slate-900 dark:text-slate-100 animate-modal-dialog max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <h3 id="sheet-dialog-title" className="font-semibold text-base tracking-tight">Google Sheet</h3>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className={`min-h-11 min-w-11 flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 rounded-lg cursor-pointer ${focusRing}`}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="pt-5 space-y-4">
          {loading && <p role="status" className="text-sm text-slate-600 dark:text-slate-400">Loading</p>}

          {!loading && !status && (
            <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">
              Could not read the sheet status. Check your connection and open this window again.
            </p>
          )}

          {!loading && status?.connected && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50/60 dark:bg-emerald-950/30 p-4 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium text-emerald-900 dark:text-emerald-300">Connected, tab "{status.tab}"</span>
                {status.sheetUrl && (
                  <a href={status.sheetUrl} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1 min-h-11 font-semibold text-emerald-800 dark:text-emerald-400 hover:underline rounded ${focusRing}`}>
                    Open sheet <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-slate-700 dark:text-slate-300">
                {status.mode === 'google' && (
                  <>
                    <dt className="text-slate-500">Google Drive of</dt>
                    <dd className="break-all">{status.googleEmail || 'your Google account'}</dd>
                  </>
                )}
                {isOwner && !status.needsReconnect && (
                  <>
                    <dt className="text-slate-500 self-center">Sheet name</dt>
                    <dd>
                      {renaming ? (
                        <form
                          className="flex flex-wrap items-center gap-2"
                          onSubmit={e => { e.preventDefault(); if (busy === '') void handleRename(); }}
                        >
                          <label htmlFor="sheet-name" className="sr-only">New sheet name</label>
                          <input
                            id="sheet-name"
                            type="text"
                            value={nameInput}
                            maxLength={100}
                            autoFocus
                            onChange={e => setNameInput(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setRenaming(false); } }}
                            className={`flex-1 min-w-0 min-h-11 px-3.5 bg-white dark:bg-slate-950 text-sm rounded-xl border border-slate-300 dark:border-slate-700 ${focusRing}`}
                          />
                          <button type="submit" disabled={busy !== '' || !nameInput.trim()} className={`${btn} bg-emerald-700 hover:bg-emerald-800 text-white`}>
                            {busy === 'rename' ? <><RefreshCw className="w-4 h-4 animate-spin" /> Saving</> : 'Save'}
                          </button>
                          <button type="button" onClick={() => setRenaming(false)} disabled={busy === 'rename'} className={`${btn} border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800`}>
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <span className="flex flex-wrap items-center gap-x-3">
                          <span className="break-all">{sheetName ?? 'Reading from Google'}</span>
                          <button
                            type="button"
                            onClick={() => { setNameInput(sheetName || ''); setRenaming(true); }}
                            disabled={busy !== ''}
                            className={`inline-flex items-center min-h-11 font-semibold text-emerald-800 dark:text-emerald-400 hover:underline rounded cursor-pointer disabled:opacity-50 ${focusRing}`}
                          >
                            Rename
                          </button>
                        </span>
                      )}
                    </dd>
                  </>
                )}
                <dt className="text-slate-500">Last copied</dt>
                <dd>{when(status.lastSyncAt)}</dd>
                <dt className="text-slate-500">Tabs</dt>
                <dd className="break-all">{status.tabs?.visits || status.tab} · Patients · Certificates</dd>
                <dt className="text-slate-500">Waiting to copy</dt>
                <dd>
                  {status.pendingVisits ?? 0} {(status.pendingVisits ?? 0) === 1 ? 'visit' : 'visits'} ·{' '}
                  {status.pendingPatients ?? 0} {(status.pendingPatients ?? 0) === 1 ? 'patient' : 'patients'} ·{' '}
                  {status.pendingCertificates ?? 0} {(status.pendingCertificates ?? 0) === 1 ? 'certificate' : 'certificates'}
                </dd>
              </dl>
              {status.needsReconnect && (
                <div role="alert" className="flex items-start gap-2 text-rose-800 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <div className="space-y-2">
                    <p>HomeoOS was removed from this Google account, so copying stopped. Your visits are safe in HomeoOS. Reconnect and the sheet catches up.</p>
                    {isOwner && (
                      <button type="button" onClick={handleGoogle} disabled={busy !== ''} className={`${btn} bg-emerald-700 hover:bg-emerald-800 text-white`}>
                        {busy === 'google' ? <><RefreshCw className="w-4 h-4 animate-spin" /> Opening Google</> : 'Reconnect with Google'}
                      </button>
                    )}
                  </div>
                </div>
              )}
              {status.lastError && !status.needsReconnect && (
                <p role="alert" className="flex items-start gap-2 text-rose-800 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>
                    Google said: {status.lastError}.{' '}
                    {status.waitingUntil ? `We try again after ${new Date(status.waitingUntil).toLocaleTimeString()}.` : ''}
                  </span>
                </p>
              )}
              <div className="flex flex-wrap gap-2 pt-2">
                <button type="button" onClick={handleSyncNow} disabled={busy !== ''} className={`${btn} bg-emerald-700 hover:bg-emerald-800 text-white`}>
                  {busy === 'sync' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                  Copy now
                </button>
                {isOwner && (
                  <>
                    <button type="button" onClick={handleCheck} disabled={busy !== ''} className={`${btn} border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800`}>
                      {busy === 'check' ? <RefreshCw className="w-4 h-4 animate-spin" /> : null}
                      Check sheet
                    </button>
                    <button type="button" onClick={handleRepair} disabled={busy !== ''} className={`${btn} border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800`}>
                      {busy === 'repair' ? <RefreshCw className="w-4 h-4 animate-spin" /> : null}
                      Repair sheet
                    </button>
                    <button type="button" onClick={handleDisconnect} disabled={busy !== ''} className={`${btn} border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800`}>
                      Disconnect
                    </button>
                  </>
                )}
              </div>
              {check && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1 text-slate-700 dark:text-slate-300">
                  {check.needsReconnect ? (
                    <p>Reconnect the Google account, then check again.</p>
                  ) : (
                    <>
                      <p className="font-medium text-slate-900 dark:text-slate-100">Sheet check</p>
                      <p>Visits: {check.visits?.rows ?? 0} rows, {check.visits?.duplicates ?? 0} duplicates, {check.visits?.missingPrn ?? 0} without a PRN.</p>
                      <p>Patients: {check.patients?.rows ?? 0} rows, {check.patients?.duplicates ?? 0} duplicates, {check.patients?.missingPrn ?? 0} without a PRN.</p>
                      <p>Certificates: {check.certificates?.rows ?? 0} rows, {check.certificates?.duplicates ?? 0} duplicates.</p>
                      <p>{check.ok ? 'No problems found.' : 'Some rows need attention. Repair the sheet to rebuild the layout and copy the clinic again.'}</p>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {!loading && status && !isOwner && !status.connected && (
            <p className="text-sm text-slate-600 dark:text-slate-400">No sheet is connected. Only the clinic owner can connect one.</p>
          )}

          {!loading && status && isOwner && status.googleAvailable && !status.connected && (
            <div className="space-y-3">
              <p className="text-sm font-medium">Create your sheet</p>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                HomeoOS makes a new sheet in your own Google Drive and keeps it filled: one row per visit. Google asks you once to allow it. Only you can open the sheet, and HomeoOS can reach only the files it made, nothing else in your Drive.
              </p>
              <button type="button" onClick={handleGoogle} disabled={busy !== ''} className={`${btn} w-full sm:w-auto bg-emerald-700 hover:bg-emerald-800 text-white`}>
                {busy === 'google' ? <><RefreshCw className="w-4 h-4 animate-spin" /> Opening Google</> : 'Create my sheet in Google Drive'}
              </button>
            </div>
          )}

          {!loading && status && isOwner && (status.serviceAccountEmail || !status.googleAvailable || status.connected) && (
            <details className="group rounded-xl border border-slate-200 dark:border-slate-800 p-4" open={!status.googleAvailable && !status.connected}>
              <summary className={`cursor-pointer text-sm font-medium min-h-11 flex items-center rounded ${focusRing}`}>
                {status.connected ? 'Use a different sheet' : 'Use a sheet you already have'}
              </summary>
              <div className="space-y-3 pt-2">
                {status.connected && status.googleAvailable && (
                  <button type="button" onClick={handleGoogle} disabled={busy !== ''} className={`${btn} border border-emerald-700 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/60 dark:hover:bg-emerald-900/30`}>
                    Create a new sheet in Google Drive
                  </button>
                )}
                {(status.serviceAccountEmail || !status.googleAvailable) && (<>
                <ol className="list-decimal pl-5 text-sm text-slate-700 dark:text-slate-300 space-y-1">
                  <li>
                    In Google Sheets press Share and add this address as Editor:
                    <div className="mt-1 flex items-center gap-2">
                      <code className="font-mono text-xs break-all select-all">{status.serviceAccountEmail || 'not configured on the server'}</code>
                      {status.serviceAccountEmail && (
                        <button type="button" onClick={copyEmail} className={`inline-flex items-center gap-1 min-h-11 px-2 rounded text-xs font-medium text-emerald-800 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer ${focusRing}`}>
                          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copied ? 'Copied' : 'Copy'}
                        </button>
                      )}
                    </div>
                  </li>
                  <li>Paste the sheet link below and press Connect sheet. The sheet stays private: only you and that one address can open it.</li>
                </ol>
                <div className="flex flex-col sm:flex-row gap-2">
                  <label htmlFor="sheet-link" className="sr-only">Google Sheet link or id</label>
                  <input
                    id="sheet-link"
                    type="text"
                    inputMode="url"
                    placeholder="Google Sheet link or id"
                    value={sheetInput}
                    onChange={e => setSheetInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !busy && sheetInput.trim()) void handleConnect();
                    }}
                    className={`flex-1 min-w-0 min-h-11 px-3.5 bg-slate-50 dark:bg-slate-950 text-sm rounded-xl border border-slate-300 dark:border-slate-700 font-mono placeholder:font-sans placeholder:text-slate-500 ${focusRing}`}
                  />
                  <button type="button" onClick={handleConnect} disabled={busy !== '' || !sheetInput.trim()} className={`${btn} bg-emerald-700 hover:bg-emerald-800 text-white shrink-0`}>
                    {busy === 'connect' ? <><RefreshCw className="w-4 h-4 animate-spin" /> Connecting</> : 'Connect sheet'}
                  </button>
                </div>
                </>)}
              </div>
            </details>
          )}

          {message && (
            <p
              role={message.type === 'error' ? 'alert' : 'status'}
              className={`p-3 rounded-xl text-sm ${
                message.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60'
              }`}
            >
              {message.text}
            </p>
          )}

          <p className="text-xs text-slate-500">
            The sheet is a copy: one row per visit, updated about once a minute after you save. Nothing is ever deleted from it. Text you type into a box the app leaves empty stays.
          </p>
        </div>
      </div>
    </div>,
    document.body
  );
};
