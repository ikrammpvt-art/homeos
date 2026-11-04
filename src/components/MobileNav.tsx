import React, { useState } from 'react';
import { MoreHorizontal, X } from 'lucide-react';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { useShellNav } from './shell/useShellNav';
import { ShellActionList, UserAvatar } from './shell/ShellActions';

/** Phones: a tab bar for the main places, and a More sheet for settings and tools. */
export const MobileNav: React.FC = () => {
  const { user, roleLabel, places, actions } = useShellNav();
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const sheetRef = useDialogFocus<HTMLDivElement>(isSheetOpen, () => setIsSheetOpen(false));
  const unread = actions.reduce((n, a) => n + (a.count || 0), 0);

  const tabClass = (active: boolean) =>
    `flex-1 min-w-0 min-h-14 flex flex-col items-center justify-center gap-0.5 px-1 rounded-xl cursor-pointer transition-colors ${
      active ? 'text-slate-950 dark:text-white font-medium' : 'text-slate-500 dark:text-slate-400'
    }`;

  return (
    <>
      <nav
        aria-label="Main"
        className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] flex items-stretch gap-1 select-none"
      >
        {places.map(place => {
          const Icon = place.icon;
          return (
            <button
              key={place.id}
              type="button"
              onClick={place.select}
              aria-current={place.isActive ? 'page' : undefined}
              aria-label={place.count ? `${place.label}, ${place.count} waiting` : undefined}
              className={tabClass(place.isActive)}
            >
              <span className={`relative flex items-center justify-center w-12 h-7 rounded-full ${place.isActive ? 'bg-slate-900/[0.08] dark:bg-white/10' : ''}`}>
                <Icon className="w-5 h-5" aria-hidden="true" />
                {place.count ? (
                  <span className="absolute -top-1 right-0.5 min-w-4 h-4 px-1 rounded-full bg-amber-500 text-[10px] font-semibold text-slate-950 flex items-center justify-center" aria-hidden="true">
                    {place.count}
                  </span>
                ) : null}
              </span>
              <span className="w-full text-[11px] leading-tight text-center truncate">{place.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setIsSheetOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={isSheetOpen}
          className={tabClass(isSheetOpen)}
        >
          <span className="relative flex items-center justify-center w-12 h-7 rounded-full">
            <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
            {unread > 0 && <span className="absolute top-0 right-2 w-2.5 h-2.5 rounded-full bg-rose-600 ring-2 ring-white dark:ring-slate-900" aria-hidden="true" />}
          </span>
          <span className="text-[11px] leading-tight">More</span>
        </button>
      </nav>

      {isSheetOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex items-end">
          <div className="absolute inset-0 bg-slate-950/50 animate-modal-backdrop" onClick={() => setIsSheetOpen(false)} aria-hidden="true" />
          <div
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="Settings and tools"
            tabIndex={-1}
            className="relative w-full max-h-[85dvh] overflow-y-auto rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-3 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] animate-modal-dialog"
          >
            <div className="mx-auto mt-1 mb-2 w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
            <div className="flex items-center gap-3 px-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              {user && <UserAvatar user={user} size="md" />}
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{user?.name}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{user?.email || roleLabel}</div>
              </div>
              <button
                type="button"
                onClick={() => setIsSheetOpen(false)}
                aria-label="Close"
                className="w-11 h-11 flex items-center justify-center rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="pt-1">
              <ShellActionList actions={actions} onDone={() => setIsSheetOpen(false)} />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
