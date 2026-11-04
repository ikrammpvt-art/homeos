import React, { useEffect, useState } from 'react';
import { Search, Plus, Moon, Sun } from 'lucide-react';
import { CommandPaletteModal } from './CommandPaletteModal';
import { useShellNav } from './shell/useShellNav';
import { useTheme } from '../context/ThemeContext';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

/**
 * Top bar: logo, search, light/dark switch and the one daily action (start a visit). Settings and tools
 * live in the account menu (sidebar) or the More sheet (phones), so the bar stays the same on every screen size.
 */
export const Header: React.FC = () => {
  const { startVisit } = useShellNav();
  const { isDark, toggleTheme } = useTheme();
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsCommandPaletteOpen(prev => !prev);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <header className="no-print sticky top-0 z-40 h-14 border-b border-slate-200/80 dark:border-slate-800">
      <div className="h-full px-3 sm:px-4 flex items-center gap-3">
        {/* Brand mark, same logo as the homepage header (DESIGN.md section 1). Width matches the wide sidebar. */}
        <a href="/home/" className="hidden sm:inline-flex items-center shrink-0 min-h-11 xl:w-[13.25rem]" aria-label="Homeos home page">
          <img src="/home/art/logo.webp" alt="" width="250" height="80" className="h-6 w-auto dark:hidden" />
          <img src="/home/art/logo-dark.webp" alt="" width="250" height="80" className="h-6 w-auto hidden dark:block" />
        </a>

        <button
          type="button"
          onClick={() => setIsCommandPaletteOpen(true)}
          aria-label="Search patients or PRN"
          aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
          className="flex-1 min-w-0 max-w-xl min-h-11 flex items-center gap-2 pl-3.5 pr-2 rounded-full bg-slate-900/[0.04] dark:bg-white/5 hover:bg-slate-900/[0.07] dark:hover:bg-white/10 text-left text-sm text-slate-500 dark:text-slate-400 cursor-pointer transition-colors"
        >
          <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="flex-1 truncate">Search patients or PRN</span>
          <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 bg-white/80 dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-700">
            {isMac ? '⌘K' : 'Ctrl K'}
          </kbd>
        </button>

        <div className="ml-auto shrink-0 flex items-center gap-2">
          {/* Same light/dark switch as the homepage; both save the choice as homeos_theme. */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Light mode' : 'Dark mode'}
            className="w-11 h-11 flex items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-900/[0.05] dark:hover:bg-white/10 cursor-pointer transition-colors"
          >
            {isDark ? <Sun className="w-[18px] h-[18px]" aria-hidden="true" /> : <Moon className="w-[18px] h-[18px]" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={startVisit}
            aria-label="New visit: register a new patient or add a follow-up"
            className="min-h-11 min-w-11 flex items-center justify-center gap-1.5 px-3 sm:px-4 bg-teal-800 text-white text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">New visit</span>
          </button>
        </div>
      </div>

      <CommandPaletteModal isOpen={isCommandPaletteOpen} onClose={() => setIsCommandPaletteOpen(false)} />
    </header>
  );
};
