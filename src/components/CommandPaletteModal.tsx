import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useClinic } from '../context/ClinicContext';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { Search, Stethoscope, Users, ClipboardList, Layers, FileSpreadsheet, Database, Moon, Sun, UserPlus, FileText, X, MessageSquare } from 'lucide-react';
import { formatAgeShort } from '../utils/age';
import { formatFullName } from '../utils/names';
import { buildSearchIndex, normalize, searchIndex, wordMatchesQuery } from '../utils/fuzzySearch';
import { findPatients, visitSearchIndex } from '../utils/patientSearch';
import { earlierVisits } from '../utils/visitHistory';
import { visitDay } from '../utils/opdQueue';
import type { Patient } from '../types';

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type Group = 'Recent patients' | 'Patients' | 'Found in visits' | 'Go to';

interface PaletteItem {
  id: string;
  group: Group;
  title: string;
  subtitle?: string;
  /** Why it matched, when it was not the title ("phone", "PRN"). */
  reason?: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

interface Command {
  id: string;
  title: string;
  keywords: string;
  icon: PaletteItem['icon'];
  run: () => void;
  doctorOnly?: boolean;
}

const REASON: Record<string, string> = { phone: 'phone', city: 'city', occupation: 'occupation', email: 'email' };
const VISIT_REASON: Record<string, string> = {
  complaint: 'complaint', associated: 'complaint', synthesis: 'case synthesis', remedy: 'remedy', rubric: 'rubric', notes: 'notes',
};

/** A short piece of text around the first word that matched, for the visit rows. */
function snippet(text: string, query: string): string {
  const parts = String(text || '').replace(/\s+/g, ' ').trim().split(' ');
  const at = parts.findIndex(w => wordMatchesQuery(w, query));
  if (at < 0) return '';
  const from = Math.max(0, at - 4);
  const piece = parts.slice(from, at + 8).join(' ');
  return `${from > 0 ? '…' : ''}${piece}${at + 8 < parts.length ? '…' : ''}`;
}

/** The title with the matching words in bold and underlined. */
const Highlighted: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  if (!query.trim()) return <>{text}</>;
  return (
    <>
      {text.split(/(\s+)/).map((part, i) =>
        part.trim() && wordMatchesQuery(part, query)
          ? <mark key={i} className="bg-transparent text-inherit font-semibold underline decoration-[#debea0] decoration-2 underline-offset-2">{part}</mark>
          : <React.Fragment key={i}>{part}</React.Fragment>,
      )}
    </>
  );
};

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({ isOpen, onClose }) => {
  const { patients, visits, activeTab, setSelectedPatientId, setCurrentVisitId, setActiveTab } = useClinic();
  const { isDark, toggleTheme } = useTheme();
  const { isReceptionist } = useAuth();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const backdropDown = useRef(false);
  const keyboardMoved = useRef(false);
  // Focus moves in on open, Tab stays inside, Escape closes from anywhere, focus returns to the opener.
  const boxRef = useDialogFocus<HTMLDivElement>(isOpen, onClose);
  const deferredQuery = useDeferredValue(query);
  const q = deferredQuery.trim();

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    // The page behind must not scroll while the window is open.
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [isOpen]);

  // A screen change from anywhere else (a shortcut, the voice window) closes the search.
  const openedOnTab = useRef(activeTab);
  useEffect(() => { if (isOpen) openedOnTab.current = activeTab; }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (isOpen && activeTab !== openedOnTab.current) onClose(); }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  // Indexes are built once per data change, not on every keystroke (the patient one lives in findPatients).
  // Receptionists never see clinical text, so visits are not indexed for them at all.
  const visitIndex = useMemo(() => visitSearchIndex(visits, isReceptionist), [visits, isReceptionist]);

  const patientById = useMemo(() => new Map(patients.map(p => [p.id, p])), [patients]);
  const today = visitDay();

  const openPatient = (p: Patient) => {
    setSelectedPatientId(p.id);
    // Open the newest visit, not whichever happens to be first in the list.
    const latest = earlierVisits(visits, p.id)[0];
    if (latest) setCurrentVisitId(latest.id);
    setActiveTab(isReceptionist ? 'opd' : 'casepaper');
    onClose();
  };

  const patientRow = (p: Patient, group: Group, reason?: string): PaletteItem => ({
    id: `patient_${p.id}`,
    group,
    title: formatFullName({ title: p.title, firstName: p.firstName, middleName: p.middleName, surname: p.surname }),
    subtitle: [`PRN ${p.prn}`, formatAgeShort(p), p.phone].filter(Boolean).join(' · '),
    reason,
    icon: Users,
    action: () => openPatient(p),
  });

  const go = (tab: Parameters<typeof setActiveTab>[0]) => () => { setActiveTab(tab); onClose(); };
  const commands: Command[] = [
    { id: 'casepaper', title: 'Consultation', keywords: 'case paper consult doctor visit desk rx prescription print medicine', icon: Stethoscope, run: go('casepaper'), doctorOnly: true },
    { id: 'sheet', title: 'Today: Register', keywords: 'daily opd register sheet list today', icon: FileSpreadsheet, run: go('sheet'), doctorOnly: true },
    { id: 'opd', title: 'Today: Queue & vitals', keywords: 'opd queue waiting vitals token bp weight', icon: ClipboardList, run: go('opd') },
    { id: 'patients', title: 'Patients: Intake', keywords: 'patients register registration intake follow up form', icon: Users, run: go('patients') },
    { id: 'new_patient', title: 'Register a new patient', keywords: 'new add register patient intake form22', icon: UserPlus, run: go('patients') },
    { id: 'masterdata', title: 'Patients: All records', keywords: 'all records master data export excel csv download', icon: Database, run: go('masterdata'), doctorOnly: true },
    { id: 'messages', title: 'Messages', keywords: 'messages whatsapp new patients reminders follow up templates thank you', icon: MessageSquare, run: go('messages') },
    { id: 'repertory', title: 'Repertory', keywords: 'repertory rubric radar remedy kent boericke materia medica', icon: Layers, run: go('repertory'), doctorOnly: true },
    {
      id: 'theme', title: isDark ? 'Switch to light mode' : 'Switch to dark mode', keywords: 'theme dark night light day mode colour color',
      icon: isDark ? Sun : Moon, run: () => { toggleTheme(); onClose(); },
    },
  ].filter(c => !(isReceptionist && c.doctorOnly));
  const commandIndex = useMemo(
    () => buildSearchIndex(commands, c => [{ key: 'title', text: c.title }, { key: 'keywords', text: c.keywords, weight: 0.8 }]),
    // Titles only change with the theme and role.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isDark, isReceptionist],
  );
  const commandRow = (c: Command): PaletteItem => ({ id: c.id, group: 'Go to', title: c.title, icon: c.icon, action: c.run });

  const items: PaletteItem[] = useMemo(() => {
    if (!q) {
      // Nothing typed: the patients seen most recently (today's first), then every screen.
      const seen = new Set<string>();
      const recent: PaletteItem[] = [];
      for (const v of [...visits].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.time).localeCompare(String(a.time)))) {
        const p = patientById.get(v.patientId);
        if (!p || seen.has(p.id)) continue;
        seen.add(p.id);
        recent.push(patientRow(p, 'Recent patients', v.date === today ? 'today' : undefined));
        if (recent.length === 5) break;
      }
      return [...recent, ...commands.map(commandRow)];
    }

    // Patients: name / phone / city with spelling mistakes allowed, exact PRN and Patient ID on top.
    const patientRows = findPatients(patients, q, 8)
      .map(h => patientRow(h.patient, 'Patients', h.field === 'name' ? undefined : (REASON[h.field] || h.field)));

    // Visits (doctors only): where a complaint, remedy or note was written.
    const visitRows: PaletteItem[] = [];
    if (visitIndex && normalize(q).length >= 3) {
      for (const hit of searchIndex(visitIndex, q, 6)) {
        const v = hit.item;
        const p = patientById.get(v.patientId);
        if (!p) continue;
        const field = hit.matchedFields[0];
        const sources: Record<string, string | undefined> = {
          complaint: v.caseHistory?.chiefComplaints, associated: v.caseHistory?.associatedComplaints,
          synthesis: v.caseHistory?.summaryOfTheCase, notes: v.doctorNotes,
          remedy: (v.prescriptions || []).map(r => `${r.medicineName} ${r.potency}`).join(', '),
          rubric: (v.symptoms || []).map(s => s.rubricName || s.symptom).join(', '),
        };
        const source = sources[field] || '';
        visitRows.push({
          id: `visit_${v.id}`,
          group: 'Found in visits',
          title: formatFullName({ firstName: p.firstName, middleName: p.middleName, surname: p.surname }),
          subtitle: [`Visit ${v.visitNo || ''}`.trim(), v.date, snippet(source, q)].filter(Boolean).join(' · '),
          reason: VISIT_REASON[field],
          icon: FileText,
          action: () => {
            setSelectedPatientId(p.id);
            setCurrentVisitId(v.id);
            setActiveTab('casepaper');
            onClose();
          },
        });
      }
    }

    const commandRows = searchIndex(commandIndex, q, 4).map(h => commandRow(h.item));
    return [...patientRows, ...visitRows, ...commandRows];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, visitIndex, commandIndex, patients, visits, patientById, isReceptionist, isDark]);

  useEffect(() => { setSelectedIndex(0); }, [q]);
  const active = Math.min(selectedIndex, Math.max(0, items.length - 1));

  // Keep the keyboard choice in view; the mouse never scrolls the list by itself.
  useEffect(() => {
    if (!keyboardMoved.current) return;
    keyboardMoved.current = false;
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (items.length === 0) return;
    const move = (to: number) => { e.preventDefault(); keyboardMoved.current = true; setSelectedIndex(to); };
    if (e.key === 'ArrowDown') move(active + 1 < items.length ? active + 1 : 0);
    else if (e.key === 'ArrowUp') move(active > 0 ? active - 1 : items.length - 1);
    else if (e.key === 'Home' && e.ctrlKey) move(0);
    else if (e.key === 'End' && e.ctrlKey) move(items.length - 1);
    else if (e.key === 'Enter' && e.target === inputRef.current) { e.preventDefault(); items[active]?.action(); }
  };

  if (!isOpen) return null;

  const optionId = (i: number) => `cmdk-option-${i}`;
  let lastGroup: Group | null = null;

  return createPortal(
    <div
      className="no-print fixed inset-0 z-[70] flex items-stretch md:items-start justify-center md:pt-[12vh] md:px-4 bg-[#0b0b0c]/35 animate-modal-backdrop"
      // Closes only when the press both starts and ends on the backdrop, so dragging a text selection out does not close it.
      onPointerDown={e => { backdropDown.current = e.target === e.currentTarget; }}
      onPointerUp={e => { if (backdropDown.current && e.target === e.currentTarget) onClose(); backdropDown.current = false; }}
    >
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search patients and screens"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="w-full md:max-w-xl h-full md:h-auto md:max-h-[76vh] flex flex-col overflow-hidden bg-white dark:bg-[#0c0c0d] md:rounded-2xl border-0 md:border border-[#e2e2df] dark:border-[#2a2a2d] shadow-[0_1px_0_rgba(0,0,0,.02),0_24px_60px_-30px_rgba(12,40,44,.35)] animate-modal-dialog outline-none"
      >
        <div className="flex items-center gap-2 p-3 border-b border-[#e2e2df] dark:border-[#2a2a2d]">
          <label className="flex flex-1 min-w-0 items-center gap-2.5 min-h-11 px-3 rounded-xl border border-[#dcdcd7] dark:border-[#2a2a2d] bg-white dark:bg-[#161618] focus-within:border-[#0b0b0c] dark:focus-within:border-[#f4f4f2] focus-within:shadow-[0_0_0_4px_rgba(169,198,217,0.45)]">
            <Search className="w-[18px] h-[18px] shrink-0 text-[#5e5e66] dark:text-[#a4a4ab]" aria-hidden="true" />
            <span className="sr-only">Search</span>
            <input
              ref={inputRef}
              type="text"
              enterKeyHint="search"
              role="combobox"
              aria-expanded={items.length > 0}
              aria-controls="cmdk-list"
              aria-activedescendant={items.length ? optionId(active) : undefined}
              aria-autocomplete="list"
              autoComplete="off"
              spellCheck={false}
              placeholder="Name, phone, PRN, complaint or screen"
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="cmdk-input flex-1 min-w-0 bg-transparent text-base text-[#0b0b0c] dark:text-[#f4f4f2] placeholder:text-[#5e5e66] dark:placeholder:text-[#a4a4ab]"
            />
            {query && (
              <button
                type="button"
                onClick={() => { setQuery(''); inputRef.current?.focus(); }}
                className="shrink-0 min-h-9 px-2.5 rounded-full text-[0.8125rem] text-[#5e5e66] dark:text-[#a4a4ab] hover:text-[#0b0b0c] dark:hover:text-[#f4f4f2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b0b0c] dark:focus-visible:outline-[#f4f4f2]"
              >
                Clear
              </button>
            )}
          </label>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="shrink-0 w-11 h-11 rounded-full grid place-items-center border border-[#e2e2df] dark:border-[#2a2a2d] text-[#0b0b0c] dark:text-[#f4f4f2] hover:bg-[#f3f3f1] dark:hover:bg-[#161618] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b0b0c] dark:focus-visible:outline-[#f4f4f2]"
          >
            <X className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
        </div>

        <div ref={listRef} id="cmdk-list" role="listbox" aria-label="Results" className="flex-1 overflow-y-auto overscroll-contain p-2">
          {items.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-3">
              <p className="text-[0.9375rem] text-[#0b0b0c] dark:text-[#f4f4f2]">
                {q ? <>Nothing matches “{query.trim()}”.</> : 'No patients yet.'}
              </p>
              <p className="text-[0.8125rem] text-[#5e5e66] dark:text-[#a4a4ab]">
                {q ? 'Check the spelling, or search by phone number or PRN.' : 'Patients appear here once they are registered.'}
              </p>
              <button
                type="button"
                onClick={go('patients')}
                className="pill-dark inline-flex items-center gap-2 min-h-11 px-5 rounded-full bg-[#0b0b0c] text-white dark:bg-[#f4f4f2] dark:text-[#0b0b0c] text-[0.875rem] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b0b0c]"
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                Register a new patient
              </button>
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === active;
              const header = item.group !== lastGroup ? item.group : null;
              lastGroup = item.group;
              return (
                <React.Fragment key={item.id}>
                  {header && (
                    <div role="presentation" className="px-3 pt-3 pb-1.5 text-[0.75rem] font-semibold tracking-[.04em] uppercase text-[#5e5e66] dark:text-[#a4a4ab]">
                      {header}
                    </div>
                  )}
                  <div
                    id={optionId(idx)}
                    role="option"
                    aria-selected={selected}
                    onClick={() => item.action()}
                    onPointerMove={() => { if (!selected) setSelectedIndex(idx); }}
                    className={`flex items-center gap-3 min-h-12 px-3 py-2 rounded-xl cursor-pointer ${
                      selected ? 'bg-[#f3f3f1] dark:bg-[#1c1c1f]' : ''
                    }`}
                  >
                    <span className={`w-8 h-8 rounded-[10px] grid place-items-center shrink-0 ${
                      selected ? 'bg-[#0b0b0c] text-white dark:bg-[#f4f4f2] dark:text-[#0b0b0c]' : 'bg-[#f3f3f1] dark:bg-[#161618] text-[#3d3d42] dark:text-[#c9c9cc]'
                    }`}>
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.9375rem] text-[#0b0b0c] dark:text-[#f4f4f2]">
                        <Highlighted text={item.title} query={q} />
                      </span>
                      {item.subtitle && (
                        <span className="block truncate text-[0.8125rem] text-[#5e5e66] dark:text-[#a4a4ab] tabular-nums">
                          <Highlighted text={item.subtitle} query={q} />
                        </span>
                      )}
                    </span>
                    {item.reason && (
                      <span className="shrink-0 px-2 py-0.5 rounded-full border border-[#e2e2df] dark:border-[#2a2a2d] text-[0.6875rem] text-[#5e5e66] dark:text-[#a4a4ab]">
                        {item.reason}
                      </span>
                    )}
                  </div>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="hidden md:flex items-center gap-4 px-4 py-2.5 border-t border-[#e2e2df] dark:border-[#2a2a2d] text-[0.75rem] text-[#5e5e66] dark:text-[#a4a4ab]">
          <span><kbd className="font-mono">↑</kbd> <kbd className="font-mono">↓</kbd> move</span>
          <span><kbd className="font-mono">Enter</kbd> open</span>
          <span><kbd className="font-mono">Esc</kbd> close</span>
          <span className="ml-auto">Spelling mistakes are fine</span>
        </div>
      </div>
    </div>,
    document.body,
  );
};
