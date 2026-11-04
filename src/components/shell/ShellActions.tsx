import React, { useEffect, useRef, useState } from 'react';
import { ChevronsUpDown, ExternalLink } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import type { ShellAction } from './useShellNav';

interface ShellUser {
  name: string;
  email?: string;
  avatar?: string;
}

/** Profile photo, or initials when there is none or it fails to load. */
export const UserAvatar: React.FC<{ user: ShellUser; size?: 'sm' | 'md' }> = ({ user, size = 'sm' }) => {
  const [failed, setFailed] = useState(false);
  const box = size === 'md' ? 'w-10 h-10 text-sm' : 'w-8 h-8 text-xs';
  if (user.avatar && !failed) {
    return <img src={user.avatar} alt="" onError={() => setFailed(true)} className={`${box} rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0`} />;
  }
  return (
    <span aria-hidden="true" className={`${box} rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold flex items-center justify-center shrink-0`}>
      {user.name.slice(0, 2).toUpperCase()}
    </span>
  );
};

/** The list of secondary actions. `onDone` closes whatever menu or sheet holds it. */
export const ShellActionList: React.FC<{ actions: ShellAction[]; onDone: () => void }> = ({ actions, onDone }) => (
  <ul className="py-1" role="list">
    {actions.map(action => {
      const Icon = action.icon;
      const danger = action.tone === 'danger';
      const rowClass = `w-full min-h-11 flex items-center gap-3 px-3 rounded-lg text-left text-sm cursor-pointer transition-colors ${
        danger
          ? 'text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
      }`;
      const content = (
        <>
          <Icon className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
          <span className="flex-1 truncate">{action.label}</span>
          {action.hint && <span className="text-xs text-slate-500 dark:text-slate-400">{action.hint}</span>}
          {action.count ? (
            <span className="min-w-5 h-5 px-1.5 rounded-full bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-[11px] font-semibold flex items-center justify-center">
              {action.count}
            </span>
          ) : null}
          {action.href && <ExternalLink className="w-3.5 h-3.5 opacity-60" aria-hidden="true" />}
        </>
      );
      return (
        <li key={action.id} className={danger ? 'mt-1 pt-1 border-t border-slate-200 dark:border-slate-800' : ''}>
          {action.href ? (
            <a href={action.href} target="_blank" rel="noopener noreferrer" onClick={onDone} className={rowClass}>
              {content}
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ) : (
            <button type="button" className={rowClass} onClick={() => { onDone(); action.run?.(); }}>
              {content}
            </button>
          )}
        </li>
      );
    })}
  </ul>
);

/**
 * The person's name at the foot of the sidebar; it opens the menu with settings and tools.
 * `compact` shows only the photo (narrow sidebar on tablets).
 */
export const AccountMenu: React.FC<{ user: ShellUser; roleLabel: string; actions: ShellAction[]; compact: boolean }> = ({ user, roleLabel, actions, compact }) => {
  const [isOpen, setIsOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useDialogFocus<HTMLDivElement>(isOpen, () => setIsOpen(false));
  const unread = actions.reduce((n, a) => n + (a.count || 0), 0);

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [isOpen]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen(open => !open)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={compact ? `${user.name}, settings and tools` : undefined}
        className={`w-full min-h-11 flex items-center gap-2.5 rounded-xl text-left cursor-pointer transition-colors hover:bg-slate-900/5 dark:hover:bg-white/5 ${compact ? 'justify-center p-1.5' : 'px-2 py-1.5'}`}
      >
        <span className="relative">
          <UserAvatar user={user} />
          {unread > 0 && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-600 ring-2 ring-white dark:ring-slate-900" aria-hidden="true" />}
        </span>
        {!compact && (
          <>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{user.name}</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400 truncate">{roleLabel}</span>
            </span>
            <ChevronsUpDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          </>
        )}
      </button>

      {isOpen && (
        <div
          ref={menuRef}
          role="dialog"
          aria-label="Settings and tools"
          tabIndex={-1}
          className={`absolute z-50 w-72 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-1.5 animate-popover ${
            compact ? 'left-full ml-2 bottom-0' : 'left-0 bottom-full mb-2'
          }`}
        >
          <div className="flex items-center gap-3 px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 mb-1">
            <UserAvatar user={user} size="md" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{user.name}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.email || roleLabel}</div>
            </div>
          </div>
          <ShellActionList actions={actions} onDone={() => setIsOpen(false)} />
        </div>
      )}
    </div>
  );
};
