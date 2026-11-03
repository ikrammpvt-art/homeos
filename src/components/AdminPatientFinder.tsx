import React, { useCallback, useRef, useState } from 'react';
import { fetchDirectoryDoctors, fetchDirectoryPatients, type AdminDirectoryDoctor, type AdminDirectoryPatient,
  type AdminDoctorCursor, type AdminPatientCursor, type AdminPatientMatch } from '../services/adminService';
import { useAdminDirectory } from '../hooks/useAdminDirectory';
import { useAdminOverview } from '../hooks/useAdminOverview';
import { AdminOverview } from './AdminOverview';
import { fullPrn } from '../utils/prn';

const control = 'min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 dark:focus-visible:ring-teal-400';
const doctorId = (row: AdminDirectoryDoctor) => row.userId;
const patientId = (row: AdminDirectoryPatient) => row.patientId;
const MATCH_LABEL: Record<AdminPatientMatch, string> = {
  'clinic-prn': 'Clinic and PRN match', 'hp-id': 'Patient ID match (exact)', prn: 'PRN match', phone: 'Phone match', 'record-id': 'Patient UUID match',
  name: 'Name match', 'doctor-clinic': 'In the doctor’s clinic', clinic: 'In the selected clinic', all: 'Newest first, all clinics',
};

export const AdminPatientFinder: React.FC = () => {
  const [doctor, setDoctor] = useState<AdminDirectoryDoctor | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [doctorQuery, setDoctorQuery] = useState('');
  const [clinicId, setClinicId] = useState('');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'overview' | 'patients'>('overview');
  const overview = useAdminOverview(view === 'overview');
  const pickerButton = useRef<HTMLButtonElement>(null);
  const queryInput = useRef<HTMLInputElement>(null);
  const requestDoctors = useCallback((cursor: AdminDoctorCursor | null, signal: AbortSignal) =>
    fetchDirectoryDoctors({ q: doctorQuery.trim(), cursor }, signal), [doctorQuery]);
  const doctors = useAdminDirectory(doctorQuery, pickerOpen, requestDoctors, doctorId);
  const scope = JSON.stringify([doctor?.userId || '', clinicId, query]);
  const ready = view === 'patients' && (!query.trim() || query.trim().length >= 2 || /^\d+$/.test(query.trim()));
  const requestPatients = useCallback((cursor: AdminPatientCursor | null, signal: AbortSignal) =>
    fetchDirectoryPatients({ q: query.trim(), doctorId: doctor?.userId, clinicId: clinicId || undefined, cursor }, signal), [query, doctor?.userId, clinicId]);
  const patients = useAdminDirectory(scope, ready, requestPatients, patientId);

  function chooseDoctor(value: AdminDirectoryDoctor | null, focus = true) {
    setDoctor(value);
    setClinicId('');
    setPickerOpen(false);
    setView('patients');
    if (focus) pickerButton.current?.focus();
  }
  const clinicOptions = doctor ? doctor.clinics : (overview.data?.clinics ?? []);
  const segment = (active: boolean) => `min-h-11 px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 dark:focus-visible:ring-teal-400 ${active ? 'bg-teal-700 text-white' : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'}`;

  return <section aria-label="Patient directory" className="space-y-4">
    <div role="group" aria-label="View" className="inline-flex rounded-lg border border-slate-300 dark:border-slate-600 overflow-hidden divide-x divide-slate-300 dark:divide-slate-600">
      <button type="button" aria-pressed={view === 'overview'} className={segment(view === 'overview')} onClick={() => setView('overview')}>Overview</button>
      <button type="button" aria-pressed={view === 'patients'} className={segment(view === 'patients')} onClick={() => setView('patients')}>Patients</button>
    </div>
    {view === 'overview' && <AdminOverview data={overview.data} error={overview.error} pending={overview.pending} updatedAt={overview.updatedAt} onRefresh={overview.refresh}
      onPickClinic={c => { setDoctor(null); setClinicId(c.id); setQuery(''); setView('patients'); }}
      onPickDoctor={d => chooseDoctor({ userId: d.userId, name: d.name, email: d.email, clinics: d.clinics }, false)} />}
    {view === 'patients' && <>
    <div className="grid grid-cols-1 min-[640px]:grid-cols-2 min-[1100px]:grid-cols-[1fr_1fr_1.4fr] gap-3 items-start">
      <div className="min-w-0">
        <span id="admin-doctor-label" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Doctor</span>
        <button ref={pickerButton} type="button" aria-labelledby="admin-doctor-label admin-doctor-value" aria-expanded={pickerOpen} aria-controls="admin-doctor-picker"
          onClick={() => setPickerOpen(open => !open)} className={`${control} w-full text-left break-words`}>
          <span id="admin-doctor-value">{doctor ? doctor.name : 'All doctors'}</span>
        </button>
        {doctor && <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 break-all">{doctor.email}</p>}
      </div>
      <div className="min-w-0">
        <label htmlFor="admin-find-clinic" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Clinic</label>
        <select id="admin-find-clinic" value={clinicId} onChange={e => setClinicId(e.target.value)}
          className={`${control} w-full`}>
          <option value="">{doctor ? 'All of this doctor’s clinics' : 'All clinics'}</option>
          {clinicOptions.map(c => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
        </select>
      </div>
      <div className="min-w-0 min-[640px]:col-span-2 min-[1100px]:col-span-1">
        <label htmlFor="admin-find" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Patient name, phone, PRN, CLINIC-PRN or Patient ID</label>
        <div className="flex gap-2">
          <input ref={queryInput} id="admin-find" type="search" maxLength={60} value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Search patients" className={`${control} w-full min-w-0 placeholder:text-slate-500 dark:placeholder:text-slate-400`} />
          <button type="button" className={control} onClick={() => { setQuery(''); queryInput.current?.focus(); }}>Clear</button>
        </div>
      </div>
    </div>

    {pickerOpen && <div id="admin-doctor-picker" role="region" aria-label="Choose a doctor" className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3 bg-white dark:bg-slate-900"
      onKeyDown={event => { if (event.key === 'Escape') { setPickerOpen(false); pickerButton.current?.focus(); } }}>
      <div className="flex flex-wrap gap-2 items-end">
        <div className="flex-1 min-w-0 basis-48">
          <label htmlFor="admin-doctor-search" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Doctor name, email or clinic</label>
          <input autoFocus id="admin-doctor-search" type="search" maxLength={60} value={doctorQuery} onChange={e => setDoctorQuery(e.target.value)} className={`${control} w-full`} />
        </div>
        <button type="button" className={control} onClick={() => chooseDoctor(null)}>All doctors</button>
        <button type="button" className={control} onClick={() => { setPickerOpen(false); pickerButton.current?.focus(); }}>Close picker</button>
      </div>
      <div aria-live="polite" className="text-sm text-slate-600 dark:text-slate-300">
        {doctors.pending && <p>Loading doctors…</p>}
        {doctors.error && <p role="alert">{doctors.error}</p>}
        {!doctors.pending && !doctors.error && doctors.rows.length === 0 && <p>No doctors match. Try another name, email or clinic.</p>}
      </div>
      <ul className="divide-y divide-slate-200 dark:divide-slate-700">
        {doctors.rows.map(row => <li key={row.userId}>
          <button type="button" aria-pressed={doctor?.userId === row.userId} className="w-full min-h-11 py-3 px-2 text-left rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 dark:focus-visible:ring-teal-400"
            onClick={() => chooseDoctor(row)}>
            <span className="block font-semibold text-sm break-words">{row.name}</span>
            <span className="block text-xs text-slate-600 dark:text-slate-300 break-all">{row.email}</span>
            <span className="block text-xs text-slate-600 dark:text-slate-300 break-words">{row.clinics.map(c => `${c.code} · ${c.name}`).join('; ')}</span>
          </button>
        </li>)}
      </ul>
      {doctors.hasMore && <button type="button" disabled={doctors.pending} className={control} onClick={doctors.loadMore}>Load more doctors</button>}
      {doctors.error && <button type="button" className={control} onClick={doctors.refresh}>Retry doctors</button>}
    </div>}

    <p className="text-xs text-slate-600 dark:text-slate-300">With no doctor, clinic or search, this lists every clinic’s patients, newest first. Doctors sharing a clinic have the same patient list.</p>
    <div aria-live="polite" className="text-sm text-slate-600 dark:text-slate-300">
      {!ready && <p>Enter at least 2 characters for a name, or a numeric PRN.</p>}
      {patients.pending && <p>{patients.rows.length ? 'Loading more patients…' : 'Loading patients…'}</p>}
      {patients.error && <p role="alert">{patients.error}</p>}
      {ready && !patients.pending && !patients.error && patients.rows.length === 0 && <p>No patients match this selection. Clear the search or choose another doctor or clinic.</p>}
    </div>
    {patients.rows.length > 0 && <>
      <p className="text-xs text-slate-600 dark:text-slate-300">{patients.rows.length} patients shown{patients.hasMore ? ' · More available' : ''}</p>
      <ul aria-label="Matching patients" className="divide-y divide-slate-200 dark:divide-slate-700 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4">
        {patients.rows.map(row => <li key={row.patientId} className="grid grid-cols-1 min-[640px]:grid-cols-[1.4fr_1fr] min-[1100px]:grid-cols-[1.3fr_1fr_1fr] gap-2 py-4 text-sm">
          <div className="min-w-0">
            <p className="font-semibold break-words">{row.fullName || 'Name not recorded'}</p>
            <p className="font-mono text-teal-800 dark:text-teal-300 break-all">{fullPrn(row.clinicCode, row.prn)}</p>
            {row.hpId && <p className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-200 break-all select-all">{row.hpId}</p>}
            <p className="text-xs text-slate-600 dark:text-slate-300">{MATCH_LABEL[row.matchKind]}</p>
          </div>
          <div className="min-w-0"><p className="break-words">{row.clinicName}</p><p className="text-slate-600 dark:text-slate-300 break-words">{row.phone || 'Phone not recorded'}</p></div>
          <div className="min-w-0 min-[640px]:col-span-2 min-[1100px]:col-span-1"><p className="text-xs text-slate-600 dark:text-slate-300">Clinic doctors</p><p className="break-words">{row.doctors.map(d => d.name).join(', ') || 'No doctor linked'}</p></div>
        </li>)}
      </ul>
    </>}
    <div className="flex flex-wrap gap-2">
      {patients.hasMore && <button type="button" disabled={patients.pending} onClick={patients.loadMore} className={control}>Load more patients</button>}
      {ready && <button type="button" disabled={patients.pending} onClick={patients.refresh} className={control}>{patients.error ? 'Retry patients' : 'Refresh patients'}</button>}
    </div>
    <p className="text-xs text-slate-600 dark:text-slate-300">Directory information only. Each clinic’s PRN is separate; matching names or phone numbers do not join records.</p>
    </>}
  </section>;
};
