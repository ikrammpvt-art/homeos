import React, { createContext, useContext, useRef, useState } from 'react';

/**
 * The voice recording window lives above every screen, so a recording (and its floating pill)
 * keeps going while the doctor moves around the app. `focusToken` changes when the window is asked
 * to open again while a session already runs, so the minimised pill expands instead of starting over.
 * `busy` is true while audio is being recorded or analysed: leaving the page then would lose it.
 */
interface VoiceSessionValue {
  isOpen: boolean;
  focusToken: number;
  open: () => void;
  close: () => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  /** True when nothing is recording, or the doctor agrees to lose the running recording. */
  confirmLoseRecording: (action: string) => boolean;
}

const VoiceSessionContext = createContext<VoiceSessionValue | undefined>(undefined);

export const VoiceSessionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [focusToken, setFocusToken] = useState(0);
  const [busy, setBusy] = useState(false);
  const openRef = useRef(false);
  const open = () => {
    if (openRef.current) setFocusToken(t => t + 1);
    openRef.current = true;
    setIsOpen(true);
  };
  const close = () => { openRef.current = false; setIsOpen(false); };
  const confirmLoseRecording = (action: string) =>
    !busy || window.confirm(`A voice recording is still running. ${action} will stop it and it will be lost. Continue?`);
  return (
    <VoiceSessionContext.Provider value={{ isOpen, focusToken, open, close, busy, setBusy, confirmLoseRecording }}>
      {children}
    </VoiceSessionContext.Provider>
  );
};

export const useVoiceSession = () => {
  const ctx = useContext(VoiceSessionContext);
  if (!ctx) throw new Error('useVoiceSession must be used within a VoiceSessionProvider');
  return ctx;
};
