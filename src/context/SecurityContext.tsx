import { apiFetch } from '../services/apiClient';
import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { useAuth } from './AuthContext';

interface SecurityContextType {
  isScreenLocked: boolean;
  lockReason: 'inactivity' | 'manual' | null;
  idleTimeoutMinutes: number;
  setIdleTimeoutMinutes: (minutes: number) => void;
  secondsRemaining: number;
  setVoiceRecordingActive: (active: boolean) => void;
  lockScreenManually: () => void;
  unlockScreen: (keyOrPin: string) => { success: boolean; message: string };
}

const SecurityContext = createContext<SecurityContextType | undefined>(undefined);

export const SecurityProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user, isDoctor, registeredClinics } = useAuth();

  const [isScreenLocked, setIsScreenLocked] = useState(false);
  const [lockReason, setLockReason] = useState<'inactivity' | 'manual' | null>(null);
  const [voiceRecordingActive, setVoiceRecordingActive] = useState(false);
  const [idleTimeoutMinutes, setIdleTimeoutMinutes] = useState<number>(() => {
    const saved = localStorage.getItem('homoeo_idle_timeout_min');
    return saved ? parseInt(saved, 10) : 10; // Default 10 minutes clinical standard
  });

  const [secondsRemaining, setSecondsRemaining] = useState(idleTimeoutMinutes * 60);

  // Sync preference
  useEffect(() => {
    localStorage.setItem('homoeo_idle_timeout_min', String(idleTimeoutMinutes));
    setSecondsRemaining(idleTimeoutMinutes * 60);
  }, [idleTimeoutMinutes]);

  const recordSecurityAudit = async (action: string, details: string, severity: 'info' | 'security' = 'info') => {
    if (!user) return;
    try {
      await apiFetch('/api/audit-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorName: user.name,
          role: user.role,
          clinicCode: user.clinicCode || 'PEACE',
          action,
          details,
          severity,
        }),
      });
    } catch {}
  };

  const lockScreen = useCallback((reason: 'inactivity' | 'manual') => {
    setIsScreenLocked(true);
    setLockReason(reason);
    recordSecurityAudit(
      'SCREEN_LOCKED',
      reason === 'inactivity'
        ? `Session paused automatically after ${idleTimeoutMinutes} minutes of clinical inactivity.`
        : 'Doctor manually activated Privacy Screen Lock.',
      'info'
    );
  }, [idleTimeoutMinutes, user]);

  const lockScreenManually = () => {
    lockScreen('manual');
  };

  const unlockScreen = (keyOrPin: string): { success: boolean; message: string } => {
    const clean = keyOrPin.trim().toUpperCase();
    if (!clean) {
      return { success: false, message: 'Please enter Doctor Security Key or Clinic PIN.' };
    }

    // Check valid master keys
    const VALID_KEYS = ['DR-2026', 'DOCTOR77', 'KULKARNI100', 'SANJEEVANI2026', 'HOMOEO99'];
    if (VALID_KEYS.includes(clean)) {
      setIsScreenLocked(false);
      setLockReason(null);
      setSecondsRemaining(idleTimeoutMinutes * 60);
      recordSecurityAudit('SCREEN_UNLOCKED', 'Session unlocked with Attending Doctor Key.', 'info');
      return { success: true, message: 'Welcome back, Doctor. Session resumed.' };
    }

    // Check against clinic PINs
    const matchingClinic = registeredClinics.find(c => 
      c.receptionPin === clean || 
      c.doctorPin?.toUpperCase() === clean ||
      (user?.clinicCode && c.clinicCode?.toUpperCase() === user.clinicCode.toUpperCase() && c.receptionPin === clean)
    );

    if (matchingClinic) {
      setIsScreenLocked(false);
      setLockReason(null);
      setSecondsRemaining(idleTimeoutMinutes * 60);
      recordSecurityAudit('SCREEN_UNLOCKED', `Session resumed with verified clinic authorization.`, 'info');
      return { success: true, message: 'Session unlocked successfully.' };
    }

    recordSecurityAudit(
      'LOGIN_FAILED',
      `Failed unlock attempt on locked screen with key/PIN "${clean}".`,
      'security'
    );
    return { success: false, message: 'Invalid Key or PIN. Please enter DR-2026 or your clinic PIN.' };
  };

  // Activity detection
  useEffect(() => {
    if (!user || isScreenLocked || voiceRecordingActive) return;

    let timeoutSeconds = idleTimeoutMinutes * 60;
    setSecondsRemaining(timeoutSeconds);

    const resetTimer = () => {
      setSecondsRemaining(timeoutSeconds);
    };

    const events = ['mousemove', 'keydown', 'touchstart', 'scroll', 'click'];
    events.forEach(evt => window.addEventListener(evt, resetTimer, { passive: true }));

    const interval = setInterval(() => {
      setSecondsRemaining(prev => {
        if (prev <= 1) {
          lockScreen('inactivity');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      events.forEach(evt => window.removeEventListener(evt, resetTimer));
      clearInterval(interval);
    };
  }, [user, isScreenLocked, idleTimeoutMinutes, lockScreen, voiceRecordingActive]);

  return (
    <SecurityContext.Provider
      value={{
        isScreenLocked,
        lockReason,
        idleTimeoutMinutes,
        setIdleTimeoutMinutes,
        secondsRemaining,
        setVoiceRecordingActive,
        lockScreenManually,
        unlockScreen,
      }}
    >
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
