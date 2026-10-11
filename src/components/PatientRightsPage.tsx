import React, { useState } from 'react';
import { submitRightsRequest } from '../services/patientRightsService';

export function PatientRightsPage() {
  const [clinicCode, setClinicCode] = useState(new URLSearchParams(location.search).get('clinic') || '');
  const [contact, setContact] = useState('');
  const [type, setType] = useState('access');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState('');
  const [error, setError] = useState('');
  return <main className="min-h-screen bg-slate-50 text-slate-900 p-4 sm:p-8">
    <div className="max-w-xl mx-auto space-y-5">
      <h1 className="text-2xl font-semibold">Request help with your patient data</h1>
      <p>Your treating clinic reviews these requests and will verify your identity before providing records or making changes. Do not include clinical details, passwords or identity-document numbers here.</p>
      {receipt ? <div role="status" className="space-y-3"><p>Your request was saved. Keep this receipt:</p><p className="break-all font-mono">{receipt}</p><p>If you need an urgent response, contact your clinic directly.</p></div> :
        <form className="space-y-4" onSubmit={async event => {
          event.preventDefault(); setBusy(true); setError('');
          try { setReceipt((await submitRightsRequest({ clinicCode, contact, type, details })).receipt); }
          catch (failure) { setError(failure instanceof Error ? failure.message : 'Request failed. Please contact your clinic.'); }
          finally { setBusy(false); }
        }}>
          <label className="block">Clinic code<input required maxLength={32} value={clinicCode} onChange={event => setClinicCode(event.target.value)} className="block w-full border rounded p-2 mt-1 bg-white" /></label>
          <label className="block">Phone or email for the clinic to contact you<input required minLength={5} maxLength={200} value={contact} onChange={event => setContact(event.target.value)} className="block w-full border rounded p-2 mt-1 bg-white" /></label>
          <label className="block">Request<select value={type} onChange={event => setType(event.target.value)} className="block w-full border rounded p-2 mt-1 bg-white">
            <option value="access">Access my records</option><option value="correction">Correct my records</option><option value="erasure">Request deletion</option><option value="withdrawal">Withdraw permission</option><option value="grievance">Raise a privacy concern</option>
          </select></label>
          <label className="block">Brief description (optional)<textarea maxLength={2000} value={details} onChange={event => setDetails(event.target.value)} className="block w-full border rounded p-2 mt-1 bg-white" /></label>
          {error && <p role="alert" className="text-red-700">{error}</p>}
          <button disabled={busy} className="bg-teal-800 text-white rounded px-4 py-3 disabled:opacity-50">{busy ? 'Saving request…' : 'Send request to clinic queue'}</button>
        </form>}
      <a href="/" className="inline-block underline">Back to clinic sign-in</a>
    </div>
  </main>;
}
