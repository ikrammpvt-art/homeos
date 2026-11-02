import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { unreadTicketCount } from '../services/helpdeskService';

const UNREAD_REFRESH_MS = 60_000;

interface HelpDeskValue {
  /** False when there is no clinic to ask about (for example an admin without a clinic). */
  available: boolean;
  isOpen: boolean;
  open: () => void;
  close: () => void;
  /** Tickets with an admin reply the person has not opened yet. */
  unread: number;
  refreshUnread: () => void;
}

const HelpDeskContext = createContext<HelpDeskValue | null>(null);

/**
 * Holds whether the help desk window is open and how many replies are waiting. The count is one small
 * question every minute, only while the page is visible; it stays quiet (0) if the help desk is not
 * installed yet, so it can never break the rest of the app.
 */
export const HelpDeskProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const clinicId = user?.clinicId || '';
  const [isOpen, setIsOpen] = useState(false);
  const [unread, setUnread] = useState(0);

  const refreshUnread = useCallback(() => {
    if (!clinicId) { setUnread(0); return; }
    unreadTicketCount(clinicId).then(setUnread).catch(() => setUnread(0));
  }, [clinicId]);

  useEffect(() => {
    setIsOpen(false);
    refreshUnread();
    if (!clinicId) return;
    const tick = () => { if (document.visibilityState === 'visible') refreshUnread(); };
    const timer = setInterval(tick, UNREAD_REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [clinicId, refreshUnread]);

  const value = useMemo<HelpDeskValue>(() => ({
    available: Boolean(clinicId),
    isOpen,
    open: () => setIsOpen(true),
    close: () => { setIsOpen(false); refreshUnread(); },
    unread,
    refreshUnread,
  }), [clinicId, isOpen, unread, refreshUnread]);

  return <HelpDeskContext.Provider value={value}>{children}</HelpDeskContext.Provider>;
};

export const useHelpDesk = (): HelpDeskValue => {
  const ctx = useContext(HelpDeskContext);
  if (!ctx) throw new Error('useHelpDesk must be used within a HelpDeskProvider');
  return ctx;
};
