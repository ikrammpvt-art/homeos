import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { apiFetch } from '../services/apiClient';
import { VOICE_ACTIVITY_EVENT } from '../components/voice/VoiceLayer';

interface SecurityContextType {
  idleTimeoutMinutes: number;
  setIdleTimeoutMinutes: (minutes: number) => void;
  secondsRemaining: number;
}

const SecurityContext = createContext<SecurityContextType | undefined>(undefined);

/** Signs the user out after a period of inactivity. There is no PIN or key to type: signing in again is the unlock. */
export const SecurityProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user, logout } = useAuth();

  const [idleTimeoutMinutes, setIdleTimeoutMinutes] = useState<number>(() => {
    const saved = localStorage.getItem('homoeo_idle_timeout_min');
    const parsed = saved ? parseInt(saved, 10) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
  });
  const [secondsRemaining, setSecondsRemaining] = useState(idleTimeoutMinutes * 60);

  useEffect(() => {
    localStorage.setItem('homoeo_idle_timeout_min', String(idleTimeoutMinutes));
    setSecondsRemaining(idleTimeoutMinutes * 60);
  }, [idleTimeoutMinutes]);

  useEffect(() => {
    if (!user) return;

    const limit = idleTimeoutMinutes * 60;
    let remaining = limit;
    setSecondsRemaining(limit);

    const reset = () => { remaining = limit; };
    // A running voice recording counts as activity (it pings every 30 s), so a long hands-free consultation is not cut off.
    const events = ['mousemove', 'keydown', 'touchstart', 'scroll', 'click', VOICE_ACTIVITY_EVENT];
    events.forEach(evt => window.addEventListener(evt, reset, { passive: true }));

    const interval = setInterval(() => {
      remaining -= 1;
      setSecondsRemaining(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
        if (user.clinicCode) {
          apiFetch('/api/audit-logs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'SESSION_IDLE_SIGNOUT',
              details: `Signed out after ${idleTimeoutMinutes} minutes of inactivity.`,
              severity: 'info',
            }),
          }).catch(() => {}).finally(logout);
        } else {
          logout();
        }
      }
    }, 1000);

    return () => {
      events.forEach(evt => window.removeEventListener(evt, reset));
      clearInterval(interval);
    };
  }, [user?.id, idleTimeoutMinutes, logout]);

  return (
    <SecurityContext.Provider value={{ idleTimeoutMinutes, setIdleTimeoutMinutes, secondsRemaining }}>
      {children}
    </SecurityContext.Provider>
  );
};

export const useSecurity = () => {
  const context = useContext(SecurityContext);
  if (!context) {
    throw new Error('useSecurity must be used within a SecurityProvider');
  }
  return context;
};
