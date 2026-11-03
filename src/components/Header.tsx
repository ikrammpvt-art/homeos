import React, { useState, useEffect, useRef } from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Search, LogOut, Moon, Sun, Menu, Share2, Command, FileSpreadsheet, ExternalLink, Settings, MessageSquare } from 'lucide-react';
import { CommandPaletteModal } from './CommandPaletteModal';

export const Header: React.FC = () => {
  const { 
    searchQuery, 
    setSearchQuery, 
    patients, 
    setSelectedPatientId, 
    setCurrentVisitId, 
    visits, 
    setActiveTab, 
    doctorSheetUrl,
    isSheetModalOpen,
    setIsSheetModalOpen,
    setIsWhatsAppOpen,
  } = useClinic();
  const { user, isDoctor, isReceptionist, isOwner, isPlatformAdmin, logout, setIsStaffModalOpen, setIsAdminPanelOpen } = useAuth();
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
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return (
    <header className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 sticky top-0 z-40 transition-colors duration-150">
      <div className="px-3 sm:px-6 py-2 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-4">
        {/* Brand mark, same logo as the homepage header (DESIGN.md section 1) */}
        <a href="/home/" className="shrink-0 hidden md:inline-flex items-center min-h-11" aria-label="Homeos home page">
          <img src="/home/art/logo.webp" alt="" width="250" height="80" className="h-7 w-auto dark:hidden" />
          <img src="/home/art/logo-dark.webp" alt="" width="250" height="80" className="h-7 w-auto hidden dark:block" />
        </a>

        {/* Quick Search Trigger (Opens Command Palette) */}
        <div className="relative flex-1 max-w-md min-w-0">
          <button
            type="button"
            onClick={() => setIsCommandPaletteOpen(true)}
            className="w-full flex items-center justify-between pl-3 pr-2.5 py-1.5 bg-slate-50/90 dark:bg-slate-800/70 hover:bg-slate-100/90 dark:hover:bg-slate-800 text-xs rounded-xl border border-slate-200 dark:border-slate-700 hover:border-teal-600 dark:hover:border-teal-500 text-left transition-all cursor-pointer shadow-2xs group"
          >
            <div className="flex items-center gap-2 text-slate-400 dark:text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300">
              <Search className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span className="font-medium truncate">Search patients, PRN, or run clinical commands...</span>
            </div>
            <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono font-medium text-slate-400 dark:text-slate-400 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-700 group-hover:border-teal-500/50">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Right Section: Theme Toggle + User Identity & Actions */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Doctor: Google Sheet Live Backup Direct Link / Connect Option */}
          {isDoctor && (
            doctorSheetUrl ? (
              <div className="flex items-center gap-1">
                <a
                  href={doctorSheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer bg-emerald-50 hover:bg-emerald-100/80 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/80 shadow-2xs group"
                  title="Open Your Dedicated Live Google Sheet (32 Clinical Columns)"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 group-hover:scale-110 transition-transform" />
                  <span className="hidden sm:inline">My Google Sheet</span>
                  <ExternalLink className="w-3 h-3 text-emerald-600/70 dark:text-emerald-400/70" />
                </a>
                <button
                  type="button"
                  onClick={() => setIsSheetModalOpen(true)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                  title="Manage Google Sheet Connection Settings"
                  aria-label="Manage Google Sheet Connection Settings"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsSheetModalOpen(true)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer bg-teal-50 hover:bg-teal-100/80 dark:bg-teal-950/60 dark:hover:bg-teal-900/60 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800/80 shadow-2xs"
                title="Connect Your Private Google Sheet"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                <span className="hidden sm:inline">Connect Sheet</span>
              </button>
            )
          )}

          {/* Meta WhatsApp Cloud CRM & AI Follow-Up Desk (the server refuses front desk users, so no button for them) */}
          {!isReceptionist && (
          <button
            type="button"
            onClick={() => setIsWhatsAppOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer bg-emerald-50 hover:bg-emerald-100/80 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/80 shadow-2xs group"
            title="Open Meta WhatsApp Cloud CRM & AI Clinical Assistant Desk"
          >
            <MessageSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform" />
            <span className="hidden sm:inline">WhatsApp Desk</span>
            <span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[9px] bg-emerald-600 text-white font-mono font-bold">
              AI Bot
            </span>
          </button>
          )}

          {/* Platform admin: only rendered after the server confirmed the admin role */}
          {isPlatformAdmin && (
            <button
              type="button"
              onClick={() => setIsAdminPanelOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer bg-slate-900 hover:bg-slate-800 text-white border-slate-900"
              title="Platform admin"
            >
              <span>Admin</span>
            </button>
          )}

          {/* Owner: add and remove staff accounts */}
          {isOwner && (
            <button
              type="button"
              onClick={() => setIsStaffModalOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer bg-teal-50 hover:bg-teal-100/80 dark:bg-teal-950/60 dark:hover:bg-teal-900/60 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800/80 shadow-2xs"
              title="Add or remove staff accounts"
            >
              <Share2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span className="hidden sm:inline">Staff accounts</span>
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

      {/* Global Apple Spotlight / Raycast-Style Command Palette */}
      <CommandPaletteModal
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
      />
    </header>
  );
};
