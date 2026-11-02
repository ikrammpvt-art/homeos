import React, { useMemo, useState } from 'react';
import type { AdminOverview as OverviewData, AdminOverviewClinic } from '../services/adminService';
import { doctorsFromClinics, filterClinics, filterDoctors, lastVisitText, plural, type OverviewDoctor } from '../utils/adminOverview';

const control = 'min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 dark:focus-visible:ring-teal-400';
const card = 'rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900';
const link = 'min-h-11 px-3 rounded-lg text-sm font-semibold text-teal-800 dark:text-teal-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 dark:focus-visible:ring-teal-400';
const number = (n: number) => n.toLocaleString('en-IN');

const Stat: React.FC<{ label: string; value: number }> = ({ label, value }) => (
  <div className={`${card} p-4`}>
    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{label}</p>
    <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{number(value)}</p>
  </div>
);

/** Every clinic and doctor with counts, from one small request. Clicking a row opens that patient list. */
export const AdminOverview: React.FC<{
  data: OverviewData | null;
  error: string;
  pending: boolean;
  updatedAt: number | null;
  onRefresh: () => void;
  onPickClinic: (clinic: AdminOverviewClinic) => void;
  onPickDoctor: (doctor: OverviewDoctor) => void;
}> = ({ data, error, pending, updatedAt, onRefresh, onPickClinic, onPickDoctor }) => {
  const [filter, setFilter] = useState('');
  const doctors = useMemo(() => (data ? doctorsFromClinics(data.clinics) : []), [data]);
  const shownClinics = useMemo(() => (data ? filterClinics(data.clinics, filter) : []), [data, filter]);
  const shownDoctors = useMemo(() => filterDoctors(doctors, filter), [doctors, filter]);
  const now = Date.now();

  return <div className="space-y-4">
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex-1 min-w-0 basis-56">
        <label htmlFor="admin-overview-filter" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Filter doctors and clinics</label>
        <input id="admin-overview-filter" type="search" maxLength={60} value={filter} onChange={e => setFilter(e.target.value)}
          placeholder="Name, email, clinic code or clinic name" className={`${control} w-full placeholder:text-slate-500 dark:placeholder:text-slate-400`} />
      </div>
      <button type="button" className={control} disabled={pending} onClick={onRefresh}>{pending ? 'Refreshing…' : 'Refresh'}</button>
    </div>
    <p className="text-xs text-slate-600 dark:text-slate-300" aria-live="polite">
      {updatedAt ? `Updated ${new Date(updatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}. Refreshes by itself every 30 seconds while this page is open.` : 'Loading…'}
    </p>
    {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error.replace(/[.\s]*$/, '.')}{data ? ' Showing the last numbers received.' : ''}</p>}

    {data && <>
      <div className="grid grid-cols-2 min-[900px]:grid-cols-4 gap-3">
        <Stat label="Clinics" value={data.totals.clinics} />
        <Stat label="Doctors" value={data.totals.doctors} />
        <Stat label="Patients" value={data.totals.patients} />
        <Stat label="Visits" value={data.totals.visits} />
      </div>
      {data.truncated && <p className="text-xs text-slate-600 dark:text-slate-300">Showing the 300 clinics with the most patients. Use Patients to search the rest.</p>}

      <div className="grid grid-cols-1 min-[1100px]:grid-cols-2 gap-4 items-start">
        <section aria-labelledby="overview-clinics" className="min-w-0">
          <h3 id="overview-clinics" className="text-sm font-bold text-slate-900 dark:text-white mb-2">Clinics ({shownClinics.length})</h3>
          {shownClinics.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-300">No clinic matches “{filter.trim()}”.</p>}
          <ul className="space-y-2">
            {shownClinics.map(c => <li key={c.id} className={`${card} p-4`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm break-words"><span className="font-mono text-teal-800 dark:text-teal-300">{c.code}</span> · {c.name}</p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    {plural(c.patients, 'patient')} · {plural(c.visits, 'visit')} · {lastVisitText(c.lastVisitAt, now)}{c.desk ? ` · ${c.desk} front desk` : ''}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 break-words">
                    {c.doctors.length ? c.doctors.map(d => d.name).join(', ') : 'No doctor linked'}
                  </p>
                </div>
                <button type="button" className={link} onClick={() => onPickClinic(c)} aria-label={`View patients of ${c.code}`}>View patients</button>
              </div>
            </li>)}
          </ul>
        </section>

        <section aria-labelledby="overview-doctors" className="min-w-0">
          <h3 id="overview-doctors" className="text-sm font-bold text-slate-900 dark:text-white mb-2">Doctors ({shownDoctors.length})</h3>
          {shownDoctors.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-300">No doctor matches “{filter.trim()}”.</p>}
          <ul className="space-y-2">
            {shownDoctors.map(d => <li key={d.userId} className={`${card} p-4`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm break-words">{d.name}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 break-all">{d.email}</p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    {plural(d.patients, 'patient')} · {plural(d.visits, 'visit')} · {lastVisitText(d.lastVisitAt, now)}
                  </p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 break-words">{d.clinics.map(c => `${c.code} · ${c.name}`).join('; ')}</p>
                </div>
                <button type="button" className={link} onClick={() => onPickDoctor(d)} aria-label={`View patients of ${d.name}`}>View patients</button>
              </div>
            </li>)}
          </ul>
        </section>
      </div>
      <p className="text-xs text-slate-600 dark:text-slate-300">Counts only. No medical records are shown here. Doctors who share a clinic share its patient list.</p>
    </>}
  </div>;
};
