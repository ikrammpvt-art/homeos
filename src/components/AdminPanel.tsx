import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  fetchAdminClinics, fetchAdminMembers, fetchAdminAudit, searchAdminPatients,
  AdminClinicRow, AdminMemberRow, AdminAuditRow, AdminPatientRow,
} from '../services/adminService';
import { fullPrn } from '../utils/prn';

/**
 * Read-only platform admin view. It is only rendered for a user the server confirmed
 * as a platform admin, and every call here is checked again by the server.
 */
export const AdminPanel: React.FC<{ canClose: boolean }> = ({ canClose }) => {
  const { setIsAdminPanelOpen, logout, sessionEmail } = useAuth();
  const [tab, setTab] = useState<'clinics' | 'patients' | 'audit'>('clinics');
  const [clinics, setClinics] = useState<AdminClinicRow[] | null>(null);
  const [audit, setAudit] = useState<AdminAuditRow[] | null>(null);
  const [selected, setSelected] = useState<string>('');
  const [members, setMembers] = useState<AdminMemberRow[] | null>(null);
  const [error, setError] = useState('');
  const [find, setFind] = useState('');
  const [findClinic, setFindClinic] = useState('');
  const [found, setFound] = useState<AdminPatientRow[] | null>(null);
  const [finding, setFinding] = useState(false);

  // Search a moment after typing stops. Clinics are needed for the clinic picker.
  useEffect(() => {
    if (tab !== 'patients') return;
    if (!clinics) fetchAdminClinics().then(setClinics).catch(e => setError(e.message));
    const q = find.trim();
    if (q.length < 2) { setFound(null); setFinding(false); return; }
    setFinding(true);
    const t = setTimeout(() => {
      searchAdminPatients(q, findClinic)
        .then(rows => { setFound(rows); setError(''); })
        .catch(e => setError(e.message))
        .finally(() => setFinding(false));
    }, 350);
    return () => clearTimeout(t);
  }, [tab, find, findClinic]);

  useEffect(() => {
    setError('');
    if (tab === 'clinics' && !clinics) fetchAdminClinics().then(setClinics).catch(e => setError(e.message));
    if (tab === 'audit' && !audit) fetchAdminAudit().then(setAudit).catch(e => setError(e.message));
  }, [tab, clinics, audit]);

  const openClinic = (code: string) => {
    setSelected(code);
    setMembers(null);
    fetchAdminMembers(code).then(setMembers).catch(e => setError(e.message));
  };

  const tabClass = (active: boolean) =>
    `min-h-11 px-4 text-sm font-semibold border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 ${
      active ? 'border-teal-700 text-teal-800 dark:text-teal-300' : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900'
    }`;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-lg font-bold tracking-tight">Platform admin</h1>
          <p className="text-xs text-slate-500">{sessionEmail}</p>
        </div>
        <div className="flex items-center gap-2">
          {canClose && (
            <button type="button" onClick={() => setIsAdminPanelOpen(false)} className="min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700">
              Back to clinic
            </button>
          )}
          <button type="button" onClick={logout} className="min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700">
            Sign out
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5">
        <div role="tablist" className="flex border-b border-slate-200 dark:border-slate-800 mb-4">
          <button role="tab" aria-selected={tab === 'clinics'} className={tabClass(tab === 'clinics')} onClick={() => setTab('clinics')}>Clinics</button>
          <button role="tab" aria-selected={tab === 'patients'} className={tabClass(tab === 'patients')} onClick={() => setTab('patients')}>Find patient</button>
          <button role="tab" aria-selected={tab === 'audit'} className={tabClass(tab === 'audit')} onClick={() => setTab('audit')}>Recent changes</button>
        </div>

        {error && <p role="alert" className="mb-3 text-sm text-rose-700 dark:text-rose-400">{error}</p>}

        {tab === 'clinics' && (
          <>
            {!clinics && !error && <p className="text-sm text-slate-500">Loading</p>}
            {clinics && clinics.length === 0 && <p className="text-sm text-slate-600">No clinics yet.</p>}
            {clinics && clinics.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-3 py-2 font-semibold">Code</th>
                      <th className="px-3 py-2 font-semibold">Clinic</th>
                      <th className="px-3 py-2 font-semibold text-right">People</th>
                      <th className="px-3 py-2 font-semibold text-right">Patients</th>
                      <th className="px-3 py-2 font-semibold text-right">Visits</th>
                      <th className="px-3 py-2 font-semibold">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clinics.map(c => (
                      <tr key={c.code} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-1 font-mono">
                          <button type="button" onClick={() => openClinic(c.code)} className="min-h-11 text-teal-700 dark:text-teal-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded">
                            {c.code}
                          </button>
                        </td>
                        <td className="px-3 py-2">{c.name}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{c.members}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{c.patients}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{c.visits}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{new Date(c.createdAt).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {selected && (
              <section className="mt-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4" aria-live="polite">
                <h2 className="text-sm font-semibold mb-2">People in {selected}</h2>
                {!members && <p className="text-sm text-slate-500">Loading</p>}
                {members && (
                  <ul className="text-sm divide-y divide-slate-100 dark:divide-slate-800">
                    {members.map((m, i) => (
                      <li key={i} className="flex justify-between gap-3 py-2">
                        <span className="truncate">{m.email || 'Unknown'}</span>
                        <span className="text-slate-500">{m.role}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 text-xs text-slate-500">Patient records are not shown here.</p>
              </section>
            )}
          </>
        )}

        {tab === 'patients' && (
          <section>
            <div className="flex flex-wrap gap-3 mb-3">
              <div className="flex-1 min-w-[16rem]">
                <label htmlFor="admin-find" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Name, PRN, phone, or CLINIC-PRN</label>
                <input
                  id="admin-find"
                  type="search"
                  value={find}
                  onChange={e => setFind(e.target.value)}
                  placeholder="Example: PEACE-0042"
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                />
              </div>
              <div>
                <label htmlFor="admin-find-clinic" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Clinic</label>
                <select
                  id="admin-find-clinic"
                  value={findClinic}
                  onChange={e => setFindClinic(e.target.value)}
                  className="min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                >
                  <option value="">All clinics</option>
                  {(clinics || []).map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
                </select>
              </div>
            </div>
            <div aria-live="polite">
              {find.trim().length < 2 && <p className="text-sm text-slate-500">Type at least 2 characters. A number up to 6 digits is read as a PRN, 7 or more as a phone number.</p>}
              {finding && <p className="text-sm text-slate-500">Searching</p>}
              {!finding && found && found.length === 0 && <p className="text-sm text-slate-600">No patient matches that.</p>}
            </div>
            {found && found.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-3 py-2 font-semibold">Patient ID</th>
                      <th className="px-3 py-2 font-semibold">Name</th>
                      <th className="px-3 py-2 font-semibold">Phone</th>
                      <th className="px-3 py-2 font-semibold">Clinic</th>
                      <th className="px-3 py-2 font-semibold">Doctors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {found.map(p => (
                      <tr key={`${p.clinicCode}-${p.prn}`} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-2 font-mono whitespace-nowrap">{fullPrn(p.clinicCode, p.prn)}</td>
                        <td className="px-3 py-2">{p.fullName}</td>
                        <td className="px-3 py-2 tabular-nums">{p.phone}</td>
                        <td className="px-3 py-2">{p.clinicName}</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{p.doctors.join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">Only name, PRN, phone and clinic are shown. Medical records stay inside the clinic.</p>
          </section>
        )}

        {tab === 'audit' && (
          <>
            {!audit && !error && <p className="text-sm text-slate-500">Loading</p>}
            {audit && audit.length === 0 && <p className="text-sm text-slate-600">Nothing has changed yet.</p>}
            {audit && audit.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-3 py-2 font-semibold">When</th>
                      <th className="px-3 py-2 font-semibold">Clinic</th>
                      <th className="px-3 py-2 font-semibold">Table</th>
                      <th className="px-3 py-2 font-semibold">Action</th>
                      <th className="px-3 py-2 font-semibold">Fields changed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.map(l => (
                      <tr key={l.id} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-2 whitespace-nowrap">{new Date(l.createdAt).toLocaleString()}</td>
                        <td className="px-3 py-2 font-mono">{l.clinicCode}</td>
                        <td className="px-3 py-2">{l.table}</td>
                        <td className="px-3 py-2">{l.action}</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{l.changed.join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};
