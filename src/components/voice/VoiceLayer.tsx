import React, { useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useVoiceSession } from '../../context/VoiceSessionContext';

const AiVoiceCaseTakingModal = React.lazy(() => import('../AiVoiceCaseTakingModal').then(m => ({ default: m.AiVoiceCaseTakingModal })));

// Counted as activity by the idle sign-out (SecurityContext), so a hands-free consultation is not signed out.
export const VOICE_ACTIVITY_EVENT = 'homeos:voice-activity';

/**
 * The voice window sits beside the whole app, not inside one screen, so it is never remounted
 * when the doctor changes screen or opens the admin panel: the recording and its pill keep going.
 * While a recording runs, links that would leave the app open in a new tab, and a reload or
 * closing the tab asks first.
 */
export const VoiceLayer: React.FC = () => {
  const { user } = useAuth();
  const voice = useVoiceSession();
  const { busy } = voice;

  useEffect(() => {
    if (!busy) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin === window.location.origin && url.pathname === window.location.pathname) return;
      e.preventDefault();
      window.open(url.href, '_blank', 'noopener');
    };
    const ping = setInterval(() => window.dispatchEvent(new Event(VOICE_ACTIVITY_EVENT)), 30000);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      clearInterval(ping);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [busy]);

  // Signed out: the window goes, and its unmount switches the microphone off.
  useEffect(() => { if (!user) voice.setBusy(false); }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user || !voice.isOpen) return null;
  return (
    <React.Suspense fallback={null}>
      <AiVoiceCaseTakingModal isOpen onClose={voice.close} />
    </React.Suspense>
  );
};
