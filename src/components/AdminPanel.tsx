import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  fetchAdminClinics, fetchAdminMembers, fetchAdminAudit,
  AdminClinicRow, AdminMemberRow, AdminAuditRow,
} from '../services/adminService';

/**
 * Read-only platform admin view. It is only rendered for a user the server confirmed
 * as a platform admin, and every call here is checked again by the server.
 */
export const AdminPanel: React.FC<{ canClose: boolean }> = ({ canClose }) => {
  const { setIsAdminPanelOpen, logout, sessionEmail } = useAuth();
  const [tab, setTab] = useState<'clinics' | 'audit'>('clinics');
  const [clinics, setClinics] = useState<AdminClinicRow[] | null>(null);
  const [audit, setAudit] = useState<AdminAuditRow[] | null>(null);
  const [selected, setSelected] = useState<string>('');
  const [members, setMembers] = useState<AdminMemberRow[] | null>(null);
  const [error, setError] = useState('');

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
