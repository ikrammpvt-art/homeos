import React, { useState, useEffect, useRef, useMemo, useDeferredValue } from 'react';
import { createPortal } from 'react-dom';
import { useClinic } from '../context/ClinicContext';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { 
  Search, 
  Stethoscope, 
  Users, 
  ClipboardList, 
  Layers, 
  FileSpreadsheet, 
  Database, 
  Moon, 
  Sun, 
  UserPlus, 
  FileDown, 
  CornerDownLeft,
  X
} from 'lucide-react';

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface PaletteItem {
  id: string;
  title: string;
  subtitle?: string;
  category: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({ isOpen, onClose }) => {
  const { 
    patients, 
    visits, 
    setSelectedPatientId, 
    setCurrentVisitId, 
    setActiveTab 
  } = useClinic();
  const { isDark, toggleTheme } = useTheme();
  const { isDoctor, isReceptionist } = useAuth();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Auto-focus on open
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [isOpen]);

  // Global Esc listener is handled, plus internal keyboard navigation
  const q = useDeferredValue(query.trim().toLowerCase());
  const keyboardNavigation = useRef(false);
  const patientIndex = useMemo(() => patients.map(p => ({
    patient: p,
    name: [p.title, p.firstName, p.middleName, p.surname].filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' '),
    search: [p.prn, p.firstName, p.middleName, p.surname, p.phone].filter(Boolean).join(' ').toLowerCase()
  })), [patients]);

  // 1. Navigation items
  const navItems: PaletteItem[] = [
    {
      id: 'casepaper',
      title: 'Consultation Desk',
      category: 'Navigation',
      icon: Stethoscope,
      action: () => {
        setActiveTab('casepaper');
        onClose();
      }
    },
    {
      id: 'opd',
      title: 'OPD Queue & Intake',
      category: 'Navigation',
      icon: ClipboardList,
      action: () => {
        setActiveTab('opd');
        onClose();
      }
    },
    {
      id: 'patients',
      title: 'Patient Directory & Registration',
      category: 'Navigation',
      icon: Users,
      action: () => {
        setActiveTab('patients');
        onClose();
      }
    },
    {
      id: 'repertory',
      title: 'Radar Repertory Engine',
      category: 'Navigation',
      icon: Layers,
      action: () => {
        setActiveTab('repertory');
        onClose();
      }
    },
    {
      id: 'sheet',
      title: 'Daily OPD Register',
      category: 'Navigation',
      icon: FileSpreadsheet,
      action: () => {
        setActiveTab('sheet');
        onClose();
      }
    },
    {
      id: 'masterdata',
      title: 'Master Client Data & Excel Export',
      category: 'Navigation',
      icon: Database,
      action: () => {
        setActiveTab('masterdata');
        onClose();
      }
    },
  ].filter(item => !(isReceptionist && (item.id === 'casepaper' || item.id === 'repertory' || item.id === 'sheet')));

  // 2. Action items
  const actionItems: PaletteItem[] = [
    {
      id: 'new_patient',
      title: 'Register New Patient (Intake)',
      category: 'Actions',
      icon: UserPlus,
      action: () => {
        setActiveTab('patients');
        onClose();
      }
    },
    {
      id: 'export_data',
      title: 'Export OPD & Patient Records to Excel',
      category: 'Actions',
      icon: FileDown,
      action: () => {
        setActiveTab('masterdata');
        onClose();
      }
    },
    {
      id: 'toggle_theme',
      title: isDark ? 'Switch to Day Mode' : 'Switch to Evening Clinic Eye-Comfort Mode',
      category: 'Preferences',
      icon: isDark ? Sun : Moon,
      action: () => {
        toggleTheme();
        onClose();
      }
    }
  ];

  const matchingEntries = useMemo(() => {
    if (!isOpen || !q) return [];
    const matches: typeof patientIndex = [];
    for (const entry of patientIndex) {
      if (entry.search.includes(q)) matches.push(entry);
      if (matches.length === 5) break;
    }
    return matches;
  }, [isOpen, q, patientIndex]);

  // 3. Matched Patients
  const matchedPatients: PaletteItem[] = q
    ? matchingEntries
        .map(({ patient: p, name }) => ({
          id: `patient_${p.id}`,
          title: name,
          subtitle: `PRN: ${p.prn} • ${p.age}y • ${p.phone}`,
          category: 'Patients',
          icon: Users,
          action: () => {
            setSelectedPatientId(p.id);
            const patVisits = visits.filter(v => v.patientId === p.id);
            if (patVisits.length > 0) {
              setCurrentVisitId(patVisits[0].id);
            }
            if (isReceptionist) {
              setActiveTab('opd');
            } else {
              setActiveTab('casepaper');
            }
            onClose();
          }
        }))
    : [];

  const filteredNav = navItems.filter(item => 
    !q || item.title.toLowerCase().includes(q)
  );

  const filteredActions = actionItems.filter(item => 
    !q || item.title.toLowerCase().includes(q)
  );

  // Consolidated items list for keyboard navigation
  const allItems: PaletteItem[] = [
    ...matchedPatients,
    ...filteredNav,
    ...filteredActions
  ];

  // Handle arrow keys and Enter
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      keyboardNavigation.current = true;
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1 < allItems.length ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      keyboardNavigation.current = true;
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 >= 0 ? prev - 1 : allItems.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (allItems[selectedIndex]) {
        allItems[selectedIndex].action();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  // Scroll active item into view
  useEffect(() => {
    if (isOpen && keyboardNavigation.current && listRef.current) {
      keyboardNavigation.current = false;
      const activeEl = listRef.current.querySelector('[data-selected="true"]');
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex, isOpen]);

  if (!isOpen) return null;

  return createPortal(
    <div 
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4 bg-slate-900/40 animate-modal-backdrop"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div 
        className="w-full max-w-xl max-h-[calc(100dvh-8rem)] bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-modal-dialog"
        onKeyDown={handleKeyDown}
      >
        {/* Search Input Bar */}
        <div className="relative flex items-center px-4 py-3.5 border-b border-slate-100 dark:border-slate-800">
          <Search className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mr-3" />
          <input
            ref={inputRef}
            type="text"
            placeholder="Type a patient name, PRN, or clinical command..."
            value={query}
            onChange={e => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            className="min-w-0 flex-1 bg-transparent text-sm font-medium text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <kbd className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700">
              ESC to exit
            </kbd>
          )}
        </div>

        {/* Results List */}
        <div 
          ref={listRef}
          className="min-h-0 max-h-[380px] overflow-y-auto p-2 space-y-1 select-none"
        >
          {allItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 dark:text-slate-500">
              No matching clinical commands or patient records found for <span className="font-semibold text-slate-600 dark:text-slate-300">"{query}"</span>.
            </div>
          ) : (
            allItems.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === selectedIndex;

              return (
                <div
                  key={item.id}
                  data-selected={isSelected}
                  onClick={() => item.action()}
                  onMouseEnter={() => { keyboardNavigation.current = false; setSelectedIndex(idx); }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-teal-700/10 dark:bg-teal-400/15 text-teal-950 dark:text-teal-200 shadow-2xs font-semibold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-teal-800 text-white dark:bg-teal-600'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="truncate text-left">
                      <div className="text-xs truncate">{item.title}</div>
                      {item.subtitle ? (
                        <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate font-mono">
                          {item.subtitle}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 ml-3">
                    <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                      {item.category}
                    </span>
                    {isSelected && (
                      <CornerDownLeft className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Shortcut Bar */}
        <div className="px-4 py-2 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">↑</kbd>
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">↓</kbd>
              <span>Navigate</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">↵</kbd>
              <span>Select</span>
            </span>
          </div>
          <span className="font-mono text-[10px]">HomeoOS Spotlight</span>
        </div>
      </div>
    </div>,
    document.body
  );
};
