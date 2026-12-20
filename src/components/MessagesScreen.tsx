import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, CircleAlert, FileText, Search } from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import { usePracticeProfile } from '../context/PracticeProfileContext';
import { useAuth } from '../context/AuthContext';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { formatFullName } from '../utils/names';
import type { Patient } from '../types';
import {
  buildNewPatientCandidates,
  buildOverdueCandidates,
  clinicTodayISO,
  filterCandidatesBySearch,
  filterCandidatesByStatus,
  formatMessageDate,
  newPatientDateRange,
  parsePatientDate,
  reminderKey,
  type MessageCandidate,
  type MessageKind,
  type MessageReminderRow,
  type MessageTemplate,
  type NewPatientDatePreset,
  type ReminderStatusFilter,
  type ReminderTarget,
} from '../utils/messages';
import {
  MESSAGES_UPDATE_MISSING_MESSAGE,
  loadMessageReminders,
  loadMessageTemplates,
  recordReminderAction,
} from '../services/messageService';
import { MessageList } from './messages/MessageList';
import { MessageComposer } from './messages/MessageComposer';
import { SavedTemplatesModal } from './messages/SavedTemplatesModal';
import { AddMobileDialog } from './messages/AddMobileDialog';

const fieldClass =
  'w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700';

const quietButton =
  'inline-flex min-h-11 items-center justify-center gap-2 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer';

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === 'string' && error.trim()) return error;
  return fallback;
}

function toTarget(candidate: MessageCandidate): ReminderTarget {
  return {
    kind: candidate.kind,
    patientId: candidate.patientId,
    sourceVisitId: candidate.sourceVisitId,
    anchorDate: candidate.anchorDate,
  };
}

function upsertReminder(rows: MessageReminderRow[], row: MessageReminderRow): MessageReminderRow[] {
  const key = reminderKey(row);
  const index = rows.findIndex(existing => existing.id === row.id || reminderKey(existing) === key);
  if (index === -1) return [...rows, row];
  const copy = rows.slice();
  copy[index] = row;
  return copy;
}

/** New patient thank-you messages and overdue follow-up reminders, sent through WhatsApp links. */
export const MessagesScreen: React.FC = () => {
  const { patients, visits, isServerLoaded, updatePatient } = useClinic();
  const { clinic: practiceClinic } = usePracticeProfile();
  const { user } = useAuth();

  const clinicId = user?.clinicId || '';
  const clinicName = (practiceClinic.name || user?.clinicName || '').trim();
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [reminders, setReminders] = useState<MessageReminderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [todayISO, setTodayISO] = useState(() => clinicTodayISO());

  const [tab, setTab] = useState<MessageKind>('new_patient');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ReminderStatusFilter>('all');
  const [datePreset, setDatePreset] = useState<NewPatientDatePreset>('today');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [templateByKind, setTemplateByKind] = useState<Partial<Record<MessageKind, string>>>({});
  const [notice, setNotice] = useState('');

  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [templatesInitialKind, setTemplatesInitialKind] = useState<MessageKind>('new_patient');
  const [addMobilePatient, setAddMobilePatient] = useState<Patient | null>(null);

  const clinicIdRef = useRef(clinicId);
  clinicIdRef.current = clinicId;
  const loadSeqRef = useRef(0);
  const pendingAutoSelectRef = useRef(false);
  const newTabRef = useRef<HTMLButtonElement>(null);
  const overdueTabRef = useRef<HTMLButtonElement>(null);

  const refreshToday = useCallback(() => {
    const next = clinicTodayISO();
    setTodayISO(previous => (previous === next ? previous : next));
  }, []);

  const loadData = useCallback(
    async (showLoading: boolean) => {
      const seq = ++loadSeqRef.current;
      if (!clinicId) {
        setTemplates([]);
        setReminders([]);
        setLoading(false);
        setLoadedOnce(false);
        setLoadError('Sign in with a clinic to load messages.');
        return;
      }
      if (showLoading) {
        setLoading(true);
        setLoadError('');
      }
      try {
        const [nextTemplates, nextReminders] = await Promise.all([
          loadMessageTemplates(clinicId),
          loadMessageReminders(clinicId),
        ]);
        if (seq !== loadSeqRef.current || clinicIdRef.current !== clinicId) return;
        setTemplates(nextTemplates);
        setReminders(nextReminders);
        setLoadError('');
        setLoadedOnce(true);
      } catch (error) {
        if (seq !== loadSeqRef.current || clinicIdRef.current !== clinicId) return;
        setLoadError(errorMessage(error, 'Could not load messages. Check your connection and try again.'));
      } finally {
        if (seq === loadSeqRef.current && clinicIdRef.current === clinicId) setLoading(false);
      }
    },
    [clinicId],
  );

  // Reset the screen when the clinic changes and load its templates and reminders.
  useEffect(() => {
    setTemplates([]);
    setReminders([]);
    setLoadedOnce(false);
    setLoadError('');
    setLoading(true);
    setTab('new_patient');
    setSearch('');
    setStatusFilter('all');
    setDatePreset('today');
    setCustomFrom('');
    setCustomTo('');
    setSelectedKey(null);
    setMobileDetailOpen(false);
    setTemplateByKind({});
    setNotice('');
    pendingAutoSelectRef.current = false;
    void loadData(true);
  }, [loadData]);

  useEffect(() => {
    const interval = window.setInterval(refreshToday, 60_000);
    return () => window.clearInterval(interval);
  }, [refreshToday]);

  useEffect(() => {
    const refresh = () => {
      refreshToday();
      if (clinicId) void loadData(false);
    };
    const onFocus = () => refresh();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [clinicId, loadData, refreshToday]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(''), 8000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const dateRange = useMemo(
    () => newPatientDateRange(datePreset, todayISO, customFrom, customTo),
    [datePreset, todayISO, customFrom, customTo],
  );

  const newCandidatesAll = useMemo(
    () => buildNewPatientCandidates(patients, visits, reminders, dateRange.from, dateRange.to),
    [patients, visits, reminders, dateRange.from, dateRange.to],
  );

  const overdueCandidatesAll = useMemo(
    () => buildOverdueCandidates(patients, visits, reminders, todayISO),
    [patients, visits, reminders, todayISO],
  );

  const activeCandidatesAll = tab === 'new_patient' ? newCandidatesAll : overdueCandidatesAll;

  const searchFiltered = useMemo(
    () => filterCandidatesBySearch(activeCandidatesAll, patients, search),
    [activeCandidatesAll, patients, search],
  );

  const visibleCandidates = useMemo(
    () => filterCandidatesByStatus(searchFiltered, reminders, statusFilter),
    [searchFiltered, reminders, statusFilter],
  );

  const reminderByKey = useMemo(() => {
    const map = new Map<string, MessageReminderRow>();
    for (const row of reminders) map.set(reminderKey(row), row);
    return map;
  }, [reminders]);

  const templatesForTab = useMemo(
    () => templates.filter(template => template.kind === tab),
    [templates, tab],
  );
  const rememberedTemplateId = templateByKind[tab];
  const selectedTemplateId = rememberedTemplateId && templatesForTab.some(template => template.id === rememberedTemplateId)
    ? rememberedTemplateId
    : templatesForTab[0]?.id ?? null;

  const selectedCandidate = useMemo(
    () => (selectedKey ? visibleCandidates.find(candidate => reminderKey(candidate) === selectedKey) ?? null : null),
    [visibleCandidates, selectedKey],
  );

  // Desktop always has a patient selected when the list has one. Phones wait for a row tap.
  useEffect(() => {
    if (visibleCandidates.length === 0) {
      pendingAutoSelectRef.current = false;
      if (selectedKey !== null) setSelectedKey(null);
      if (mobileDetailOpen) setMobileDetailOpen(false);
      return;
    }
    const stillVisible = selectedKey !== null && visibleCandidates.some(candidate => reminderKey(candidate) === selectedKey);
    if (stillVisible) return;
    const selectNext = isDesktop || pendingAutoSelectRef.current;
    pendingAutoSelectRef.current = false;
    if (selectNext) {
      setSelectedKey(reminderKey(visibleCandidates[0]));
    } else if (selectedKey !== null) {
      setSelectedKey(null);
      if (mobileDetailOpen) setMobileDetailOpen(false);
    }
  }, [visibleCandidates, selectedKey, isDesktop, mobileDetailOpen]);

  const switchTab = (next: MessageKind) => {
    if (next === tab) return;
    setTab(next);
    setSelectedKey(null);
    setMobileDetailOpen(false);
    pendingAutoSelectRef.current = false;
    setNotice('');
  };

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next: MessageKind = tab === 'new_patient' ? 'overdue_followup' : 'new_patient';
    switchTab(next);
    (next === 'new_patient' ? newTabRef : overdueTabRef).current?.focus();
  };

  const handleSelectCandidate = (candidate: MessageCandidate) => {
    setSelectedKey(reminderKey(candidate));
    if (!isDesktop) setMobileDetailOpen(true);
  };

  const handleSelectTemplate = (templateId: string) => {
    setTemplateByKind(previous => ({ ...previous, [tab]: templateId }));
  };

  const handleRecordOpened = useCallback(
    async (candidate: MessageCandidate) => {
      const activeClinicId = clinicId;
      if (!activeClinicId) throw new Error('Sign in again before saving this action.');
      const row = await recordReminderAction(activeClinicId, toTarget(candidate), 'opened');
      if (clinicIdRef.current !== activeClinicId) return;
      setReminders(previous => upsertReminder(previous, row));
    },
    [clinicId],
  );

  const handleAction = useCallback(
    async (candidate: MessageCandidate, action: 'contacted' | 'skipped') => {
      const activeClinicId = clinicId;
      if (!activeClinicId) throw new Error('Sign in again before saving this action.');
      const row = await recordReminderAction(activeClinicId, toTarget(candidate), action);
      if (clinicIdRef.current !== activeClinicId) return;
      setReminders(previous => upsertReminder(previous, row));
      const name = formatFullName(candidate.patient, { withTitle: false }) || 'Patient';
      setNotice(
        action === 'contacted'
          ? `${name} marked as contacted.`
          : `${name} skipped for this due date.`,
      );
      pendingAutoSelectRef.current = true;
      setSelectedKey(null);
      setMobileDetailOpen(false);
    },
    [clinicId],
  );

  const openTemplates = (initialKind?: MessageKind) => {
    setTemplatesInitialKind(initialKind ?? tab);
    setTemplatesOpen(true);
  };

  const handleTemplatesChanged = useCallback(async () => {
    if (!clinicId) return;
    try {
      const nextTemplates = await loadMessageTemplates(clinicId);
      if (clinicIdRef.current !== clinicId) return;
      setTemplates(nextTemplates);
      setLoadError('');
      setLoadedOnce(true);
    } catch (error) {
      if (clinicIdRef.current !== clinicId) return;
      setLoadError(errorMessage(error, 'Could not refresh the saved templates.'));
    }
  }, [clinicId]);

  const closeTemplates = () => {
    setTemplatesOpen(false);
    void handleTemplatesChanged();
  };

  const handleSaveMobile = useCallback(
    async (tenDigit: string) => {
      const target = addMobilePatient;
      if (!target) return;
      updatePatient(target.id, { phone: tenDigit });
      setAddMobilePatient(null);
      setNotice(`Mobile number saved for ${formatFullName(target, { withTitle: false }) || 'patient'}.`);
    },
    [addMobilePatient, updatePatient],
  );

  const missingUpdate =
    loadError === MESSAGES_UPDATE_MISSING_MESSAGE || /database update is not installed/i.test(loadError);
  const showInitialLoading = (Boolean(clinicId) && !isServerLoaded) || (loading && !loadedOnce && !loadError);
  const showBlockingError = !showInitialLoading && Boolean(loadError) && !loadedOnce;
  const showErrorBanner = Boolean(loadError) && loadedOnce;
  const templatesUnavailable = !clinicId || showInitialLoading || showBlockingError;

  const customFromParsed = datePreset === 'custom' ? parsePatientDate(customFrom) : null;
  const customToParsed = datePreset === 'custom' ? parsePatientDate(customTo) : null;
  const customRangeNote = datePreset === 'custom'
    ? customFromParsed && customToParsed && customFromParsed > customToParsed
      ? 'From is after To. The range is swapped automatically.'
      : customFromParsed || customToParsed
        ? `Using ${formatMessageDate(dateRange.from)}${dateRange.from === dateRange.to ? '' : ` to ${formatMessageDate(dateRange.to)}`}.`
        : 'Both dates are empty, so today is used.'
    : '';

  const emptyTitle = activeCandidatesAll.length === 0
    ? tab === 'new_patient'
      ? 'No new patients in this date range'
      : 'No overdue follow-ups'
    : 'No reminders match these filters';
  const emptyDescription = activeCandidatesAll.length === 0
    ? tab === 'new_patient'
      ? 'Try another date preset, or register a new patient first.'
      : 'All caught up for now. New overdue patients appear as their follow-up date passes.'
    : 'Try a different search or last action filter.';

  const tabClass = (active: boolean) =>
    `inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm whitespace-nowrap transition-colors cursor-pointer ${
      active
        ? 'bg-white font-medium text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
    }`;

  return (
    <div className="app-page space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">Messages</h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Send WhatsApp thank-you messages and follow-up reminders.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openTemplates()}
          disabled={templatesUnavailable}
          className={quietButton}
        >
          <FileText className="w-4 h-4" aria-hidden="true" />
          Edit saved templates
        </button>
      </header>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={notice
          ? 'rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200'
          : 'sr-only'}
      >
        {notice}
      </div>

      {showInitialLoading ? (
        <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900" role="status">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-teal-700 border-t-transparent dark:border-teal-400" aria-hidden="true" />
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {clinicId && !isServerLoaded ? 'Loading patients and visits...' : 'Loading saved templates and reminders...'}
          </p>
        </div>
      ) : showBlockingError ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6" role="alert">
          <div className="flex items-start gap-3">
            <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                {missingUpdate ? 'Messages need a database update' : 'Messages could not load'}
              </h2>
              <p className="break-words text-sm text-slate-600 dark:text-slate-300">{loadError}</p>
              {missingUpdate && (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Saved templates and reminder history will appear here once the update is installed.
                </p>
              )}
            </div>
          </div>
          <button type="button" onClick={() => void loadData(true)} className={quietButton}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {showErrorBanner && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-100" role="alert">
              <span className="min-w-0 break-words">{loadError}</span>
              <button type="button" onClick={() => void loadData(false)} className={quietButton}>
                Try again
              </button>
            </div>
          )}

          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 sm:p-4">
            <div
              role="tablist"
              aria-label="Message lists"
              className="inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-slate-900/5 p-1 dark:bg-white/5"
            >
              <button
                ref={newTabRef}
                type="button"
                role="tab"
                id="messages-tab-new"
                data-tile
                aria-selected={tab === 'new_patient'}
                aria-controls="messages-panel"
                tabIndex={tab === 'new_patient' ? 0 : -1}
                onClick={() => switchTab('new_patient')}
                onKeyDown={onTabKeyDown}
                className={tabClass(tab === 'new_patient')}
              >
                New patients
                <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold ${
                  tab === 'new_patient'
                    ? 'bg-slate-900/10 text-slate-900 dark:bg-white/10 dark:text-slate-100'
                    : 'bg-slate-900/5 text-slate-600 dark:bg-white/5 dark:text-slate-300'
                }`}>
                  {newCandidatesAll.length}
                </span>
              </button>
              <button
                ref={overdueTabRef}
                type="button"
                role="tab"
                id="messages-tab-overdue"
                data-tile
                aria-selected={tab === 'overdue_followup'}
                aria-controls="messages-panel"
                tabIndex={tab === 'overdue_followup' ? 0 : -1}
                onClick={() => switchTab('overdue_followup')}
                onKeyDown={onTabKeyDown}
                className={tabClass(tab === 'overdue_followup')}
              >
                Overdue follow-ups
                <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold ${
                  tab === 'overdue_followup'
                    ? 'bg-slate-900/10 text-slate-900 dark:bg-white/10 dark:text-slate-100'
                    : 'bg-slate-900/5 text-slate-600 dark:bg-white/5 dark:text-slate-300'
                }`}>
                  {overdueCandidatesAll.length}
                </span>
              </button>
            </div>

            {tab === 'overdue_followup' && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-100">
                Patients appear here 2 days after their follow-up date if no return visit is recorded.
              </p>
            )}

            <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="messages-search" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Search
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input
                    id="messages-search"
                    type="search"
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                    placeholder="Name, PRN or mobile"
                    autoComplete="off"
                    className={`${fieldClass} pl-9`}
                  />
                </div>
              </div>

              <div className="w-full shrink-0 sm:w-44">
                <label htmlFor="messages-status" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Last action
                </label>
                <select
                  id="messages-status"
                  value={statusFilter}
                  onChange={event => setStatusFilter(event.target.value as ReminderStatusFilter)}
                  className={fieldClass}
                >
                  <option value="all">All reminders</option>
                  <option value="ready">Ready</option>
                  <option value="opened">Opened</option>
                </select>
              </div>

              {tab === 'new_patient' ? (
                <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
                  <div className="w-full sm:w-44">
                    <label htmlFor="messages-date-preset" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Registration date
                    </label>
                    <select
                      id="messages-date-preset"
                      value={datePreset}
                      onChange={event => setDatePreset(event.target.value as NewPatientDatePreset)}
                      className={fieldClass}
                    >
                      <option value="today">Today</option>
                      <option value="yesterday">Yesterday</option>
                      <option value="last7">Last 7 days</option>
                      <option value="custom">Custom</option>
                    </select>
                  </div>
                  {datePreset === 'custom' && (
                    <div className="grid min-w-0 grid-cols-2 gap-2">
                      <div className="min-w-0">
                        <label htmlFor="messages-date-from" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          From
                        </label>
                        <input
                          id="messages-date-from"
                          type="date"
                          value={customFrom}
                          onChange={event => setCustomFrom(event.target.value)}
                          className={`${fieldClass} min-w-0`}
                        />
                      </div>
                      <div className="min-w-0">
                        <label htmlFor="messages-date-to" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          To
                        </label>
                        <input
                          id="messages-date-to"
                          type="date"
                          value={customTo}
                          onChange={event => setCustomTo(event.target.value)}
                          className={`${fieldClass} min-w-0`}
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="w-full shrink-0 sm:w-auto">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    As of
                  </span>
                  <div className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-200">
                    <CalendarDays className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                    Today · {formatMessageDate(todayISO)}
                  </div>
                </div>
              )}
            </div>

            {tab === 'new_patient' && datePreset === 'custom' && customRangeNote && (
              <p className="text-xs text-slate-500 dark:text-slate-400">{customRangeNote}</p>
            )}
          </section>

          <div
            id="messages-panel"
            role="tabpanel"
            aria-labelledby={tab === 'new_patient' ? 'messages-tab-new' : 'messages-tab-overdue'}
            className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]"
          >
            <section
              aria-label="Patients to message"
              className={`${mobileDetailOpen && selectedCandidate ? 'hidden lg:block' : ''} min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {tab === 'new_patient' ? 'New patients' : 'Overdue follow-ups'}
                </h2>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {visibleCandidates.length} shown
                </span>
              </div>
              <MessageList
                candidates={visibleCandidates}
                selectedKey={selectedKey}
                reminderByKey={reminderByKey}
                todayISO={todayISO}
                tab={tab}
                emptyTitle={emptyTitle}
                emptyDescription={emptyDescription}
                onSelect={handleSelectCandidate}
              />
            </section>

            <section
              id="messages-detail"
              aria-label="Message composer"
              className={`${mobileDetailOpen && selectedCandidate ? 'block' : 'hidden lg:block'} min-w-0`}
            >
              {selectedCandidate ? (
                <MessageComposer
                  key={reminderKey(selectedCandidate)}
                  candidate={selectedCandidate}
                  templates={templates}
                  selectedTemplateId={selectedTemplateId}
                  onSelectTemplate={handleSelectTemplate}
                  clinicName={clinicName}
                  todayISO={todayISO}
                  onBack={() => setMobileDetailOpen(false)}
                  onEditTemplates={() => openTemplates(selectedCandidate.kind)}
                  onAddMobile={() => setAddMobilePatient(selectedCandidate.patient)}
                  onRecordOpened={handleRecordOpened}
                  onAction={handleAction}
                />
              ) : (
                <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">Select a patient from the list</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Choose a patient to write and send a WhatsApp message.
                  </p>
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {templatesOpen && (
        <SavedTemplatesModal
          clinicId={clinicId}
          templates={templates}
          initialKind={templatesInitialKind}
          candidate={selectedCandidate}
          clinicName={clinicName}
          onClose={closeTemplates}
          onChanged={handleTemplatesChanged}
        />
      )}

      {addMobilePatient && (
        <AddMobileDialog
          patient={addMobilePatient}
          onSave={handleSaveMobile}
          onClose={() => setAddMobilePatient(null)}
        />
      )}
    </div>
  );
};
