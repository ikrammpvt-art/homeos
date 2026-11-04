import React, { createContext, useContext, useRef, useState } from 'react';

/**
 * The voice recording window lives above every screen, so a recording (and its floating pill)
 * keeps going while the doctor moves around the app. `focusToken` changes when the window is asked
 * to open again while a session already runs, so the minimised pill expands instead of starting over.
 */
interface VoiceSessionValue {
  isOpen: boolean;
  focusToken: number;
  open: () => void;
  close: () => void;
}

const VoiceSessionContext = createContext<VoiceSessionValue | undefined>(undefined);

export const VoiceSessionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [focusToken, setFocusToken] = useState(0);
  const openRef = useRef(false);
  const open = () => {
    if (openRef.current) setFocusToken(t => t + 1);
    openRef.current = true;
    setIsOpen(true);
  };
  const close = () => { openRef.current = false; setIsOpen(false); };
  return (
    <VoiceSessionContext.Provider value={{ isOpen, focusToken, open, close }}>
      {children}
    </VoiceSessionContext.Provider>
  );
};

export const useVoiceSession = () => {
  const ctx = useContext(VoiceSessionContext);
  if (!ctx) throw new Error('useVoiceSession must be used within a VoiceSessionProvider');
  return ctx;
};
