import React, { useState } from 'react';
import { closeRightsRequest, getRightsRequests, RightsRequest } from '../services/patientRightsService';

export function PrivacyRequests() {
  const [open, setOpen] = useState(false);
  const [requests, setRequests] = useState<RightsRequest[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState('');
  const [outcome, setOutcome] = useState('');
  const [identityChecked, setIdentityChecked] = useState(false);
  const load = async () => {
    setBusy(true); setError('');
    try { setRequests(await getRightsRequests()); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not load requests.'); }
    finally { setBusy(false); }
  };
  const close = async (status: string) => {
    setBusy(true); setError('');
    try { await closeRightsRequest(selected, status, outcome, identityChecked); setSelected(''); setOutcome(''); setIdentityChecked(false); await load(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not close request.'); }
    finally { setBusy(false); }
  };
  return <section className="border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-3 space-y-3">
    <button type="button" aria-expanded={open} disabled={busy} onClick={() => { setOpen(!open); if (!open) void load(); }} className="underline">{open ? 'Hide privacy requests' : 'Review privacy requests'}</button>
    {open && <div className="space-y-3">
      <p className="text-sm">Patient request link: <a className="underline" href="/patient-rights">Open request form</a>. Verify identity through your clinic before taking action. Closing a request records the outcome; it does not automatically export or erase records.</p>
      {busy && <p role="status">Updating request queue…</p>}
      {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
      {!busy && !error && !requests.length && <p>No patient privacy requests have been submitted to this clinic.</p>}
      {requests.map(request => <article key={request.id} className="border rounded p-3 space-y-2">
        <p className="break-words">{request.type} — {request.status} — {request.contact}</p>
        <p className="text-sm whitespace-pre-wrap break-words">{request.details}</p>
        <p className="text-xs">Received {new Date(request.receivedAt).toLocaleString()}</p>
        {request.outcome && <p className="text-sm whitespace-pre-wrap">{request.outcome}</p>}
        {request.status === 'pending' && <button type="button" disabled={busy} className="underline" onClick={() => { setSelected(request.id); setOutcome(''); setIdentityChecked(false); }}>Record disposition</button>}
        {selected === request.id && <div className="space-y-2">
          <label className="block text-sm">Actual action taken or reason for declining<textarea value={outcome} maxLength={2000} onChange={event => setOutcome(event.target.value)} className="block w-full border rounded p-2 bg-white dark:bg-slate-950" /></label>
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={identityChecked} onChange={event => setIdentityChecked(event.target.checked)} />I verified the requester’s identity through the clinic.</label>
          <div className="flex flex-wrap gap-3"><button disabled={busy || !identityChecked || !outcome.trim()} onClick={() => void close('completed')} className="border rounded px-3 py-2 disabled:opacity-50">Record completion</button><button disabled={busy || !identityChecked || !outcome.trim()} onClick={() => void close('declined')} className="border rounded px-3 py-2 disabled:opacity-50">Record decline</button></div>
        </div>}
      </article>)}
    </div>}
  </section>;
}
