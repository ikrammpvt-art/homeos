import React, { useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useShellNav, type ShellPlace } from './shell/useShellNav';
import { AccountMenu } from './shell/ShellActions';

// Only the sidebar's width preference is stored; no patient data.
const COLLAPSE_KEY = 'homeos_sidebar_collapsed';

const PlaceButton: React.FC<{ place: ShellPlace; compact: boolean }> = ({ place, compact }) => {
  const Icon = place.icon;
  const tone = place.isActive
    ? 'bg-slate-900/[0.07] dark:bg-white/10 text-slate-900 dark:text-slate-50 font-medium'
    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-900/[0.04] dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-slate-100';
  const countLabel = place.count ? `, ${place.count} waiting` : '';

  if (compact) {
    return (
      <button
        type="button"
        onClick={place.select}
        aria-current={place.isActive ? 'page' : undefined}
        aria-label={`${place.label}${countLabel}`}
        title={place.label}
        className={`w-full min-h-14 flex flex-col items-center justify-center gap-1 px-1 py-2 rounded-xl cursor-pointer transition-colors ${tone}`}
      >
        <span className="relative">
          <Icon className="w-5 h-5" aria-hidden="true" />
          {place.count ? (
            <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-amber-500 text-[10px] font-semibold text-slate-950 flex items-center justify-center" aria-hidden="true">
              {place.count}
            </span>
          ) : null}
        </span>
        <span className="w-full text-[11px] leading-tight text-center truncate">{place.label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={place.select}
      aria-current={place.isActive ? 'page' : undefined}
      aria-label={countLabel ? `${place.label}${countLabel}` : undefined}
      className={`w-full min-h-11 flex items-center gap-3 px-3 rounded-xl text-left text-sm cursor-pointer transition-colors ${tone}`}
    >
      <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
      <span className="flex-1 truncate">{place.label}</span>
      {place.count ? (
        <span className="min-w-6 h-6 px-2 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 text-xs font-medium flex items-center justify-center" aria-hidden="true">
          {place.count}
        </span>
      ) : null}
    </button>
  );
};

export const Sidebar: React.FC = () => {
  const { user, roleLabel, places, actions } = useShellNav();
  const isWide = useMediaQuery('(min-width: 1280px)');
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  // Tablets and small laptops always get the narrow rail; wide screens get labels unless the person hid them.
  const compact = !isWide || collapsed;

  const toggle = () => {
    setCollapsed(prev => {
      localStorage.setItem(COLLAPSE_KEY, prev ? '0' : '1');
      return !prev;
    });
  };

  const daily = places.filter(p => p.id !== 'consult');
  const open = places.find(p => p.id === 'consult');

  return (
    <aside
      className={`app-sidebar sticky top-14 h-[calc(100dvh-3.5rem)] flex flex-col shrink-0 border-r border-slate-200/80 dark:border-slate-800 select-none transition-[width] duration-150 ${compact ? 'w-[84px]' : 'w-60'}`}
    >
      <nav aria-label="Main" className={`flex-1 overflow-y-auto ${compact ? 'p-2 space-y-1' : 'p-3 space-y-1'}`}>
        {daily.map(place => <PlaceButton key={place.id} place={place} compact={compact} />)}

        {open && (
          <div className={`pt-3 mt-3 border-t border-slate-200/80 dark:border-slate-800 ${compact ? '' : 'space-y-1'}`}>
            {!compact && <div className="px-3 pb-1 text-xs text-slate-500 dark:text-slate-400">Open patient</div>}
            <PlaceButton place={open} compact={compact} />
          </div>
        )}
      </nav>

      <div className={`border-t border-slate-200/80 dark:border-slate-800 ${compact ? 'p-2 space-y-1' : 'p-3 space-y-1'}`}>
        {isWide && (
          <button
            type="button"
            onClick={toggle}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`w-full min-h-11 flex items-center gap-3 rounded-xl text-sm text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-900/[0.04] dark:hover:bg-white/5 cursor-pointer transition-colors ${compact ? 'justify-center' : 'px-3'}`}
          >
            {collapsed ? <PanelLeftOpen className="w-[18px] h-[18px]" aria-hidden="true" /> : <PanelLeftClose className="w-[18px] h-[18px]" aria-hidden="true" />}
            {!compact && <span>Collapse sidebar</span>}
          </button>
        )}
        {user && <AccountMenu user={user} roleLabel={roleLabel} actions={actions} compact={compact} />}
      </div>
    </aside>
  );
};
