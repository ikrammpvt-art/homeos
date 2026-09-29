import React, { useState, useEffect, useRef } from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Search, LogOut, Moon, Sun, Menu, Share2 } from 'lucide-react';

export const Header: React.FC = () => {
  const { searchQuery, setSearchQuery, patients, setSelectedPatientId, setCurrentVisitId, visits, setActiveTab } = useClinic();
  const { user, isDoctor, isReceptionist, logout, setIsStaffModalOpen } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setIsSearchOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsSearchOpen(false);
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        setIsSearchOpen(true);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const filteredPatients = searchQuery.trim()
    ? patients.filter(
        p =>
          p.prn.toLowerCase().includes(searchQuery.toLowerCase()) ||
          `${p.firstName} ${p.middleName} ${p.surname}`.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.phone.includes(searchQuery)
      )
    : [];

  const handleSelectPatient = (patientId: string) => {
    setSelectedPatientId(patientId);
    const patientVisits = visits.filter(v => v.patientId === patientId);
    if (patientVisits.length > 0) {
      setCurrentVisitId(patientVisits[0].id);
    }
    setIsSearchOpen(false);
    setSearchQuery('');
    if (isReceptionist) {
      setActiveTab('opd');
    } else {
      setActiveTab('casepaper');
    }
  };

  return (
    <header className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 sticky top-0 z-40 transition-colors duration-150">
      <div className="px-3 sm:px-6 py-2 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-4">
        {/* Quick Search */}
        <div ref={searchContainerRef} className="relative flex-1 max-w-md min-w-0">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search patients or PRN..."
              value={searchQuery}
              onChange={e => {
                setSearchQuery(e.target.value);
                setIsSearchOpen(true);
              }}
              onFocus={() => setIsSearchOpen(true)}
              className="w-full pl-9 pr-12 py-1.5 bg-slate-50/90 dark:bg-slate-800/70 hover:bg-white dark:hover:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 text-xs rounded-xl border border-slate-200 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 focus:ring-1 focus:ring-teal-700/20 dark:focus:ring-teal-500/20 outline-hidden transition-all text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 font-medium"
            />
            <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono font-medium text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
              ⌘K
            </kbd>
          </div>

          {/* Search Results Dropdown */}
          {isSearchOpen && filteredPatients.length > 0 && (
            <div className="animate-popover absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg z-50 overflow-hidden max-h-80 overflow-y-auto">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 text-[11px] font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                Matching Patients ({filteredPatients.length})
              </div>
              {filteredPatients.map(p => (
                <button
                  key={p.id}
                  onClick={() => handleSelectPatient(p.id)}
                  className="w-full px-3 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800/60 last:border-b-0 transition-colors cursor-pointer"
                >
                  <div>
                    <div className="font-semibold text-xs text-slate-900 dark:text-slate-100">
                      {p.title} {p.firstName} {p.middleName} {p.surname}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      PRN: <span className="font-mono text-teal-800 dark:text-teal-400 font-semibold">{p.prn}</span> • {p.age} {p.ageUnit} • {p.gender}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono border border-slate-200 dark:border-slate-700">
                      {p.phone}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Section: Theme Toggle + User Identity & Actions */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Doctor: Share Front Desk Link */}
          {isDoctor && (
            <button
              type="button"
              onClick={() => setIsStaffModalOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer bg-teal-50 hover:bg-teal-100/80 dark:bg-teal-950/60 dark:hover:bg-teal-900/60 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800/80 shadow-2xs"
              title="Generate & Share Front Desk Link with Receptionist"
            >
              <Share2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span className="hidden sm:inline">Front Desk Link</span>
            </button>
          )}

          {/* Evening Clinic Eye-Comfort Mode Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700"
            title={isDark ? "Switch to Day Mode" : "Switch to Evening Clinic Eye-Comfort Mode"}
            aria-label="Toggle Evening Clinic Eye-Comfort Mode"
          >
            {isDark ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline text-[11px]">Day Mode</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-teal-700" />
                <span className="hidden sm:inline text-[11px]">Evening Mode</span>
              </>
            )}
          </button>

          {/* Mobile Menu Trigger Button */}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('open-mobile-drawer'))}
            className="md:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors"
            title="Open Menu"
            aria-label="Open mobile navigation menu"
          >
            <Menu className="w-4 h-4" />
          </button>

          {/* User Identity & Actions */}
          <div className="flex items-center gap-2 sm:gap-3 border-l border-slate-200 dark:border-slate-800 pl-2 sm:pl-3">
            {user ? (
              <>
                <div className="flex items-center gap-2.5 text-left">
                  <div className="relative">
                    {user.avatar ? (
                      <img
                        src={user.avatar}
                        alt={user.name}
                        className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shadow-2xs"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 flex items-center justify-center font-bold text-xs">
                        {user.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"></span>
                  </div>
                  <div className="text-left hidden sm:block">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{user.name}</span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                        {isDoctor ? 'Doctor' : 'Reception'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-normal truncate max-w-[160px]">
                      {user.email || (isDoctor ? 'Attending Physician' : 'Front Desk')}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={logout}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-slate-200 dark:border-slate-700 hover:border-rose-200 dark:hover:border-rose-900/60 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                  title="Sign Out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Sign Out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={logout}
                className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-medium transition-colors cursor-pointer"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </div>

    </header>
  );
};
